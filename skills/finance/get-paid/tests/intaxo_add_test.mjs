// node --test tests/intaxo_add_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/intaxo/intaxo.js');
// `drop` names a field Intaxo silently loses, as it does with ones it does not know.
const fake = (drop) => 'data:text/javascript,' + encodeURIComponent(`
  const db = {
    customers: [{ id: 7, name: 'Acme', taxid: '526-025-02-74' }],
    products: [{ id: 3, name: 'Work', unitid: 1, unitsm: 'godz.', pnetto: '100.0000', vatid: 2, vatsm: '23%', currency: 'PLN' }]
  };
  globalThis.fetch = async (url, o) => {
    const form = new URLSearchParams(o.body), r = form.get('r'), q = JSON.parse(form.get('q'));
    let body = { rows: [] };
    if (q.action === 'add') { console.error('SENT ' + form.get('q')); db[r].push({ ...q, id: 99, ['${drop}']: '' }); body = { id: 99, errors: [] }; }
    else if (r === 'dictionaries') body.rows = [{ c1: 1, c3: 'godzina', c4: 'godz.' }, { c1: 5, c3: 'sztuka', c4: 'szt.' }];
    else body.rows = db[r].map((v) => Object.fromEntries(q.columns.split(',').map((c, i) => ['c' + (i + 1), String(v[c] ?? '')])));
    return new Response(JSON.stringify(body), { status: 200 });
  };`);
const run = (args, drop = 'none') => spawnSync('node', ['--import', fake(drop), cli, ...args],
  { encoding: 'utf8', env: { ...process.env, INTAXO_LOGIN: 'x', INTAXO_PASSWORD: 'y' } });
const customer = (o = {}) => ['customer', 'add', ...Object.entries({ name: 'Nowa Firma sp. z o.o.', nip: '677-239-86-03', street: 'Prosta 1', code: '00-001', city: 'Warszawa', ...o })
  .flatMap(([k, v]) => (v === null ? [] : ['--' + k, v]))];
const product = (o = {}) => ['product', 'add', ...Object.entries({ name: 'Audyt', price: '1500,50', unit: 'szt.', vat: '23', ...o }).flatMap(([k, v]) => ['--' + k, v])];
const refused = (r, code, text) => { assert.equal(r.status, code, r.stdout + r.stderr); assert.match(r.stderr, text); assert.doesNotMatch(r.stderr, /SENT/); };

test('both are a dry run without --confirm', () => {
  for (const args of [customer(), product()]) {
    const r = run(args);
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /DRY RUN/); assert.doesNotMatch(r.stderr, /SENT/);
  }
});
test('a confirmed customer is sent with the fields KSeF needs', () => {
  const r = run([...customer(), '--confirm']);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Added customer 99/);
  assert.match(r.stderr, /"taxid":"6772398603".*"code":"00-001".*"country":"Polska"/);
});
test('a confirmed product takes its unit and VAT ids from Intaxo', () => {
  const r = run([...product(), '--confirm']);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /"pnetto":1500.5,"unitid":5,"vatid":2/);
});
test('a field Intaxo dropped is reported, with a warning not to add it again', () => {
  const r = run([...customer(), '--confirm'], 'code');
  assert.equal(r.status, 1); assert.match(r.stderr, /Saved as 99.*code.*Do not add it again/s);
});
test('what is already there is refused', () => {
  refused(run([...customer({ nip: '5260250274' }), '--confirm']), 5, /Customer 7/);
  refused(run([...product({ name: 'work' }), '--confirm']), 5, /Product 3/);
});
test('bad input never reaches Intaxo', () => {
  refused(run([...customer({ nip: '6772398604' }), '--confirm']), 2, /not a valid NIP/);
  refused(run([...customer({ code: '00001' }), '--confirm']), 2, /00-000/);
  refused(run([...customer({ country: 'PL' }), '--confirm']), 2, /full Polish name/);
  refused(run([...customer({ city: null }), '--confirm']), 2, /--city/);
  refused(run([...product({ unit: 'kawa' }), '--confirm']), 2, /godz\., szt\./);
  refused(run([...product({ vat: '8%' }), '--confirm']), 2, /In use: 23%/);
  refused(run([...product({ price: 'dużo' }), '--confirm']), 2, /net amount/);
});
