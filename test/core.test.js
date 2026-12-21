'use strict';
const test = require('node:test');
const assert = require('node:assert');
const srs = require('../src/srs');
const rec = require('../src/receptivity');
const { DAY } = srs;

test('R(S) = 0.9，且随时间单调递减', () => {
  const s = { state: 'review', S: 5, D: 5, last: 0, due: 0, reps: 1, lapses: 0 };
  assert.ok(Math.abs(srs.retrievability(s, 5 * DAY) - 0.9) < 1e-9);
  assert.ok(srs.retrievability(s, 1 * DAY) > srs.retrievability(s, 10 * DAY));
  assert.strictEqual(srs.retrievability(srs.newSrs(), 0), 0);
});

test('新卡评分：越容易，间隔越长', () => {
  const now = 1e12;
  const iv = [1, 2, 3, 4].map((r) => srs.review(srs.newSrs(), r, now).due - now);
  for (let i = 1; i < 4; i++) assert.ok(iv[i] > iv[i - 1], `rating ${i + 1} 应比 ${i} 间隔长`);
  assert.ok(iv[0] <= 15 * 60000, '忘了应在短时间内重学');
});

test('按时复习“记得”会让稳定度持续增长', () => {
  let s = srs.review(srs.newSrs(), 3, 0);
  let t = 0;
  const seq = [];
  for (let i = 0; i < 6; i++) {
    t = s.due;
    s = srs.review(s, 3, t);
    seq.push(s.S);
  }
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i] > seq[i - 1]);
  assert.ok(seq[seq.length - 1] > 60, `6 次复习后稳定度应超过 2 个月，实际 ${seq.at(-1)}`);
});

test('提前复习的收益小于按时复习（必要难度）', () => {
  const base = srs.review(srs.newSrs(), 3, 0);
  const early = srs.review(base, 3, base.last + 0.1 * DAY);
  const ontime = srs.review(base, 3, base.due);
  assert.ok(ontime.S > early.S);
});

test('遗忘会降低稳定度并增加遗忘计数', () => {
  let s = srs.review(srs.newSrs(), 3, 0);
  s = srs.review(s, 3, s.due);
  const lapsed = srs.review(s, 1, s.due);
  assert.ok(lapsed.S < s.S);
  assert.strictEqual(lapsed.lapses, s.lapses + 1);
  assert.ok(lapsed.D > s.D);
});

test('难度始终在 1~10 之间', () => {
  let s = srs.newSrs();
  let t = 0;
  for (let i = 0; i < 50; i++) { s = srs.review(s, 1, t); t += DAY; }
  assert.ok(s.D <= 10 && s.D >= 1);
  for (let i = 0; i < 50; i++) { s = srs.review(s, 4, t); t = s.due; }
  assert.ok(s.D <= 10 && s.D >= 1);
});

test('pickCard：优先挑记忆保持率最低的到期卡，其次新卡', () => {
  const now = 100 * DAY;
  const mk = (id, last, S, due) => ({ id, createdAt: 0, order: 0, srs: { state: 'review', S, D: 5, last, due, reps: 1, lapses: 0 } });
  const cards = [
    mk('a', now - 5 * DAY, 4, now - DAY),    // 到期，R 中
    mk('b', now - 30 * DAY, 3, now - 20 * DAY), // 到期，R 最低
    mk('c', now - DAY, 10, now + 5 * DAY),    // 未到期
    { id: 'n1', createdAt: 5, order: 1, srs: srs.newSrs() },
    { id: 'n0', createdAt: 5, order: 0, srs: srs.newSrs() },
  ];
  assert.strictEqual(srs.pickCard(cards, { now }).card.id, 'b');
  assert.strictEqual(srs.pickCard(cards, { now, recentIds: new Set(['b']) }).card.id, 'a');
  const onlyNew = srs.pickCard(cards.slice(2), { now });
  assert.strictEqual(onlyNew.card.id, 'n0');
  assert.strictEqual(onlyNew.kind, 'new');
  assert.strictEqual(srs.pickCard(cards.slice(2), { now, newLeft: 0 }), null);
});

test('formatInterval', () => {
  assert.strictEqual(srs.formatInterval(10 * 60000), '10分钟');
  assert.strictEqual(srs.formatInterval(3 * 3600000), '3小时');
  assert.strictEqual(srs.formatInterval(5 * DAY), '5天');
});

// ------------------------------------------------------------ 接受度模型
function simulate(n, accept) {
  const events = [];
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    const t = now - Math.random() * 10 * DAY;
    const proc = Math.random() < 0.5 ? 'code.exe' : 'wechat.exe';
    const trigger = Math.random() < 0.5 ? 'idle' : 'back';
    const ctx = rec.contextOf({ trigger, proc, now: t });
    events.push({ t, outcome: Math.random() < accept(ctx) ? 'answered' : 'dismissed', ctx });
  }
  return events;
}

test('没有数据时默认愿意尝试（冷启动）', () => {
  const ctx = rec.contextOf({ trigger: 'idle', proc: 'x.exe' });
  const p = rec.predict(rec.build([]), ctx).p;
  assert.ok(Math.abs(p - 0.5) < 0.01);
  assert.ok(p > rec.thresholdFor(0.45));
});

test('能学会“在某个应用里不想被打扰”', () => {
  const events = simulate(300, (c) => (c.proc === 'code.exe' ? 0.1 : 0.85));
  const m = rec.build(events);
  const now = Date.now();
  const pCode = rec.predict(m, rec.contextOf({ trigger: 'idle', proc: 'code.exe', now })).p;
  const pChat = rec.predict(m, rec.contextOf({ trigger: 'idle', proc: 'wechat.exe', now })).p;
  assert.ok(pCode < 0.35, `code.exe 应很低，实际 ${pCode}`);
  assert.ok(pChat > 0.65 && pChat > pCode + 0.35, `wechat.exe 应明显高于 code.exe，实际 ${pChat} vs ${pCode}`);
  // 决策：在 code.exe 中大多数时候不弹
  let shows = 0;
  for (let i = 0; i < 200; i++) if (rec.decide(events, rec.contextOf({ trigger: 'idle', proc: 'code.exe', now }), 0.45).show) shows++;
  assert.ok(shows < 40, `code.exe 中弹出次数应很少，实际 ${shows}/200`);
});

test('能学会触发方式之间的差别', () => {
  const events = simulate(300, (c) => (c.trigger === 'back' ? 0.9 : 0.3));
  const m = rec.build(events);
  const now = Date.now();
  const pBack = rec.predict(m, rec.contextOf({ trigger: 'back', proc: 'code.exe', now })).p;
  const pIdle = rec.predict(m, rec.contextOf({ trigger: 'idle', proc: 'code.exe', now })).p;
  assert.ok(pBack > pIdle + 0.3);
});

test('旧记录会衰减：习惯改变后模型跟着改变', () => {
  const now = Date.now();
  const ctx = (t) => rec.contextOf({ trigger: 'idle', proc: 'a.exe', now: t });
  const old = Array.from({ length: 60 }, (_, i) => ({ t: now - 90 * DAY - i * 1000, outcome: 'dismissed', ctx: ctx(now) }));
  const recent = Array.from({ length: 20 }, (_, i) => ({ t: now - i * 1000, outcome: 'answered', ctx: ctx(now) }));
  const p = rec.predict(rec.build([...old, ...recent], now), ctx(now)).p;
  assert.ok(p > 0.6, `近期正例应占主导，实际 ${p}`);
});

test('Beta 采样均值正确', () => {
  let s = 0;
  for (let i = 0; i < 4000; i++) s += rec.betaSample(3, 7);
  assert.ok(Math.abs(s / 4000 - 0.3) < 0.02);
});

test('Store 内置北邮牌组加载与旧版数据迁移', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { Store } = require('../src/store');
  const { BUPT_DECKS } = require('../src/decks-bupt');

  // 1) 全新安装（含母目录/子目录树形牌组）
  const dir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-fresh-'));
  try {
    const st = new Store(dir1);
    const data = st.load();
    const cetRoot = data.decks.find((d) => d.builtinKey === 'cet4-full-root-v1');
    assert.ok(cetRoot && cetRoot.isFolder, '应包含四级完整词库母目录');
    const cetKids = data.decks.filter((d) => d.parentId === cetRoot.id);
    assert.strictEqual(cetKids.length, 4, '四级母目录应含 4 个考频子目录');
    assert.ok(data.cards.length >= 4600, `总内置卡片应 >= 4600 张，实际 ${data.cards.length}`);
    // 暂停母目录应联动暂停所有子目录，activeCards 不应包含其卡片
    st.updateDeck(cetRoot.id, { paused: true });
    assert.ok(cetKids.every((k) => k.paused), '暂停母目录应同步暂停子目录');
    const activeIds = new Set(st.activeCards().map((c) => c.deckId));
    assert.ok(cetKids.every((k) => !activeIds.has(k.id)), '暂停后子目录卡片不应出现在 activeCards');
    // 测试用户自主创建母目录 & 批量归类/移出子目录
    const mathFolder = st.addDeck('高等数学总目录', '#0ea5e9', null, true);
    const c1 = data.decks.find((d) => d.builtinKey === 'bupt-calc1-v1');
    const c2 = data.decks.find((d) => d.builtinKey === 'bupt-calc2-v1');
    st.updateDeck(mathFolder.id, { childIds: [c1.id, c2.id] });
    assert.strictEqual(c1.parentId, mathFolder.id);
    assert.strictEqual(c2.parentId, mathFolder.id);
    // 移出 c2
    st.updateDeck(mathFolder.id, { childIds: [c1.id] });
    assert.strictEqual(c1.parentId, mathFolder.id);
    assert.strictEqual(c2.parentId, null);
    // 删除母目录应同时删除子目录，重开不应恢复
    const beforeCnt = data.decks.length;
    st.deleteDeck(cetRoot.id);
    st.saveNow();
    const st2 = new Store(dir1);
    const data2 = st2.load();
    assert.strictEqual(data2.decks.length, beforeCnt - 5);
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
  }

  // 2) 旧版 v1.1/1.2 用户升级迁移：旧线代与几何替换为橙书 Linear Algebra，高数A追加习题模型，保留用户自建卡
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-mig-'));
  try {
    fs.writeFileSync(path.join(dir2, 'gaplearn-data.json'), JSON.stringify({
      version: 2,
      installedBuiltins: ['bupt-cet4-v1', 'bupt-calc1-v1', 'bupt-calc2-v1', 'bupt-linalg-v1', 'bupt-c-v1', 'life-tips-v1'],
      decks: [
        { id: 'd_life', name: '示例 · 生活常识', color: '#10b981', paused: false, createdAt: 100 },
        { id: 'd_c1', name: '北邮 · 高数A（上）', color: '#0ea5e9', paused: false, createdAt: 100, builtinKey: 'bupt-calc1-v1' },
        { id: 'd_la', name: '北邮 · 线性代数与几何', color: '#10b981', paused: false, createdAt: 100, builtinKey: 'bupt-linalg-v1' },
        { id: 'd_c', name: '北邮 · C语言程序设计', color: '#f59e0b', paused: false, createdAt: 100, builtinKey: 'bupt-c-v1' },
      ],
      cards: [
        { id: 'c1', deckId: 'd_life', front: '旧卡', back: '旧答', createdAt: 100, order: 0, suspended: false, srs: srs.newSrs() },
        { id: 'la_old', deckId: 'd_la', front: '旧线代几何卡', back: '旧内容', createdAt: 100, order: 1, suspended: false, srs: srs.newSrs() },
        { id: 'la_user', deckId: 'd_la', front: '用户自己加的线代卡', back: '必须保留', createdAt: 999, order: 2, suspended: false, srs: srs.newSrs() },
      ],
      events: [], reviews: [], daily: {},
    }));
    const st = new Store(dir2);
    const data = st.load();
    assert.ok(data.cards.some((c) => c.id === 'c1'), '旧卡片必须保留');
    assert.ok(data.cards.some((c) => c.id === 'la_user'), '用户自建线代卡必须保留');
    assert.ok(!data.cards.some((c) => c.id === 'la_old'), '旧版线代与几何内置卡应被替换');
    assert.strictEqual(data.decks.filter((d) => d.name.includes('生活常识')).length, 1, '生活常识不应重复');
    const laDeck = data.decks.find((d) => d.id === 'd_la');
    assert.ok(laDeck.name.includes('Linear Algebra'), `应升级为橙书 Linear Algebra，实际：${laDeck.name}`);
    assert.ok(data.cards.some((c) => c.deckId === 'd_la' && c.front.includes('RREF')));
    assert.ok(data.cards.some((c) => c.deckId === 'd_c1' && c.front.includes('【高数A上 · 习题】')));
    assert.ok(data.cards.some((c) => c.deckId === 'd_c' && c.back.includes('【关键代码】')));
  } finally {
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('AI JSON 卡片提取与长文本分块', () => {
  const ai = require('../src/ai');
  const raw = `<think>先分析一下知识点</think>\n\`\`\`json\n[
    {"front": "什么是伴随矩阵？", "back": "AA* = |A|E"},
    {"question": "ubiquitous", "answer": "无处不在的",}
  ]\n\`\`\``;
  const cards = ai.parseCardsJson(raw);
  assert.strictEqual(cards.length, 2);
  assert.strictEqual(cards[0].front, '什么是伴随矩阵？');
  assert.strictEqual(cards[1].back, '无处不在的');

  const long = Array.from({ length: 10 }, (_, i) => `段落${i}：` + '北邮高数'.repeat(150)).join('\n\n');
  const chunks = ai.chunkText(long, 1500);
  assert.ok(chunks.length >= 4 && chunks.every((c) => c.length <= 1500));
});

test('离线智能切分器：Markdown / 问答 / 单词表 / DOCX / 图片 OCR', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const AdmZip = require('adm-zip');
  const importer = require('../src/importer');

  // Markdown
  const md = importer.splitTextToCards('## 罗尔定理\n闭连续开可导端相等\n\n## 拉格朗日定理\nf(b)-f(a)=f\'(ξ)(b-a)');
  assert.strictEqual(md.length, 2);
  assert.strictEqual(md[0].front, '罗尔定理');

  // 问答
  const qa = importer.splitTextToCards('1. sizeof 和 strlen 区别？\n答案：前者编译期算字节数，后者运行期算字符数\n2. 格林公式条件？\n解析：正向闭边界且偏导连续');
  assert.strictEqual(qa.length, 2);
  assert.ok(qa[1].back.includes('正向闭边界'));

  // 英文单词表
  const vocab = importer.splitTextToCards('1. obstacle [ˈɒbstəkl] n. 障碍\n2. sustainable adj. 可持续的\n3. allocate v. 分配');
  assert.strictEqual(vocab.length, 3);
  assert.ok(vocab[0].front.includes('obstacle') && vocab[0].back.includes('障碍'));

  // OCR 中文空格清理
  assert.strictEqual(importer.cleanOcrText('北 邮 · 四 级 高 频 词'), '北邮 · 四级高频词');

  // DOCX 真实解析
  const tmpDocx = path.join(os.tmpdir(), `gl-test-${Date.now()}.docx`);
  try {
    const zip = new AdmZip();
    const xml = '<w:document><w:body><w:p><w:r><w:t>serendipity | 机缘巧合</w:t></w:r></w:p><w:p><w:r><w:t>ephemeral | 短暂的</w:t></w:r></w:p></w:body></w:document>';
    zip.addFile('word/document.xml', Buffer.from(xml, 'utf8'));
    zip.writeZip(tmpDocx);
    const r = await importer.parseSource({ filePath: tmpDocx, useAi: false });
    assert.strictEqual(r.cards.length, 2);
    assert.strictEqual(r.cards[0].front, 'serendipity');
  } finally {
    if (fs.existsSync(tmpDocx)) fs.unlinkSync(tmpDocx);
  }

  // 真实图片 Windows OCR 端到端测试（仅本机 Windows 运行，云端 CI 无 OCR 语言包）
  if (process.platform === 'win32' && !process.env.CI) {
    const sampleImg = [
      path.join(__dirname, '..', 'docs', 'screenshots', 'popup-back.png'),
      path.join(__dirname, '..', 'screenshots', 'popup-back.png'),
    ].find((p) => fs.existsSync(p));
    if (sampleImg) {
      const r = await importer.parseSource({ filePath: sampleImg, useAi: false });
      assert.ok(/access|obstacle|记得|四级/i.test(r.rawText), `OCR 应识别出卡片内容，实际：${r.rawText}`);
      assert.ok(r.cards.length >= 1);
    }
  }
});

test('GapWatcher 休眠/睡眠时暂停全部后台计时，唤醒后重置专注与发呆计时', () => {
  const { EventEmitter } = require('events');
  const { GapWatcher } = require('../src/watcher');
  const pm = new EventEmitter();
  pm.getSystemIdleTime = () => 60;
  const w = new GapWatcher({
    powerMonitor: pm,
    getSettings: () => ({ idleSeconds: 45, awaySeconds: 300, switchFocusMinutes: 8, triggers: { idle: true, back: true, switch: true } }),
  });
  // 测试环境下屏蔽真正拉起 powershell 子进程
  w.startMonitor = () => {};
  w.start();

  const gaps = [];
  let suspendedEvt = false;
  let resumedEvt = null;
  w.on('gap', (g) => gaps.push(g));
  w.on('suspend', () => { suspendedEvt = true; });
  w.on('resume', (r) => { resumedEvt = r; });

  assert.ok(w.idleTimer !== null, '启动后应有发呆轮询计时器');
  w.session = { proc: 'code.exe', start: Date.now() - 3600000 }; // 假设休眠前专注了很久
  w.later(5000, () => gaps.push({ trigger: 'stale' }));
  assert.strictEqual(w.timers.length, 1);

  // 触发休眠
  pm.emit('suspend');
  assert.strictEqual(w.suspended, true);
  assert.strictEqual(w.idleTimer, null, '休眠后必须暂停发呆轮询计时器');
  assert.strictEqual(w.timers.length, 0, '休眠后必须清空延迟队列');
  assert.strictEqual(suspendedEvt, true);

  // 休眠期间 pollIdle / emitGap 均不得触发
  w.pollIdle();
  w.emitGap('idle');
  assert.strictEqual(gaps.length, 0, '休眠期间不应发出任何 gap 事件');

  // 模拟休眠 2 小时后唤醒
  w.suspendedAt = Date.now() - 2 * 3600 * 1000;
  pm.emit('resume');
  assert.strictEqual(w.suspended, false);
  assert.ok(w.idleTimer !== null, '唤醒后应恢复发呆轮询计时器');
  assert.ok(resumedEvt && resumedEvt.sleepMs >= 2 * 3600 * 1000 - 500, 'resume 事件应汇报准确休眠时长');
  assert.ok(Date.now() - w.session.start < 2000, '唤醒后专注时长必须重置，不能把休眠时间计入专注');

  w.stop();
});
