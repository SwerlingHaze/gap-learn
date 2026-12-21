'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => `${Math.round((x || 0) * 100)}%`;
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const TRIG = { idle: '发呆', back: '回来', switch: '任务切换', boot: '开机', manual: '手动', more: '再来一张' };
const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6', '#ec4899', '#84cc16'];

let S = null;                 // 最新状态
let AI_PRESETS = [];
let tab = 'today';
let selDeck = 'all';
let cardFilter = 'all';       // all | due | weak | new | mastered
let search = '';
let showAdd = false;
let listLimit = 200;
const collapsedDecks = new Set();
let draggingDeckId = null;

function extractSpeakWord(front) {
  const s = String(front || '').trim();
  const m = s.match(/^([A-Za-z][A-Za-z\s'-]{1,42}?)(?:\s+(?:US|UK|\[|\/)|$)/);
  if (m && /[A-Za-z]{2,}/.test(m[1])) return m[1].trim();
  return null;
}
function speakWord(word) {
  if (!word || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

function applyTheme(t) {
  const mode = t === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = mode;
  const btn = $('#btnTheme');
  if (btn) {
    btn.textContent = mode === 'dark' ? '☀' : '☾';
    btn.title = mode === 'dark' ? '切换到浅色主题' : '切换到深色护眼主题';
  }
}

// ---------------------------------------------------------------- 基础
async function refresh() {
  if (!AI_PRESETS.length && window.gl.aiPresets) {
    try { AI_PRESETS = await window.gl.aiPresets(); } catch { /* ignore */ }
  }
  S = await window.gl.getState();
  if ($('#appVer') && S.version) $('#appVer').textContent = 'v' + S.version;
  applyTheme(S.settings.theme);
  if (window.setLiquidFx) window.setLiquidFx(S.settings.glassFx !== false);
  renderStatus();
  render();
}
let refreshTimer = 0;
window.gl.onStateChanged(() => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => { if (!document.hidden) refresh(); }, 150); });
if (window.gl.onThemeChanged) window.gl.onThemeChanged((t) => applyTheme(t));
setInterval(() => { if (!document.hidden && $('#modal').hidden) refresh(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) refresh(); });

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 1800);
}

function showTab(name) {
  tab = name;
  $$('nav a').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
  $$('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + name));
  render();
}
window.__showTab = showTab;
$$('nav a').forEach((a) => { a.onclick = () => showTab(a.dataset.tab); });
$('#btnNow').onclick = () => window.gl.popupNow();
$('#btnQuick').onclick = () => window.gl.openQuickAdd();
$('#btnTheme').onclick = async () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  await window.gl.updateSettings({ theme: next });
};
window.__setTheme = applyTheme;

function render() {
  if (!S) return;
  // 重新渲染时保留滚动位置、输入框内容、焦点和光标位置，避免打字或翻看被打断
  const root = $('#tab-' + tab);
  const savedScroll = root ? root.scrollTop : 0;
  const deckEl = root ? $('.decks', root) : null;
  const savedDeckScroll = deckEl ? deckEl.scrollTop : 0;
  const saved = $$('input[id], textarea[id], select[id]', root).map((el) => ({ id: el.id, value: el.value }));
  const act = document.activeElement && root.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
  const focus = act ? { id: act.id, s: act.selectionStart, e: act.selectionEnd } : null;
  if (tab === 'today') renderToday();
  else if (tab === 'cards') renderCards();
  else if (tab === 'insights') renderInsights();
  else if (tab === 'settings') renderSettings();
  if (root) root.scrollTop = savedScroll;
  const deckElAfter = root ? $('.decks', root) : null;
  if (deckElAfter) deckElAfter.scrollTop = savedDeckScroll;
  for (const { id, value } of saved) {
    const el = document.getElementById(id);
    if (el && root.contains(el) && el.value !== value && ['addFront', 'addBack', 'addDeck'].includes(id)) el.value = value;
  }
  if (focus) {
    const el = document.getElementById(focus.id);
    if (el) { el.focus(); try { el.setSelectionRange(focus.s, focus.e); } catch { /* 非文本输入 */ } }
  }
}

function renderStatus() {
  const r = S.runtime, s = S.settings;
  let html;
  if (!s.enabled) html = `<span class="led off"></span>自动弹出已关闭 · <a data-act="enable">开启</a>`;
  else if (r.pausedUntil > r.now) html = `<span class="led pause"></span>暂停至 ${hhmm(r.pausedUntil)} · <a data-act="resume">恢复</a>`;
  else html = `<span class="led"></span>正在留意你的碎片时间<br><span class="muted">待复习 ${S.summary.due} 张 · <a data-act="pause">暂停 1 小时</a></span>`;
  $('#status').innerHTML = html;
}
$('#status').onclick = async (e) => {
  const act = e.target.dataset.act;
  if (act === 'enable') await window.gl.updateSettings({ enabled: true });
  if (act === 'resume') await window.gl.setPause(0);
  if (act === 'pause') { await window.gl.setPause(60); toast('1 小时内不会打扰你'); }
  refresh();
};

// ---------------------------------------------------------------- 今日
function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

function renderToday() {
  const t = S.today, sum = S.summary;
  const max = Math.max(4, ...S.last14.map((d) => d.answered));
  const bars = S.last14.map((d, i) => {
    const isToday = i === S.last14.length - 1;
    const day = d.day.slice(5).replace('-', '/');
    return `<div class="b ${isToday ? 'today' : ''}" title="${d.day}：答了 ${d.answered} 张，弹出 ${d.popups} 次">
      <span>${d.answered || ''}</span><i style="height:${(d.answered / max) * 100}%"></i><small>${isToday ? '今天' : day}</small></div>`;
  }).join('');
  const tl = S.decisions.length ? S.decisions.slice(0, 30).map((d) => `
    <div class="tl"><time>${hhmm(d.t)}</time>
      <span class="tag">${TRIG[d.trigger] || d.trigger}</span>
      <span class="what">${d.result === 'show'
        ? `弹出了「${esc(d.card || '')}」${d.p != null ? `<span class="muted"> · 预估接受度 ${pct(d.p)}</span>` : ''}`
        : `<span class="muted">${esc(d.reason)}</span>`}
        <span class="muted"> · ${esc(d.proc || '')}</span></span>
      <span class="tag ${d.result}">${d.result === 'show' ? '已弹出' : '跳过'}</span></div>`).join('')
    : '<div class="empty">还没有捕捉到碎片时刻。<br>停下手发会儿呆、离开电脑再回来、或者在一个任务后切到别的应用，它就会出现。</div>';

  const rheatCells = (S.last112 || []).map((d) => {
    const lv = d.answered >= 15 ? 'l4' : d.answered >= 8 ? 'l3' : d.answered >= 4 ? 'l2' : d.answered >= 1 ? 'l1' : '';
    return `<div class="cell ${lv}" title="${d.day}：复习 ${d.answered} 张"></div>`;
  }).join('');
  const activeDays112 = (S.last112 || []).filter((d) => d.answered > 0).length;

  $('#tab-today').innerHTML = `
    <div class="hero">
      <h1>${greeting()}，今天已在碎片时间里复习 ${t.answered} 张</h1>
      <p>${sum.due ? `还有 ${sum.due} 张卡片快要被遗忘，它们会在你下次停下来时悄悄出现。` : '当前没有到期的卡片，记忆状态良好。'}</p>
      <div class="probe">◎ 如果现在停下来，你愿意答一张卡片的可能性约为 <b>${pct(S.pNow)}</b></div>
    </div>
    <div class="grid g4">
      <div class="panel stat"><div class="stat-top"><span>待复习</span><span class="stat-ico" style="background:rgba(239,68,68,.12);color:var(--bad)">◷</span></div><b>${sum.due}</b></div>
      <div class="panel stat"><div class="stat-top"><span>今日已答</span><span class="stat-ico" style="background:rgba(80,70,229,.12);color:var(--acc)">✓</span></div><b>${t.answered}<em>/ ${t.popups} 次弹出</em></b></div>
      <div class="panel stat"><div class="stat-top"><span>连续学习</span><span class="stat-ico" style="background:rgba(245,158,11,.14);color:var(--warn)">★</span></div><b>${S.streak}<em>天</em></b></div>
      <div class="panel stat"><div class="stat-top"><span>平均记忆保持率</span><span class="stat-ico" style="background:rgba(16,185,129,.14);color:var(--ok)">◉</span></div><b>${sum.learned ? pct(sum.avgR) : '—'}<em>${sum.learned ? `${sum.learned} 张已学` : ''}</em></b></div>
    </div>
    <div class="grid g32 mt">
      <div class="panel"><h2>最近 14 天 <small>每天答过的卡片数</small></h2><div class="bars">${bars}</div></div>
      <div class="panel"><h2>近 16 周学习热力图 <small>共活跃 ${activeDays112} 天</small></h2>
        <div class="rheat-wrap">
          <div class="rheat">${rheatCells}</div>
          <div class="rheat-foot"><span>16 周前</span><span class="rheat-scale">少<i></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>多</span><span>今天</span></div>
        </div>
      </div>
    </div>
    <div class="panel mt"><h2>最近的碎片时刻 <small>它看到了什么、做了什么决定</small></h2><div class="timeline">${tl}</div></div>`;
}

// ---------------------------------------------------------------- 卡片库
function computeDeckStats() {
  const byId = new Map(S.decks.map((d) => [d.id, d]));
  const stats = new Map();
  const all = { n: 0, due: 0 };
  const now = S.runtime.now;
  for (const d of S.decks) stats.set(d.id, { n: 0, due: 0 });
  for (const c of S.cards) {
    all.n++;
    const isDue = c.active && c.srs.state !== 'new' && c.srs.due <= now;
    if (isDue) all.due++;
    const st = stats.get(c.deckId);
    if (st) { st.n++; if (isDue) st.due++; }
    const d = byId.get(c.deckId);
    if (d && d.parentId && stats.has(d.parentId)) {
      const pst = stats.get(d.parentId);
      pst.n++; if (isDue) pst.due++;
    }
  }
  stats.set('all', all);
  return { byId, stats };
}

function deckStats(id) {
  return computeDeckStats().stats.get(id) || { n: 0, due: 0 };
}

function deckScopeSet(id) {
  if (id === 'all') return null;
  const set = new Set([id]);
  for (const d of S.decks) if (d.parentId === id) set.add(d.id);
  return set;
}

function deckSelectOptions(selectedId, { excludeFolders = false } = {}) {
  const byId = new Map(S.decks.map((d) => [d.id, d]));
  const hasKids = new Set(S.decks.filter((d) => d.parentId).map((d) => d.parentId));
  const ordered = [];
  for (const d of S.decks) {
    if (d.parentId) continue;
    const kids = S.decks.filter((x) => x.parentId === d.id);
    if (!(excludeFolders && d.isFolder && kids.length)) ordered.push(d);
    ordered.push(...kids);
  }
  return ordered.map((d) => {
    const label = d.parentId && byId.has(d.parentId) ? `${byId.get(d.parentId).name} / ${d.name}` : d.name;
    return `<option value="${d.id}" ${d.id === selectedId ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
}

function memColor(r) {
  if (r >= 0.85) return '#22c55e';
  if (r >= 0.7) return '#84cc16';
  if (r >= 0.5) return '#f59e0b';
  return '#ef4444';
}

function renderCards() {
  if (selDeck !== 'all' && !S.decks.find((d) => d.id === selDeck)) selDeck = 'all';
  const { byId, stats } = computeDeckStats();
  const deck = byId.get(selDeck);
  const all = stats.get('all');
  const childrenOf = new Map();
  for (const d of S.decks) {
    if (d.parentId && byId.has(d.parentId)) {
      const arr = childrenOf.get(d.parentId) || [];
      arr.push(d);
      childrenOf.set(d.parentId, arr);
    }
  }
  const roots = S.decks.filter((d) => !d.parentId || !byId.has(d.parentId));

  const renderDeckItem = (d, isChild = false) => {
    const st = stats.get(d.id) || { n: 0, due: 0 };
    const kids = childrenOf.get(d.id) || [];
    const hasKids = kids.length > 0;
    const isFolder = hasKids || !!d.isFolder;
    const collapsed = collapsedDecks.has(d.id);
    const effPaused = d.paused || (d.parentId && byId.get(d.parentId)?.paused);
    const canDrag = !hasKids;
    const caret = hasKids
      ? `<button type="button" class="deck-caret" data-toggle="${d.id}" title="${collapsed ? '展开子目录' : '收起子目录'}">${collapsed ? '▸' : '▾'}</button>`
      : '';
    const icon = isFolder
      ? `<span class="f-ico" style="color:${esc(d.color)}">📁</span>`
      : `<span class="dot" style="background:${esc(d.color)}"></span>`;
    const acts = `<span class="deck-acts">
      ${!isChild ? `<button type="button" class="deck-act" data-add-sub="${d.id}" title="在此目录下新建子目录">＋</button>` : ''}
      <button type="button" class="deck-act" data-edit-deck="${d.id}" title="编辑目录">✎</button>
    </span>`;
    const head = `<div class="deck-item ${selDeck === d.id ? 'on' : ''} ${effPaused ? 'paused' : ''} ${isFolder ? 'folder' : ''} ${isChild ? 'child' : ''}" data-deck="${d.id}" ${canDrag ? 'draggable="true"' : ''} title="${esc(d.name)}${effPaused ? '（已暂停）' : ''}">
      ${caret}${icon}<span class="nm">${esc(d.name)}</span>${st.due && !effPaused ? `<span class="due-pill">${st.due}</span>` : ''}<span class="cnt">${st.n}</span>${acts}</div>`;
    if (!hasKids || collapsed) return head;
    return `${head}<div class="deck-children">${kids.map((k) => renderDeckItem(k, true)).join('')}</div>`;
  };

  const deckList = [
    `<div class="root-drop" id="rootDrop" hidden>⤴ 拖到这里移出母目录（变为顶级牌组）</div>`,
    `<div class="deck-item ${selDeck === 'all' ? 'on' : ''}" data-deck="all"><span class="dot" style="background:linear-gradient(135deg,#6366f1,#0ea5e9)"></span><span class="nm">全部卡片</span>${all.due ? `<span class="due-pill">${all.due}</span>` : ''}<span class="cnt">${all.n}</span></div>`,
    ...roots.map((d) => renderDeckItem(d, false)),
  ].join('');

  const scope = deckScopeSet(selDeck);
  const q = search.trim().toLowerCase();
  const baseCards = S.cards.filter((c) => (!scope || scope.has(c.deckId)) && (!q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)));
  const nowTs = S.runtime.now;
  const isDueC = (c) => c.srs.state !== 'new' && c.srs.due <= nowTs;
  const isWeakC = (c) => c.srs.state !== 'new' && (c.srs.lapses >= 1 || c.R < 0.65);
  const isNewC = (c) => c.srs.state === 'new';
  const isMasteredC = (c) => c.srs.state !== 'new' && c.srs.S >= 14;
  const fc = { all: baseCards.length, due: 0, weak: 0, new: 0, mastered: 0 };
  for (const c of baseCards) {
    if (isDueC(c)) fc.due++;
    if (isWeakC(c)) fc.weak++;
    if (isNewC(c)) fc.new++;
    if (isMasteredC(c)) fc.mastered++;
  }
  let cards = cardFilter === 'all' ? baseCards : baseCards.filter((c) =>
    cardFilter === 'due' ? isDueC(c) :
    cardFilter === 'weak' ? isWeakC(c) :
    cardFilter === 'new' ? isNewC(c) : isMasteredC(c)
  );
  cards = cards.sort((a, b) => (b.createdAt - a.createdAt) || (b.order - a.order));
  const shown = cards.slice(0, listLimit);
  const showDeckSuffix = selDeck === 'all' || (deck && (childrenOf.get(deck.id) || []).length > 0);
  const rows = shown.map((c) => {
    const st = c.srs.state === 'new' ? 'new' : c.srs.due <= nowTs ? 'hot' : '';
    const dn = byId.get(c.deckId)?.name || '';
    const speakable = extractSpeakWord(c.front);
    return `<div class="crow ${c.suspended ? 'susp' : ''}" data-card="${c.id}">
      <div class="f" title="${esc(c.front)}">${c.imageUrl ? '🖼 ' : ''}${esc(c.front)}</div>
      <div class="bk" title="${esc(c.back)}">${esc(c.back.replace(/\n/g, ' / '))}${showDeckSuffix && dn ? ` <span class="muted">· ${esc(dn)}</span>` : ''}</div>
      <div>${c.srs.state === 'new' ? '<span class="muted" style="font-size:12px">未学</span>' : `<div class="mem" title="当前记忆保持率 ${pct(c.R)}"><i style="width:${c.R * 100}%;background:${memColor(c.R)}"></i></div>`}</div>
      <div class="due ${st}">${c.suspended ? '已挂起' : c.dueText}</div>
      <div class="ops">
        ${speakable ? `<button class="icon-btn" data-op="speak" title="朗读发音">🔊</button>` : ''}
        <button class="icon-btn" data-op="quiz" title="立即弹出自测这张卡片">⚡</button>
        <button class="icon-btn" data-op="edit" title="编辑">✎</button>
        <button class="icon-btn" data-op="susp" title="${c.suspended ? '恢复' : '挂起（不再出现）'}">${c.suspended ? '▶' : '⏸'}</button>
        <button class="icon-btn" data-op="del" title="删除">🗑</button>
      </div></div>`;
  }).join('');

  const kidsOfCur = deck ? (childrenOf.get(deck.id) || []) : [];
  const parentOfCur = deck && deck.parentId ? byId.get(deck.parentId) : null;
  const defaultAddDeckId = (deck && deck.isFolder && kidsOfCur.length) ? kidsOfCur[0].id : (deck ? deck.id : (S.decks.find((d) => !d.isFolder)?.id || S.decks[0]?.id));
  const crumbHtml = deck
    ? `${parentOfCur ? `<a href="#" id="goParent" style="color:var(--sub);text-decoration:none">${esc(parentOfCur.name)}</a> <span class="muted">/</span> ` : ''}<span style="color:${esc(deck.color)}">${kidsOfCur.length || deck.isFolder ? '📁' : '●'}</span> ${esc(deck.name)} <small>共 ${cards.length} 张${kidsOfCur.length ? ` · ${kidsOfCur.length} 个子目录` : ''}</small>`
    : `全部卡片 <small>共 ${cards.length} 张</small>`;

  $('#tab-cards').innerHTML = `
    <h1>卡片库</h1>
    <p class="lead">支持自由管理母目录与子目录：悬停目录可快捷新建子目录或编辑，也可以直接拖拽牌组归类。</p>
    <div class="lib">
      <div class="panel decks">${deckList}
        <div class="deck-foot-btns">
          <button class="btn sm" id="newDeck">＋ 新建牌组</button>
          <button class="btn sm" id="newFolder">📁 新建母目录</button>
        </div>
        <div class="deck-tip">拖拽牌组可自由归入/移出母目录</div>
      </div>
      <div class="panel">
        <div class="lib-head">
          <div class="crumb">${crumbHtml}</div>
          <span class="spacer"></span>
          ${deck && !deck.parentId ? `<button class="btn sm" id="deckAddSub">＋ 添加子目录</button>` : ''}
          ${deck ? `<button class="btn sm" id="deckEdit">编辑目录</button>
          <button class="btn sm" id="deckPause">${deck.paused ? '恢复' : '暂停'}</button>` : ''}
        </div>
        <div class="toolbar">
          <input type="text" id="search" placeholder="在当前范围内搜索卡片…" value="${esc(search)}">
          <button class="btn primary" id="toggleAdd">${showAdd ? '收起' : '＋ 添加卡片'}</button>
          <button class="btn" id="import">✦ 智能导入</button>
        </div>
        <div class="filter-pills">
          <button type="button" class="fpill ${cardFilter === 'all' ? 'on' : ''}" data-flt="all">全部<em>${fc.all}</em></button>
          <button type="button" class="fpill ${cardFilter === 'due' ? 'on' : ''}" data-flt="due">已到期<em>${fc.due}</em></button>
          <button type="button" class="fpill ${cardFilter === 'weak' ? 'on' : ''}" data-flt="weak">薄弱易忘<em>${fc.weak}</em></button>
          <button type="button" class="fpill ${cardFilter === 'new' ? 'on' : ''}" data-flt="new">未学<em>${fc.new}</em></button>
          <button type="button" class="fpill ${cardFilter === 'mastered' ? 'on' : ''}" data-flt="mastered">已掌握<em>${fc.mastered}</em></button>
        </div>
        ${showAdd ? `
        <div class="addbox">
          <div><label>正面（问题）</label><textarea id="addFront" rows="3" placeholder="例如：serendipity"></textarea></div>
          <div><label>背面（答案）</label><textarea id="addBack" rows="3" placeholder="例如：意外发现美好事物的运气"></textarea></div>
          <div class="foot">
            <select id="addDeck">${deckSelectOptions(defaultAddDeckId, { excludeFolders: true })}</select>
            <span class="muted" style="font-size:12px">Ctrl+Enter 保存并继续添加</span><span class="spacer"></span>
            <button class="btn primary" id="addSave">保存</button>
          </div>
        </div>` : ''}
        <div class="clist">
          <div class="crow head"><div>正面</div><div>背面</div><div>记忆</div><div>下次复习</div><div></div></div>
          ${rows || `<div class="empty">${q ? '没有匹配的卡片' : '这里还没有卡片，点「＋ 添加卡片」或「✦ 智能导入」开始吧'}</div>`}
          ${cards.length > listLimit ? `<div class="more-hint">共 ${cards.length} 张，已显示前 ${listLimit} 张 · <a href="#" id="showMore">显示更多</a></div>` : ''}
        </div>
      </div>
    </div>`;

  const sEl = $('#search');
  let imeComposing = false;
  const applySearch = () => {
    search = sEl.value;
    const pos = sEl.selectionStart;
    const sc = $('#tab-cards').scrollTop;
    const dsc = $('.decks', $('#tab-cards'))?.scrollTop || 0;
    renderCards();
    $('#tab-cards').scrollTop = sc;
    const da = $('.decks', $('#tab-cards'));
    if (da) da.scrollTop = dsc;
    const n = $('#search');
    if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* ignore */ } }
  };
  sEl.addEventListener('compositionstart', () => { imeComposing = true; });
  sEl.addEventListener('compositionend', () => { imeComposing = false; applySearch(); });
  sEl.oninput = () => { if (!imeComposing) applySearch(); };
  $('#toggleAdd').onclick = () => { if (!S.decks.length) return toast('请先新建一个牌组'); showAdd = !showAdd; renderCards(); if (showAdd) $('#addFront').focus(); };
  $('#newDeck').onclick = () => deckModal(null, { asFolder: false });
  $('#newFolder').onclick = () => deckModal(null, { asFolder: true });
  $('#import').onclick = () => importModal();
  if ($('#goParent') && parentOfCur) $('#goParent').onclick = (e) => { e.preventDefault(); selDeck = parentOfCur.id; listLimit = 200; renderCards(); };
  if (deck) {
    if ($('#deckAddSub')) $('#deckAddSub').onclick = () => deckModal(null, { parentId: deck.id });
    $('#deckEdit').onclick = () => deckModal(deck);
    $('#deckPause').onclick = async () => {
      await window.gl.updateDeck(deck.id, { paused: !deck.paused });
      toast(deck.paused ? '已恢复' : (kidsOfCur.length ? '已暂停整个母目录及全部子目录' : '已暂停，这个牌组不会再弹出'));
    };
  }
  if ($('#showMore')) $('#showMore').onclick = (e) => { e.preventDefault(); listLimit += 300; renderCards(); };
  $$('[data-toggle]', $('#tab-cards')).forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const id = btn.dataset.toggle;
      if (collapsedDecks.has(id)) collapsedDecks.delete(id); else collapsedDecks.add(id);
      renderCards();
    };
  });
  $$('[data-add-sub]', $('#tab-cards')).forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); deckModal(null, { parentId: btn.dataset.addSub }); };
  });
  $$('[data-edit-deck]', $('#tab-cards')).forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); const d = byId.get(btn.dataset.editDeck); if (d) deckModal(d); };
  });

  // 拖拽归类子母目录
  const rootDrop = $('#rootDrop');
  $$('.deck-item', $('#tab-cards')).forEach((el) => {
    const id = el.dataset.deck;
    el.onclick = () => { selDeck = id; listLimit = 200; renderCards(); };
    if (id === 'all') return;
    if (el.draggable) {
      el.ondragstart = (e) => {
        draggingDeckId = id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
        if (byId.get(id)?.parentId && rootDrop) rootDrop.hidden = false;
      };
      el.ondragend = () => {
        draggingDeckId = null;
        if (rootDrop) rootDrop.hidden = true;
        $$('.drag-over', $('#tab-cards')).forEach((x) => x.classList.remove('drag-over'));
      };
    }
    el.ondragover = (e) => {
      if (!draggingDeckId || draggingDeckId === id) return;
      const target = byId.get(id);
      const targetRootId = target?.parentId || id;
      if (targetRootId === draggingDeckId) return;
      e.preventDefault();
      el.classList.add('drag-over');
    };
    el.ondragleave = () => el.classList.remove('drag-over');
    el.ondrop = async (e) => {
      e.preventDefault();
      el.classList.remove('drag-over');
      if (!draggingDeckId || draggingDeckId === id) return;
      const target = byId.get(id);
      const targetParentId = target?.parentId || id;
      if (targetParentId === draggingDeckId) return;
      const src = byId.get(draggingDeckId);
      const parentDeck = byId.get(targetParentId);
      await window.gl.updateDeck(targetParentId, { isFolder: true });
      await window.gl.updateDeck(draggingDeckId, { parentId: targetParentId });
      collapsedDecks.delete(targetParentId);
      draggingDeckId = null;
      await refresh();
      toast(`已将「${src?.name}」归入「${parentDeck?.name}」`);
    };
  });
  if (rootDrop) {
    rootDrop.ondragover = (e) => { if (draggingDeckId) { e.preventDefault(); } };
    rootDrop.ondrop = async (e) => {
      e.preventDefault();
      if (!draggingDeckId) return;
      const src = byId.get(draggingDeckId);
      await window.gl.updateDeck(draggingDeckId, { parentId: null });
      draggingDeckId = null;
      await refresh();
      toast(`已将「${src?.name}」移出到顶层`);
    };
  }
  if (showAdd) {
    const save = async () => {
      const f = $('#addFront').value.trim(), b = $('#addBack').value.trim();
      if (!f) { toast('正面不能为空'); $('#addFront').focus(); return; }
      try {
        await window.gl.addCards($('#addDeck').value, [[f, b]]);
        $('#addFront').value = ''; $('#addBack').value = '';
        clearTimeout(refreshTimer);
        await refresh();
        toast('已添加卡片');
        if ($('#addFront')) $('#addFront').focus();
      } catch (err) {
        toast('添加失败：' + (err && err.message ? err.message : String(err)));
      }
    };
    $('#addSave').onclick = save;
    $$('#addFront, #addBack').forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(); } }));
  }
  $$('[data-flt]', $('#tab-cards')).forEach((b) => {
    b.onclick = () => { cardFilter = b.dataset.flt; listLimit = 200; renderCards(); };
  });
  $('.clist').onclick = async (e) => {
    const btn = e.target.closest('[data-op]'); if (!btn) return;
    const id = btn.closest('[data-card]').dataset.card;
    const c = S.cards.find((x) => x.id === id);
    if (btn.dataset.op === 'speak') speakWord(extractSpeakWord(c.front));
    if (btn.dataset.op === 'quiz') window.gl.popupCard(id);
    if (btn.dataset.op === 'edit') cardModal(c);
    if (btn.dataset.op === 'susp') await window.gl.updateCard(id, { suspended: !c.suspended });
    if (btn.dataset.op === 'del' && confirm(`删除卡片「${c.front.slice(0, 30)}」？`)) { await window.gl.deleteCard(id); toast('已删除'); }
  };
}

// ---------- 弹层 ----------
let modalCleanup = null;
function openModal(html, onMount, { wide = false } = {}) {
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
  const box = $('#modalBox');
  box.classList.toggle('wide', !!wide);
  box.innerHTML = html;
  $('#modal').hidden = false;
  const ret = onMount && onMount(box);
  if (typeof ret === 'function') modalCleanup = ret;
}
function closeModal() {
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
  $('#modal').hidden = true;
  $('#modalBox').classList.remove('wide');
  $('#modalBox').innerHTML = '';
}
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

function deckModal(deck, opts = {}) {
  const isNew = !deck;
  const asFolder = isNew ? !!opts.asFolder : (!!deck.isFolder || S.decks.some((d) => d.parentId === deck.id));
  let color = deck ? deck.color : COLORS[S.decks.length % COLORS.length];
  const hasKids = deck && S.decks.some((d) => d.parentId === deck.id);
  const parents = S.decks.filter((d) => !d.parentId && (!deck || d.id !== deck.id));
  const curParent = opts.parentId !== undefined ? (opts.parentId || '') : (deck ? (deck.parentId || '') : '');
  const { stats } = computeDeckStats();
  // 可被归入此母目录的候选牌组（排除自己和已有子目录的其它母目录）
  const candidates = (!curParent && (asFolder || (deck && !deck.parentId)))
    ? S.decks.filter((d) => (!deck || d.id !== deck.id) && !S.decks.some((x) => x.parentId === d.id))
    : [];

  const title = isNew
    ? (asFolder ? '📁 新建母目录' : (curParent ? '新建子目录' : '新建牌组'))
    : (asFolder ? '📁 编辑母目录与子目录归类' : '编辑牌组');

  openModal(`
    <h3>${title}</h3>
    <label>名称</label><input type="text" id="dName" style="width:100%" value="${esc(deck ? deck.name : '')}" placeholder="${asFolder ? '例如：高等数学 / 英语四级 / 专业课' : '例如：核心词 / 高数习题 / 错题本'}">
    ${!asFolder && !hasKids ? `<label>所属母目录（可自由移入或移出）</label><select id="dParent" style="width:100%"><option value="">无（作为顶级牌组）</option>${parents.map((p) => `<option value="${p.id}" ${p.id === curParent ? 'selected' : ''}>📁 ${esc(p.name)}</option>`).join('')}</select>` : ''}
    ${candidates.length ? `
      <label>下属子目录管理（勾选即可把已有牌组归入此母目录）</label>
      <div class="child-picker">
        ${candidates.map((c) => {
          const checked = deck && c.parentId === deck.id;
          const otherP = c.parentId && (!deck || c.parentId !== deck.id) ? S.decks.find((x) => x.id === c.parentId) : null;
          return `<label class="cp-row"><input type="checkbox" value="${c.id}" ${checked ? 'checked' : ''}><span class="dot" style="background:${esc(c.color)}"></span><span>${esc(c.name)}</span><small>${otherP ? `现属 ${esc(otherP.name)} · ` : ''}${(stats.get(c.id)?.n || 0)} 张</small></label>`;
        }).join('')}
      </div>` : ''}
    <label>颜色</label><div class="colors">${COLORS.map((c) => `<i data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}"></i>`).join('')}</div>
    <div class="foot">${deck ? '<button class="btn danger" id="dDel">删除</button><span class="spacer"></span>' : ''}
      <button class="btn" id="dCancel">取消</button><button class="btn primary" id="dOk">保存</button></div>`, (box) => {
    $('#dName').focus();
    $$('.colors i', box).forEach((i) => { i.onclick = () => { color = i.dataset.c; $$('.colors i', box).forEach((x) => x.classList.toggle('on', x === i)); }; });
    $('#dCancel').onclick = closeModal;
    $('#dOk').onclick = async () => {
      const name = $('#dName').value.trim() || (asFolder ? '新母目录' : '新牌组');
      const parentId = $('#dParent') ? ($('#dParent').value || null) : (deck ? deck.parentId : (curParent || null));
      const checkedChildren = candidates.length ? $$('.child-picker input:checked', box).map((i) => i.value) : null;
      if (deck) {
        const patch = { name, color, parentId, isFolder: asFolder || (checkedChildren && checkedChildren.length > 0) };
        if (checkedChildren !== null) patch.childIds = checkedChildren;
        await window.gl.updateDeck(deck.id, patch);
      } else {
        const d = await window.gl.addDeck(name, color, parentId, asFolder || (checkedChildren && checkedChildren.length > 0));
        if (checkedChildren && checkedChildren.length) await window.gl.updateDeck(d.id, { childIds: checkedChildren, isFolder: true });
        if (parentId) collapsedDecks.delete(parentId);
        selDeck = d.id;
      }
      closeModal();
      await refresh();
      toast('已保存目录设置');
    };
    $('#dName').onkeydown = (e) => { if (e.key === 'Enter') $('#dOk').click(); };
    if (deck) $('#dDel').onclick = async () => {
      const n = deckStats(deck.id).n;
      if (!confirm(`删除「${deck.name}」${hasKids ? '及全部子目录' : ''}（共 ${n} 张卡片）？此操作不可撤销。`)) return;
      await window.gl.deleteDeck(deck.id); selDeck = 'all'; closeModal(); await refresh(); toast('已删除');
    };
  });
}

function cardModal(c) {
  let removeImg = false;
  openModal(`
    <h3>编辑卡片</h3>
    <label>正面</label><textarea id="eFront" rows="3">${esc(c.front)}</textarea>
    <label>背面</label><textarea id="eBack" rows="4">${esc(c.back)}</textarea>
    ${c.imageUrl ? `<div id="eImgWrap"><label>背面配图</label><img class="card-img-prev" src="${esc(c.imageUrl)}" alt=""><button class="btn sm danger" id="eDelImg" style="margin-top:6px">移除配图</button></div>` : ''}
    <label>牌组</label><select id="eDeck">${deckSelectOptions(c.deckId, { excludeFolders: true })}</select>
    <p class="muted" style="font-size:12px;margin-top:12px">已复习 ${c.srs.reps} 次 · 遗忘 ${c.srs.lapses} 次${c.srs.state !== 'new' ? ` · 稳定度 ${c.srs.S.toFixed(1)} 天 · 难度 ${c.srs.D.toFixed(1)}/10` : ''}</p>
    <div class="foot"><button class="btn" id="eReset">重置进度</button><span class="spacer"></span>
      <button class="btn" id="eCancel">取消</button><button class="btn primary" id="eOk">保存</button></div>`, () => {
    $('#eCancel').onclick = closeModal;
    if ($('#eDelImg')) $('#eDelImg').onclick = () => { removeImg = true; $('#eImgWrap').hidden = true; };
    $('#eReset').onclick = async () => { if (!confirm('把这张卡片恢复为未学状态？')) return; await window.gl.updateCard(c.id, { resetProgress: true }); closeModal(); toast('已重置'); };
    $('#eOk').onclick = async () => {
      const front = $('#eFront').value.trim();
      if (!front) return toast('正面不能为空');
      const patch = { front, back: $('#eBack').value.trim(), deckId: $('#eDeck').value };
      if (removeImg) patch.image = null;
      await window.gl.updateCard(c.id, patch);
      closeModal(); toast('已保存');
    };
  });
}

function buildAiFormHtml(aiCfg, prefix) {
  const presets = AI_PRESETS.length ? AI_PRESETS : [{ id: 'ollama', name: '本机 Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3.5:4b', hint: '' }];
  const curPreset = presets.find((p) => p.id === aiCfg.provider) || presets[0];
  return `
    <div class="grid2">
      <div><label>服务商预设</label>
        <select id="${prefix}Provider">${presets.map((p) => `<option value="${p.id}" ${p.id === aiCfg.provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      <div><label>模型名称</label>
        <input type="text" id="${prefix}Model" value="${esc(aiCfg.model || '')}" placeholder="如 qwen3.5:4b / qwen-vl-max / deepseek-chat"></div>
    </div>
    <div class="grid2">
      <div><label>API Base URL</label>
        <input type="text" id="${prefix}Base" value="${esc(aiCfg.baseUrl || '')}" placeholder="https://api.openai.com/v1"></div>
      <div><label>API Key（本机 Ollama 留空）</label>
        <input type="password" id="${prefix}Key" value="${esc(aiCfg.apiKey || '')}" placeholder="sk-..."></div>
    </div>
    <div class="muted" id="${prefix}Hint" style="font-size:11px;margin-top:6px">${esc(curPreset.hint || '')}</div>
    <div class="model-pills" id="${prefix}Pills"></div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="btn sm" id="${prefix}Detect">探测本机 Ollama 模型</button>
      <button type="button" class="btn sm" id="${prefix}Test">测试连接</button>
      <span class="muted" id="${prefix}TestMsg" style="font-size:12px"></span>
    </div>`;
}

function bindAiForm(prefix, onSave) {
  const getCfg = () => ({
    provider: $('#' + prefix + 'Provider').value,
    baseUrl: $('#' + prefix + 'Base').value.trim(),
    apiKey: $('#' + prefix + 'Key').value.trim(),
    model: $('#' + prefix + 'Model').value.trim(),
  });
  const saveNow = () => onSave && onSave(getCfg());
  $('#' + prefix + 'Provider').onchange = () => {
    const p = AI_PRESETS.find((x) => x.id === $('#' + prefix + 'Provider').value);
    if (p && p.id !== 'custom') {
      $('#' + prefix + 'Base').value = p.baseUrl;
      if (p.model) $('#' + prefix + 'Model').value = p.model;
    }
    $('#' + prefix + 'Hint').textContent = (p && p.hint) || '';
    saveNow();
  };
  for (const id of ['Base', 'Key', 'Model']) {
    $('#' + prefix + id).onchange = saveNow;
  }
  const setMsg = (txt, col) => {
    const el = $('#' + prefix + 'TestMsg');
    if (el) { el.textContent = txt; if (col) el.style.color = col; }
  };
  $('#' + prefix + 'Detect').onclick = async () => {
    setMsg('正在探测本机 Ollama…', 'var(--sub)');
    const r = await window.gl.aiDetectOllama($('#' + prefix + 'Base').value);
    const pills = $('#' + prefix + 'Pills');
    if (r.ok && r.models.length) {
      setMsg(`发现 ${r.models.length} 个本机模型（点击选用）`, 'var(--ok)');
      if (pills) {
        pills.innerHTML = r.models.map((m) => `<button type="button" class="pill ${m === $('#' + prefix + 'Model').value ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('');
        $$('.pill', pills).forEach((b) => {
          b.onclick = () => {
            $('#' + prefix + 'Provider').value = 'ollama';
            $('#' + prefix + 'Base').value = 'http://127.0.0.1:11434/v1';
            $('#' + prefix + 'Model').value = b.dataset.m;
            $$('.pill', pills).forEach((x) => x.classList.toggle('on', x === b));
            saveNow();
          };
        });
      }
    } else {
      if (pills) pills.innerHTML = '';
      setMsg(r.ok ? '已连接 Ollama，但尚未拉取模型（可运行 ollama pull qwen3.5:4b）' : '未检测到运行中的本机 Ollama', 'var(--warn)');
    }
  };
  $('#' + prefix + 'Test').onclick = async () => {
    setMsg('正在测试连接…', 'var(--sub)');
    try {
      const cfg = getCfg();
      saveNow();
      const r = await window.gl.aiTest(cfg);
      setMsg(`✓ 连接成功（${r.ms}ms）`, 'var(--ok)');
    } catch (e) {
      setMsg('✕ ' + (e.message || String(e)), 'var(--bad)');
    }
  };
  return getCfg;
}

// ---------- ✦ 智能导入（图片 / PDF / Word / 文本 + AI / 离线切卡） ----------
let progressListenerBound = false;
let activeProgressCb = null;
function ensureProgressHook() {
  if (progressListenerBound || !window.gl.onImportProgress) return;
  progressListenerBound = true;
  window.gl.onImportProgress((info) => { if (activeProgressCb) activeProgressCb(info); });
}

function importModal() {
  ensureProgressHook();
  const curDeck = S.decks.find((d) => d.id === selDeck) || S.decks[0];
  const curKids = curDeck ? S.decks.filter((d) => d.parentId === curDeck.id) : [];
  const defaultImportDeck = (curDeck && curDeck.isFolder && curKids.length)
    ? curKids[0]
    : (curDeck || S.decks.find((d) => !d.isFolder) || S.decks[0]);
  let step = 'input';          // input | preview
  let useAi = true;
  let showAiCfg = false;
  let splitMode = 'auto';
  let filePaths = [];
  let pastedImages = [];       // { name, dataUrl }
  let rawText = '';
  let previewCards = [];       // { front, back, imageDataUrl, checked }
  let notices = [];
  let errorMsg = '';
  let busy = false;
  let progressText = '';
  let attachImages = true;
  let targetDeckId = defaultImportDeck ? defaultImportDeck.id : '__new__';
  let newDeckName = '';

  const extIcon = (name) => {
    const e = (name.split('.').pop() || '').toLowerCase();
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(e)) return '🖼';
    if (e === 'pdf') return '📕';
    if (e === 'docx') return '📘';
    return '📄';
  };

  const onPaste = (e) => {
    if (step !== 'input' || busy) return;
    const items = e.clipboardData && e.clipboardData.items ? [...e.clipboardData.items] : [];
    const imgItem = items.find((it) => it.type && it.type.startsWith('image/'));
    if (!imgItem) return;
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      pastedImages.push({ name: `粘贴截图-${pastedImages.length + 1}.png`, dataUrl: reader.result });
      renderModal();
      toast('已粘贴截图');
    };
    reader.readAsDataURL(file);
  };
  document.addEventListener('paste', onPaste);

  function renderModal() {
    const aiCfg = S.settings.ai || { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'qwen3.5:4b' };
    const box = $('#modalBox');

    if (step === 'input') {
      const chips = [
        ...filePaths.map((fp, i) => {
          const nm = fp.split(/[\\/]/).pop();
          return `<span class="chip" title="${esc(fp)}"><span>${extIcon(nm)} ${esc(nm)}</span><button data-rm-file="${i}">✕</button></span>`;
        }),
        ...pastedImages.map((pi, i) => `<span class="chip"><img src="${pi.dataUrl}" alt=""><span>${esc(pi.name)}</span><button data-rm-img="${i}">✕</button></span>`),
      ].join('');

      box.innerHTML = `
        <h3>✦ 智能导入并切分为卡片</h3>
        <p class="sub" style="font-size:13px">拖入或选择<b>图片、PDF、Word(.docx)、笔记/表格</b>，或直接按 <kbd>Ctrl+V</kbd> 粘贴截图，自动识别并拆分成复习卡片。</p>
        ${errorMsg ? `<div class="notice err" style="margin-top:10px">${esc(errorMsg)}</div>` : ''}
        <div class="dropzone" id="dz">
          <div class="dz-ico">📂</div>
          <b>点击选择文件/图片，或直接拖拽到这里</b>
          <small>支持 PNG / JPG / WebP（拍照/PPT/公式截图）、PDF、Word (.docx)、MD / TXT / CSV · 也可直接 Ctrl+V 粘贴截图</small>
        </div>
        ${chips ? `<div class="file-chips">${chips}</div>` : ''}

        <label>或直接粘贴笔记 / 单词 / 题目文本</label>
        <textarea id="iText" rows="5" placeholder="支持任意笔记、单词表、考题、或“正面 | 背面”格式…">${esc(rawText)}</textarea>

        <div class="seg">
          <button type="button" class="seg-opt ${useAi ? 'on' : ''}" id="modeAi">
            <b>✦ AI 智能提炼（推荐）</b>
            <small>自动理解文档与图片公式，生成 10 秒可答的高质量闪卡</small>
          </button>
          <button type="button" class="seg-opt ${!useAi ? 'on' : ''}" id="modeLocal">
            <b>⚡ 本地离线切分</b>
            <small>Windows 自带离线 OCR + 规则切卡，秒出结果、零 API 消耗</small>
          </button>
        </div>

        ${useAi ? `
          <div class="ai-bar">
            <span>当前模型：<b>${esc(aiCfg.model || '未设置')}</b>（${esc(aiCfg.baseUrl || '')}）</span>
            <span class="spacer"></span>
            <button type="button" class="btn sm" id="toggleAiCfg">${showAiCfg ? '收起 API 配置' : '配置 AI API'}</button>
          </div>
          ${showAiCfg ? `<div class="ai-mini">${buildAiFormHtml(aiCfg, 'imAi')}</div>` : ''}
        ` : `
          <div class="ai-bar">
            <span>切分方式：</span>
            <select id="iSplitMode">
              <option value="auto" ${splitMode === 'auto' ? 'selected' : ''}>自动识别（单词表 / 问答 / Markdown / 分隔符）</option>
              <option value="vocab" ${splitMode === 'vocab' ? 'selected' : ''}>英文单词表（单词 + 词性/中文释义）</option>
              <option value="qa" ${splitMode === 'qa' ? 'selected' : ''}>问答 / 真题（问/答、Q/A、答案：）</option>
              <option value="markdown" ${splitMode === 'markdown' ? 'selected' : ''}>Markdown 标题分块（## 标题）</option>
              <option value="bar" ${splitMode === 'bar' ? 'selected' : ''}>竖线 | 分隔</option>
              <option value="tab" ${splitMode === 'tab' ? 'selected' : ''}>Tab 分隔（Excel 复制）</option>
              <option value="colon" ${splitMode === 'colon' ? 'selected' : ''}>冒号 ：分隔</option>
              <option value="blocks" ${splitMode === 'blocks' ? 'selected' : ''}>空行分段（首行作正面，其余作背面）</option>
            </select>
          </div>
        `}

        ${busy ? `<div class="progress-box"><span class="spin"></span><span id="progText">${esc(progressText || '正在解析…')}</span></div>` : ''}

        <div class="foot">
          <span class="muted" style="font-size:12px">${filePaths.length + pastedImages.length ? `已选 ${filePaths.length + pastedImages.length} 个文件/图片` : '选好文件或粘贴文字后开始'}</span>
          <span class="spacer"></span>
          <button class="btn" id="iCancel" ${busy ? 'disabled' : ''}>取消</button>
          <button class="btn primary" id="iRun" ${busy ? 'disabled' : ''}>${busy ? '正在识别切卡…' : '开始识别并切分卡片'}</button>
        </div>`;

      const dz = $('#dz');
      dz.onclick = async () => {
        if (busy) return;
        const picked = await window.gl.importPickFiles();
        if (picked && picked.length) {
          for (const p of picked) if (!filePaths.includes(p)) filePaths.push(p);
          if (!newDeckName && picked[0]) newDeckName = picked[0].split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
          errorMsg = '';
          renderModal();
        }
      };
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
      dz.ondragleave = () => dz.classList.remove('drag');
      dz.ondrop = (e) => {
        e.preventDefault(); dz.classList.remove('drag');
        if (busy) return;
        const files = [...(e.dataTransfer?.files || [])];
        for (const f of files) {
          const fp = window.gl.getFilePath(f);
          if (fp && !filePaths.includes(fp)) {
            filePaths.push(fp);
            if (!newDeckName) newDeckName = f.name.replace(/\.[^.]+$/, '');
          }
        }
        errorMsg = '';
        renderModal();
      };
      $$('[data-rm-file]', box).forEach((b) => { b.onclick = () => { filePaths.splice(Number(b.dataset.rmFile), 1); renderModal(); }; });
      $$('[data-rm-img]', box).forEach((b) => { b.onclick = () => { pastedImages.splice(Number(b.dataset.rmImg), 1); renderModal(); }; });
      $('#iText').oninput = () => { rawText = $('#iText').value; };
      $('#modeAi').onclick = () => { if (!busy) { useAi = true; errorMsg = ''; renderModal(); } };
      $('#modeLocal').onclick = () => { if (!busy) { useAi = false; errorMsg = ''; renderModal(); } };
      if ($('#toggleAiCfg')) $('#toggleAiCfg').onclick = () => { showAiCfg = !showAiCfg; renderModal(); };
      if ($('#iSplitMode')) $('#iSplitMode').onchange = () => { splitMode = $('#iSplitMode').value; };
      if (useAi && showAiCfg) {
        bindAiForm('imAi', async (cfg) => {
          S.settings.ai = { ...S.settings.ai, ...cfg };
          await window.gl.updateSettings({ ai: cfg });
        });
      }
      $('#iCancel').onclick = closeModal;
      $('#iRun').onclick = async () => {
        if (!filePaths.length && !pastedImages.length && !rawText.trim()) {
          return toast('请先选择文件/图片，或粘贴学习内容');
        }
        busy = true; errorMsg = ''; progressText = '正在准备解析…';
        activeProgressCb = (info) => {
          progressText = info.msg || '正在处理…';
          const el = $('#progText'); if (el) el.textContent = progressText;
        };
        renderModal();
        try {
          const res = await window.gl.importParse({
            filePaths, pastedImages, rawText, useAi, splitMode,
            aiConfig: S.settings.ai,
          });
          previewCards = (res.cards || []).map((c) => ({ ...c, checked: true }));
          notices = res.notices || [];
          if (!previewCards.length) {
            errorMsg = '未能切分出卡片。可以换一种切分模式，或尝试开启 AI 智能提炼。';
            busy = false; activeProgressCb = null;
            renderModal();
            return;
          }
          step = 'preview';
        } catch (e) {
          errorMsg = e.message || String(e);
        } finally {
          busy = false; activeProgressCb = null;
        }
        renderModal();
      };
      return;
    }

    // Step 2: 预览与逐张微调
    const hasImg = previewCards.some((c) => c.imageDataUrl);
    const checkedCount = previewCards.filter((c) => c.checked && c.front.trim()).length;
    box.innerHTML = `
      <h3>预览切分结果（共 ${previewCards.length} 张）</h3>
      ${notices.length ? `<div class="notice">${notices.map(esc).join('<br>')}</div>` : ''}
      <div class="row" style="margin-bottom:8px;font-size:12px">
        <button type="button" class="btn sm" id="pAll">全选</button>
        <button type="button" class="btn sm" id="pNone">全不选</button>
        <button type="button" class="btn sm" id="pAddOne">＋ 手动补一张</button>
        <span class="spacer"></span>
        ${hasImg ? `<label style="margin:0;display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pAttachImg" ${attachImages ? 'checked' : ''}> 将原图附在卡片背面</label>` : ''}
      </div>
      <div class="prev-list">
        ${previewCards.map((c, i) => `
          <div class="prev-item" data-pi="${i}">
            <input type="checkbox" class="p-chk" ${c.checked ? 'checked' : ''}>
            <div class="prev-fields">
              <textarea class="p-f" rows="2" placeholder="正面（问题）">${esc(c.front)}</textarea>
              <textarea class="p-b" rows="2" placeholder="背面（答案）">${esc(c.back)}</textarea>
            </div>
            <button type="button" class="icon-btn p-del" title="移除">✕</button>
          </div>`).join('')}
      </div>
      <div class="row" style="margin-top:12px;flex-wrap:wrap">
        <span class="sub" style="font-size:12px">导入到牌组：</span>
        <select id="pDeck">
          ${deckSelectOptions(targetDeckId, { excludeFolders: true })}
          <option value="__new__" ${targetDeckId === '__new__' ? 'selected' : ''}>＋ 新建牌组…</option>
        </select>
        ${targetDeckId === '__new__' ? `<input type="text" id="pNewDeck" value="${esc(newDeckName)}" placeholder="输入新牌组名称" style="flex:1;min-width:150px">` : ''}
      </div>
      <div class="foot">
        <button class="btn" id="pBack">← 返回重选</button>
        <span class="spacer"></span>
        <button class="btn" id="pCancel">取消</button>
        <button class="btn primary" id="pCommit" ${checkedCount ? '' : 'disabled'}>确认导入 ${checkedCount} 张卡片</button>
      </div>`;

    const updateBtn = () => {
      const n = previewCards.filter((c) => c.checked && c.front.trim()).length;
      const b = $('#pCommit');
      b.textContent = `确认导入 ${n} 张卡片`;
      b.disabled = n === 0;
    };
    $$('.prev-item', box).forEach((row) => {
      const idx = Number(row.dataset.pi);
      $('.p-chk', row).onchange = (e) => { previewCards[idx].checked = e.target.checked; updateBtn(); };
      $('.p-f', row).oninput = (e) => { previewCards[idx].front = e.target.value; updateBtn(); };
      $('.p-b', row).oninput = (e) => { previewCards[idx].back = e.target.value; };
      $('.p-del', row).onclick = () => { previewCards.splice(idx, 1); renderModal(); };
    });
    $('#pAll').onclick = () => { previewCards.forEach((c) => { c.checked = true; }); renderModal(); };
    $('#pNone').onclick = () => { previewCards.forEach((c) => { c.checked = false; }); renderModal(); };
    $('#pAddOne').onclick = () => { previewCards.unshift({ front: '', back: '', imageDataUrl: null, checked: true }); renderModal(); };
    if ($('#pAttachImg')) $('#pAttachImg').onchange = (e) => { attachImages = e.target.checked; };
    $('#pDeck').onchange = (e) => { targetDeckId = e.target.value; renderModal(); };
    if ($('#pNewDeck')) $('#pNewDeck').oninput = (e) => { newDeckName = e.target.value; };
    $('#pBack').onclick = () => { step = 'input'; renderModal(); };
    $('#pCancel').onclick = closeModal;
    $('#pCommit').onclick = async () => {
      const chosen = previewCards.filter((c) => c.checked && c.front.trim());
      if (!chosen.length) return toast('请至少勾选一张有效卡片');
      const isNew = targetDeckId === '__new__';
      const r = await window.gl.importCommit({
        deckId: isNew ? null : targetDeckId,
        newDeckName: isNew ? (newDeckName.trim() || '导入牌组') : '',
        cards: chosen,
        attachImages: hasImg && attachImages,
      });
      selDeck = r.deckId;
      closeModal();
      await refresh();
      toast(`已成功导入 ${r.count} 张卡片`);
    };
  }

  openModal('', () => {
    renderModal();
    return () => {
      document.removeEventListener('paste', onPaste);
      activeProgressCb = null;
    };
  }, { wide: true });
}

// ---------------------------------------------------------------- 时机洞察
function heatColor(rate) {
  if (rate == null) return 'var(--panel-alt)';
  // 红 → 黄 → 绿
  const hue = Math.round(rate * 130);
  return `hsl(${hue}, 70%, ${62 - rate * 10}%)`;
}

function hourRangeText(hours) {
  // 把相邻的小时合并成区间
  const out = [];
  let start = null, prev = null;
  for (const h of hours.sort((a, b) => a - b)) {
    if (start === null) { start = prev = h; continue; }
    if (h === prev + 1) { prev = h; continue; }
    out.push([start, prev]); start = prev = h;
  }
  if (start !== null) out.push([start, prev]);
  return out.map(([a, b]) => `${a}–${b + 1} 点`).join('、');
}

function renderInsights() {
  const ins = S.insights;
  const enough = ins.total >= 8;
  const hours = ins.byHour.map((h, i) => ({ ...h, i })).filter((h) => h.n >= 2);
  const good = hours.filter((h) => h.rate >= Math.max(0.6, ins.overall)).map((h) => h.i);
  const bad = hours.filter((h) => h.rate <= Math.min(0.35, ins.overall - 0.1)).map((h) => h.i);
  const trigEntries = Object.entries(ins.byTrigger).filter(([k]) => TRIG[k]).sort((a, b) => b[1].rate - a[1].rate);
  const bestTrig = trigEntries.find(([, v]) => v.n >= 3);

  let text;
  if (!enough) text = `目前只有 <b>${ins.total}</b> 次记录，还在认识你。多用几天，这里会告诉你什么时候最适合学习、什么时候最好别打扰你。`;
  else {
    text = `根据 <b>${ins.total}</b> 次弹出记录，你整体有 <b>${pct(ins.overall)}</b> 的时候愿意顺手答一张。`;
    if (good.length) text += `<br>你最乐意在 <b>${hourRangeText(good)}</b> 学习。`;
    if (bad.length) text += `<br>在 <b>${hourRangeText(bad)}</b> 你通常不想被打断，它会尽量避开这些时间。`;
    if (bestTrig) text += `<br>效果最好的时机是 <b>「${TRIG[bestTrig[0]]}」</b>（接受率 ${pct(bestTrig[1].rate)}）。`;
  }

  const heat = ins.byHour.map((h, i) => `<div class="h" style="background:${heatColor(h.rate)}" data-tip="${i}:00–${i + 1}:00 · ${h.n ? `${h.n} 次，接受 ${pct(h.rate)}` : '暂无数据'}"></div>`).join('');
  const labels = Array.from({ length: 24 }, (_, i) => `<span>${i % 3 === 0 ? i : ''}</span>`).join('');
  const trigBars = ['back', 'idle', 'switch', 'boot'].map((k) => {
    const v = ins.byTrigger[k];
    return `<div class="hbar"><span>${TRIG[k]}</span><div class="track"><i style="width:${v ? v.rate * 100 : 0}%"></i></div><span class="v">${v ? `${pct(v.rate)} · ${v.n}次` : '—'}</span></div>`;
  }).join('');
  const appRow = (a, good) => `<div class="app"><span class="nm">${esc(a.proc)}</span><span class="muted" style="font-size:11px">${a.n} 次</span>
    <span class="pct" style="color:${good ? 'var(--ok)' : 'var(--bad)'}">${pct(a.rate)}</span>
    ${good ? '' : (S.settings.blockedApps.includes(a.proc) ? '<span class="muted" style="font-size:11px">已屏蔽</span>' : `<button class="btn sm" data-block="${esc(a.proc)}">屏蔽</button>`)}</div>`;
  const r = ins.raw;

  $('#tab-insights').innerHTML = `
    <h1>时机洞察</h1>
    <p class="lead">它从你每一次的反应里学习：答了说明时机对，关掉或无视说明时机不对。</p>
    <div class="panel"><div class="insight-text">${text}</div></div>
    <div class="panel mt">
      <h2>一天中的接受度 <small>颜色越绿，越乐意在这个时间学习</small></h2>
      <div class="heat">${heat}</div><div class="heat-labels">${labels}</div>
      <div class="legend"><i style="background:${heatColor(0)}"></i>不想被打扰<i style="background:${heatColor(0.5)}"></i>一般<i style="background:${heatColor(1)}"></i>很乐意<i style="background:var(--panel-alt);border:1px solid var(--line-hair);margin-left:10px"></i>暂无数据</div>
    </div>
    <div class="grid g2 mt">
      <div class="panel"><h2>哪种碎片时刻最有效</h2>${trigBars}</div>
      <div class="panel"><h2>你的反应</h2>
        <div class="outcomes">
          <div class="o"><b style="color:var(--ok)">${r.answered}</b><span>答了</span></div>
          <div class="o"><b style="color:var(--bad)">${r.dismissed}</b><span>关掉</span></div>
          <div class="o"><b style="color:var(--warn)">${r.snoozed}</b><span>稍后</span></div>
          <div class="o"><b>${r.timeout}</b><span>没理会</span></div>
          <div class="o"><b class="muted">${r.unseen}</b><span>没看见</span></div>
        </div></div>
    </div>
    <div class="grid g2 mt">
      <div class="panel"><h2>在这些应用里，你乐意被打断</h2><div class="applist">${ins.goodApps.map((a) => appRow(a, true)).join('') || '<div class="empty">数据还不够</div>'}</div></div>
      <div class="panel"><h2>在这些应用里，请别打扰</h2><div class="applist">${ins.badApps.map((a) => appRow(a, false)).join('') || '<div class="empty">暂时没有发现</div>'}</div></div>
    </div>
    <div class="panel mt how">
      <h2>它是怎么决定要不要出现的？</h2>
      <ol>
        <li>先侦测碎片时刻：<b>发呆</b>（键鼠静止 ${S.settings.idleSeconds} 秒）、<b>回来</b>（离开 ${Math.round(S.settings.awaySeconds / 60)} 分钟以上后回到电脑）、<b>任务切换</b>（在一个应用里专注 ${S.settings.switchFocusMinutes} 分钟后切到别的应用）、<b>开机</b>。</li>
        <li>再做硬性过滤：全屏、会议/视频软件、免打扰时段、冷却时间、每日上限。</li>
        <li>最后由接受度模型综合<b>时段 × 触发方式 × 前台应用 × 工作日/周末</b>估算你会答题的概率；只有高于阈值时才弹出。模型保留少量随机探索，避免永远错过可能的好时机。</li>
        <li>连续关掉两次会安静 30 分钟；每次关掉都会拉长下一次的冷却时间，答题则会慢慢缩短它。</li>
        <li>隐私：只读取前台应用的进程名，不读窗口标题、不截屏、不联网，所有数据都只保存在本机。</li>
      </ol>
      <div style="margin-top:12px"><button class="btn danger sm" id="resetModel">清空时机记录，重新学习</button></div>
    </div>`;

  $$('[data-block]').forEach((b) => {
    b.onclick = async () => {
      await window.gl.updateSettings({ blockedApps: [...S.settings.blockedApps, b.dataset.block] });
      toast(`已屏蔽 ${b.dataset.block}`);
    };
  });
  $('#resetModel').onclick = async () => { if (confirm('清空所有时机记录？卡片的复习进度不受影响。')) { await window.gl.resetModel(); toast('已清空'); } };
}

// ---------------------------------------------------------------- 设置
function renderSettings() {
  const s = S.settings;
  const sw = (key, checked) => `<label class="switch"><input type="checkbox" data-k="${key}" ${checked ? 'checked' : ''}><span></span></label>`;
  const num = (key, val, min, max, unit) => `<span><input type="number" data-k="${key}" value="${val}" min="${min}" max="${max}"><span class="unit">${unit}</span></span>`;
  $('#tab-settings').innerHTML = `
    <h1>设置</h1>
    <p class="lead">默认值已经比较克制，通常只需要调整“打扰敏感度”。</p>
    <div class="panel set-group">
      <h2>总开关与外观</h2>
      <div class="set"><div class="lbl"><b>自动在碎片时间弹出卡片</b><small>关闭后只能通过 Ctrl+Alt+L 或托盘手动复习</small></div>${sw('enabled', s.enabled)}</div>
      <div class="set"><div class="lbl"><b>打扰敏感度</b><small>越往右越克制，只在非常确定你有空时才出现</small></div>
        <div class="range-wrap">随时都行<input type="range" data-k="sensitivity" min="0" max="1" step="0.05" value="${s.sensitivity}">尽量别打扰</div></div>
      <div class="set"><div class="lbl"><b>液态粒子玻璃特效</b><small>底层极光流体微粒子 + 磨砂玻璃折射高光（后台自动停帧，不耗电）</small></div>${sw('glassFx', s.glassFx !== false)}</div>
      <div class="set"><div class="lbl"><b>英文词卡自动朗读发音</b><small>弹出四级单词或英文术语卡片时自动离线朗读（弹窗内随时可按 S 重听）</small></div>${sw('autoSpeak', !!s.autoSpeak)}</div>
    </div>
    <div class="panel set-group">
      <h2>AI 智能制卡（API 配置）</h2>
      <p class="muted" style="font-size:12px;margin-bottom:10px">用于把图片、PDF、Word 文档和长笔记自动提炼成问答卡片。兼容本机 Ollama 及主流 OpenAI 格式 API，密钥仅保存在本机。</p>
      <div class="ai-mini" style="margin-top:0">${buildAiFormHtml(s.ai || {}, 'setAi')}
        <label>额外制卡偏好（可选）</label>
        <input type="text" id="setAiPrompt" value="${esc((s.ai && s.ai.customPrompt) || '')}" placeholder="例如：面向大学期末考试，重点提炼公式条件与常见易错点">
      </div>
    </div>
    <div class="panel set-group">
      <h2>哪些时刻算“碎片时间”</h2>
      <div class="set"><div class="lbl"><b>回来</b><small>离开电脑一段时间、解锁或唤醒后</small></div>${num('awaySeconds', s.awaySeconds, 60, 3600, '秒算离开')}${sw('triggers.back', s.triggers.back)}</div>
      <div class="set"><div class="lbl"><b>发呆</b><small>键盘鼠标都停下来一会儿（读长文时也会触发，模型会学习）</small></div>${num('idleSeconds', s.idleSeconds, 15, 600, '秒')}${sw('triggers.idle', s.triggers.idle)}</div>
      <div class="set"><div class="lbl"><b>任务切换</b><small>在一个应用里专注一段时间后，切到另一个应用的那一刻</small></div>${num('switchFocusMinutes', s.switchFocusMinutes, 1, 120, '分钟专注后')}${sw('triggers.switch', s.triggers.switch)}</div>
      <div class="set"><div class="lbl"><b>开机</b><small>开机自启后约 90 秒</small></div>${sw('triggers.boot', s.triggers.boot)}</div>
    </div>
    <div class="panel set-group">
      <h2>节奏</h2>
      <div class="set"><div class="lbl"><b>两次弹出的最短间隔</b><small>你关掉卡片时会自动拉长，答题时会慢慢恢复</small></div>${num('minGapMinutes', s.minGapMinutes, 1, 240, '分钟')}</div>
      <div class="set"><div class="lbl"><b>每天最多自动弹出</b></div>${num('dailyCap', s.dailyCap, 1, 300, '次')}</div>
      <div class="set"><div class="lbl"><b>每天最多学习新卡</b><small>复习旧卡片永远优先</small></div>${num('newPerDay', s.newPerDay, 0, 200, '张')}</div>
      <div class="set"><div class="lbl"><b>弹窗无操作自动收起</b><small>鼠标悬停时暂停计时</small></div>${num('popupSeconds', s.popupSeconds, 8, 120, '秒')}</div>
      <div class="set"><div class="lbl"><b>目标记忆保持率</b><small>越高复习越频繁；90% 是效率与效果的平衡点</small></div>
        <div class="range-wrap"><input type="range" data-k="retention" min="0.8" max="0.95" step="0.01" value="${s.retention}"><b id="retVal">${pct(s.retention)}</b></div></div>
    </div>
    <div class="panel set-group">
      <h2>勿扰</h2>
      <div class="set"><div class="lbl"><b>免打扰时段</b><small>这段时间内不会自动弹出</small></div>
        <span><input type="time" data-k="quietStart" value="${s.quietStart}"> — <input type="time" data-k="quietEnd" value="${s.quietEnd}"></span></div>
      <div class="set"><div class="lbl"><b>全屏时不打扰</b><small>看视频、玩游戏、放映 PPT 时</small></div>${sw('skipFullscreen', s.skipFullscreen)}</div>
      <div class="set" style="align-items:flex-start"><div class="lbl"><b>屏蔽的应用</b><small>当前台是这些程序时永不弹出，每行一个进程名。<br>“时机洞察”页面也可以一键屏蔽。</small></div>
        <textarea data-k="blockedApps" rows="6" style="width:240px;font-family:Consolas,monospace;font-size:12px">${esc(s.blockedApps.join('\n'))}</textarea></div>
    </div>
    <div class="panel set-group">
      <h2>系统</h2>
      <div class="set"><div class="lbl"><b>开机自动启动</b><small>它需要常驻后台才能捕捉碎片时间（打包后生效）</small></div>${sw('autoLaunch', s.autoLaunch)}</div>
      <div class="set"><div class="lbl"><b>数据</b><small>${esc(S.dataDir)}</small></div>
        <button class="btn" id="exportData">导出备份</button><button class="btn" id="openDir">打开数据目录</button></div>
      <div class="set"><div class="lbl"><b>快捷键</b>
        <div class="kbd-list"><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> 立即来一张　<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Q</kbd> 把剪贴板内容做成卡片<br>
        弹窗内：<kbd>空格</kbd> 显示答案　<kbd>1</kbd>–<kbd>4</kbd> 评分　<kbd>S</kbd> 朗读英文　<kbd>Z</kbd> 撤销误评　<kbd>Esc</kbd> 关闭</div></div></div>
      <div class="set"><div class="lbl"><b>版本与开源仓库</b><small>缝隙学习 v${esc(S.version || '1.8.0')} · MIT License</small></div>
        <a class="btn sm" href="https://github.com/SwerlingHaze/gap-learn" target="_blank" rel="noopener noreferrer" style="text-decoration:none">GitHub 仓库 ↗</a></div>
    </div>`;

  const save = async (patch) => { await window.gl.updateSettings(patch); toast('已保存'); };
  $$('#tab-settings [data-k]').forEach((el) => {
    const k = el.dataset.k;
    const handler = async () => {
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number' || el.type === 'range') {
        v = Number(el.value);
        if (Number.isNaN(v)) return;
        if (el.min !== '' && v < Number(el.min)) v = Number(el.min);
        if (el.max !== '' && v > Number(el.max)) v = Number(el.max);
      } else if (k === 'blockedApps') v = el.value.split(/\r?\n/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      else v = el.value;
      if (k.startsWith('triggers.')) return save({ triggers: { [k.split('.')[1]]: v } });
      if (k === 'retention') $('#retVal').textContent = pct(v);
      save({ [k]: v });
    };
    el.addEventListener('change', handler);
    if (k === 'retention') el.addEventListener('input', () => { $('#retVal').textContent = pct(el.value); });
  });
  $('#exportData').onclick = async () => { const p = await window.gl.exportData(); if (p) toast('已导出到 ' + p); };
  $('#openDir').onclick = () => window.gl.openDataDir();
  bindAiForm('setAi', (cfg) => save({ ai: cfg }));
  $('#setAiPrompt').onchange = () => save({ ai: { customPrompt: $('#setAiPrompt').value.trim() } });
}

refresh();
