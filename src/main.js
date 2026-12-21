'use strict';
const {
  app, BrowserWindow, Tray, Menu, ipcMain, powerMonitor, screen, globalShortcut,
  nativeImage, clipboard, dialog, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const SCREENSHOT = process.argv.includes('--screenshot');
const AUTOSTART = process.argv.includes('--autostart');
const dataDirArg = process.argv.find((a) => a.startsWith('--data-dir='));
if (SCREENSHOT) app.setPath('userData', path.join(os.tmpdir(), 'gaplearn-shots-' + Date.now()));
else if (dataDirArg) app.setPath('userData', dataDirArg.split('=')[1]);

const { Store, dayKey } = require('./store');
const srs = require('./srs');
const rec = require('./receptivity');
const { GapWatcher } = require('./watcher');
const ai = require('./ai');
const importer = require('./importer');
const { pathToFileURL } = require('url');

const ASSETS = path.join(__dirname, '..', 'assets');
const RENDERER = path.join(__dirname, '..', 'renderer');
const TRIGGER_LABEL = {
  idle: '你停下来了一会儿', back: '欢迎回来', switch: '刚完成一段专注', boot: '新的一天开始了', manual: '随手复习', more: '再来一张',
};

let store, watcher, tray, trayTimer = null;
let mainWin = null, popupWin = null, quickWin = null;
let pendingQuickText = '';
let quitting = false;
let systemSuspended = false;
let current = null;              // 当前弹窗状态
let lastUndo = null;             // 上一次评分快照，支持撤销
let lastPopupAt = 0;
let recentCards = [];            // 最近出现过的卡片，避免短时间重复
const decisions = [];            // 最近的碎片时刻（含被跳过的），供界面展示
const runtime = { pausedUntil: 0, backoff: 1, consecutiveDismiss: 0 };

// ---------------------------------------------------------------- 日志
let logFile;
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
  if (!app.isPackaged) process.stdout.write(line);
  try {
    if (logFile) {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.old');
      fs.appendFileSync(logFile, line);
    }
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- 启动
if (!SCREENSHOT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(init);
}

function init() {
  app.setAppUserModelId('com.gaplearn.app');
  logFile = path.join(app.getPath('userData'), 'gaplearn.log');
  store = new Store(app.getPath('userData'));
  store.load();
  Object.assign(runtime, store.data.runtime || {});
  log('start', { version: app.getVersion(), cards: store.data.cards.length, autostart: AUTOSTART });

  registerIpc();
  createPopup();

  if (SCREENSHOT) { runScreenshots(); return; }

  createTray();
  applyAutoLaunch();
  registerShortcuts();

  watcher = new GapWatcher({ powerMonitor, getSettings: () => store.data.settings, log });
  watcher.on('gap', onGap);
  watcher.on('suspend', onSystemSuspend);
  watcher.on('resume', onSystemResume);
  watcher.start();
  if (AUTOSTART) setTimeout(() => { if (!systemSuspended && watcher) watcher.emitGap('boot'); }, 90 * 1000);
  else showMain();

  startTrayTimer();
}

function startTrayTimer() {
  if (trayTimer) clearInterval(trayTimer);
  trayTimer = setInterval(refreshTray, 60 * 1000);
}

function stopTrayTimer() {
  if (trayTimer) { clearInterval(trayTimer); trayTimer = null; }
}

/** 电脑进入睡眠/休眠：冻结后台计时、静默收起正在显示的弹窗 */
function onSystemSuspend() {
  systemSuspended = true;
  stopTrayTimer();
  if (current) {
    // 休眠期间不记为 dismissed/timeout，直接静默隐藏以免污染接受度模型
    clearTimeout(current.safety);
    current = null;
    if (popupWin && !popupWin.isDestroyed()) {
      popupWin.webContents.send('popup:hide');
      popupWin.hide();
    }
  }
  log('main suspended: paused timers');
}

/** 电脑从睡眠/休眠唤醒：将暂停打扰、冷却、防重窗口顺延休眠时长 */
function onSystemResume({ sleepMs = 0, suspendedAt = 0 } = {}) {
  systemSuspended = false;
  if (sleepMs > 0) {
    if (runtime.pausedUntil > 0 && (!suspendedAt || runtime.pausedUntil > suspendedAt)) {
      runtime.pausedUntil += sleepMs;
      saveRuntime();
    }
    if (lastPopupAt > 0) lastPopupAt += sleepMs;
    for (const r of recentCards) r.t += sleepMs;
  }
  startTrayTimer();
  refreshTray();
  notifyMain();
  log('main resumed', { shiftedSec: Math.round(sleepMs / 1000) });
}

app.on('window-all-closed', (e) => { /* 常驻托盘，不退出 */ });
app.on('before-quit', () => {
  quitting = true;
  stopTrayTimer();
  if (watcher) watcher.stop();
  if (store) { store.data.runtime = runtime; store.saveNow(); }
});
app.on('will-quit', () => globalShortcut.unregisterAll());

// ---------------------------------------------------------------- 窗口
function themeColors(theme) {
  return theme === 'dark'
    ? { bg: '#090c16', symbol: '#cbd5e1' }
    : { bg: '#eef1fa', symbol: '#333a54' };
}

function applyThemeToWindows() {
  const t = (store && store.data.settings.theme) || 'light';
  const tc = themeColors(t);
  if (mainWin && !mainWin.isDestroyed()) {
    try { mainWin.setTitleBarOverlay({ color: '#00000000', symbolColor: tc.symbol, height: 36 }); } catch { /* ignore */ }
    mainWin.webContents.send('theme:changed', t);
  }
  if (popupWin && !popupWin.isDestroyed()) popupWin.webContents.send('theme:changed', t);
  if (quickWin && !quickWin.isDestroyed()) {
    try { quickWin.setBackgroundColor(tc.bg); } catch { /* ignore */ }
    quickWin.webContents.send('theme:changed', t);
  }
}

function showMain() {
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show(); mainWin.focus();
    return mainWin;
  }
  const tc = themeColors((store && store.data.settings.theme) || 'light');
  mainWin = new BrowserWindow({
    width: 1120, height: 750, minWidth: 920, minHeight: 620,
    title: '缝隙学习', icon: path.join(ASSETS, 'icon.png'), show: false,
    backgroundColor: tc.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: tc.symbol, height: 36 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  mainWin.loadFile(path.join(RENDERER, 'main.html'));
  mainWin.once('ready-to-show', () => { if (!SCREENSHOT) mainWin.show(); });
  mainWin.on('close', (e) => {
    if (!quitting && !SCREENSHOT) { e.preventDefault(); mainWin.hide(); }
  });
  mainWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  return mainWin;
}

const POPUP_W = 456;
function createPopup() {
  popupWin = new BrowserWindow({
    width: POPUP_W, height: 260, show: false, frame: false, transparent: true, resizable: false,
    skipTaskbar: true, alwaysOnTop: true, minimizable: false, maximizable: false, fullscreenable: false,
    hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  popupWin.setAlwaysOnTop(true, 'screen-saver');
  popupWin.loadFile(path.join(RENDERER, 'popup.html'));
  popupWin.on('close', (e) => { if (!quitting) { e.preventDefault(); hidePopup(); } });
}

function placePopup(height) {
  const pt = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const h = Math.round(Math.min(height, wa.height - 40));
  popupWin.setBounds({ x: wa.x + wa.width - POPUP_W - 8, y: wa.y + wa.height - h - 8, width: POPUP_W, height: h });
}

async function showQuickAdd() {
  let text = '';
  try {
    const raw = await clipboard.readText();
    text = String(raw || '').trim().slice(0, 2000);
  } catch (e) {
    log('clipboard read failed', String(e));
  }
  pendingQuickText = text;
  if (quickWin && !quickWin.isDestroyed()) {
    if (quickWin.isMinimized()) quickWin.restore();
    quickWin.webContents.send('quick:text', text);
    quickWin.show();
    quickWin.focus();
    return;
  }
  const tc = themeColors((store && store.data.settings.theme) || 'light');
  quickWin = new BrowserWindow({
    width: 520, height: 430, resizable: false, minimizable: false, maximizable: false,
    title: '快速添加卡片', icon: path.join(ASSETS, 'icon.png'), alwaysOnTop: true, show: false,
    autoHideMenuBar: true, backgroundColor: tc.bg,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  quickWin.loadFile(path.join(RENDERER, 'quickadd.html'));
  quickWin.once('ready-to-show', () => { quickWin.show(); quickWin.focus(); });
  quickWin.on('closed', () => { quickWin = null; });
}

// ---------------------------------------------------------------- 托盘与快捷键
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  tray.on('click', () => showMain());
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  const sum = srs.summarize(store.activeCards());
  const paused = runtime.pausedUntil > Date.now();
  const s = store.data.settings;
  tray.setToolTip(`缝隙学习 · 待复习 ${sum.due} 张${paused ? ' · 已暂停' : ''}${s.enabled ? '' : ' · 已关闭'}`);
  const pauseFor = (min) => () => setPause(min);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `待复习 ${sum.due} 张 · 新卡 ${sum.fresh} 张`, enabled: false },
    { type: 'separator' },
    { label: '现在来一张', accelerator: 'Ctrl+Alt+L', click: () => manualPopup() },
    { label: '快速添加卡片（剪贴板）', accelerator: 'Ctrl+Alt+Q', click: () => showQuickAdd() },
    { type: 'separator' },
    paused
      ? { label: `已暂停至 ${fmtTime(runtime.pausedUntil)} · 点击恢复`, click: pauseFor(0) }
      : { label: '暂停打扰', submenu: [
        { label: '30 分钟', click: pauseFor(30) },
        { label: '1 小时', click: pauseFor(60) },
        { label: '3 小时', click: pauseFor(180) },
        { label: '直到明天', click: () => setPause(minutesUntilTomorrow()) },
      ] },
    { label: s.enabled ? '关闭自动弹出' : '开启自动弹出', click: () => { s.enabled = !s.enabled; store.save(); refreshTray(); notifyMain(); } },
    { type: 'separator' },
    { label: '打开缝隙学习', click: () => showMain() },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]));
}

function registerShortcuts() {
  try {
    globalShortcut.register('Control+Alt+L', () => manualPopup());
    globalShortcut.register('Control+Alt+Q', () => showQuickAdd());
  } catch (e) { log('shortcut failed', String(e)); }
}

function applyAutoLaunch() {
  if (!app.isPackaged) return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: !!store.data.settings.autoLaunch, path: exe, args: ['--autostart'] });
}

function setPause(min) {
  runtime.pausedUntil = min > 0 ? Date.now() + min * 60000 : 0;
  saveRuntime();
  refreshTray(); notifyMain();
}

// ---------------------------------------------------------------- 调度核心
function inQuietHours(s, now = new Date()) {
  const toMin = (str) => { const [h, m] = String(str || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const a = toMin(s.quietStart), b = toMin(s.quietEnd), x = now.getHours() * 60 + now.getMinutes();
  if (a === b) return false;
  return a < b ? x >= a && x < b : x >= a || x < b;
}

function availableCard() {
  const today = store.today();
  return srs.pickCard(store.activeCards(), {
    newLeft: store.data.settings.newPerDay - today.newLearned,
    recentIds: new Set(recentCards.filter((r) => Date.now() - r.t < 10 * 60000).map((r) => r.id)),
  });
}

function gateCheck(trigger, ctx) {
  const s = store.data.settings, now = Date.now();
  if (systemSuspended) return '系统休眠中';
  if (!s.enabled) return '自动弹出已关闭';
  if (runtime.pausedUntil > now) return '暂停中';
  if (current) return '已有卡片在显示';
  if (inQuietHours(s)) return '免打扰时段';
  if (s.skipFullscreen && ctx.fullscreen) return '全屏应用中';
  if ((s.blockedApps || []).some((b) => b && ctx.proc === b.toLowerCase().trim())) return `屏蔽应用 ${ctx.proc}`;
  const gap = s.minGapMinutes * runtime.backoff * 60000;
  if (now - lastPopupAt < gap) return `冷却中（还需 ${Math.ceil((gap - (now - lastPopupAt)) / 60000)} 分钟）`;
  if (store.today().popups >= s.dailyCap) return '已达今日上限';
  return null;
}

function pushDecision(d) {
  decisions.unshift({ t: Date.now(), ...d });
  if (decisions.length > 60) decisions.pop();
  notifyMain();
}

function onGap({ trigger, detail, ctx }) {
  const reason = gateCheck(trigger, ctx);
  if (reason) { pushDecision({ trigger, proc: ctx.proc, result: 'skip', reason }); log('gap skip', trigger, reason); return; }
  const pick = availableCard();
  if (!pick) { pushDecision({ trigger, proc: ctx.proc, result: 'skip', reason: '没有到期的卡片' }); return; }
  const rctx = rec.contextOf({ trigger, proc: ctx.proc });
  const d = rec.decide(store.data.events, rctx, store.data.settings.sensitivity);
  if (!d.show) {
    pushDecision({ trigger, proc: ctx.proc, result: 'skip', reason: `此情境接受度低（${Math.round(d.p * 100)}%）`, p: d.p });
    log('gap model-skip', trigger, ctx.proc, d.p.toFixed(2), d.sampledP.toFixed(2));
    return;
  }
  showCard(pick, { trigger, detail, ctx, rctx, p: d.p });
}

function manualPopup() {
  if (current && !current.empty) { popupWin.showInactive(); return; }
  const pick = availableCard();
  const ctx = watcher ? watcher.context() : { proc: 'unknown' };
  const s = store.data.settings;
  if (!pick) {
    current = null;
    placePopup(150);
    popupWin.showInactive();
    popupWin.webContents.send('popup:empty', { next: nextDueText(), theme: s.theme || 'light', glassFx: s.glassFx !== false });
    current = { empty: true };
    return;
  }
  showCard(pick, { trigger: 'manual', detail: {}, ctx, rctx: rec.contextOf({ trigger: 'manual', proc: ctx.proc }), p: null });
}

function nextDueText() {
  const cards = store.activeCards().filter((c) => c.srs.state !== 'new');
  if (!cards.length) return '';
  const next = Math.min(...cards.map((c) => c.srs.due));
  return next > Date.now() ? `下一张将在 ${srs.formatInterval(next - Date.now())}后到期` : '';
}

function showCard(pick, info) {
  const { card, kind, R } = pick;
  const deck = store.data.decks.find((d) => d.id === card.deckId) || {};
  const parentDeck = deck.parentId ? store.data.decks.find((d) => d.id === deck.parentId) : null;
  const deckLabel = parentDeck ? `${parentDeck.name} · ${deck.name}` : (deck.name || '');
  const s = store.data.settings;
  current = {
    cardId: card.id, kind, trigger: info.trigger, rctx: info.rctx, proc: info.ctx.proc, p: info.p,
    shownAt: Date.now(), idleAtShow: powerMonitor.getSystemIdleTime(), answered: false,
  };
  lastPopupAt = Date.now();
  recentCards.push({ id: card.id, t: Date.now() });
  recentCards = recentCards.slice(-30);
  if (info.trigger !== 'manual' && info.trigger !== 'more') store.today().popups++;
  store.save();

  const previews = srs.previewIntervals(card.srs, Date.now(), s.retention);
  const imgPath = store.imageFilePath(card.image);
  const payload = {
    card: { id: card.id, front: card.front, back: card.back, imageUrl: imgPath ? pathToFileURL(imgPath).href : '' },
    deck: { name: deckLabel, color: deck.color || '#6366f1' },
    kind, R,
    trigger: info.trigger,
    reason: reasonText(info),
    previews: Object.fromEntries(Object.entries(previews).map(([k, v]) => [k, srs.formatInterval(v)])),
    seconds: s.popupSeconds,
    left: srs.summarize(store.activeCards()).due,
    theme: s.theme || 'light',
    autoSpeak: !!s.autoSpeak,
    glassFx: s.glassFx !== false,
  };
  placePopup(260);
  popupWin.webContents.send('popup:show', payload);
  popupWin.showInactive();
  popupWin.setAlwaysOnTop(true, 'screen-saver');
  clearTimeout(current.safety);
  current.safety = setTimeout(() => { if (current && current.cardId === card.id && !current.engaged) endPopup('timeout'); }, (s.popupSeconds + 90) * 1000);
  pushDecision({ trigger: info.trigger, proc: info.ctx.proc, result: 'show', p: info.p, card: card.front.slice(0, 30) });
  log('popup', info.trigger, info.ctx.proc, card.id, kind);
}

function reasonText(info) {
  const d = info.detail || {};
  if (info.trigger === 'back' && d.awayMin) return `离开了 ${d.awayMin} 分钟，欢迎回来`;
  if (info.trigger === 'switch' && d.focusedMin) return `刚专注了 ${d.focusedMin} 分钟，喘口气`;
  return TRIGGER_LABEL[info.trigger] || '';
}

/** 记录一次弹窗的结果并收起（rating 时不在这里收起，由渲染端在“再来一张”提示后收起） */
function recordOutcome(outcome) {
  if (!current || current.empty || current.recorded) return;
  current.recorded = true;
  const learnable = current.trigger !== 'manual' && current.trigger !== 'more';
  const ev = {
    t: Date.now(), trigger: current.trigger, outcome: learnable ? outcome : 'manual',
    ctx: current.rctx, cardId: current.cardId, p: current.p, latencyMs: Date.now() - current.shownAt,
  };
  store.data.events.push(ev);
  if (learnable) {
    if (outcome === 'answered') {
      runtime.backoff = Math.max(1, runtime.backoff * 0.8);
      runtime.consecutiveDismiss = 0;
    } else if (outcome === 'dismissed') {
      runtime.backoff = Math.min(5, runtime.backoff * 1.6);
      runtime.consecutiveDismiss++;
      if (runtime.consecutiveDismiss >= 2) { runtime.pausedUntil = Date.now() + 30 * 60000; runtime.consecutiveDismiss = 0; }
    } else if (outcome === 'snoozed') {
      runtime.backoff = Math.min(5, runtime.backoff * 1.2);
      runtime.pausedUntil = Date.now() + 20 * 60000;
    } else if (outcome === 'timeout') {
      runtime.backoff = Math.min(5, runtime.backoff * 1.15);
    }
  }
  saveRuntime();
  log('outcome', current.trigger, outcome);
}

function endPopup(outcome) {
  if (!current) return hidePopup();
  if (outcome === 'timeout' && !current.empty) {
    // 弹窗期间键鼠完全没动过 → 用户可能根本没看见
    const sinceShow = (Date.now() - current.shownAt) / 1000;
    if (powerMonitor.getSystemIdleTime() >= sinceShow - 1) outcome = 'unseen';
  }
  recordOutcome(outcome);
  hidePopup();
}

function hidePopup() {
  if (current) clearTimeout(current.safety);
  current = null;
  if (!popupWin || popupWin.isDestroyed()) return;
  popupWin.webContents.send('popup:hide');
  setTimeout(() => { if (!current && popupWin && !popupWin.isDestroyed()) popupWin.hide(); }, 260);
  refreshTray();
  notifyMain();
}

function rateCurrent(rating) {
  if (!current || current.empty || current.answered) return null;
  const card = store.data.cards.find((c) => c.id === current.cardId);
  if (!card) return null;
  current.answered = true;
  const wasNew = card.srs.state === 'new';
  const prevSrs = structuredClone(card.srs);
  const before = srs.retrievability(card.srs);
  card.srs = srs.review(card.srs, rating, Date.now(), store.data.settings.retention);
  store.data.reviews.push({ t: Date.now(), cardId: card.id, rating, R: Math.round(before * 100) / 100, trigger: current.trigger });
  const today = store.today();
  today.answered++;
  if (wasNew) today.newLearned++;
  const eventsLenBefore = store.data.events.length;
  recordOutcome('answered');
  lastUndo = {
    cardId: card.id, prevSrs, wasNew, trigger: current.trigger,
    rctx: current.rctx, proc: current.proc, p: current.p,
    eventAdded: store.data.events.length > eventsLenBefore,
  };
  store.save();
  return { next: srs.formatInterval(card.srs.due - Date.now()), hasMore: !!availableCard() };
}

function undoLastRating() {
  if (!lastUndo) return false;
  const u = lastUndo;
  lastUndo = null;
  const card = store.data.cards.find((c) => c.id === u.cardId);
  if (!card) return false;
  card.srs = u.prevSrs;
  if (store.data.reviews.length && store.data.reviews[store.data.reviews.length - 1].cardId === card.id) {
    store.data.reviews.pop();
  }
  if (u.eventAdded && store.data.events.length && store.data.events[store.data.events.length - 1].cardId === card.id) {
    store.data.events.pop();
  }
  const today = store.today();
  if (today.answered > 0) today.answered--;
  if (u.wasNew && today.newLearned > 0) today.newLearned--;
  store.save();
  if (current) clearTimeout(current.safety);
  current = null;
  const R = srs.retrievability(card.srs);
  showCard({ card, kind: card.srs.state === 'new' ? 'new' : 'review', R }, {
    trigger: 'manual', detail: {}, ctx: { proc: u.proc || 'unknown' }, rctx: u.rctx, p: u.p,
  });
  refreshTray();
  notifyMain();
  return true;
}

function popupSpecificCard(cardId) {
  const card = store.data.cards.find((c) => c.id === cardId);
  if (!card) return false;
  if (current) clearTimeout(current.safety);
  current = null;
  const ctx = watcher ? watcher.context() : { proc: 'unknown' };
  const R = srs.retrievability(card.srs);
  showCard({ card, kind: card.srs.state === 'new' ? 'new' : 'review', R }, {
    trigger: 'manual', detail: {}, ctx, rctx: rec.contextOf({ trigger: 'manual', proc: ctx.proc }), p: null,
  });
  return true;
}

function saveRuntime() {
  store.data.runtime = { pausedUntil: runtime.pausedUntil, backoff: runtime.backoff, consecutiveDismiss: runtime.consecutiveDismiss };
  store.save();
}

// ---------------------------------------------------------------- IPC
function notifyMain() {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('state:changed');
}

function fullState() {
  const now = Date.now();
  const d = store.data;
  const active = new Set(store.activeCards().map((c) => c.id));
  const cards = d.cards.map((c) => {
    const imgPath = store.imageFilePath(c.image);
    return {
      ...c, R: srs.retrievability(c.srs, now), active: active.has(c.id),
      imageUrl: imgPath ? pathToFileURL(imgPath).href : '',
      dueText: c.srs.state === 'new' ? '新卡' : c.srs.due <= now ? '已到期' : srs.formatInterval(c.srs.due - now) + '后',
    };
  });
  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const k = dayKey(now - i * 86400000);
    last14.push({ day: k, ...(d.daily[k] || { popups: 0, answered: 0, newLearned: 0 }) });
  }
  const last112 = [];
  for (let i = 111; i >= 0; i--) {
    const k = dayKey(now - i * 86400000);
    const dd = d.daily[k];
    last112.push({ day: k, answered: dd ? dd.answered : 0 });
  }
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const k = dayKey(now - i * 86400000);
    if (d.daily[k] && d.daily[k].answered > 0) streak++;
    else if (i > 0) break;
  }
  const ctxNow = watcher ? watcher.context() : { proc: 'unknown' };
  const pNow = rec.predict(rec.build(d.events), rec.contextOf({ trigger: 'idle', proc: ctxNow.proc }), false).p;
  return {
    version: app.getVersion(),
    decks: d.decks, cards, settings: d.settings, today: store.today(), last14, last112, streak,
    summary: srs.summarize(store.activeCards(), now), insights: rec.insights(d.events), decisions,
    runtime: { ...runtime, now, lastPopupAt, current: !!current }, nowProc: ctxNow.proc, pNow,
    reviewsTotal: d.reviews.length, dataDir: app.getPath('userData'),
  };
}

function registerIpc() {
  ipcMain.handle('state:get', () => fullState());
  ipcMain.handle('deck:add', (_e, name, color, parentId, isFolder) => { const r = store.addDeck(name, color, parentId, isFolder); notifyMain(); refreshTray(); return r; });
  ipcMain.handle('deck:update', (_e, id, patch) => { const r = store.updateDeck(id, patch); notifyMain(); refreshTray(); return r; });
  ipcMain.handle('deck:delete', (_e, id) => { store.deleteDeck(id); notifyMain(); refreshTray(); });
  ipcMain.handle('card:add', (_e, deckId, pairs) => { const r = store.addCards(deckId, pairs); notifyMain(); refreshTray(); return r.length; });
  ipcMain.handle('card:update', (_e, id, patch) => { const r = store.updateCard(id, patch); notifyMain(); return !!r; });
  ipcMain.handle('card:delete', (_e, id) => { store.deleteCard(id); notifyMain(); refreshTray(); });
  ipcMain.handle('settings:update', (_e, patch) => {
    const s = store.data.settings;
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'triggers') Object.assign(s.triggers, v);
      else if (k === 'ai') Object.assign(s.ai, v);
      else s[k] = v;
    }
    store.save();
    if ('autoLaunch' in patch) applyAutoLaunch();
    if ('theme' in patch) applyThemeToWindows();
    refreshTray(); notifyMain();
    return s;
  });
  ipcMain.handle('popup:now', () => manualPopup());
  ipcMain.handle('popup:card', (_e, id) => popupSpecificCard(id));
  ipcMain.handle('popup:undo', () => undoLastRating());
  ipcMain.handle('quick:open', () => showQuickAdd());
  ipcMain.handle('pause:set', (_e, min) => setPause(min));
  ipcMain.handle('model:reset', () => { store.data.events = []; runtime.backoff = 1; saveRuntime(); notifyMain(); });
  ipcMain.handle('file:open', async () => {
    const r = await dialog.showOpenDialog(mainWin, { filters: [{ name: '文本 / CSV', extensions: ['txt', 'csv', 'tsv', 'md'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return fs.readFileSync(r.filePaths[0], 'utf8');
  });

  // AI 与智能导入（图片 / PDF / Word / 文本）
  ipcMain.handle('ai:presets', () => ai.AI_PRESETS);
  ipcMain.handle('ai:detectOllama', (_e, baseUrl) => ai.detectOllama(baseUrl));
  ipcMain.handle('ai:test', (_e, cfg) => ai.testConnection(cfg || store.data.settings.ai));

  ipcMain.handle('import:pickFiles', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择要制作卡片的文件或图片',
      filters: [
        { name: '全部支持格式（图片 / PDF / Word / 文本）', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'pdf', 'docx', 'txt', 'md', 'csv', 'tsv'] },
        { name: '图片（截图 / 拍照 / PPT）', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] },
        { name: '文档（PDF / Word）', extensions: ['pdf', 'docx'] },
        { name: '文本 / 表格', extensions: ['txt', 'md', 'csv', 'tsv'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    return r.canceled ? [] : r.filePaths;
  });

  const resizeImageForAi = (buf, mime) => {
    try {
      let img = nativeImage.createFromBuffer(buf);
      if (!img.isEmpty()) {
        const sz = img.getSize();
        const maxSide = 1600;
        if (sz.width > maxSide || sz.height > maxSide) {
          img = sz.width >= sz.height ? img.resize({ width: maxSide }) : img.resize({ height: maxSide });
        }
        return 'data:image/jpeg;base64,' + img.toJPEG(88).toString('base64');
      }
    } catch { /* fallback raw */ }
    return `data:${mime || 'image/png'};base64,${buf.toString('base64')}`;
  };

  ipcMain.handle('import:parse', async (_e, req) => {
    const onProgress = (info) => {
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('import:progress', info);
    };
    const cfg = req.aiConfig || store.data.settings.ai;
    const files = Array.isArray(req.filePaths) ? req.filePaths : [];
    const pastedImages = Array.isArray(req.pastedImages) ? req.pastedImages : [];

    // 批量文件或图片
    if (files.length || pastedImages.length) {
      const results = [];
      const notices = [];
      let allRaw = [];
      const totalItems = files.length + pastedImages.length;
      let idx = 0;

      for (const fp of files) {
        idx++;
        const name = path.basename(fp);
        onProgress({ stage: 'file', current: idx, total: totalItems, msg: `正在处理 (${idx}/${totalItems})：${name}` });
        const r = await importer.parseSource({
          filePath: fp, useAi: !!req.useAi, aiConfig: cfg, splitMode: req.splitMode || 'auto',
          resizeImageFn: resizeImageForAi,
          onProgress: (p) => onProgress({ ...p, msg: totalItems > 1 ? `[${idx}/${totalItems} ${name}] ${p.msg}` : p.msg }),
        });
        if (r.notice) notices.push(totalItems > 1 ? `${name}：${r.notice}` : r.notice);
        if (r.rawText) allRaw.push(r.rawText);
        results.push(...r.cards.map((c) => ({ ...c, imageDataUrl: r.imageDataUrl || null })));
      }

      for (const pi of pastedImages) {
        idx++;
        const name = pi.name || `粘贴图片-${idx}.png`;
        onProgress({ stage: 'file', current: idx, total: totalItems, msg: `正在处理 (${idx}/${totalItems})：${name}` });
        const m = String(pi.dataUrl || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
        if (!m) continue;
        const buf = Buffer.from(m[2], 'base64');
        const r = await importer.parseSource({
          buffer: buf, fileName: name, mimeType: m[1],
          useAi: !!req.useAi, aiConfig: cfg, splitMode: req.splitMode || 'auto',
          resizeImageFn: resizeImageForAi,
          onProgress: (p) => onProgress({ ...p, msg: totalItems > 1 ? `[${idx}/${totalItems} ${name}] ${p.msg}` : p.msg }),
        });
        if (r.notice) notices.push(totalItems > 1 ? `${name}：${r.notice}` : r.notice);
        if (r.rawText) allRaw.push(r.rawText);
        results.push(...r.cards.map((c) => ({ ...c, imageDataUrl: r.imageDataUrl || null })));
      }
      return { cards: results, rawText: allRaw.join('\n\n'), notices };
    }

    // 纯文本直接切卡 / AI 提炼
    const r = await importer.parseSource({
      rawText: req.rawText || '', useAi: !!req.useAi, aiConfig: cfg,
      splitMode: req.splitMode || 'auto', onProgress,
    });
    return { cards: r.cards, rawText: r.rawText, notices: r.notice ? [r.notice] : [] };
  });

  ipcMain.handle('import:commit', (_e, { deckId, newDeckName, cards, attachImages }) => {
    let targetDeckId = deckId;
    if (newDeckName && newDeckName.trim()) {
      const d = store.addDeck(newDeckName.trim());
      targetDeckId = d.id;
    }
    const imgCache = new Map();
    const toAdd = (cards || []).map((c) => {
      let imgName = null;
      if (attachImages && c.imageDataUrl) {
        if (!imgCache.has(c.imageDataUrl)) imgCache.set(c.imageDataUrl, store.saveImageDataUrl(c.imageDataUrl));
        imgName = imgCache.get(c.imageDataUrl);
      }
      return { front: c.front, back: c.back, image: imgName };
    });
    const added = store.addCards(targetDeckId, toAdd);
    notifyMain(); refreshTray();
    return { count: added.length, deckId: targetDeckId };
  });
  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(mainWin, { defaultPath: `缝隙学习备份-${dayKey()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, JSON.stringify(store.data, null, 1));
    return r.filePath;
  });
  ipcMain.handle('data:openDir', () => shell.openPath(app.getPath('userData')));

  // 弹窗
  ipcMain.on('popup:engage', () => { if (current) current.engaged = true; });
  ipcMain.on('popup:resize', (_e, h) => { if (popupWin && popupWin.isVisible()) placePopup(h); });
  ipcMain.handle('popup:rate', (_e, rating) => { const r = rateCurrent(rating); refreshTray(); notifyMain(); return r; });
  ipcMain.on('popup:close', (_e, outcome) => {
    // outcome: dismissed / snoozed / timeout / done（答完后收起）
    if (outcome === 'done') { if (current) current.recorded = true; hidePopup(); return; }
    endPopup(outcome);
  });
  ipcMain.on('popup:more', () => {
    if (!current) return;
    store.data.events.push({ t: Date.now(), trigger: current.trigger, outcome: current.trigger === 'manual' ? 'manual' : 'more', ctx: current.rctx });
    const ctx = { proc: current.proc };
    const rctx = current.rctx;
    clearTimeout(current.safety);
    current = null;
    const pick = availableCard();
    if (!pick) { hidePopup(); return; }
    showCard(pick, { trigger: 'more', detail: {}, ctx, rctx, p: null });
  });

  // 快速添加
  const flatDecks = () => {
    const byId = new Map(store.data.decks.map((d) => [d.id, d]));
    const hasKids = new Set(store.data.decks.filter((d) => d.parentId).map((d) => d.parentId));
    return store.data.decks
      .filter((d) => !(d.isFolder && hasKids.has(d.id)))
      .map((d) => ({
        id: d.id,
        name: d.parentId && byId.has(d.parentId) ? `${byId.get(d.parentId).name} / ${d.name}` : d.name,
        color: d.color,
      }));
  };
  ipcMain.handle('quick:init', () => ({
    text: pendingQuickText,
    decks: flatDecks(),
    lastDeck: store.data.lastQuickDeck || null,
    theme: store.data.settings.theme || 'light',
  }));
  ipcMain.handle('quick:decks', () => flatDecks());
  ipcMain.handle('quick:add', (_e, deckId, front, back) => {
    const added = store.addCards(deckId, [[front, back]]);
    store.data.lastQuickDeck = deckId;
    store.save(); notifyMain(); refreshTray();
    return added.length > 0;
  });
  ipcMain.handle('quick:lastDeck', () => store.data.lastQuickDeck || null);
  ipcMain.on('quick:close', () => { if (quickWin) quickWin.close(); });
}

// ---------------------------------------------------------------- 工具
function fmtTime(t) {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function minutesUntilTomorrow() {
  const d = new Date(); const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 7, 0);
  return Math.ceil((t - d) / 60000);
}

// ---------------------------------------------------------------- 截图自检模式（开发用）
async function runScreenshots() {
  const outDir = path.join(__dirname, '..', 'docs', 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  // 伪造三周的使用记录，让各页面有数据可看
  const now = Date.now();
  const procs = ['code.exe', 'chrome.exe', 'wechat.exe', 'explorer.exe', 'excel.exe'];
  for (let i = 0; i < 260; i++) {
    const t = now - Math.random() * 21 * 86400000;
    const h = new Date(t).getHours();
    if (h < 8 || h > 23) continue;
    const trigger = ['idle', 'back', 'switch'][Math.floor(Math.random() * 3)];
    const proc = procs[Math.floor(Math.random() * procs.length)];
    let pAcc = 0.55 + (h >= 12 && h <= 13 ? 0.3 : 0) + (h >= 20 ? 0.2 : 0) - (h >= 9 && h <= 11 ? 0.35 : 0)
      + (trigger === 'back' ? 0.15 : 0) + (proc === 'code.exe' ? -0.3 : 0) + (proc === 'wechat.exe' ? 0.15 : 0);
    const r = Math.random();
    const outcome = r < pAcc ? 'answered' : r < pAcc + 0.15 ? 'timeout' : r < pAcc + 0.25 ? 'snoozed' : 'dismissed';
    store.data.events.push({ t, trigger, outcome, ctx: rec.contextOf({ trigger, proc, now: t }) });
  }
  store.data.events.sort((a, b) => a.t - b.t);
  const cards = store.data.cards;
  cards.slice(0, 16).forEach((c, i) => {
    const t0 = now - (10 - (i % 10)) * 86400000;
    c.srs = srs.review(c.srs, 3, t0);
    c.srs = srs.review(c.srs, (i % 4) + 1, t0 + 2 * 86400000);
  });
  for (let i = 0; i < 112; i++) {
    if (i >= 14 && (i * 17 + 5) % 9 === 0) continue; // 自然散布空档，保留近 14 天连续打卡
    const k = dayKey(now - i * 86400000);
    const ans = i < 14 ? (5 + (i * 5) % 12) : (1 + (i * 7 + 3) % 16);
    store.data.daily[k] = { popups: ans + 3, answered: ans, newLearned: Math.min(4, Math.floor(ans / 3)) };
  }
  ['idle', 'switch', 'back', 'idle'].forEach((tg, i) => decisions.push({ t: now - i * 1500000, trigger: tg, proc: procs[i], result: i % 2 ? 'skip' : 'show', reason: i % 2 ? '冷却中（还需 6 分钟）' : '', card: 'ubiquitous' }));
  store.saveNow();

  const win = showMain();
  win.webContents.on('console-message', (e) => log('MAIN_CONSOLE', e.level, e.message, `${e.sourceId}:${e.lineNumber}`));
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  await win.webContents.insertCSS('*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; }');
  win.showInactive();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(600);
  for (const tab of ['today', 'cards', 'insights', 'settings']) {
    await win.webContents.executeJavaScript(`window.__showTab && window.__showTab('${tab}')`);
    await wait(950);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `main-${tab}.png`), img.toPNG());
  }
  // 测试添加卡片交互（验证后恢复干净列表）
  await win.webContents.executeJavaScript(`window.__showTab('cards')`);
  await wait(300);
  const beforeInline = store.data.cards.length;
  const resAdd = await win.webContents.executeJavaScript(`(async () => {
    const btn = document.getElementById('toggleAdd');
    btn.click();
    await new Promise(r => setTimeout(r, 150));
    const front = document.getElementById('addFront');
    const back = document.getElementById('addBack');
    const saveBtn = document.getElementById('addSave');
    if (!front || !saveBtn) return { ok: false, reason: 'addbox not rendered' };
    front.value = '自测问题';
    back.value = '自测答案';
    saveBtn.click();
    await new Promise(r => setTimeout(r, 400));
    return { frontValAfter: document.getElementById('addFront')?.value };
  })()`);
  const afterInline = store.data.cards.length;
  log('TEST_INLINE_ADD', { ok: afterInline === beforeInline + 1, before: beforeInline, after: afterInline, ...resAdd });
  // 清理测试卡片，保持展示截图干净
  const testCard = store.data.cards.find((c) => c.front === '自测问题');
  if (testCard) store.deleteCard(testCard.id);
  notifyMain();
  await wait(300);

  // 截取「✦ 智能导入」弹窗（含展开 AI 配置）
  await win.webContents.executeJavaScript(`(() => { document.getElementById('import').click(); setTimeout(() => { const b = document.getElementById('toggleAiCfg'); if (b) b.click(); }, 100); })()`);
  await wait(450);
  fs.writeFileSync(path.join(outDir, 'main-import.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`{ const c = document.getElementById('iCancel'); if (c) c.click(); }`);
  await wait(200);

  // 截取深色模式卡片库与今日页
  await win.webContents.executeJavaScript(`(() => { const f = document.querySelector('.deck-item.folder'); if (f) f.click(); const t = document.getElementById('toggleAdd'); if (t && t.textContent.trim() === '收起') t.click(); })()`);
  await wait(350);
  await win.webContents.executeJavaScript(`window.__setTheme && window.__setTheme('dark');`);
  await wait(650);
  fs.writeFileSync(path.join(outDir, 'main-cards-dark.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`window.__showTab && window.__showTab('today');`);
  await wait(550);
  fs.writeFileSync(path.join(outDir, 'main-today-dark.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`window.__setTheme && window.__setTheme('light');`);
  await wait(200);

  // 测试快速添加窗口
  await clipboard.writeText('剪贴板问题 | 剪贴板答案');
  await showQuickAdd();
  if (quickWin.webContents.isLoading()) {
    await new Promise((r) => quickWin.webContents.once('did-finish-load', r));
  }
  quickWin.webContents.on('console-message', (e) => log('QUICK_CONSOLE', e.level, e.message, `${e.sourceId}:${e.lineNumber}`));
  await wait(500);
  const quickInfo = await quickWin.webContents.executeJavaScript(`(() => {
    const ok = document.getElementById('ok').getBoundingClientRect();
    const body = document.body.getBoundingClientRect();
    return { bodyW: body.width, bodyH: body.height, winW: window.innerWidth, winH: window.innerHeight, okRect: { x: Math.round(ok.x), y: Math.round(ok.y), r: Math.round(ok.right), b: Math.round(ok.bottom) }, decks: document.getElementById('deck').options.length, front: document.getElementById('front').value, back: document.getElementById('back').value };
  })()`);
  log('TEST_QUICK_INFO', quickInfo);
  fs.writeFileSync(path.join(outDir, 'quickadd.png'), (await quickWin.webContents.capturePage()).toPNG());
  // 点击保存并验证卡片数 +1
  const beforeQ = store.data.cards.length;
  await quickWin.webContents.executeJavaScript(`document.getElementById('ok').click()`);
  await wait(400);
  log('TEST_QUICK_SAVE', { ok: store.data.cards.length === beforeQ + 1, beforeQ, afterQ: store.data.cards.length });
  if (quickWin && !quickWin.isDestroyed()) quickWin.close();
  win.hide();
  // 弹窗：正面、翻面、完成
  await wait(300);
  const pick = availableCard();
  showCard(pick, { trigger: 'back', detail: { awayMin: 14 }, ctx: { proc: 'chrome.exe' }, rctx: rec.contextOf({ trigger: 'back', proc: 'chrome.exe' }), p: 0.7 });
  await wait(900);
  fs.writeFileSync(path.join(outDir, 'popup-front.png'), (await popupWin.webContents.capturePage()).toPNG());
  await popupWin.webContents.executeJavaScript('window.__reveal && window.__reveal()');
  await wait(700);
  fs.writeFileSync(path.join(outDir, 'popup-back.png'), (await popupWin.webContents.capturePage()).toPNG());
  await popupWin.webContents.executeJavaScript('window.__rate && window.__rate(3)');
  await wait(700);
  fs.writeFileSync(path.join(outDir, 'popup-done.png'), (await popupWin.webContents.capturePage()).toPNG());
  log('screenshots saved to', outDir);
  quitting = true;
  app.exit(0);
}
