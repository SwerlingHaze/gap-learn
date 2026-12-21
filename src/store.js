'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { newSrs } = require('./srs');
const { BUPT_DECKS, BUPT_EXPANSIONS } = require('./decks-bupt');
const { DEFAULT_AI } = require('./ai');

const MAX_EVENTS = 4000;
const MAX_REVIEWS = 20000;

const DEFAULT_SETTINGS = {
  enabled: true,
  triggers: { idle: true, back: true, switch: true, boot: true },
  idleSeconds: 45,          // 静止多少秒算“发呆”
  awaySeconds: 300,         // 静止多少秒算“离开”
  switchFocusMinutes: 8,    // 在上一个应用里连续专注多久后切换，才算“任务间隙”
  minGapMinutes: 12,        // 两次弹出之间最短间隔
  dailyCap: 30,             // 每天最多弹出次数
  newPerDay: 15,            // 每天最多学习的新卡数
  sensitivity: 0.45,        // 打扰敏感度 0~1
  popupSeconds: 25,         // 弹窗无操作自动收起的秒数
  retention: 0.9,           // 目标记忆保持率
  quietStart: '23:00',
  quietEnd: '07:30',
  skipFullscreen: true,
  blockedApps: [
    'zoom.exe', 'teams.exe', 'ms-teams.exe', 'wemeetapp.exe', 'tencentmeeting.exe',
    'feishumeeting.exe', 'obs64.exe', 'potplayermini64.exe', 'vlc.exe', 'mpc-hc64.exe',
  ],
  autoLaunch: true,
  theme: 'light',
  glassFx: true,
  autoSpeak: false,
  ai: structuredClone(DEFAULT_AI),
};

function uid() {
  return crypto.randomBytes(6).toString('hex');
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'gaplearn-data.json');
    this.saveTimer = null;
    this.data = null;
  }

  load() {
    fs.mkdirSync(this.dir, { recursive: true });
    let data = null;
    for (const f of [this.file, this.file + '.bak']) {
      try {
        data = JSON.parse(fs.readFileSync(f, 'utf8'));
        break;
      } catch { /* 尝试备份 */ }
    }
    if (!data) data = this.fresh();
    data.settings = deepMerge(structuredClone(DEFAULT_SETTINGS), data.settings || {});
    data.decks ||= []; data.cards ||= []; data.events ||= []; data.reviews ||= [];
    data.daily ||= {}; data.installedBuiltins ||= [];
    this.installBuiltins(data);
    this.data = data;
    this.saveNow();
    return data;
  }

  fresh() {
    const now = Date.now();
    return {
      version: 2, createdAt: now, settings: structuredClone(DEFAULT_SETTINGS),
      decks: [], cards: [], events: [], reviews: [], daily: {}, installedBuiltins: [],
    };
  }

  /** 将尚未安装过的内置牌组与扩充包（如北邮课程卡片）一次性合入，不覆盖用户自建卡片与进度 */
  installBuiltins(data) {
    const installed = new Set(data.installedBuiltins || []);
    if (data.decks.some((d) => d.name === '示例 · 生活常识')) installed.add('life-tips-v1');
    const now = Date.now();
    let order = data.cards.length;

    for (const d of BUPT_DECKS) {
      if (installed.has(d.builtinKey)) continue;
      // 若本次是替代旧内置版本（例如橙书 Linear Algebra 替代旧版线代与几何、完整四级替代旧 100 词）
      const replaces = d.replaces || [];
      let deck = replaces.length ? data.decks.find((x) => replaces.includes(x.builtinKey)) : null;
      if (deck) {
        const oldCreatedAt = deck.createdAt;
        deck.name = d.name;
        deck.color = d.color;
        deck.builtinKey = d.builtinKey;
        if (d.children) deck.isFolder = true;
        // 仅清理旧内置自动生成的卡片，保留用户自己手动往该牌组里添加的卡片
        data.cards = data.cards.filter((c) => !(c.deckId === deck.id && (c.builtin || c.createdAt === oldCreatedAt)));
      } else {
        deck = {
          id: uid(), name: d.name, color: d.color, paused: !!d.paused,
          parentId: null, isFolder: !!(d.children && d.children.length),
          createdAt: now, builtinKey: d.builtinKey,
        };
        data.decks.push(deck);
      }

      if (d.children && d.children.length) {
        for (const ch of d.children) {
          if (installed.has(ch.builtinKey)) continue;
          const childDeck = {
            id: uid(), name: ch.name, color: ch.color || d.color, paused: !!ch.paused,
            parentId: deck.id, isFolder: false, createdAt: now, builtinKey: ch.builtinKey,
          };
          data.decks.push(childDeck);
          for (const [front, back] of (ch.cards || [])) {
            data.cards.push({ id: uid(), deckId: childDeck.id, front, back, builtin: true, createdAt: now, order: order++, suspended: false, srs: newSrs() });
          }
          installed.add(ch.builtinKey);
        }
      } else {
        for (const [front, back] of (d.cards || [])) {
          data.cards.push({ id: uid(), deckId: deck.id, front, back, builtin: true, createdAt: now, order: order++, suspended: false, srs: newSrs() });
        }
      }
      installed.add(d.builtinKey);
      for (const r of replaces) installed.add(r);
    }

    // 扩充包：向已有对应牌组追加习题/模型卡片（如高数A上/下习题模型）
    for (const exp of (BUPT_EXPANSIONS || [])) {
      if (installed.has(exp.builtinKey)) continue;
      let deck = data.decks.find((x) => x.builtinKey === exp.appendToBuiltinKey || x.name === exp.fallbackDeckName);
      if (!deck) {
        deck = { id: uid(), name: exp.fallbackDeckName, color: exp.color || '#6366f1', paused: false, createdAt: now, builtinKey: exp.appendToBuiltinKey };
        data.decks.push(deck);
      }
      for (const [front, back] of exp.cards) {
        data.cards.push({ id: uid(), deckId: deck.id, front, back, builtin: true, createdAt: now, order: order++, suspended: false, srs: newSrs() });
      }
      installed.add(exp.builtinKey);
    }

    data.installedBuiltins = [...installed];
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    const d = this.data;
    if (d.events.length > MAX_EVENTS) d.events = d.events.slice(-MAX_EVENTS);
    if (d.reviews.length > MAX_REVIEWS) d.reviews = d.reviews.slice(-MAX_REVIEWS);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(d));
    if (fs.existsSync(this.file)) {
      try { fs.copyFileSync(this.file, this.file + '.bak'); } catch { /* ignore */ }
    }
    fs.renameSync(tmp, this.file);
  }

  // ---------- 今日计数 ----------
  today() {
    const k = dayKey();
    const d = this.data.daily;
    if (!d[k]) {
      d[k] = { popups: 0, answered: 0, newLearned: 0 };
      // 只保留最近 400 天
      const keys = Object.keys(d).sort();
      while (keys.length > 400) delete d[keys.shift()];
    }
    return d[k];
  }

  // ---------- 牌组（支持母目录 / 子目录自由编辑） ----------
  addDeck(name, color, parentId = null, isFolder = false) {
    const deck = {
      id: uid(), name: name || (isFolder ? '新母目录' : '新牌组'), color: color || randomColor(),
      paused: false, parentId: parentId || null, isFolder: !!isFolder, createdAt: Date.now(),
    };
    this.data.decks.push(deck);
    this.save();
    return deck;
  }
  updateDeck(id, patch) {
    const deck = this.data.decks.find((d) => d.id === id);
    if (deck) {
      // 防止循环嵌套：不能把自己设成自己的父目录，也不能把有子目录的母目录塞进别的目录
      if ('parentId' in patch) {
        const pid = patch.parentId || null;
        const hasKids = this.data.decks.some((d) => d.parentId === id);
        if (pid === id || (pid && hasKids)) patch.parentId = null;
        else if (pid) {
          const pDeck = this.data.decks.find((d) => d.id === pid);
          if (pDeck && pDeck.parentId) patch.parentId = pDeck.parentId; // 最多两层：归入其顶层母目录
        }
      }
      Object.assign(deck, pick(patch, ['name', 'color', 'paused', 'parentId', 'isFolder']));
      // 批量设置下属子目录成员（从母目录编辑弹层保存）
      if (Array.isArray(patch.childIds)) {
        const want = new Set(patch.childIds.filter((cid) => cid !== id));
        for (const d of this.data.decks) {
          if (d.id === id) continue;
          const dHasKids = this.data.decks.some((x) => x.parentId === d.id);
          if (want.has(d.id) && !dHasKids) {
            d.parentId = id;
          } else if (d.parentId === id && !want.has(d.id)) {
            d.parentId = null;
          }
        }
        deck.isFolder = want.size > 0 || !!deck.isFolder;
      }
      // 暂停/恢复母目录时同步联动所有子目录
      if ('paused' in patch) {
        for (const ch of this.data.decks) {
          if (ch.parentId === id) ch.paused = !!patch.paused;
        }
      }
    }
    this.save();
    return deck;
  }
  deleteDeck(id) {
    const kill = new Set([id]);
    for (const d of this.data.decks) if (d.parentId === id) kill.add(d.id);
    const removedImgs = this.data.cards.filter((c) => kill.has(c.deckId) && c.image).map((c) => c.image);
    this.data.decks = this.data.decks.filter((d) => !kill.has(d.id));
    this.data.cards = this.data.cards.filter((c) => !kill.has(c.deckId));
    this.cleanupUnusedImages(removedImgs);
    this.save();
  }

  // ---------- 图片附件 ----------
  imagesDir() {
    const dir = path.join(this.dir, 'images');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  saveImageDataUrl(dataUrl) {
    const m = String(dataUrl || '').match(/^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
    if (!m) return null;
    let ext = m[1].toLowerCase().replace('jpeg', 'jpg');
    if (!['png', 'jpg', 'webp', 'bmp', 'gif'].includes(ext)) ext = 'png';
    const name = `${uid()}.${ext}`;
    fs.writeFileSync(path.join(this.imagesDir(), name), Buffer.from(m[2], 'base64'));
    return name;
  }
  imageFilePath(name) {
    if (!name) return null;
    const p = path.join(this.dir, 'images', path.basename(name));
    return fs.existsSync(p) ? p : null;
  }

  // ---------- 卡片 ----------
  addCards(deckId, items) {
    const now = Date.now();
    const base = this.data.cards.length;
    const added = items
      .map((it) => (Array.isArray(it) ? { front: it[0], back: it[1], image: it[2] || null } : it))
      .filter((it) => it && it.front && String(it.front).trim())
      .map((it, i) => ({
        id: uid(), deckId, front: String(it.front).trim(), back: String(it.back || '').trim(),
        image: it.image || null,
        createdAt: now, order: base + i, suspended: false, srs: newSrs(),
      }));
    this.data.cards.push(...added);
    this.save();
    return added;
  }
  updateCard(id, patch) {
    const c = this.data.cards.find((x) => x.id === id);
    if (!c) return null;
    Object.assign(c, pick(patch, ['front', 'back', 'deckId', 'suspended', 'image']));
    if (patch.resetProgress) c.srs = newSrs();
    this.save();
    return c;
  }
  deleteCard(id) {
    const target = this.data.cards.find((c) => c.id === id);
    this.data.cards = this.data.cards.filter((c) => c.id !== id);
    if (target && target.image) this.cleanupUnusedImages([target.image]);
    this.save();
  }
  cleanupUnusedImages(names) {
    if (!names || !names.length) return;
    const stillUsed = new Set(this.data.cards.filter((c) => c.image).map((c) => c.image));
    for (const n of new Set(names)) {
      if (stillUsed.has(n)) continue;
      const p = this.imageFilePath(n);
      if (p) try { fs.unlinkSync(p); } catch { /* ignore */ }
    }
  }
  activeCards() {
    const paused = new Set(this.data.decks.filter((d) => d.paused).map((d) => d.id));
    for (const d of this.data.decks) if (d.parentId && paused.has(d.parentId)) paused.add(d.id);
    return this.data.cards.filter((c) => !c.suspended && !paused.has(c.deckId));
  }
}

function dayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) deepMerge(a[k], v);
    else a[k] = v;
  }
  return a;
}

function pick(o, keys) {
  const r = {};
  for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k];
  return r;
}

function randomColor() {
  const palette = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6', '#ec4899', '#84cc16'];
  return palette[Math.floor(Math.random() * palette.length)];
}

module.exports = { Store, DEFAULT_SETTINGS, dayKey, deepMerge, uid };
