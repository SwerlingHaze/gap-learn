'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const card = $('card');
const views = ['viewQ', 'viewA', 'viewDone', 'viewEmpty'];

function setTheme(t) { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; }
if (window.gl.onThemeChanged) window.gl.onThemeChanged(setTheme);

function extractSpeakWord(front) {
  const s = String(front || '').split('\n')[0].trim();
  const m = s.match(/^([A-Za-z][A-Za-z\s'-]{1,42}?)(?:\s+(?:US|UK|\[|\/)|$)/);
  if (m && /[A-Za-z]{2,}/.test(m[1])) return m[1].trim();
  return '';
}

function speakWord(word) {
  if (!word || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  } catch {}
}

/** 把纯文本背面内容美化渲染（【搭配】【真题】【解题模型】【关键代码】变徽章与代码块） */
function formatBackHtml(raw) {
  const text = String(raw || '');
  if (!text) return '';
  const lines = text.split('\n');
  const out = [];
  let inCode = false;
  let codeBuf = [];
  const flushCode = () => {
    if (!codeBuf.length) return;
    out.push(`<span class="code-blk">${esc(codeBuf.join('\n'))}</span>`);
    codeBuf = [];
    inCode = false;
  };
  for (const line of lines) {
    const tm = line.match(/^【([^】]{1,14})】(.*)$/);
    if (tm) {
      flushCode();
      const label = tm[1];
      const rest = tm[2];
      let cls = 'sec-tag';
      if (/真题|解题模型|避坑|易错/.test(label)) cls += ' t-exam';
      else if (/代码|核心思路/.test(label)) cls += ' t-code';
      else if (/助记|搭配|文字辅助|结论/.test(label)) cls += ' t-tip';
      out.push(`<span class="${cls}">${esc(label)}</span>${esc(rest)}`);
      if (label === '关键代码') inCode = true;
      continue;
    }
    if (inCode) {
      if (line.trim() === '' && codeBuf.length) { flushCode(); continue; }
      codeBuf.push(line);
    } else {
      out.push(esc(line));
    }
  }
  flushCode();
  return out.join('\n');
}

let data = null;
let phase = 'idle';          // q | a | done | empty | idle
let remain = 0, total = 0, hovering = false, lastTick = 0, raf = 0;
let doneTimer = 0;
let currentSpeakWord = '';

function show(view) {
  views.forEach((v) => { $(v).hidden = v !== view; });
  requestAnimationFrame(fit);
}

function fit() {
  const h = card.getBoundingClientRect().height + 32;
  window.gl.resize(Math.ceil(h));
}
new ResizeObserver(fit).observe(card);

function slideIn() {
  card.classList.remove('out');
  card.classList.remove('in');
  void card.offsetWidth;
  card.classList.add('in');
}

// ---------- 倒计时：鼠标悬停时暂停 ----------
function startTimer(seconds) {
  total = remain = seconds * 1000;
  lastTick = performance.now();
  cancelAnimationFrame(raf);
  const step = (t) => {
    const dt = Math.min(Math.max(0, t - lastTick), 250);
    lastTick = t;
    if (!hovering && (phase === 'q' || phase === 'a')) remain -= dt;
    $('timerBar').style.transform = `scaleX(${Math.max(0, remain / total)})`;
    if (remain <= 0) { finish('timeout'); return; }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
function stopTimer() { cancelAnimationFrame(raf); $('timerBar').style.transform = 'scaleX(0)'; }

card.addEventListener('mouseenter', () => { hovering = true; window.gl.engage(); });
card.addEventListener('mouseleave', () => { hovering = false; card.style.setProperty('--sheen', '0'); });
card.addEventListener('pointermove', (e) => {
  if (document.documentElement.dataset.glass === 'off') return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
  card.style.setProperty('--my', (e.clientY - r.top) + 'px');
  card.style.setProperty('--sheen', '1');
});

function finish(outcome) {
  if (phase === 'idle') return;
  phase = 'idle';
  stopTimer();
  clearTimeout(doneTimer);
  window.gl.close(outcome);
}

// ---------- 主进程消息 ----------
window.gl.onPopupShow((p) => {
  data = p;
  if (p.theme) setTheme(p.theme);
  document.documentElement.dataset.glass = p.glassFx === false ? 'off' : 'on';
  clearTimeout(doneTimer);
  phase = 'q';
  $('dot').style.background = p.deck.color;
  $('deck').textContent = p.deck.name;
  $('reason').textContent = p.reason;
  const b = $('badge');
  if (p.kind === 'new') { b.textContent = '新内容'; b.className = 'badge new'; }
  else if (p.R) { b.textContent = `记忆约剩 ${Math.round(p.R * 100)}%`; b.className = 'badge'; }
  else b.textContent = '';
  currentSpeakWord = extractSpeakWord(p.card.front);
  $('speak').hidden = !currentSpeakWord;
  $('speak2').hidden = !currentSpeakWord;
  $('front').textContent = p.card.front;
  $('front').classList.toggle('long', p.card.front.length > 28 || p.card.front.includes('\n'));
  $('front2').textContent = p.card.front;
  $('back').innerHTML = formatBackHtml(p.card.back);
  const img = $('backImg');
  img.classList.remove('zoom');
  if (p.card.imageUrl) { img.src = p.card.imageUrl; img.hidden = false; }
  else { img.removeAttribute('src'); img.hidden = true; }
  for (const r of [1, 2, 3, 4]) $('p' + r).textContent = p.previews[r];
  show('viewQ');
  slideIn();
  startTimer(p.seconds);
  if (p.autoSpeak && currentSpeakWord) setTimeout(() => speakWord(currentSpeakWord), 120);
});

window.gl.onPopupEmpty((p) => {
  data = null;
  if (p && p.theme) setTheme(p.theme);
  if (p) document.documentElement.dataset.glass = p.glassFx === false ? 'off' : 'on';
  phase = 'empty';
  $('dot').style.background = '#6366f1';
  $('deck').textContent = '缝隙学习';
  $('reason').textContent = '';
  $('emptySub').textContent = p.next || '去主界面添加一些新内容吧';
  show('viewEmpty');
  slideIn();
  stopTimer();
  doneTimer = setTimeout(() => finish('done'), 4000);
});

window.gl.onPopupHide(() => {
  phase = 'idle';
  stopTimer();
  card.classList.remove('in');
  card.classList.add('out');
});

// ---------- 交互 ----------
function reveal() {
  if (phase !== 'q') return;
  phase = 'a';
  window.gl.engage();
  show('viewA');
  remain = total;              // 翻面后重新计时
}

async function rate(r) {
  if (phase !== 'a') return;
  phase = 'done';
  stopTimer();
  const res = await window.gl.rate(r);
  const titles = { 1: '没关系，很快再见', 2: '有点模糊，会早点再考你', 3: '记住了', 4: '轻松拿下' };
  $('doneTitle').textContent = titles[r];
  $('doneSub').textContent = res ? `下次复习：${res.next}后` : '';
  $('more').hidden = !(res && res.hasMore);
  $('viewDone').querySelector('.check').textContent = r === 1 ? '↺' : '✓';
  show('viewDone');
  doneTimer = setTimeout(() => { if (phase === 'done') { phase = 'idle'; window.gl.close('done'); } }, 3800);
}

$('reveal').onclick = reveal;
$('speak').onclick = () => { window.gl.engage(); speakWord(currentSpeakWord); };
$('speak2').onclick = () => { window.gl.engage(); speakWord(currentSpeakWord); };
$('undo').onclick = async () => {
  if (phase !== 'done') return;
  clearTimeout(doneTimer);
  phase = 'idle';
  await window.gl.undo();
};
$('backImg').onclick = () => { $('backImg').classList.toggle('zoom'); requestAnimationFrame(fit); };
document.querySelectorAll('.rate').forEach((b) => { b.onclick = () => rate(Number(b.dataset.r)); });
$('dismiss').onclick = () => {
  if (phase === 'done' || phase === 'empty') { phase = 'idle'; window.gl.close('done'); return; }
  finish('dismissed');
};
$('snooze').onclick = () => {
  if (phase === 'done' || phase === 'empty') { phase = 'idle'; window.gl.close('done'); return; }
  finish('snoozed');
};
$('more').onclick = () => { clearTimeout(doneTimer); phase = 'idle'; window.gl.more(); };
card.addEventListener('mousedown', () => window.gl.engage());

document.addEventListener('keydown', (e) => {
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (phase === 'q') reveal(); else if (phase === 'done' && !$('more').hidden) $('more').click(); }
  else if (/^[1-4]$/.test(e.key)) rate(Number(e.key));
  else if ((e.key === 's' || e.key === 'S') && currentSpeakWord && (phase === 'q' || phase === 'a')) { e.preventDefault(); speakWord(currentSpeakWord); }
  else if ((e.key === 'z' || e.key === 'Z') && phase === 'done') { e.preventDefault(); $('undo').click(); }
  else if (e.key === 'Escape') $('dismiss').click();
});

// 截图自检用
window.__reveal = reveal;
window.__rate = rate;
