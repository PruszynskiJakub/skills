// node --test tests/costs_test.mjs - a stand-in costs script and a fake Intaxo, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname, runner = path.join(here, '../scripts/costs.mjs'), intaxo = path.join(here, '../providers/intaxo/intaxo.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'costs-test-'));
test.after(() => fs.rmSync(root, { recursive: true }));
const node = (args, GET_PAID_COSTS) => { const env = { ...process.env, INTAXO_LOGIN: 'x', INTAXO_PASSWORD: 'y', GET_PAID_COSTS }; if (!GET_PAID_COSTS) delete env.GET_PAID_COSTS; return spawnSync('node', args, { encoding: 'utf8', env }); };
const is = (r, code, text) => { assert.equal(r.status, code, r.stdout + r.stderr); if (text) assert.match(r.stdout + r.stderr, text); };

// Covers customer 7, 168 hours, whatever answer it is given.
function made(answer) {
  const dir = fs.mkdtempSync(path.join(root, 's-')), script = path.join(dir, 'mine.mjs');
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(answer));
  fs.writeFileSync(script, `import fs from 'node:fs'; const a = process.argv, v = (k) => a[a.indexOf(k) + 1];
    if (v('--customer') !== '7') console.log('{"applies":false}');
    else if (v('--hours') !== '168') { console.error('hours differ'); process.exitCode = 5; }
    else console.log(fs.readFileSync(new URL('config.json', import.meta.url), 'utf8'));`);
  const r = node([runner, 'seal', script]); is(r, 0);
  return { dir, script, setting: r.stdout.trim().replace('GET_PAID_COSTS=', '') };
}
const books = 'data:text/javascript,' + encodeURIComponent(`
  const row = (c, v) => Object.fromEntries(c.split(',').map((k, i) => ['c' + (i + 1), v[k] ?? '']));
  globalThis.fetch = async (url, o = {}) => {
    const form = new URLSearchParams(o.body), r = form.get('r'), q = JSON.parse(form.get('q')); let body = { rows: [] };
    if (r === 'customers') body.rows = [row(q.columns, { id: 7, name: 'Acme', taxid: '1' }), row(q.columns, { id: 8, name: 'Other', taxid: '2' })];
    if (r === 'products') body.rows = [row(q.columns, { id: 3, name: 'Work', unitid: 1, unitsm: 'godz.', pnetto: 100, vatid: 2, vatsm: '23%', currency: 'PLN' }), row(q.columns, { id: 4, name: 'Extra', unitid: 2, unitsm: 'szt.', pnetto: 0, vatid: 2, vatsm: '23%', currency: 'PLN' })];
    if (r === 'invoices' && q.action === 'default') body = { nrdoc: '1', nrx: 1, currency: 'PLN' };
    if (r === 'invoices' && q.action === 'list' && !q.sdate) body.rows = [row(q.columns, { id: 9, ptid: 14, status: 1 })];
    if (r === 'dictionaries') body.rows = [{ c1: 14, c3: '14', c4: 14 }];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };`);
const draft = (setting, customer, ...a) => node(['--import', books, intaxo, 'invoice', '--customer', customer, '--month', '2026-12', '--issue-date', '2026-12-30', ...a], setting);
const GOOD = { ok: true, product: '4', extra: 31.25, net: 16831.25 };

test('a changed, added or missing file stops the script before it runs', () => {
  const s = made(GOOD), check = () => node([runner, 'check', '--customer', '8'], s.setting); is(check(), 0, /applies/);
  fs.writeFileSync(path.join(s.dir, 'extra.txt'), 'x'); is(check(), 2, /changed since the user accepted/);
  fs.rmSync(path.join(s.dir, 'extra.txt')); is(check(), 0);
  fs.writeFileSync(path.join(s.dir, 'config.json'), '{}'); is(check(), 2, /changed since/);
  fs.rmSync(s.script); is(check(), 2, /No costs script/);
});
test('--help is the script\'s own once it is set', () => { is(node([runner, '--help']), 2, /Usage/); is(node([runner, '--help'], made(GOOD).setting), 0, /applies/); });
test('no setting, or one without a seal, is refused', () => { is(node([runner, 'check']), 3, /missing/); is(node([runner, 'check'], made(GOOD).script), 3, /no seal/); });
test('the draft takes the amount from the script', () => is(draft(made(GOOD).setting, '7', '--line', '3=168'), 0, /16.?831\.25/));
test('the draft refuses a typed cost, other hours and another net total', () => {
  const s = made(GOOD).setting; is(draft(s, '7', '--line', '3=168', '--cost', '4=5'), 2, /--cost is refused/); is(draft(s, '7', '--line', '3=170'), 5, /hours differ/);
  is(draft(made({ ...GOOD, net: 1 }).setting, '7', '--line', '3=168'), 5, /costs script says/);
});
test('an answer without a usable amount stops the draft', () => { for (const a of [{}, { ...GOOD, extra: '31.25' }, { ...GOOD, ok: false }, { ...GOOD, extra: null }]) is(draft(made(a).setting, '7', '--line', '3=168'), 1, /without a usable/); });
test('other customers, and users without a costs script, work as before', () => { is(draft(made(GOOD).setting, '8', '--line', '3=5', '--cost', '4=5'), 0); is(draft(undefined, '7', '--line', '3=168', '--cost', '4=5'), 0); });
