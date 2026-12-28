// node --test tests/productive_budget_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/productive/productive.js');
const fake = 'data:text/javascript,' + encodeURIComponent(`
  const deal = (id, name, date, end_date) => ({ id, type: 'deals', attributes: { name, date, end_date } });
  const deals = [deal('1', 'Acme - Ledger', '2026-12-03', '2026-12-16'), deal('2', 'Acme - Ledger', '2026-12-17', '2026-12-30'),
    deal('3', 'Acme - Ledger support', '2026-12-28', null), deal('4', 'Knowledge', '2026-01-01', null)];
  globalThis.fetch = async (url, o = {}) => {
    url = decodeURIComponent(String(url));
    if ((o.method || 'GET') !== 'GET') console.error('SENT ' + o.body);
    const one = (url.match(/services\\/(\\d)/) || [])[1];
    if (one) return new Response(JSON.stringify({ data: { id: one + '0', type: 'services', attributes: { name: 'Development' } },
      included: [deals[one - 1]] }), { status: 200, headers: { 'content-type': 'application/json' } });
    const on = (url.match(/deal_id\\]=(\\d+)/) || [])[1];
    const data = url.includes('/deals') ? deals
      : [['0', 'Development'], ['1', 'Design'], ['2', 'Design review']].map(([n, name]) => ({ id: on + n, type: 'services', attributes: { name } }));
    return new Response(JSON.stringify({ data, included: [], meta: { total_pages: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };`);
const log = (budget, date, service = 'develop') => spawnSync('node', ['--import', fake, cli, 'log', ...(budget ? ['--budget', budget] : []), '--service', service,
  '--time', '8h', '--date', date], { encoding: 'utf8', env: { ...process.env, PRODUCTIVE_TOKEN: 'x', PRODUCTIVE_ORG_ID: '1', PRODUCTIVE_PERSON_ID: '9' } });
const picks = (r, id) => { assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, new RegExp('service +' + id + ' ')); assert.doesNotMatch(r.stderr, /SENT/); };

test('each day goes to the budget that covers it, though both are open', () => {
  picks(log('acme - ledger', '2026-12-16'), 10);
  picks(log('acme - ledger', '2026-12-17'), 20);
});
test('a budget without an end covers any later day', () => picks(log('knowledge', '2026-12-28'), 40));
test('an exact service name wins over a longer one', () => picks(log('knowledge', '2026-12-28', 'Design'), 41));
test('no budget for the day stops and lists the open ones', () => {
  const r = log('1', '2026-12-28');
  assert.equal(r.status, 2); assert.match(r.stderr, /covers 2026-12-28[\s\S]*2026-12-03 to 2026-12-16/);
});
test('different budgets for the same day are a question, not a guess', () => {
  const r = log('acme - ledger', '2026-12-28');
  assert.equal(r.status, 2); assert.match(r.stderr, /several/);
});
test('a service id from an earlier budget is refused in the dry run, a current one passes', () => {
  const r = log(null, '2026-12-28', '10');
  assert.equal(r.status, 2); assert.match(r.stderr, /2026-12-03 to 2026-12-16[\s\S]*--budget "Acme - Ledger"/);
  picks(log(null, '2026-12-28', '20'), 20);
});
