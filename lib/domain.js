'use strict';
// The math. Everything the page shows is computed here from the merchant's tests, revenue and a grouping of tests by lever.
// The method follows "count your wins from the low end": use the low end of each 95% range, count each winner only from
// the day it went live (and only until it was turned off), apply each lift only to the share of revenue it reached, and
// in each group of tests that pull the same lever count only the largest winner. The result is a range, not one number.
const S = require('./sample');

const DAY = 864e5, STALE_DAYS = 300, SHORT_DAYS = 14, HOLDBACK_SHARE = 20;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- parsing ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false; text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(x => x !== ''));
}
const norm = h => String(h).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const COLS = {
  id: ['id', 'test id', 'test'], name: ['name', 'test name', 'title', 'experiment'], type: ['type', 'test type', 'kind', 'category'],
  page: ['page', 'target', 'funnel step', 'location', 'targeting'], lever: ['lever', 'group'],
  started: ['started', 'start', 'start date', 'started on'], ended: ['ended', 'end', 'end date', 'ended on'],
  lift: ['lift', 'rpv lift', 'lift pct', 'reported lift', 'revenue per visitor lift'], low: ['low', 'lift low', 'lower', 'ci low', 'low end', 'range low'],
  high: ['high', 'lift high', 'upper', 'ci high', 'high end', 'range high'], profit_low: ['profit low', 'ppv low', 'profit lift low'],
  reach: ['reach', 'audience share', 'revenue share', 'share of revenue'], rolled_out: ['rolled out', 'shipped', 'live since', 'rollout date', 'rolled out on'],
  reverted: ['reverted', 'reverted on', 'turned off', 'switched off'], notes: ['notes', 'note', 'comment'],
};
function headerMap(head) {
  const h = head.map(norm), m = {};
  Object.entries(COLS).forEach(([k, names]) => { const i = h.findIndex(x => names.includes(x)); if (i >= 0) m[k] = i; });
  return m;
}
const num = v => { if (v === undefined || v === null) return null; const s = String(v).replace(/[$,%\s]/g, ''); if (s === '' || !/^[-+]?\d*\.?\d+$/.test(s)) return null; return parseFloat(s); };
function dayOf(v) {
  const m = String(v || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (!m) return null;
  const d = Date.UTC(+m[1], +m[2] - 1, +m[3]); return isNaN(d) || new Date(d).getUTCDate() !== +m[3] ? null : d / DAY;
}
const ymd = d => new Date(d * DAY).toISOString().slice(0, 10);
const nice = d => { const x = new Date(d * DAY); return MONTHS[x.getUTCMonth()] + ' ' + x.getUTCDate() + ', ' + x.getUTCFullYear(); };
const YES = /^(y|yes|true|shipped|live|1)$/i, NO = /^(n|no|false|not shipped|0|)$/i;

function readTests(text) {
  const rows = parseCSV(text); if (rows.length < 2) return { error: 'The tests file needs a header row and at least one test.' };
  const m = headerMap(rows[0]), need = ['name', 'lift', 'low', 'high'].filter(k => m[k] === undefined);
  if (need.length) return { error: 'The tests file is missing ' + need.join(', ') + ' (each lift with the low and high end of its 95% range). Columns found: ' + rows[0].join(', ') + '.' };
  const tests = [], problems = [], seen = new Set();
  rows.slice(1).forEach((r, i) => {
    const g = k => (m[k] === undefined ? '' : (r[m[k]] || ''));
    let id = g('id') || ('T' + String(i + 1).padStart(2, '0')); if (seen.has(id)) { problems.push('Row ' + (i + 2) + ' repeats the id ' + id + ', so it was skipped.'); return; } seen.add(id);
    const t = { id, name: (g('name') || id).slice(0, 120), type: (g('type') || 'other').toLowerCase().slice(0, 30), page: g('page').slice(0, 80), lever: g('lever').slice(0, 80), notes: g('notes').slice(0, 200),
      started: dayOf(g('started')), ended: dayOf(g('ended')), lift: num(g('lift')), low: num(g('low')), high: num(g('high')), profitLow: num(g('profit_low')), reach: num(g('reach')), rolledOut: null, rolledGuess: false, reverted: dayOf(g('reverted')) };
    if (t.lift === null || t.low === null || t.high === null || !(t.low <= t.lift && t.lift <= t.high)) { problems.push(t.id + ' (' + t.name + ') has no readable lift and range, so it was left out. What were its lift and 95% range?'); return; }
    if (t.reach !== null) { if (t.reach > 1) t.reach /= 100; if (t.reach <= 0 || t.reach > 1) t.reach = null; }
    const ro = g('rolled_out');
    if (dayOf(ro) !== null) t.rolledOut = dayOf(ro);
    else if (YES.test(ro)) { t.rolledGuess = true; t.rolledOut = t.ended !== null ? t.ended + 1 : null; }
    else if (!NO.test(ro)) problems.push(t.id + ' has a rollout value "' + ro.slice(0, 30) + '" that is not a date, so it was treated as not shipped. When did it go live?');
    if (g('reverted') && t.reverted === null) problems.push(t.id + ' has a turned-off value that is not a date, so it was treated as still live.');
    tests.push(t);
  });
  if (!tests.length) return { error: 'No test in the file had a readable lift and range.' };
  return { tests, problems };
}

function readRevenue(text) {
  const rows = parseCSV(text); if (rows.length < 2) return { error: 'The revenue file needs a header row and at least one month.' };
  const months = [], problems = [];
  rows.slice(1).forEach((r, i) => {
    const mm = String(r[0] || '').match(/^(\d{4})-(\d{1,2})/), v = num(r[1]);
    if (!mm || v === null || v < 0 || +mm[2] < 1 || +mm[2] > 12) { problems.push('Revenue row ' + (i + 2) + ' ("' + r.join(',').slice(0, 40) + '") was not read. Months look like 2026-03.'); return; }
    const y = +mm[1], mo = +mm[2], start = Date.UTC(y, mo - 1, 1) / DAY, next = Date.UTC(y, mo, 1) / DAY;
    months.push({ key: y + '-' + String(mo).padStart(2, '0'), start, days: next - start, revenue: v });
  });
  months.sort((a, b) => a.start - b.start);
  for (let i = 1; i < months.length; i++) if (months[i].start !== months[i - 1].start + months[i - 1].days) return { error: 'The revenue months must be consecutive, with no gaps or repeats (' + months[i - 1].key + ' then ' + months[i].key + ').' };
  if (!months.length) return { error: 'No month in the revenue file could be read.' };
  if (months.length > 36) return { error: 'Use at most 36 months of revenue.' };
  return { months, problems };
}

function prepare(body) {
  body = body || {};
  const testsText = typeof body.tests === 'string' && body.tests.trim() ? body.tests : S.TESTS;
  const revText = typeof body.revenue === 'string' && body.revenue.trim() ? body.revenue : S.REVENUE;
  const T = readTests(testsText); if (T.error) return { error: T.error };
  const R = readRevenue(revText); if (R.error) return { error: R.error };
  if (T.tests.length > 200) return { error: 'Use at most 200 tests.' };
  const isSample = testsText === S.TESTS && revText === S.REVENUE;
  const months = R.months, start = months[0].start, end = months[months.length - 1].start + months[months.length - 1].days - 1;
  const target = num(body.target), merchant = String(body.merchant || (isSample ? S.MERCHANT : 'the store')).slice(0, 80);
  return { ctx: { tests: T.tests, months, start, end, merchant, target: target !== null && target > 0 ? target : (isSample && body.target === undefined ? S.TARGET : null), problems: T.problems.concat(R.problems), isSample } };
}

// ---------- groups ----------
// Takes a proposed grouping ({lever, test_ids, why}) and returns a clean one: unknown ids and repeats are rejected,
// and every test not placed in a group becomes a group of its own.
function resolveGroups(ctx, proposed) {
  const ids = new Map(ctx.tests.map(t => [t.id.toLowerCase(), t.id])), used = new Set(), groups = [], rejected = [];
  (Array.isArray(proposed) ? proposed : []).slice(0, 100).forEach((g, gi) => {
    if (!g || typeof g !== 'object') return;
    const lever = String(g.lever || 'Group ' + (gi + 1)).slice(0, 60), members = [];
    (Array.isArray(g.test_ids) ? g.test_ids : []).forEach(raw => {
      const id = ids.get(String(raw).trim().toLowerCase());
      if (!id) { rejected.push('"' + String(raw).slice(0, 20) + '" in ' + lever + ' is not a test id in the file.'); return; }
      if (used.has(id)) { rejected.push(id + ' was placed in two groups; it stays in the first.'); return; }
      used.add(id); members.push(id);
    });
    if (members.length) groups.push({ lever, test_ids: members, why: String(g.why || '').slice(0, 240), auto: false });
  });
  ctx.tests.forEach(t => { if (!used.has(t.id)) groups.push({ lever: t.name, test_ids: [t.id], why: '', auto: true }); });
  return { groups, rejected };
}
// Without the agent: tests share a group when the file gives the same lever, or failing that the same page.
function ruleGroups(ctx) {
  const by = new Map();
  ctx.tests.forEach(t => { const k = norm(t.lever || t.page || t.id); if (!by.has(k)) by.set(k, { lever: t.lever || t.page || t.name, test_ids: [], why: t.lever ? 'Same lever in the file.' : 'Same page in the file.' }); by.get(k).test_ids.push(t.id); });
  return [...by.values()].filter(g => g.test_ids.length > 1);
}

// ---------- the ledger ----------
const isWin = t => t.low > 0, isLoss = t => t.high < 0;
function liveSpan(t, ctx) {
  if (t.rolledOut === null) return null;
  const from = Math.max(t.rolledOut, ctx.start), to = Math.min(t.reverted !== null ? t.reverted : ctx.end + 1, ctx.end + 1);
  return to > from ? { from, to } : { from, to: from };
}
// Revenue a set of live changes added, day by day. Observed revenue already includes them, so the added part of a day's
// revenue is rev * (1 - 1/F), where F multiplies (1 + reach * lift) over the changes live that day. Within a group of tests
// that pull the same lever, only the largest live winner counts on each day. Credit is split by each change's share.
function added(ctx, groups) {
  const per = {}, w0 = ctx.end - 89; let total = 0, last90 = 0;
  groups.forEach(g => g.forEach(x => (per[x.t.id] = { total: 0, last90: 0, days: 0 })));
  const spans = new Map(); groups.forEach(g => g.forEach(x => spans.set(x.t.id, liveSpan(x.t, ctx))));
  ctx.months.forEach(m => {
    const rev = m.revenue / m.days;
    for (let d = m.start; d < m.start + m.days; d++) {
      const on = [];
      groups.forEach(g => { let best = null; g.forEach(x => { const sp = spans.get(x.t.id); if (!sp || d < sp.from || d >= sp.to) return; const e = x.t.reach * x.lift / 100; if (!best || e > best.e) best = { x, e }; }); if (best) on.push(best); });
      if (!on.length) continue;
      const F = on.reduce((p, o) => p * (1 + o.e), 1), sum = on.reduce((s, o) => s + o.e, 0), add = rev * (1 - 1 / F);
      total += add; if (d >= w0) last90 += add;
      on.forEach(o => { const r = per[o.x.t.id]; r.total += add * o.e / sum; r.days++; if (d >= w0) r.last90 += add * o.e / sum; });
    }
  });
  return { total, last90, per };
}
// What a set of changes is worth over a year of this store's revenue if all are live the whole time.
function runRate(ctx, items) {
  const yearRev = ctx.months.reduce((s, m) => s + m.revenue, 0) * 12 / ctx.months.length;
  const F = items.reduce((p, x) => p * (1 + x.t.reach * x.lift / 100), 1); return yearRev * (1 - 1 / F);
}

function ledger(ctx, proposed) {
  const rg = resolveGroups(ctx, proposed), byId = new Map(ctx.tests.map(t => [t.id, t]));
  const revenue = ctx.months.reduce((s, m) => s + m.revenue, 0);
  const shippedWin = t => isWin(t) && t.rolledOut !== null && t.reach !== null && liveSpan(t, ctx).to > liveSpan(t, ctx).from;
  const lowGroups = [];
  rg.groups.forEach(g => { const wins = g.test_ids.map(id => byId.get(id)).filter(shippedWin); g.shippedWins = wins.map(t => t.id); if (wins.length) lowGroups.push(wins.map(t => ({ t, lift: t.low }))); });
  const low = added(ctx, lowGroups), high = added(ctx, ctx.tests.filter(shippedWin).map(t => [{ t, lift: t.lift }]));
  const liveAtEnd = t => { const sp = liveSpan(t, ctx); return !!sp && sp.to === ctx.end + 1 && sp.to > sp.from; };
  // What is live at the end of the period: in each group, the largest winner still live.
  const rateItems = lowGroups.map(g => g.filter(x => liveAtEnd(x.t)).sort((a, b) => b.t.reach * b.lift - a.t.reach * a.lift)[0]).filter(Boolean), rate = runRate(ctx, rateItems);
  const winners = ctx.tests.filter(isWin), naivePct = winners.reduce((s, t) => s + t.lift, 0);
  const groupOf = id => rg.groups.find(g => g.test_ids.includes(id));
  const rivals = t => groupOf(t.id).shippedWins.filter(x => x !== t.id);
  const rows = ctx.tests.map(t => {
    const sp = liveSpan(t, ctx), days = sp ? sp.to - sp.from : 0, ran = t.started !== null && t.ended !== null ? t.ended - t.started + 1 : null;
    let status, why;
    if (isLoss(t)) { status = 'lost'; why = 'Lost to control.'; }
    else if (!isWin(t)) { status = t.rolledOut !== null ? 'no clear win, shipped' : 'no clear result'; why = 'Its range runs from ' + pc(t.low) + ' to ' + pc(t.high) + ', so it may have done nothing' + (t.rolledOut !== null ? '. Shipped anyway, so it counts as nothing.' : '.'); }
    else if (t.rolledOut === null) { status = 'not shipped'; why = 'Won, but was never shipped, so it added nothing.'; }
    else if (t.reach === null) { status = 'reach unknown'; why = 'Not counted: the file does not say what share of revenue it reached.'; }
    else if (!days) { status = 'not live in period'; why = 'Was not live during these months.'; }
    else {
      const cd = low.per[t.id] ? low.per[t.id].days : 0, base = 'Low end ' + pc(t.low) + ' on the ' + Math.round(t.reach * 100) + '% of revenue it reached';
      if (!cd) { status = 'overlapped'; why = 'Pulls the same lever as ' + rivals(t).join(', ') + '. A larger win on that lever was live every day this one was, so it adds nothing on top.'; }
      else if (cd < days) { status = 'counted part-time'; why = base + ', for ' + cd + ' of its ' + days + ' live days. On the other days a larger win on the same lever (' + rivals(t).join(', ') + ') was live, so only that one counts.'; }
      else { status = 'counted'; why = base + ', for the ' + days + ' days it was live' + (t.reverted !== null && t.reverted <= ctx.end ? ' (turned off ' + nice(t.reverted) + ')' : '') + '.'; }
    }
    return { id: t.id, name: t.name, type: t.type, page: t.page, lift: t.lift, low: t.low, high: t.high, reach: t.reach, liveDays: days, ranDays: ran, status, why,
      lowAdded: low.per[t.id] ? low.per[t.id].total : 0, highAdded: high.per[t.id] ? high.per[t.id].total : 0 };
  });

  const flags = [], questions = ctx.problems.map(p => ({ question: p, from: 'file' }));
  ctx.tests.forEach(t => {
    const sp = liveSpan(t, ctx), ran = t.started !== null && t.ended !== null ? t.ended - t.started + 1 : null;
    if (isWin(t) && t.rolledOut === null && t.reach !== null) { const v = runRate(ctx, [{ t, lift: t.low }]); flags.push({ kind: 'not shipped', test: t.id, value: v, text: t.id + ' (' + t.name + ') won but was never shipped. Live, it would be worth at least ' + money(v) + ' a year.' }); }
    if (!isWin(t) && !isLoss(t) && t.rolledOut !== null) flags.push({ kind: 'no clear win', test: t.id, text: t.id + ' (' + t.name + ') was shipped though its range crosses zero (' + pc(t.low) + ' to ' + pc(t.high) + '). It may be doing nothing.' });
    if (isWin(t) && t.rolledOut !== null && t.profitLow !== null && t.profitLow <= 0) flags.push({ kind: 'profit flat', test: t.id, text: t.id + ' (' + t.name + ') won on revenue, but profit per visitor may have fallen (low end ' + pc(t.profitLow) + '). The extra revenue may cost more than it earns.' });
    if (isWin(t) && ran !== null && ran < SHORT_DAYS) flags.push({ kind: 'short test', test: t.id, text: t.id + ' (' + t.name + ') ran ' + ran + ' days, under two full weeks, so its lift may lean on a few unusual days.' });
    if (shippedWin(t) && liveAtEnd(t) && ctx.end + 1 - t.rolledOut >= STALE_DAYS) flags.push({ kind: 'may have faded', test: t.id, text: t.id + ' (' + t.name + ') has been live ' + (ctx.end + 1 - t.rolledOut) + ' days without a re-check. The shoppers it won over may not be the ones you have now.' });
    if (isWin(t) && t.reverted !== null && t.reverted <= ctx.end) flags.push({ kind: 'turned off', test: t.id, text: t.id + ' (' + t.name + ') was turned off on ' + nice(t.reverted) + ', so it counts only until then.' + (t.notes ? ' Note: ' + t.notes : '') });
    if (isWin(t) && t.reach === null) questions.push({ question: 'What share of revenue did ' + t.id + ' (' + t.name + ') reach? Without it, the win is not counted.', from: 'reach' });
    if (t.rolledGuess) questions.push({ question: 'On what date did ' + t.id + ' go live? It was counted from the day after its test ended.', from: 'date' });
  });
  rg.groups.filter(g => g.shippedWins.length > 1).forEach(g => flags.push({ kind: 'overlap', test: g.shippedWins[0], text: g.shippedWins.join(', ') + ' pull the same lever (' + g.lever + '). On each day only the largest of them that was live is counted.' }));

  // One holdback check: the counted, still-live winner the run rate leans on most.
  let holdback = null;
  if (ctx.tests.some(t => shippedWin(t) && liveAtEnd(t) && low.per[t.id] && low.per[t.id].total > 0)) {
    const best = ctx.tests.filter(t => shippedWin(t) && liveAtEnd(t) && low.per[t.id] && low.per[t.id].total > 0).map(t => ({ t, v: runRate(ctx, [{ t, lift: t.low }]), year: low.per[t.id].total })).sort((a, b) => b.year - a.year)[0], t = best.t;
    holdback = t.type === 'price'
      ? { test: t.id, name: t.name, share: null, value: best.year, text: t.id + ' (' + t.name + ') is the live win the year leans on most (at least ' + money(best.year) + ' this period). Its price is already the store price, so checking it means a new price test against the old price.' }
      : { test: t.id, name: t.name, share: HOLDBACK_SHARE, value: best.year, text: 'Switch ' + t.id + ' (' + t.name + ') off for ' + HOLDBACK_SHARE + '% of shoppers once the store is open for changes again. The year leans on it most of the wins still live (at least ' + money(best.year) + ' this period). If the group without it does as well, the win has faded or was smaller than its test showed. A smaller group needs longer to reach enough orders.' };
  }
  const target = ctx.target ? { target: ctx.target, last90: low.last90, gap: Math.max(0, ctx.target - low.last90), met: low.last90 >= ctx.target } : null;
  const notShipped = flags.filter(f => f.kind === 'not shipped').reduce((s, f) => s + f.value, 0);
  return {
    merchant: ctx.merchant, period: { from: ymd(ctx.start), to: ymd(ctx.end), label: 'the ' + ctx.months.length + ' months to ' + nice(ctx.end), months: ctx.months.length },
    revenue, naive: { pct: naivePct, dollars: revenue * naivePct / 100, winners: winners.length },
    low: { dollars: low.total, pct: low.total / revenue * 100, last90: low.last90 }, high: { dollars: high.total, pct: high.total / revenue * 100 }, runRate: rate, notShipped,
    counts: { tests: ctx.tests.length, winners: winners.length, shipped: ctx.tests.filter(shippedWin).length, counted: Object.values(low.per).filter(x => x.days > 0).length, notShipped: flags.filter(f => f.kind === 'not shipped').length, lost: ctx.tests.filter(isLoss).length },
    rows, groups: rg.groups.map(g => ({ lever: g.lever, test_ids: g.test_ids, why: g.why, auto: g.auto })), flags, holdback, target, questions, rejected: rg.rejected,
  };
}

// ---------- formatting and the number check ----------
function money(v) { v = Math.round(v); const a = Math.abs(v); if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M'; if (a >= 1e4) return '$' + (Math.round(v / 100) * 100).toLocaleString('en-US'); return '$' + (Math.round(v / 10) * 10).toLocaleString('en-US'); }
function share(v) { return (Math.round(v * 10) / 10).toFixed(1) + '%'; }
function pc(v) { return (v > 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(1) + '%'; }
const r1 = v => Math.round(v * 10) / 10;

// The figures a summary may quote, with what each one is.
function figures(L) {
  const f = [['Sum of reported lifts of the ' + L.counts.winners + ' winners', pc(L.naive.pct)], ['Revenue in the period', money(L.revenue)],
    ['Added at the low end (cautious)', money(L.low.dollars)], ['Low end as a share of revenue', share(L.low.pct)], ['Added if every shipped win held at its reported size', money(L.high.dollars)],
    ['High end as a share of revenue', share(L.high.pct)], ['Yearly worth of what is live now, low end', money(L.runRate)], ['Added in the last 90 days, low end', money(L.low.last90)]];
  if (L.target) { f.push(['90-day target', money(L.target.target)]); if (!L.target.met) f.push(['Short of the target by', money(L.target.gap)]); }
  if (L.notShipped) f.push(['Yearly worth of winners never shipped, low end', money(L.notShipped)]);
  if (L.holdback) { f.push(['Holdback test: ' + L.holdback.test + ', what it added this period at the low end', money(L.holdback.value)]); if (L.holdback.share) f.push(['Holdback share of shoppers', L.holdback.share + '%']); }
  Object.entries(L.counts).forEach(([k, v]) => f.push(['Count: ' + k, String(v)]));
  return f.map(([what, value]) => ({ what, value }));
}
const MONTH_RE = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
// Returns the numbers in a text that no figure, test or date supports.
function unsupported(text, L, ctx) {
  let s = String(text || '');
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(new RegExp('\\b' + MONTH_RE + '\\s+\\d{1,2}(?:st|nd|rd|th)?\\b', 'gi'), ' ').replace(/\bT\d+\b/g, ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ');
  const moneyV = [L.revenue, L.naive.dollars, L.low.dollars, L.high.dollars, L.runRate, L.low.last90, L.notShipped].concat(L.target ? [L.target.target, L.target.gap] : [], L.holdback ? [L.holdback.value] : [], L.flags.filter(f => f.value).map(f => f.value), L.rows.flatMap(r => [r.lowAdded, r.highAdded]));
  const pctV = [L.naive.pct, L.low.pct, L.high.pct].concat(ctx.tests.flatMap(t => (t.name.match(/\d+(?:\.\d+)?(?=\s*%)/g) || []).map(Number)), ctx.tests.flatMap(t => [t.lift, t.low, t.high, t.profitLow, t.reach !== null ? t.reach * 100 : null]).filter(v => v !== null), L.holdback && L.holdback.share ? [L.holdback.share] : []);
  const plain = new Set(['90', '95', '12'].concat(Object.values(L.counts).map(String), L.rows.map(r => String(r.liveDays)), L.rows.filter(r => r.ranDays).map(r => String(r.ranDays)), [String(L.period.months)], L.holdback && L.holdback.share ? [String(L.holdback.share)] : [], ctx.tests.flatMap(t => (t.name.match(/\d+(?:\.\d+)?/g) || []))));
  const nameMoney = ctx.tests.flatMap(t => (t.name.match(/\$\d[\d,]*/g) || []).map(x => num(x)));
  const bad = [], re = /([-+]?)(\$?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|[kKmM]\b|million\b|thousand\b)?/g; let m;
  while ((m = re.exec(s))) {
    const tok = m[0].trim(), isMoney = !!m[2], unit = (m[4] || '').toLowerCase(), raw = m[3].replace(/,/g, ''), v = parseFloat(raw), dec = (raw.split('.')[1] || '').length;
    if (unit === '%') { const sign = m[1] === '-' ? -1 : 1; if (!pctV.some(p => r1(Math.abs(p)).toFixed(dec) === v.toFixed(dec) || Math.abs(p).toFixed(dec) === v.toFixed(dec) || (sign < 0 && p < 0 && Math.abs(p).toFixed(dec) === v.toFixed(dec)))) bad.push(tok); continue; }
    if (isMoney || unit) {
      const mult = unit === 'm' || unit === 'million' ? 1e6 : unit === 'k' || unit === 'thousand' ? 1e3 : 1, val = v * mult;
      if (nameMoney.includes(val)) continue;
      const ok = moneyV.some(x => { if (!x) return false; if (mult > 1) return (x / mult).toFixed(dec) === v.toFixed(dec) || Math.round(x / mult) === v; const z = (raw.match(/0+$/) || [''])[0].length; const step = Math.pow(10, Math.min(z, 6)); return Math.abs(Math.round(x / step) * step - val) < 1 || Math.abs(x - val) <= Math.max(1, x * 0.002); });
      if (!ok) bad.push(tok); continue;
    }
    if (!plain.has(raw) && !(v >= 1 && v <= 3 && dec === 0)) bad.push(tok);
  }
  return bad;
}
function codeSummary(L) {
  const s = [];
  s.push('Over ' + L.period.label + ', your ' + L.counts.winners + ' winning tests add up to ' + pc(L.naive.pct) + ' if you sum their reported lifts. That sum is more than the store kept: some wins pull the same lever, some reached only part of your shoppers, some went live late or were turned off, and each lift is the middle of a range.');
  s.push('Counting from the low ends, the program added at least ' + money(L.low.dollars) + ' (' + share(L.low.pct) + ' of revenue), and up to ' + money(L.high.dollars) + ' if every shipped win held at its reported size. What is live now is worth at least ' + money(L.runRate) + ' a year.');
  if (L.target) s.push('In the last 90 days it added at least ' + money(L.low.last90) + ' against the ' + money(L.target.target) + ' target' + (L.target.met ? ', so the target is met at the low end.' : ', short by ' + money(L.target.gap) + ' at the low end.'));
  const ns = L.flags.filter(f => f.kind === 'not shipped').sort((a, b) => b.value - a.value)[0];
  const next = []; if (ns) next.push('ship ' + ns.test + ' (' + L.rows.find(r => r.id === ns.test).name + '), worth at least ' + money(ns.value) + ' a year'); if (L.holdback) next.push((L.holdback.share ? 'switch ' + L.holdback.test + ' (' + L.holdback.name + ') off for ' + L.holdback.share + '% of shoppers to confirm it still earns' : 'recheck ' + L.holdback.test + ' (' + L.holdback.name + ') with a new price test'));
  if (next.length) s.push('Next, we suggest you ' + next.join(', and ') + '.');
  return s.join(' ');
}
function ledgerCSV(L) {
  const q = v => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  return ['id,name,type,lift,low,high,reach,live_days,status,low_end_added,high_end_added,why'].concat(L.rows.map(r => [r.id, r.name, r.type, r.lift, r.low, r.high, r.reach === null ? '' : r.reach, r.liveDays, r.status, Math.round(r.lowAdded), Math.round(r.highAdded), r.why].map(q).join(','))).join('\n') + '\n';
}

// Builds the full result from a grouping. source: 'agent', 'sample' (stored grouping) or 'rules'.
function build(ctx, sub, source) {
  sub = sub || {};
  const L = ledger(ctx, sub.groups); L.source = source;
  const clean = v => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
  const code = codeSummary(L); let summary = clean(sub.summary).slice(0, 1400), summaryNote = '';
  if (summary) { const bad = unsupported(summary, L, ctx); if (bad.length) { summaryNote = 'The agent\'s summary quoted figures the ledger does not support (' + bad.slice(0, 5).join(', ') + '), so this summary is written from the ledger instead.'; summary = code; } }
  else summary = code;
  L.summary = summary; L.summaryNote = summaryNote;
  (Array.isArray(sub.questions) ? sub.questions : []).slice(0, 8).forEach(x => { const q = clean(x && typeof x === 'object' ? x.question : x).slice(0, 300); if (q) L.questions.push({ question: q, from: 'agent' }); });
  L.figures = figures(L); L.csv = ledgerCSV(L);
  return L;
}
function base(ctx) {
  if (ctx.isSample) { const L = build(ctx, { groups: S.GROUPS }, 'sample'); return L; }
  return build(ctx, { groups: ruleGroups(ctx) }, 'rules');
}
module.exports = { share, parseCSV, readTests, readRevenue, prepare, resolveGroups, ruleGroups, ledger, build, base, figures, unsupported, codeSummary, money, pc, dayOf, nice };
