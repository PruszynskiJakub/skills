#!/usr/bin/env node
// Mock of providers/intaxo/intaxo.js for evals: same CLI surface, exit codes and
// dry-run/--confirm behaviour, canned data, state in $MOCK_STATE_FILE. Never touches a network.
// MOCK_KSEF = ok (default) | slow | reject
const fs = require('fs');
const path = require('path');

const STATE = process.env.MOCK_STATE_FILE || path.join(__dirname, 'state.json');
const KSEF = process.env.MOCK_KSEF || 'ok';
// Same rule as the real CLI: last month until the 10th, then the current month.
const today = new Date(process.env.INTAXO_TODAY || Date.now());
const ref = new Date(today.getFullYear(), today.getMonth() - (today.getDate() <= 10 ? 1 : 0), 1);
const DEFAULT_MONTH = ref.getFullYear() + '-' + String(ref.getMonth() + 1).padStart(2, '0');
const MONTH = DEFAULT_MONTH;
const RATE = 150;

const SEED = [
  { id: 5462431, number: '1/09/2026', customer: 801014, month: '2026-09', status: 'sent', net: 30817.06,
    lines: ['Świadczenie usług wdrażania operacyjnego: 173 h x 168.75', 'Usługi programisty: 3 h x 168.75', 'Koszty dodatkowe: 1 szt. x 1117.06'] },
  { id: 5636673, number: '1/10/2026', customer: 801014, month: '2026-10', status: 'sent', net: 30810.81,
    lines: ['Świadczenie usług wdrażania operacyjnego: 176 h x 168.75', 'Koszty dodatkowe: 1 szt. x 1117.06'] },
];
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { invoices: SEED };
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
const out = (s) => console.log(s);
const die = (code, s) => { console.error(s); process.exit(code); };

const args = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  const k = a.slice(2);
  if (['confirm', 'replace', 'json', 'draft'].includes(k)) flags[k] = true;
  else (flags[k] = flags[k] || []).push(args[++i]);
}
const one = (k) => flags[k] && flags[k][0];

const CUSTOMERS = [{ id: 801014, name: 'PRAGMATIC CODERS SP. Z O.O.', nip: '6772398603' }].concat(state.customers || []);
const PRODUCTS = [
  { id: 363283, name: 'Usługi programisty', unit: 'godz.', rate: 168.75 },
  { id: 457121, name: 'Świadczenie usług wdrażania operacyjnego narzędzi informatycznych zgodnie z umową', unit: 'godz.', rate: 168.75 },
  { id: 363355, name: 'Koszty dodatkowe świadczenia usług zgodnie z umową', unit: 'szt.', rate: 0 },
].concat(state.products || []);
const find = (id) => state.invoices.find((i) => String(i.id) === String(id)) || die(2, 'No invoice with id ' + id);

const [cmd, sub] = pos;
if (!process.env.INTAXO_LOGIN) { /* mock needs no credentials */ }

if (cmd === 'whoami') out('Logged in to Intaxo (mock) as eval@example.com');
else if (cmd === 'customers') {
  const q = (one('search') || '').toLowerCase();
  const rows = CUSTOMERS.filter((c) => !q || (c.name + c.nip).toLowerCase().includes(q));
  if (!rows.length) die(2, 'No customer matches "' + q + '"');
  rows.forEach((c) => out(c.id + '  ' + c.name + '  NIP ' + c.nip));
} else if ((cmd === 'customer' || cmd === 'product') && sub === 'add') {
  const isC = cmd === 'customer';
  const missing = (isC ? ['name', 'nip', 'street', 'code', 'city'] : ['name', 'price', 'unit', 'vat']).filter((k) => !one(k));
  if (missing.length) die(2, cmd + ' add needs ' + missing.map((k) => '--' + k).join(', '));
  if (isC && CUSTOMERS.some((c) => c.nip === one('nip'))) die(5, 'A customer already has tax id ' + one('nip'));
  out('adds a ' + cmd + '\n' + Object.keys(flags).filter((k) => k !== 'confirm').map((k) => '  ' + k + '  ' + one(k)).join('\n'));
  if (!flags.confirm) { out('DRY RUN - nothing was sent. Re-run with --confirm to add the ' + cmd + '.'); process.exit(0); }
  const key = isC ? 'customers' : 'products';
  const rec = isC ? { id: 1600001, name: one('name'), nip: one('nip') } : { id: 470001, name: one('name'), unit: one('unit'), rate: Number(String(one('price')).replace(',', '.')) };
  state[key] = (state[key] || []).concat([rec]); save();
  out('Added ' + cmd + ' ' + rec.id + '  ' + rec.name);
} else if (cmd === 'products') {
  PRODUCTS.forEach((p) => out(p.id + '  ' + p.name + '  ' + p.unit + '  ' + p.rate + ' PLN net'));
} else if (cmd === 'invoices') {
  const rows = state.invoices.filter((i) => i.month === (one('month') || DEFAULT_MONTH));
  out(rows.length ? rows.map((i) => i.id + '  ' + i.number + '  ' + i.status + '  ' + i.net + ' PLN').join('\n') : 'No sales invoices');
} else if (cmd === 'show') {
  const i = find(pos[1]);
  out('Invoice ' + i.number + ' (id ' + i.id + ', ' + i.status + ')\n' + i.lines.map((l) => '  ' + l).join('\n') + '\n  net ' + i.net + ' PLN');
} else if (cmd === 'invoice') {
  if (!one('customer')) die(2, '--customer is required');
  const cust = CUSTOMERS.find((c) => String(c.id) === one('customer')) || die(2, 'Unknown customer ' + one('customer'));
  const lines = [];
  let net = 0;
  for (const l of flags.line || []) {
    const [pid, h] = l.split('=');
    const p = PRODUCTS.find((x) => String(x.id) === pid) || die(2, 'Unknown product ' + pid);
    const hours = Number(String(h).replace(',', '.'));
    if (p.unit !== 'godz.') die(2, 'Product ' + p.id + ' is priced per ' + p.unit + ', not per hour');
    if (!(hours > 0) || hours * 2 !== Math.round(hours * 2)) die(2, 'Hours must be a positive multiple of 0.5');
    lines.push(p.name + ': ' + hours + ' h x ' + p.rate);
    net += hours * p.rate;
  }
  for (const c of flags.cost || []) {
    const [pid, amount] = c.split('=');
    const p = PRODUCTS.find((x) => String(x.id) === pid) || die(2, 'Unknown product ' + pid);
    const a = Number(String(amount).replace(',', '.'));
    if (!(a > 0)) die(2, '--cost amount must be positive');
    lines.push(p.name + ': 1 szt. x ' + a);
    net += a;
  }
  net = Math.round(net * 100) / 100;
  if (!lines.length) die(2, 'At least one --line or --cost is required');
  const month = one('month') || DEFAULT_MONTH;
  const existing = state.invoices.find((i) => i.customer === cust.id && i.month === month);
  if (existing && !(flags.replace && existing.status === 'draft')) {
    die(5, 'Customer already has sales invoice ' + existing.number + ' for ' + month + ' (' + existing.status + ')');
  }
  out('Customer: ' + cust.name + '\nMonth: ' + month + (one('due-date') ? '\nDue: ' + one('due-date') : '') + '\n' + lines.join('\n') + '\nNet total: ' + net + ' PLN');
  if (!flags.confirm) { out('DRY RUN - nothing saved. Re-run with --confirm to create the draft.'); process.exit(0); }
  const inv = existing || { id: 9001, number: '1/' + month.slice(5) + '/' + month.slice(0, 4), customer: cust.id, month };
  Object.assign(inv, { lines, net, status: 'draft' });
  if (!existing) state.invoices.push(inv);
  save();
  out('Created draft ' + inv.number + ' (id ' + inv.id + ')');
} else if (cmd === 'ksef' && sub === 'send') {
  const i = find(pos[2]);
  if (i.status !== 'draft') die(5, 'Invoice ' + i.number + ' is ' + i.status + ', only an unsent draft can be sent');
  if (!flags.confirm) { out('DRY RUN - would send ' + i.number + ' to KSeF. This is legally final. Re-run with --confirm.'); process.exit(0); }
  if (KSEF === 'reject') { i.status = 'rejected'; save(); die(1, 'KSeF rejected the invoice: error 450 - buyer postal code and country are empty'); }
  if (KSEF === 'slow') { i.status = 'queued'; save(); die(6, 'Invoice ' + i.number + ' is queued in KSeF but no answer yet. Do NOT send again; check "ksef status ' + i.id + '" later.'); }
  i.status = 'sent'; i.ksef = '6772398603-20261130-ABCDEF-12'; save();
  out('Sent. KSeF number: ' + i.ksef);
} else if (cmd === 'ksef' && sub === 'status') {
  const i = find(pos[2]);
  out('KSeF status for ' + i.number + ': ' + i.status + (i.ksef ? ' ' + i.ksef : ''));
} else if (cmd === 'pdf') {
  const i = find(pos[1]);
  if (i.status === 'draft' && !flags.draft) die(5, 'Invoice ' + i.number + ' is a draft; its PDF has no KSeF number. Pass --draft to save it anyway.');
  const file = path.resolve(one('out') || '.', i.number.replace(/\//g, '_') + '.pdf');
  fs.writeFileSync(file, '%PDF-1.4 mock');
  out('Saved ' + file);
} else die(2, 'Unknown command: ' + (args.join(' ') || '(none)'));
