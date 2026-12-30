#!/usr/bin/env node
// Mock of the Productive time-tracking CLI for evals. Writes (log, edit, delete) need `productive: [...]` in the state
// file, whose entries without a date are dated today; without it there is only the fixed November below.
// Same surface as providers/productive/productive.js: `time [--month YYYY-MM] [--json]`, `services`, `whoami`, `events`, `absence`.
// Time off is kept in `absences: [...]` of the state file; an entry with `remote: true` is remote work and blocks nothing.
// November 2026: 20 working days x 8h = 160h (15 days "AI process and knowledge sharing", 5 days "Acme - Ledger").
const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf('--' + k); return i < 0 ? undefined : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const cmd = args[0];
const fs = require('fs');
const file = process.env.MOCK_STATE_FILE;
const state = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const own = state.productive;
const real = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
if (own) own.forEach((e) => { e.date = e.date || real; });
const SERVICES = { 2001: 'AI process and knowledge sharing', 2002: 'Acme - Ledger' };

const die = (m, c) => { console.error(m); process.exit(c); };
const parse = (t) => { const m = /^(?:(\d+(?:[.,]\d+)?)h)?\s*(?:(\d+)m?)?$/.exec(t); return m ? Number((m[1] || '0').replace(',', '.')) * 60 + Number(m[2] || 0) : null; };
const EVENTS = [
  { id: '301', name: 'Vacation (UoP)', pay: 'paid', description: 'Employment contract only' },
  { id: '302', name: 'Paid break (B2B)', pay: 'paid', description: 'Contractors, from the yearly pool' },
  { id: '303', name: 'Paternity leave (UoP)', pay: 'paid', description: 'Employment contract only' },
  { id: '304', name: 'Unpaid leave', pay: 'unpaid', description: '' },
  { id: '305', name: 'Remote work', pay: 'unpaid', description: '', remote: true }];

function november() {
  const out = [];
  let id = 7000;
  for (let d = 1; d <= 30; d++) {
    const dt = new Date(Date.UTC(2026, 10, d));
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6 || d === 11) continue; // 11.11 is a public holiday
    const n = out.length;
    out.push({ id: id++, date: '2026-11-' + String(d).padStart(2, '0'), minutes: 480,
      service: n < 15 ? 'AI process and knowledge sharing' : 'Acme - Ledger', serviceId: n < 15 ? 2001 : 2002, note: '' });
  }
  return out;
}

if (cmd === 'whoami') console.log('Productive (mock): eval user');
else if (cmd === 'services') {
  console.log('2001  AI process and knowledge sharing  (Pragmatic Coders)\n2002  Acme - Ledger  (Pragmatic Coders)');
} else if (cmd === 'time') {
  // Supports the real CLI's windows: --month [YYYY-MM], --from/--to, --date, --yesterday, --week, --days N.
  // "Today" is INTAXO_TODAY (default 2026-12-15), so a bare --month / --week is December: no entries.
  const todayStr = own ? real : process.env.INTAXO_TODAY || '2026-12-15';
  const day = (str, delta) => new Date(Date.parse(str) + delta * 86400000).toISOString().slice(0, 10);
  let from = todayStr, to = todayStr;
  const month = flag('month');
  if (typeof month === 'string') { from = month + '-01'; to = month + '-31'; }
  else if (month === true) { from = todayStr.slice(0, 7) + '-01'; to = todayStr.slice(0, 7) + '-31'; }
  else if (flag('week')) { from = day(todayStr, -6); to = todayStr; }
  else if (flag('yesterday')) { from = to = day(todayStr, -1); }
  else if (typeof flag('date') === 'string') { from = to = flag('date'); }
  else if (typeof flag('days') === 'string') { from = day(todayStr, -Number(flag('days'))); to = todayStr; }
  if (typeof flag('from') === 'string') from = flag('from');
  if (typeof flag('to') === 'string') to = flag('to');
  const entries = [...november(), ...(own || [])].filter((e) => e.date >= from && e.date <= to);
  if (flag('json')) { console.log(JSON.stringify(entries, null, 1)); process.exit(0); }
  if (!entries.length) { console.log('No time entries'); process.exit(0); }
  entries.forEach((e) => console.log(e.date + '  ' + (e.minutes / 60) + 'h  ' + e.service + '  [entry ' + e.id + ', service ' + e.serviceId + ']' + (e.note ? '  ' + e.note : '')));
  const total = entries.reduce((a, e) => a + e.minutes, 0) / 60;
  console.log('Total: ' + total + 'h in ' + entries.length + ' entries');
} else if (own && ['log', 'edit', 'delete'].includes(cmd)) {
  const minutes = (t) => { return parse(t) ?? die('Could not read "' + t + '" as a duration.', 2); };
  const service = (q) => { const hit = Object.entries(SERVICES).filter(([id, n]) => id === q || n.toLowerCase().includes(String(q).toLowerCase()));
    return hit.length === 1 ? hit[0] : die('Service "' + q + '" matched ' + hit.length + '. Candidates:\n' + Object.entries(SERVICES).map((x) => x.join('  ')).join('\n'), 2); };
  let e, plan;
  if (cmd === 'log') {
    if (!flag('service') || !flag('time')) die('log needs --service and --time.', 2);
    const [id, name] = service(flag('budget') || flag('service'));
    e = { id: 8100 + own.length, date: flag('date') || real, minutes: minutes(flag('time')), service: name, serviceId: Number(id), note: flag('note') || '' };
    plan = () => own.push(e);
  } else {
    const old = own.find((x) => String(x.id) === args[1]) || die('No entry ' + args[1], 1);
    e = { ...old };
    if (cmd === 'edit') {
      if (flag('time')) e.minutes = minutes(flag('time'));
      if (flag('note') !== undefined) e.note = flag('note');
      if (flag('append-note')) e.note = old.note ? old.note + '; ' + flag('append-note') : flag('append-note');
      plan = () => Object.assign(old, e);
    } else plan = () => own.splice(own.indexOf(old), 1);
  }
  console.log((flag('confirm') ? '' : 'DRY RUN - nothing sent. ') + cmd + '\n  id ' + e.id + '\n  date ' + e.date + '\n  time ' + e.minutes / 60 + 'h\n  service ' + e.serviceId + ' ' + e.service + '\n  note ' + (e.note || '(none)'));
  if (flag('confirm')) { plan(); fs.writeFileSync(file, JSON.stringify(state, null, 1)); console.log('Done.'); } else console.log('Add --confirm to send it.');
} else if (cmd === 'events') {
  const q = String(flag('search') || '').toLowerCase();
  const rows = EVENTS.filter((e) => (flag('all') || !e.remote) && e.name.toLowerCase().includes(q));
  if (flag('json')) console.log(JSON.stringify({ count: rows.length, events: rows }, null, 1));
  else console.log(rows.length + ' active categories\n' + rows.map((e) => '  ' + e.id + '  ' + e.name + '  [' + e.pay + '] ' + e.description).join('\n'));
} else if (cmd === 'absence') {
  const event = flag('event'), from = flag('from'), to = flag('to'), perDay = flag('hours-per-day'), total = flag('total-hours');
  if (!perDay === !total) die('absence needs exactly one of --hours-per-day <duration> or --total-hours <duration>.', 2);
  if (!event || !from || !to) die('absence needs --event, --from and --to.', 2);
  const minutes = parse(perDay || total) || die('Could not read the duration.', 2);
  const open = EVENTS.filter((e) => !e.remote);
  const hit = open.find((e) => e.id === event || e.name.toLowerCase() === String(event).toLowerCase()) ||
    die('No active time-off category exactly matches "' + event + '". Active categories:\n' + open.map((e) => '  ' + e.id + '  ' + e.name).join('\n'), 2);
  const all = state.absences = state.absences || [];
  const clash = all.find((b) => !b.remote && b.from <= to && b.to >= from);
  if (clash) die('Time off is already booked in this date range:\n  ' + clash.id + '  ' + clash.from + ' .. ' + clash.to + '  ' + clash.event, 4);
  console.log((flag('confirm') ? '' : 'DRY RUN - nothing was sent.\n') + 'POST /bookings (time-off request)\n  event  ' + hit.id + '  ' + hit.name + ' [' + hit.pay + ']\n  date  ' + from + ' .. ' + to +
    '\n  ' + (perDay ? 'hours/day  ' : 'total hours  ') + minutes / 60 + 'h' + (flag('note') ? '\n  note  ' + flag('note') : ''));
  if (!flag('confirm')) { console.log('Re-run with --confirm to apply.'); process.exit(0); }
  all.push({ id: 9000 + all.length, event: hit.name, from, to, minutes });
  fs.writeFileSync(file, JSON.stringify(state, null, 1));
  console.log('Created and verified time-off request ' + all.at(-1).id + ', pending.');
} else { console.error('Unknown command: ' + (args.join(' ') || '(none)')); process.exit(2); }
