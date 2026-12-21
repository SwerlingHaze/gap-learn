'use strict';
const $ = (id) => document.getElementById(id);

function fillText(text) {
  let front = text || '', back = '';
  const m = front.match(/^([^\n|｜\t]{1,200})\s*[|｜\t]\s*([\s\S]+)$/);
  if (m) { front = m[1].trim(); back = m[2].trim(); }
  $('front').value = front;
  $('back').value = back;
  $('msg').textContent = '';
  (front ? $('back') : $('front')).focus();
}

(async () => {
  const { text, decks, lastDeck, theme } = await window.gl.quickInit();
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  if (window.gl.onThemeChanged) window.gl.onThemeChanged((t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; });
  $('deck').innerHTML = decks.map((d) => `<option value="${d.id}">${d.name.replace(/[<>&"]/g, '')}</option>`).join('');
  if (lastDeck && decks.some((d) => d.id === lastDeck)) $('deck').value = lastDeck;
  fillText(text);
})();

window.gl.onQuickText((text) => fillText(text));

async function save() {
  const f = $('front').value.trim();
  if (!f) {
    $('msg').textContent = '请先填写正面内容';
    $('front').focus();
    return;
  }
  const deckId = $('deck').value;
  if (!deckId) {
    $('msg').textContent = '请先在卡片库中创建一个牌组';
    return;
  }
  $('msg').textContent = '';
  await window.gl.quickAdd(deckId, f, $('back').value.trim());
  window.gl.quickClose();
}

$('ok').onclick = save;
$('cancel').onclick = () => window.gl.quickClose();
$('swap').onclick = () => { const a = $('front').value; $('front').value = $('back').value; $('back').value = a; };
$('front').addEventListener('input', () => { $('msg').textContent = ''; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(); }
  if (e.key === 'Escape') window.gl.quickClose();
});
