'use strict';
/**
 * 通用 OpenAI 兼容 AI 制卡引擎：
 *   - 支持本机 Ollama（默认 http://127.0.0.1:11434/v1，自动探测已下载模型）
 *   - 支持 DeepSeek、通义千问（阿里云百炼）、智谱 GLM、OpenAI、Gemini、硅基流动及任意 OpenAI 兼容中转站
 *   - 支持多模态看图直接制卡（视觉模型失败时可无缝回退到 Windows 本地 OCR + 文本 AI 整理）
 */

const AI_PRESETS = [
  { id: 'ollama', name: '本机 Ollama（免费离线）', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3.5:4b', needsKey: false, vision: true, hint: '无需 API Key，自动连接本机 Ollama 服务' },
  { id: 'qwen', name: '通义千问 / 阿里云百炼（支持看图）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-max', needsKey: true, vision: true, hint: '纯文本可用 qwen-plus，看图公式推荐 qwen-vl-max / qwen-vl-plus' },
  { id: 'zhipu', name: '智谱 GLM（支持看图）', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4v-flash', needsKey: true, vision: true, hint: 'glm-4v-flash 免费支持看图，纯文本可用 glm-4-flash' },
  { id: 'deepseek', name: 'DeepSeek（支持看图）', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', needsKey: true, vision: true, hint: 'deepseek-flash（V4.1-Flash）原生支持看图识公式与文档；纯文本也可用 deepseek-chat' },
  { id: 'gemini', name: 'Google Gemini（支持看图）', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', needsKey: true, vision: true, hint: '原生多模态，公式与图文识别效果极佳' },
  { id: 'openai', name: 'OpenAI（支持看图）', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true, vision: true, hint: '支持图片与文档制卡' },
  { id: 'siliconflow', name: '硅基流动 SiliconFlow（支持看图）', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-VL-72B-Instruct', needsKey: true, vision: true, hint: '可选 DeepSeek / Qwen-VL 等开源模型' },
  { id: 'custom', name: '自定义 OpenAI 兼容 API', baseUrl: '', model: '', needsKey: true, vision: true, hint: '填写兼容 /v1/chat/completions 的任意中转站或私有服务' },
];

const DEFAULT_AI = {
  provider: 'ollama',
  baseUrl: 'http://127.0.0.1:11434/v1',
  apiKey: '',
  model: 'qwen3.5:4b',
  customPrompt: '',
};

class VisionUnsupportedError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'VisionUnsupportedError';
  }
}

function normBaseUrl(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (u.endsWith('/chat/completions')) u = u.slice(0, -'/chat/completions'.length);
  return u;
}

function buildHeaders(cfg) {
  const h = { 'Content-Type': 'application/json' };
  const key = String(cfg.apiKey || '').trim();
  if (key) h.Authorization = `Bearer ${key}`;
  else if ((cfg.baseUrl || '').includes('127.0.0.1') || (cfg.baseUrl || '').includes('localhost')) {
    h.Authorization = 'Bearer ollama';
  }
  return h;
}

function systemPrompt(extra) {
  return [
    '你是「缝隙学习」的间隔复习制卡专家。请把用户提供的学习资料（教材、笔记、PPT、试卷、单词表或图片）拆分成高质量的问答闪卡（Flashcards）。',
    '核心要求：',
    '1. 每张卡片聚焦 1 个独立知识点、公式、定理、概念、易错点或单词，让人在 10 秒内能回忆并自测；',
    '2. 正面（front）是简洁清晰的问题/单词/考点提示；背面（back）是准确精炼的答案/释义/推导要点/易错提醒；',
    '3. 数学公式请优先使用易读的 Unicode 数学符号（如 ∫ ∑ ∞ → ≤ ≥ ≠ ∂ ∇ λ α β π ² ³ ⁻¹ ᵀ √ ∈），不要输出难以直读的原始 LaTeX 反斜杠命令；',
    '4. 忽略页眉页脚、目录页码、水印等无关噪声；尽量覆盖全部有价值的知识点，不要遗漏核心内容；',
    '5. 严格只输出一个 JSON 数组，格式为 [{"front":"...","back":"..."}]，不要输出任何额外说明或 Markdown 解释。',
    extra ? `用户额外要求：${extra}` : '',
  ].filter(Boolean).join('\n');
}

/** 从模型回复中稳健提取卡片 JSON 数组（兼容 <think> 标签、代码块、对象包裹） */
function parseCardsJson(raw) {
  let text = String(raw || '').trim();
  // 去掉推理模型的 <think>...</think> 思考过程
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // 提取 ```json ... ``` 代码块
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  const tryParse = (s) => {
    try { return JSON.parse(s); } catch { /* ignore */ }
    // 尝试修复常见尾随逗号
    try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
  };

  let parsed = tryParse(text);
  if (!parsed) {
    const a = text.indexOf('['), b = text.lastIndexOf(']');
    if (a >= 0 && b > a) parsed = tryParse(text.slice(a, b + 1));
  }
  if (!parsed) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a >= 0 && b > a) parsed = tryParse(text.slice(a, b + 1));
  }

  let list = [];
  if (Array.isArray(parsed)) list = parsed;
  else if (parsed && Array.isArray(parsed.cards)) list = parsed.cards;
  else if (parsed && Array.isArray(parsed.items)) list = parsed.items;
  else if (parsed && Array.isArray(parsed.data)) list = parsed.data;
  else if (parsed && typeof parsed === 'object') {
    const arr = Object.values(parsed).find((v) => Array.isArray(v));
    if (arr) list = arr;
  }

  const out = [];
  for (const item of list) {
    if (!item) continue;
    if (Array.isArray(item) && item.length >= 1) {
      const f = String(item[0] || '').trim(), bk = String(item[1] || '').trim();
      if (f) out.push({ front: f, back: bk });
    } else if (typeof item === 'object') {
      const f = String(item.front ?? item.question ?? item.q ?? item.term ?? item.word ?? '').trim();
      const bk = String(item.back ?? item.answer ?? item.a ?? item.definition ?? item.meaning ?? '').trim();
      if (f) out.push({ front: f, back: bk });
    }
  }
  return out;
}

/** 按段落切分长文本，避免单次请求超过上下文或输出截断 */
function chunkText(text, maxChars = 3200) {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const paras = clean.split(/\n{2,}/);
  const chunks = [];
  let cur = '';
  for (const p of paras) {
    if (cur && cur.length + p.length + 2 > maxChars) {
      chunks.push(cur.trim());
      cur = '';
    }
    if (p.length > maxChars) {
      if (cur) { chunks.push(cur.trim()); cur = ''; }
      for (let i = 0; i < p.length; i += maxChars) chunks.push(p.slice(i, i + maxChars).trim());
    } else {
      cur = cur ? `${cur}\n\n${p}` : p;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

function getFetch() {
  try {
    const electron = require('electron');
    if (electron && electron.net && typeof electron.net.fetch === 'function') {
      return electron.net.fetch.bind(electron.net);
    }
  } catch { /* 非 Electron 环境（如 node --test）回退到全局 fetch */ }
  return global.fetch;
}

async function chatCompletion(cfg, messages, { timeoutMs = 120000, maxTokens = 4096 } = {}) {
  const base = normBaseUrl(cfg.baseUrl);
  if (!base) throw new Error('请先在 AI 设置中填写 API Base URL');
  if (!cfg.model || !String(cfg.model).trim()) throw new Error('请先填写模型名称');

  const doFetch = getFetch();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await doFetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      signal: ctrl.signal,
      body: JSON.stringify({
        model: String(cfg.model).trim(),
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
      }),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)}秒），请检查网络或尝试换更快的模型`);
    throw new Error(`无法连接到 AI 接口（${base}）：${e.message}`);
  } finally {
    clearTimeout(timer);
  }

  const rawBody = await res.text();
  if (!res.ok) {
    let errMsg = rawBody.slice(0, 300);
    try {
      const j = JSON.parse(rawBody);
      errMsg = j?.error?.message || j?.message || errMsg;
    } catch { /* ignore */ }
    throw Object.assign(new Error(`AI 接口返回 ${res.status}：${errMsg}`), { status: res.status, raw: errMsg });
  }

  let data;
  try { data = JSON.parse(rawBody); } catch { throw new Error('AI 接口返回了非 JSON 响应'); }
  const content = data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) return content.map((c) => c.text || '').join('\n');
  if (typeof content !== 'string' || !content.trim()) throw new Error('AI 未返回有效内容');
  return content;
}

/** 探测本机 Ollama 已安装的模型列表 */
async function detectOllama(baseUrl = 'http://127.0.0.1:11434') {
  const origin = String(baseUrl || 'http://127.0.0.1:11434').replace(/\/v1\/?.*$/, '').replace(/\/+$/, '');
  const doFetch = getFetch();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await doFetch(`${origin}/api/tags`, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
    const j = await res.json();
    const models = (j.models || []).map((m) => m.name).filter(Boolean);
    return { ok: true, models };
  } catch (e) {
    return { ok: false, models: [], error: e.message };
  } finally {
    clearTimeout(t);
  }
}

/** 测试当前 AI 配置连通性 */
async function testConnection(cfg) {
  const start = Date.now();
  const reply = await chatCompletion(cfg, [
    { role: 'user', content: '请只回复 OK 两个字母。' },
  ], { timeoutMs: 30000, maxTokens: 32 });
  return { ok: true, ms: Date.now() - start, sample: reply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 40) };
}

/** 用 AI 把文本（或文档提取出的正文）提炼为卡片数组 */
async function generateCardsFromText(text, cfg, { maxChunks = 6, onProgress } = {}) {
  const chunks = chunkText(text, 3200).slice(0, maxChunks);
  if (!chunks.length) return [];
  const all = [];
  const seen = new Set();
  for (let i = 0; i < chunks.length; i++) {
    onProgress && onProgress({ stage: 'ai', current: i + 1, total: chunks.length, msg: `AI 正在提炼第 ${i + 1}/${chunks.length} 段…` });
    const raw = await chatCompletion(cfg, [
      { role: 'system', content: systemPrompt(cfg.customPrompt) },
      { role: 'user', content: `请将以下资料拆分为复习卡片（输出严格 JSON 数组）：\n\n${chunks[i]}` },
    ]);
    const cards = parseCardsJson(raw);
    for (const c of cards) {
      const k = c.front.toLowerCase();
      if (!seen.has(k)) { seen.add(k); all.push(c); }
    }
  }
  return all;
}

/** 用多模态视觉 AI 直接看图生成卡片；若模型不支持看图则抛出 VisionUnsupportedError */
async function generateCardsFromImage(dataUrl, cfg, { hint = '', onProgress } = {}) {
  onProgress && onProgress({ stage: 'vision', current: 1, total: 1, msg: `正在调用 ${cfg.model} 识图制卡…` });
  const userText = [
    '请仔细阅读这张学习图片（可能是教材页面、PPT、笔记拍照、公式总结或单词表），提取其中所有值得记忆的知识点，制作成问答复习卡片。',
    hint ? `补充说明：${hint}` : '',
    '请直接输出严格 JSON 数组：[{"front":"...","back":"..."}]。',
  ].filter(Boolean).join('\n');

  try {
    const raw = await chatCompletion(cfg, [
      { role: 'system', content: systemPrompt(cfg.customPrompt) },
      {
        role: 'user',
        content: [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ], { timeoutMs: 150000, maxTokens: 4096 });
    return parseCardsJson(raw);
  } catch (e) {
    const msg = String(e.raw || e.message || '').toLowerCase();
    const isVisionUnsupported =
      e.status === 400 || e.status === 422 ||
      /image|vision|multimodal|media|unsupported|does not support|invalid.*content|cannot.*image/.test(msg);
    if (isVisionUnsupported) throw new VisionUnsupportedError(e.message);
    throw e;
  }
}

module.exports = {
  AI_PRESETS,
  DEFAULT_AI,
  VisionUnsupportedError,
  parseCardsJson,
  chunkText,
  detectOllama,
  testConnection,
  generateCardsFromText,
  generateCardsFromImage,
};
