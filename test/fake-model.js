'use strict';
// Scripted stand-in for an OpenAI-compatible chat API, for tests. Not a real model.
// It reads the program, checks a grouping with an invented test id and a summary with an invented figure, then submits.
const S = require('../lib/sample'); const D = require('../lib/domain');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const groups = S.GROUPS.concat([{ lever: 'Made up', test_ids: ['T99'] }]);
const L = D.build(D.prepare({}).ctx, { groups: S.GROUPS }, 'x');
const summary = 'Your tests add up to ' + D.pc(L.naive.pct) + ', but counted from the low end the program added at least ' + D.money(L.low.dollars) + ' and up to ' + D.money(L.high.dollars) + '. The grinder upsell won and was never shipped; live, it would be worth at least ' + D.money(L.notShipped) + ' a year.';
const steps = [[call('a1', 'get_program', {})], [call('a2', 'check_ledger', { groups, summary: 'It added $250,000.' })], [call('a3', 'submit_ledger', { groups, summary, questions: ['Did the spend-$100 banner and the free gift run at the same time?'] })]];
function fetchImpl() {
  return async (url, o) => {
    const m = JSON.parse(o.body), nt = m.messages.filter(x => x.role === 'assistant').length;
    return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: steps[Math.min(nt, 2)] } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }) };
  };
}
module.exports = { fetchImpl, groups, summary };
