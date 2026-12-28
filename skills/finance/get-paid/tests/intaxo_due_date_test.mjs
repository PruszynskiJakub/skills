// node --test tests/intaxo_due_date_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/intaxo/intaxo.js');
const fake = (last) => 'data:text/javascript,' + encodeURIComponent(`
  const row = (columns, values) => Object.fromEntries(columns.split(',').map((c, i) => ['c' + (i + 1), values[c] ?? '']));
  globalThis.fetch = async (url, o = {}) => {
    const form = new URLSearchParams(o.body), r = form.get('r'), q = JSON.parse(form.get('q'));
    if (['add', 'edit'].includes(q.action)) console.error('SENT ' + o.body);
    let body = { rows: [] };
    if (r === 'customers') body.rows = [row(q.columns, { id: 7, name: 'Acme', taxid: '1' })];
    if (r === 'products') body.rows = [row(q.columns, { id: 3, name: 'Work', unitid: 1, unitsm: 'godz.', pnetto: 100, vatid: 2, vatsm: '23%', currency: 'PLN' })];
    if (r === 'invoices' && q.action === 'default') body = { nrdoc: '01/11/2026', nrx: 1, currency: 'PLN' };
    if (r === 'invoices' && q.action === 'list' && !q.sdate && ${last}) body.rows = [row(q.columns, { id: 9, ptid: 14, status: 1 })];
    if (r === 'dictionaries') body.rows = [{ c1: 1, c3: 'Gotówka', c4: 0 }, { c1: 2, c3: 'Przelew dziś', c4: 0 }, { c1: 14, c3: 'Przelew 14 dni', c4: 14 }];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };`);
const draft = (last, ...a) => {
  const r = spawnSync('node', ['--import', fake(last), cli, 'invoice', '--customer', '7', '--line', '3=8', '--month', '2026-11',
    '--issue-date', '2026-11-30', ...a], { encoding: 'utf8', env: { ...process.env, INTAXO_LOGIN: 'x', INTAXO_PASSWORD: 'y' } });
  assert.doesNotMatch(r.stderr, /SENT/);
  return r;
};
const has = (r, due, type) => { assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, new RegExp('"tdate":"' + due + '","ptid":' + type)); };

test('without a due date the previous invoice decides', () => has(draft(true), '2026-12-14', 14));
test('a named due date wins and takes the transfer of that length', () => has(draft(true, '--due-date', '2026-11-30'), '2026-11-30', 2));
test('an unusual date keeps the customer\'s payment type', () => has(draft(true, '--due-date', '2026-12-09'), '2026-12-09', 14));
test('a first invoice asks for the term instead of assuming one', () => {
  const r = draft(false);
  assert.equal(r.status, 2); assert.match(r.stderr, /--due-date/);
});
test('a first invoice with a due date works, with an unknown length it lists what there is', () => {
  has(draft(false, '--due-date', '2026-12-14'), '2026-12-14', 14);
  const r = draft(false, '--due-date', '2026-12-09');
  assert.equal(r.status, 2); assert.match(r.stderr, /Przelew 14 dni/);
});
test('a due date before the issue date is refused', () => assert.equal(draft(true, '--due-date', '2026-11-01').status, 2));
