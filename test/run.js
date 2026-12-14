'use strict';
const assert = require('assert'); const D = require('../lib/domain'); const S = require('../lib/sample'); const fs = require('fs');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, tol) => assert(Math.abs(a - b) <= (tol || 1), a + ' is not ' + b);
const CTX = D.prepare({}).ctx, OUT = D.base(CTX), row = (L, id) => L.rows.find(r => r.id === id);
const HEAD = 'id,name,type,page,started,ended,lift,low,high,reach,rolled_out,reverted\n';
// One flat month of 30 days at $30,000 ($1,000 a day) makes the expected numbers easy to work by hand.
const one = (rows, extra) => { const p = D.prepare(Object.assign({ tests: HEAD + rows.join('\n') + '\n', revenue: 'month,revenue\n2026-06,30000\n' }, extra || {})); if (p.error) throw new Error(p.error); return p.ctx; };

t('the sample reads cleanly: 14 tests, 12 months, nothing skipped', () => { assert.equal(CTX.tests.length, 14); assert.equal(CTX.months.length, 12); assert.equal(CTX.problems.length, 0); assert(CTX.isSample); assert.equal(OUT.source, 'sample'); });
t('a winner counts at its low end, on its reach, for the days it was live, and observed revenue is not double counted', () => {
  const c = one(['A,Banner,content,cart,2026-05-01,2026-05-20,5,2,8,0.5,2026-06-11,']); const L = D.ledger(c, []);
  // 20 days live at $1,000 a day, effect 0.5 * 2% = 1%: added = 20000 * (1 - 1/1.01)
  near(L.low.dollars, 20000 * (1 - 1 / 1.01), 0.01); near(L.high.dollars, 20000 * (1 - 1 / 1.025), 0.01); assert.equal(row(L, 'A').liveDays, 20); assert.equal(row(L, 'A').status, 'counted'); });
t('a turned-off winner counts only until it was turned off', () => { const L = D.ledger(one(['A,Price,price,pdp,2026-05-01,2026-05-20,5,2,8,1,2026-06-01,2026-06-11']), []); assert.equal(row(L, 'A').liveDays, 10); near(L.low.dollars, 10000 * (1 - 1 / 1.02), 0.01); });
t('in a group, only the largest live winner counts each day', () => {
  const c = one(['A,Threshold,shipping,cart,2026-04-01,2026-04-20,4,1,7,1,2026-06-01,', 'B,Progress bar,content,cart,2026-05-01,2026-05-20,3,2,4,1,2026-06-21,']);
  const L = D.ledger(c, [{ lever: 'Threshold', test_ids: ['A', 'B'] }]);
  near(L.low.dollars, 20000 * (1 - 1 / 1.01) + 10000 * (1 - 1 / 1.02), 0.01); assert.equal(row(L, 'A').status, 'counted part-time'); assert.equal(row(L, 'B').status, 'counted');
  const apart = D.ledger(c, []); assert(apart.low.dollars > L.low.dollars); assert.equal(apart.high.dollars, L.high.dollars); });
t('a winner fully covered by a larger win on the same lever adds nothing', () => {
  const L = D.ledger(one(['A,Big,shipping,cart,2026-04-01,2026-04-20,4,3,7,1,2026-06-01,', 'B,Small,content,cart,2026-05-01,2026-05-20,3,1,4,1,2026-06-10,']), [{ lever: 'x', test_ids: ['A', 'B'] }]);
  assert.equal(row(L, 'B').status, 'overlapped'); assert.equal(row(L, 'B').lowAdded, 0); });
t('two changes live together compound instead of adding', () => { const L = D.ledger(one(['A,a,content,x,,,4,2,6,1,2026-06-01,', 'B,b,content,y,,,4,3,6,1,2026-06-01,']), []); near(L.low.dollars, 30000 * (1 - 1 / (1.02 * 1.03)), 0.01); near(row(L, 'A').lowAdded + row(L, 'B').lowAdded, L.low.dollars, 0.01); });
t('losers, unclear results and unshipped winners add nothing', () => {
  const L = D.ledger(one(['A,lost,content,x,,,-2,-3,-1,1,,', 'B,unclear,content,y,,,1,-1,3,1,2026-06-01,', 'C,unshipped,offer,z,,,3,1,5,1,,']), []);
  assert.equal(L.low.dollars, 0); assert.equal(L.high.dollars, 0); assert.deepEqual(L.rows.map(r => r.status), ['lost', 'no clear win, shipped', 'not shipped']);
  assert(L.flags.some(f => f.kind === 'no clear win' && f.test === 'B')); const ns = L.flags.find(f => f.kind === 'not shipped'); near(ns.value, 30000 * 12 * (1 - 1 / 1.01), 0.01); });
t('the sum of lifts adds every winner, shipped or not', () => { assert.equal(Math.round(OUT.naive.pct * 10) / 10, 39.4); assert.equal(OUT.naive.winners, 12); });
t('on the sample the low end is far below the sum of lifts and the high end, in the right order', () => { assert(OUT.low.dollars < OUT.high.dollars && OUT.high.dollars < OUT.naive.dollars); assert.equal(D.money(OUT.low.dollars), '$105,100'); assert.equal(D.money(OUT.high.dollars), '$615,500'); assert.equal(D.money(OUT.naive.dollars), '$2.46M'); });
t('the stored grouping catches overlaps the page-only rules miss, so its low end is lower', () => { const rules = D.build(CTX, { groups: D.ruleGroups(CTX) }, 'rules'); assert(rules.low.dollars > OUT.low.dollars); assert.equal(D.money(rules.low.dollars), '$126,700'); });
t('the sample flags the unshipped grinder upsell, the shipped no-win, the profit risk, the short test, the turned-off price and the old popup', () => {
  const k = OUT.flags.map(f => f.kind + ':' + f.test);
  ['not shipped:T08', 'no clear win:T07', 'profit flat:T09', 'short test:T13', 'turned off:T11', 'may have faded:T01', 'overlap:T02'].forEach(x => assert(k.includes(x), x)); assert.equal(D.money(OUT.notShipped), '$61,800'); });
t('the holdback check picks the still-live win the year leans on most, and a price win gets a new price test instead', () => {
  assert.equal(OUT.holdback.test, 'T02'); assert.equal(OUT.holdback.share, 20);
  const L = D.ledger(one(['A,Price,price,pdp,,,6,3,9,1,2026-06-01,']), []); assert.equal(L.holdback.share, null); assert(/new price test/.test(L.holdback.text)); });
t('the 90-day figure counts only the last 90 days and compares to the target', () => {
  assert.equal(OUT.target.target, 60000); assert(!OUT.target.met); near(OUT.target.gap, 60000 - OUT.low.last90, 0.001);
  const L = D.ledger(one(['A,a,content,x,,,4,2,6,1,2026-06-01,'], { target: '100' }), []); assert(L.target.met); });
t('reach given as a percent or a share reads the same; a missing reach is not counted and is asked about', () => {
  const L = D.ledger(one(['A,a,content,x,,,4,2,6,50%,2026-06-01,', 'B,b,content,y,,,4,2,6,0.5,2026-06-01,', 'C,c,content,z,,,4,2,6,,2026-06-01,']), []);
  near(row(L, 'A').lowAdded, row(L, 'B').lowAdded, 0.01); assert.equal(row(L, 'C').status, 'reach unknown'); assert(L.questions.some(q => /share of revenue did C/.test(q.question))); });
t('a "yes" rollout with no date counts from the day after the test ended and asks for the date', () => { const L = D.ledger(one(['A,a,content,x,2026-06-01,2026-06-19,4,2,6,1,yes,']), []); assert.equal(row(L, 'A').liveDays, 11); assert(L.questions.some(q => /what date did A go live/.test(q.question))); });
t('grouping rejects unknown ids and repeats, and leaves the rest standing alone', () => { const g = D.resolveGroups(CTX, [{ lever: 'x', test_ids: ['T02', 't05', 'T99'] }, { lever: 'y', test_ids: ['T02', 'T03'] }]); assert.equal(g.rejected.length, 2); assert.deepEqual(g.groups[0].test_ids, ['T02', 'T05']); assert.equal(g.groups.length, 1 + 1 + 11); });
t('bad files get plain errors', () => {
  assert(/missing low, high/.test(D.prepare({ tests: 'name,lift\nA,3\n' }).error)); assert(/consecutive/.test(D.prepare({ revenue: 'month,revenue\n2026-01,1\n2026-03,2\n' }).error));
  const c = one(['A,a,content,x,,,4,5,6,1,2026-06-01,', 'B,b,content,x,,,4,2,6,1,soon,']); assert.equal(c.tests.length, 1); assert.equal(c.problems.length, 2); });
t('quoted CSV fields with commas and quotes read correctly', () => { const r = D.parseCSV('a,b\n"x, y","say ""hi"""\n'); assert.deepEqual(r[1], ['x, y', 'say "hi"']); });
t('the number check passes ledger figures, test-name numbers and dates, and catches invented ones', () => {
  assert.deepEqual(D.unsupported(OUT.summary, OUT, CTX), []);
  assert.deepEqual(D.unsupported('At least $105,100, about $105K, between Mar 2 and 2026-11-30, the $75 threshold and 10% off popup, 12 winners, +39.4%.', OUT, CTX), []);
  assert.deepEqual(D.unsupported('It added $250,000, or 12.5%, from 7 tests.', OUT, CTX), ['$250,000', '12.5%', '7']); });
t('a summary with an invented figure is replaced by one written from the ledger, with a note', () => { const L = D.build(CTX, { groups: S.GROUPS, summary: 'Your program added $400,000 this year.' }, 'agent'); assert.equal(L.summary, D.codeSummary(L)); assert(/\$400,000/.test(L.summaryNote)); });
t('the ledger CSV has one row per test', () => { assert.equal(OUT.csv.trim().split('\n').length, CTX.tests.length + 1); });
t('the demo files in the repo are the sample', () => { assert.equal(fs.readFileSync(__dirname + '/../demo/tests.csv', 'utf8'), S.TESTS); assert.equal(fs.readFileSync(__dirname + '/../demo/revenue.csv', 'utf8'), S.REVENUE); });
console.log(n + ' ledger tests passed');
