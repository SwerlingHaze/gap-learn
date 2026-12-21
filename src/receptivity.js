'use strict';
/**
 * 「接受度」模型：学习用户在什么情境下愿意答卡片、在什么情境下会嫌烦。
 *
 * 每次弹出卡片都会记录一个事件：情境特征 + 结果。
 *   特征：触发方式 trigger / 时段 hour（2 小时一档）/ 前台应用 proc / 工作日或周末 daytype
 *   结果：answered（答了，正例）、dismissed（点了关闭，强负例）、
 *         snoozed（稍后，中负例）、timeout（人在但没理会，弱负例）、
 *         unseen（弹窗期间键鼠没动过，极弱负例）、manual（手动呼出，不计入）
 *
 * 用带先验的 Beta 分布估计每个特征取值下的接受率，再以“朴素贝叶斯 + 收缩”的方式
 * 合并为对数几率。决策时对 Beta 做汤普森采样，让不确定的情境也有机会被探索。
 * 事件按 30 天半衰期衰减，模型会随着习惯变化而变化。
 */

const HALF_LIFE_DAYS = 30;
const DAY = 86400000;
const FEATURE_WEIGHT = 0.8;   // <1：缓解特征相关导致的过度自信
const PRIOR_K = 3;            // 每个特征取值向全局均值收缩的强度

const OUTCOME_WEIGHTS = {
  answered: { pos: 1, neg: 0 },
  more: { pos: 0.5, neg: 0 },         // 主动点“再来一张”，额外的正例
  dismissed: { pos: 0, neg: 1 },
  snoozed: { pos: 0, neg: 0.6 },
  timeout: { pos: 0, neg: 0.5 },       // 人在电脑前，但没理会
  unseen: { pos: 0, neg: 0.15 },       // 弹窗期间键鼠完全没动，可能根本没看见
};

const FEATURES = ['trigger', 'hour', 'proc', 'daytype'];

function contextOf({ trigger, proc, now = Date.now() }) {
  const d = new Date(now);
  const dow = d.getDay();
  return {
    trigger: trigger || 'unknown',
    hour: 'h' + Math.floor(d.getHours() / 2),
    proc: (proc || 'unknown').toLowerCase(),
    daytype: dow === 0 || dow === 6 ? 'we' : 'wd',
  };
}

function build(events, now = Date.now()) {
  const g = { pos: 0, neg: 0 };
  const tab = {};
  for (const f of FEATURES) tab[f] = {};
  for (const e of events) {
    const w = OUTCOME_WEIGHTS[e.outcome];
    if (!w || !e.ctx) continue;
    const decay = Math.pow(0.5, Math.max(0, now - e.t) / DAY / HALF_LIFE_DAYS);
    const p = w.pos * decay, n = w.neg * decay;
    g.pos += p; g.neg += n;
    for (const f of FEATURES) {
      const v = e.ctx[f];
      if (v == null) continue;
      const cell = tab[f][v] || (tab[f][v] = { pos: 0, neg: 0 });
      cell.pos += p; cell.neg += n;
    }
  }
  return { g, tab };
}

const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const clampP = (p) => Math.min(0.995, Math.max(0.005, p));

// ---- Beta 采样（Marsaglia–Tsang Gamma 采样） ----
function randn() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function gamma(k) {
  if (k < 1) return gamma(k + 1) * Math.pow(Math.random(), 1 / k);
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = randn(); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function betaSample(a, b) {
  const x = gamma(a), y = gamma(b);
  return x / (x + y);
}

/**
 * 预测给定情境下的接受概率。
 * @param {object} model   build() 的结果
 * @param {object} ctx     contextOf() 的结果
 * @param {boolean} sample 是否做汤普森采样（决策时 true，展示时 false）
 */
function predict(model, ctx, sample = false) {
  const a0 = 2 + model.g.pos, b0 = 2 + model.g.neg;
  const pgMean = a0 / (a0 + b0);
  const pg = clampP(sample ? betaSample(a0, b0) : pgMean);
  let L = logit(pg);
  const parts = [];
  for (const f of FEATURES) {
    const cell = model.tab[f][ctx[f]] || { pos: 0, neg: 0 };
    const a = PRIOR_K * pgMean + cell.pos, b = PRIOR_K * (1 - pgMean) + cell.neg;
    const pf = clampP(sample ? betaSample(a, b) : a / (a + b));
    const delta = FEATURE_WEIGHT * (logit(pf) - logit(clampP(pgMean)));
    L += delta;
    parts.push({ feature: f, value: ctx[f], p: a / (a + b), n: cell.pos + cell.neg, delta });
  }
  return { p: sigmoid(L), global: pgMean, parts };
}

/** 打扰敏感度（0 = 很愿意被打扰 … 1 = 非常怕打扰）映射为弹出阈值 */
function thresholdFor(sensitivity) {
  return 0.18 + 0.45 * Math.min(1, Math.max(0, sensitivity));
}

function decide(events, ctx, sensitivity, now = Date.now()) {
  const model = build(events, now);
  const sampled = predict(model, ctx, true);
  const mean = predict(model, ctx, false);
  const th = thresholdFor(sensitivity);
  return { show: sampled.p >= th, p: mean.p, sampledP: sampled.p, threshold: th, parts: mean.parts };
}

/** 给“时机洞察”页面用的汇总 */
function insights(events, now = Date.now()) {
  const model = build(events, now);
  const byHour = Array.from({ length: 24 }, () => ({ pos: 0, neg: 0, n: 0 }));
  const byTrigger = {}, byProc = {};
  const raw = { answered: 0, dismissed: 0, snoozed: 0, timeout: 0, unseen: 0 };
  for (const e of events) {
    if (raw[e.outcome] != null) raw[e.outcome]++;
    const w = OUTCOME_WEIGHTS[e.outcome];
    if (!w || e.outcome === 'more' || !e.ctx) continue;
    const h = new Date(e.t).getHours();
    const acc = e.outcome === 'answered' ? 1 : 0;
    byHour[h].n++; byHour[h].pos += acc; byHour[h].neg += 1 - acc;
    const t = byTrigger[e.ctx.trigger] || (byTrigger[e.ctx.trigger] = { pos: 0, n: 0 });
    t.n++; t.pos += acc;
    const p = byProc[e.ctx.proc] || (byProc[e.ctx.proc] = { pos: 0, n: 0 });
    p.n++; p.pos += acc;
  }
  const procList = Object.entries(byProc)
    .map(([proc, v]) => ({ proc, n: v.n, rate: (v.pos + 1) / (v.n + 2) }))
    .filter((x) => x.n >= 2);
  const a0 = 2 + model.g.pos, b0 = 2 + model.g.neg;
  return {
    overall: a0 / (a0 + b0),
    byHour: byHour.map((h) => ({ n: h.n, rate: h.n ? h.pos / h.n : null })),
    byTrigger: Object.fromEntries(Object.entries(byTrigger).map(([k, v]) => [k, { n: v.n, rate: v.pos / v.n }])),
    goodApps: procList.filter((x) => x.rate >= 0.5).sort((a, b) => b.rate - a.rate || b.n - a.n).slice(0, 6),
    badApps: procList.filter((x) => x.rate < 0.5).sort((a, b) => a.rate - b.rate || b.n - a.n).slice(0, 6),
    raw,
    total: events.filter((e) => OUTCOME_WEIGHTS[e.outcome] && e.outcome !== 'more').length,
  };
}

module.exports = { contextOf, build, predict, decide, insights, thresholdFor, betaSample, OUTCOME_WEIGHTS };
