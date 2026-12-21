'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const AdmZip = require('adm-zip');
const ai = require('./ai');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']);
const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json']);

function mimeOf(ext) {
  const m = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.gif': 'image/gif',
  };
  return m[ext.toLowerCase()] || 'image/png';
}

/** 清理 Windows OCR 在中文字符之间插入的多余空格 */
function cleanOcrText(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])[ \t]+(?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])/g, '$1')
    .replace(/([\u4e00-\u9fff])[ \t]+([，。；：！？、（）《》【】])/g, '$1$2')
    .replace(/([，。；：！？、（）《》【】])[ \t]+([\u4e00-\u9fff])/g, '$1$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 调用 Windows 内置 WinRT OCR（离线支持中英文） */
function ocrImageFile(imagePath) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('本地 WinRT OCR 仅支持 Windows，非 Windows 环境请使用 AI 多模态识别'));
  }
  return new Promise((resolve, reject) => {
    const script = path.join(__dirname, 'ocr.ps1').replace('app.asar', 'app.asar.unpacked');
    execFile('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
      '-File', script, '-ImagePath', imagePath,
    ], { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout: 45000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`本地 OCR 失败：${(stderr || err.message || '').trim()}`));
      resolve(cleanOcrText(stdout));
    });
  });
}

/** 解析 PDF 提取纯文本 */
async function extractPdf(filePath) {
  const { PDFParse } = require('pdf-parse');
  const buf = fs.readFileSync(filePath);
  const parser = new PDFParse({ data: buf });
  try {
    const res = await parser.getText();
    return String(res?.text || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } finally {
    try { await parser.destroy(); } catch { /* ignore */ }
  }
}

/** 解析 Word (.docx) 提取段落与表格 */
function extractDocx(filePath) {
  const zip = new AdmZip(filePath);
  const entry = zip.getEntry('word/document.xml');
  if (!entry) throw new Error('无效的 .docx 文件（缺少 word/document.xml）');
  const xml = entry.getData().toString('utf8');
  const decode = (s) => s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));

  const lines = [];
  // 先把表格按行转为 "列1 | 列2"
  const body = xml.replace(/<w:tbl[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const rows = [...tbl.matchAll(/<w:tr[\s\S]*?<\/w:tr>/g)].map((rm) => {
      const cells = [...rm[0].matchAll(/<w:tc[\s\S]*?<\/w:tc>/g)].map((cm) =>
        [...cm[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => decode(t[1])).join('').trim()
      ).filter(Boolean);
      return cells.join(' | ');
    }).filter(Boolean);
    return rows.map((r) => `<w:p><w:t>${r}</w:t></w:p>`).join('');
  });

  for (const pm of body.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)) {
    const txt = [...pm[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)]
      .map((t) => decode(t[1])).join('').trim();
    if (txt) lines.push(txt);
  }
  return lines.join('\n');
}

function extractTextFile(filePath) {
  return fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}

// ---------------------------------------------------------------- 智能规则切分器
function splitByDelimiters(text, seps) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let idx = -1, len = 0;
    for (const s of seps) {
      const i = line.indexOf(s);
      if (i > 0) { idx = i; len = s.length; break; }
    }
    if (idx > 0) {
      const f = line.slice(0, idx).trim();
      const b = line.slice(idx + len).trim().replace(/\\n/g, '\n');
      if (f) out.push({ front: f, back: b });
    }
  }
  return out;
}

/** 识别英文单词表（如 "ubiquitous [juːˈbɪkwɪtəs] adj. 无处不在的" 或 "1. allocate 分配"） */
function splitVocab(text) {
  const out = [];
  const re = /^(?:\d+[.)、]\s*)?([A-Za-z][A-Za-z\s'-]{1,40}?(?:\s*[\[/][^\]/\n]{1,40}[\]/])?)\s+(?:((?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int)\.[\s\S]+)|([\u4e00-\u9fff][\s\S]+))$/;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(re);
    if (m) {
      out.push({ front: m[1].trim(), back: (m[2] || m[3] || '').trim() });
    }
  }
  return out;
}

/** 识别问答 / 考试题块（问/答、Q/A、题/答案/解析） */
function splitQA(text) {
  const blocks = text.split(/\n(?=(?:Q\d*[:：.]|问\d*[:：.]|\d+[.、）)]\s))/i)
    .map((b) => b.trim()).filter(Boolean);
  const out = [];
  for (const b of blocks) {
    const m = b.match(/^([\s\S]+?)\n\s*(?:A\d*|答|答案|参考答案|解析|解)\s*[:：.]\s*([\s\S]+)$/i);
    if (m) {
      const f = m[1].replace(/^(?:Q\d*|问\d*)\s*[:：.]\s*/i, '').trim();
      const bk = m[2].trim();
      if (f) out.push({ front: f, back: bk });
    }
  }
  return out;
}

/** 识别 Markdown 标题分块（# / ## / ### 标题作为正面，正文作为背面） */
function splitMarkdown(text) {
  const matches = [...text.matchAll(/^(#{1,4})\s+(.+)$/gm)];
  if (matches.length < 2) return [];
  const out = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const front = matches[i][2].trim();
    const back = text.slice(start, end).trim();
    if (front && back) out.push({ front, back });
  }
  return out;
}

/** 空行分块 / 编号分块兜底 */
function splitBlocks(text) {
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const out = [];
  for (const b of blocks) {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) {
      out.push({ front: lines[0].replace(/^#+\s*/, ''), back: lines.slice(1).join('\n') });
    } else if (lines.length === 1) {
      const s = splitByDelimiters(lines[0], ['\t', '|', '｜', '：', ':', ' - ', ' — ']);
      if (s.length) out.push(s[0]);
      else out.push({ front: lines[0], back: '' });
    }
  }
  return out;
}

/**
 * 离线智能切卡器。
 * @param {string} text
 * @param {'auto'|'tab'|'bar'|'comma'|'colon'|'vocab'|'qa'|'markdown'|'blocks'} mode
 */
function splitTextToCards(text, mode = 'auto') {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  if (mode === 'tab') return splitByDelimiters(clean, ['\t']);
  if (mode === 'bar') return splitByDelimiters(clean, ['|', '｜']);
  if (mode === 'comma') return splitByDelimiters(clean, [',', '，']);
  if (mode === 'colon') return splitByDelimiters(clean, ['：', ':']);
  if (mode === 'vocab') return splitVocab(clean);
  if (mode === 'qa') return splitQA(clean);
  if (mode === 'markdown') return splitMarkdown(clean);
  if (mode === 'blocks') return splitBlocks(clean);

  // auto：按结构化程度由高到低尝试
  const md = splitMarkdown(clean);
  if (md.length >= 2) return md;

  const qa = splitQA(clean);
  if (qa.length >= 2) return qa;

  const nonEmptyLines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  const vocab = splitVocab(clean);
  if (vocab.length >= 2 && vocab.length >= nonEmptyLines.length * 0.45) return vocab;

  const delim = splitByDelimiters(clean, ['\t', '|', '｜', '：', ' - ', ' — ']);
  if (delim.length >= 2 && delim.length >= nonEmptyLines.length * 0.4) return delim;

  // 若仅有 1 行且含分隔符/单词格式
  if (nonEmptyLines.length === 1) {
    if (vocab.length) return vocab;
    if (delim.length) return delim;
  }

  return splitBlocks(clean);
}

/**
 * 统一导入入口：支持图片文件、剪贴板图片 Buffer、PDF、Word(.docx)、文本/Markdown/CSV。
 */
async function parseSource({ filePath, buffer, fileName, mimeType, rawText, useAi, aiConfig, splitMode = 'auto', resizeImageFn, onProgress }) {
  let kind = 'text';
  let sourceName = fileName || (filePath ? path.basename(filePath) : '粘贴内容');
  let ext = filePath ? path.extname(filePath).toLowerCase() : (fileName ? path.extname(fileName).toLowerCase() : '');
  let extractedText = '';
  let imageDataUrl = null;
  let tempImagePath = null;
  let notice = '';

  if (buffer && (!ext || IMAGE_EXTS.has(ext) || String(mimeType || '').startsWith('image/'))) {
    kind = 'image';
    ext = ext || '.png';
  } else if (IMAGE_EXTS.has(ext)) {
    kind = 'image';
  } else if (ext === '.pdf') {
    kind = 'pdf';
  } else if (ext === '.docx') {
    kind = 'docx';
  } else if (filePath) {
    kind = 'text';
  } else {
    kind = 'text';
  }

  try {
    if (kind === 'image') {
      const imgBuf = buffer || fs.readFileSync(filePath);
      const mime = mimeType || mimeOf(ext);
      // 生成用于视觉 AI 或预览/配图的 dataUrl（若提供缩放函数则限制最大边长 1600px，节省 token 与磁盘）
      if (resizeImageFn) {
        imageDataUrl = resizeImageFn(imgBuf, mime);
      } else {
        imageDataUrl = `data:${mime};base64,${imgBuf.toString('base64')}`;
      }

      if (useAi) {
        try {
          const cards = await ai.generateCardsFromImage(imageDataUrl, aiConfig, { onProgress });
          if (cards.length) {
            return { cards, rawText: '', sourceName, kind, notice: `已通过 ${aiConfig.model} 直接看图生成 ${cards.length} 张卡片`, imageDataUrl };
          }
          notice = 'AI 看图未提取出卡片，已尝试本地 OCR 后重新整理';
        } catch (e) {
          if (e instanceof ai.VisionUnsupportedError) {
            notice = `当前模型（${aiConfig.model}）不支持直接看图，已自动切换为「本地 OCR 识字 → AI 整理」`;
          } else {
            throw e;
          }
        }
      }

      // 离线 OCR（或视觉模型降级）
      onProgress && onProgress({ stage: 'ocr', current: 1, total: 1, msg: '正在使用 Windows 本地 OCR 识别图片文字…' });
      let ocrPath = filePath;
      if (!ocrPath) {
        tempImagePath = path.join(os.tmpdir(), `gl-ocr-${Date.now()}${ext || '.png'}`);
        fs.writeFileSync(tempImagePath, imgBuf);
        ocrPath = tempImagePath;
      }
      extractedText = await ocrImageFile(ocrPath);
      if (!extractedText) {
        return {
          cards: [{ front: sourceName.replace(/\.[^.]+$/, '') || '图片笔记', back: '（图片未识别到文字，可勾选「附带原图」作为图文卡复习）' }],
          rawText: '', sourceName, kind,
          notice: notice || '图片中未识别到清晰文字，已生成 1 张图文卡供你手动编辑',
          imageDataUrl,
        };
      }
      if (useAi) {
        const cards = await ai.generateCardsFromText(extractedText, aiConfig, { onProgress });
        return { cards, rawText: extractedText, sourceName, kind, notice: notice || `已通过 OCR + ${aiConfig.model} 生成 ${cards.length} 张卡片`, imageDataUrl };
      }
      const cards = splitTextToCards(extractedText, splitMode);
      return { cards, rawText: extractedText, sourceName, kind, notice: `本地 OCR 识别完成，自动切分为 ${cards.length} 张卡片`, imageDataUrl };
    }

    // 文档 / 文本提取
    if (kind === 'pdf') {
      onProgress && onProgress({ stage: 'extract', current: 1, total: 1, msg: '正在解析 PDF 文档…' });
      extractedText = await extractPdf(filePath);
      if (!extractedText) throw new Error('PDF 中未提取到文字（可能是纯扫描图片版 PDF，建议截图后直接导入图片并用 AI/OCR 识别）');
    } else if (kind === 'docx') {
      onProgress && onProgress({ stage: 'extract', current: 1, total: 1, msg: '正在解析 Word 文档…' });
      extractedText = extractDocx(filePath);
    } else {
      extractedText = filePath ? extractTextFile(filePath) : String(rawText || '').trim();
    }

    if (!extractedText) return { cards: [], rawText: '', sourceName, kind, notice: '文件内容为空', imageDataUrl: null };

    if (useAi) {
      const cards = await ai.generateCardsFromText(extractedText, aiConfig, { onProgress });
      return { cards, rawText: extractedText, sourceName, kind, notice: `已由 ${aiConfig.model} 提炼出 ${cards.length} 张卡片`, imageDataUrl: null };
    }
    const cards = splitTextToCards(extractedText, splitMode);
    return { cards, rawText: extractedText, sourceName, kind, notice: `离线智能切分为 ${cards.length} 张卡片`, imageDataUrl: null };
  } finally {
    if (tempImagePath) try { fs.unlinkSync(tempImagePath); } catch { /* ignore */ }
  }
}

module.exports = {
  IMAGE_EXTS,
  TEXT_EXTS,
  cleanOcrText,
  ocrImageFile,
  extractPdf,
  extractDocx,
  extractTextFile,
  splitTextToCards,
  parseSource,
};
