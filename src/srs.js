'use strict';
/**
 * 简化版 FSRS（Free Spaced Repetition Scheduler）记忆模型。
 *
 * 每张卡片维护两个量：
 *   S（stability，稳定度，单位：天）：记忆保持率衰减到 90% 所需的天数
 *   D（difficulty，难度，1~10）
 * 遗忘曲线采用 FSRS 的幂函数形式：R(t) = (1 + t / (9S))^-1，满足 R(S) = 0.9。
 *
 * 评分：1 忘了 / 2 模糊 / 3 记得 / 4 简单
 */

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;

const INIT_S = [0, 0.3, 1.2, 3.5, 9];      // 首次评分对应的初始稳定度（天）
const INIT_D = [0, 7.2, 6.2, 5.0, 3.5];    // 首次评分对应的初始难度
const RELEARN_DELAY = 10 * MIN;            // 忘了之后的短时重学间隔
const NEW_HARD_DELAY = 25 * MIN;           // 新卡第一次就“模糊”时，短时再来一次

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function newSrs() {
  return { state: 'new', S: 0, D: 0, last: 0, due: 0, reps: 0, lapses: 0 };
}

/** 当前记忆保持率（0~1）。新卡视为 0。 */
function retrievability(srs, now = Date.now()) {
  if (!srs || srs.state === 'new' || !srs.S) return 0;
  const t = Math.max(0, (now - srs.last) / DAY);
  return Math.pow(1 + t / (9 * srs.S), -1);
}

/** 给定稳定度和目标保持率，计算下次复习的间隔（毫秒）。 */
function intervalFor(S, retention = 0.9) {
  const days = 9 * S * (1 / retention - 1);
  return Math.max(MIN, days * DAY);
}

/**
 * 计算评分后的新状态（不修改原对象）。
 * @returns {object} 新的 srs
 */
function review(srs, rating, now = Date.now(), retention = 0.9) {
  rating = clamp(Math.round(rating), 1, 4);
  const s = { ...(srs || newSrs()) };

  if (s.state === 'new') {
    s.S = INIT_S[rating];
    s.D = INIT_D[rating];
    s.state = 'review';
    s.reps = 1;
    s.lapses = rating === 1 ? 1 : 0;
    s.last = now;
    if (rating === 1) s.due = now + RELEARN_DELAY;
    else if (rating === 2) s.due = now + NEW_HARD_DELAY;
    else s.due = now + intervalFor(s.S, retention);
    return s;
  }

  const R = retrievability(s, now);
  const D = s.D;

  if (rating === 1) {
    // 遗忘后的稳定度：与原稳定度、难度、遗忘程度有关，但不超过原值
    const sf = 1.9 * Math.pow(D, -0.11) * (Math.pow(s.S + 1, 0.3) - 1) * Math.exp(1.9 * (1 - R));
    s.S = clamp(Math.min(sf, s.S), 0.1, 36500);
    s.lapses += 1;
    s.due = now + RELEARN_DELAY;
  } else {
    // 成功回忆：越接近遗忘时复习，稳定度增长越多（“必要难度”效应）
    const hardPenalty = rating === 2 ? 0.35 : 1;
    const easyBonus = rating === 4 ? 2.2 : 1;
    const growth = Math.exp(1.45) * (11 - D) * Math.pow(s.S, -0.12) * (Math.exp(1.05 * (1 - R)) - 1);
    s.S = clamp(s.S * (1 + growth * hardPenalty * easyBonus), 0.1, 36500);
    s.due = now + intervalFor(s.S, retention);
  }

  // 难度更新并向中值回归，防止“难度地狱”
  let nd = D - 0.75 * (rating - 3);
  nd = 0.92 * nd + 0.08 * 5;
  s.D = clamp(nd, 1, 10);
  s.reps += 1;
  s.last = now;
  return s;
}

/** 预览四个评分分别对应的下次间隔（毫秒），用于按钮上的提示。 */
function previewIntervals(srs, now = Date.now(), retention = 0.9) {
  const out = {};
  for (const r of [1, 2, 3, 4]) out[r] = review(srs, r, now, retention).due - now;
  return out;
}

function formatInterval(ms) {
  const m = ms / MIN;
  if (m < 60) return `${Math.max(1, Math.round(m))}分钟`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)}小时`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)}天`;
  const mo = d / 30;
  if (mo < 12) return `${mo.toFixed(mo < 3 ? 1 : 0)}个月`;
  return `${(d / 365).toFixed(1)}年`;
}

/**
 * 挑选下一张卡片：
 *   1. 已到期的复习卡，按当前记忆保持率从低到高（最快被遗忘的优先）
 *   2. 没有到期卡时，若今日新卡未达上限，取最早加入的新卡
 * @param {Array} cards  可用卡片（已过滤掉暂停/挂起的）
 * @param {object} opt   { now, newLeft, recentIds:Set }
 */
function pickCard(cards, opt = {}) {
  const now = opt.now ?? Date.now();
  const recent = opt.recentIds || new Set();
  const newLeft = opt.newLeft ?? 10;

  let best = null, bestR = Infinity;
  for (const c of cards) {
    if (c.srs.state === 'new' || recent.has(c.id)) continue;
    if (c.srs.due > now) continue;
    const R = retrievability(c.srs, now);
    if (R < bestR) { bestR = R; best = c; }
  }
  if (best) return { card: best, kind: 'review', R: bestR };

  if (newLeft > 0) {
    let first = null;
    for (const c of cards) {
      if (c.srs.state !== 'new' || recent.has(c.id)) continue;
      if (!first || c.createdAt < first.createdAt || (c.createdAt === first.createdAt && c.order < first.order)) first = c;
    }
    if (first) return { card: first, kind: 'new', R: 0 };
  }
  return null;
}

/** 统计：到期数、新卡数、平均保持率 */
function summarize(cards, now = Date.now()) {
  let due = 0, fresh = 0, learned = 0, sumR = 0;
  for (const c of cards) {
    if (c.srs.state === 'new') { fresh++; continue; }
    learned++;
    sumR += retrievability(c.srs, now);
    if (c.srs.due <= now) due++;
  }
  return { due, fresh, learned, avgR: learned ? sumR / learned : 0 };
}

module.exports = {
  DAY, MIN, newSrs, retrievability, intervalFor, review, previewIntervals,
  formatInterval, pickCard, summarize,
};
