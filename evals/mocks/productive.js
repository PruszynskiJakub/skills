#!/usr/bin/env node
// Mock of the Productive time-tracking CLI (read side only) for evals.
// Same surface as providers/productive/productive.js: `time [--month YYYY-MM] [--json]`, `services`, `whoami`.
// November 2026: 20 working days x 8h = 160h (15 days "AI process and knowledge sharing", 5 days "SoftNet - DrukBankNet").
const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf('--' + k); return i < 0 ? undefined : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const cmd = args[0];

function november() {
  const out = [];
  let id = 7000;
  for (let d = 1; d <= 30; d++) {
    const dt = new Date(Date.UTC(2026, 10, d));
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6 || d === 11) continue; // 11.11 is a public holiday
    const n = out.length;
    out.push({ id: id++, date: '2026-11-' + String(d).padStart(2, '0'), minutes: 480,
      service: n < 15 ? 'AI process and knowledge sharing' : 'SoftNet - DrukBankNet', serviceId: n < 15 ? 2001 : 2002, note: '' });
  }
  return out;
}

if (cmd === 'whoami') console.log('Productive (mock): eval user');
else if (cmd === 'services') {
  console.log('2001  AI process and knowledge sharing  (Pragmatic Coders)\n2002  SoftNet - DrukBankNet  (Pragmatic Coders)');
} else if (cmd === 'time') {
  // Supports the real CLI's windows: --month [YYYY-MM], --from/--to, --date, --yesterday, --week, --days N.
  // "Today" is INTAXO_TODAY (default 2026-12-15), so a bare --month / --week is December: no entries.
  const todayStr = process.env.INTAXO_TODAY || '2026-12-15';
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
  const entries = november().filter((e) => e.date >= from && e.date <= to);
  if (flag('json')) { console.log(JSON.stringify(entries, null, 1)); process.exit(0); }
  if (!entries.length) { console.log('No time entries'); process.exit(0); }
  entries.forEach((e) => console.log(e.date + '  ' + (e.minutes / 60) + 'h  ' + e.service + '  [entry ' + e.id + ', service ' + e.serviceId + ']'));
  const total = entries.reduce((a, e) => a + e.minutes, 0) / 60;
  console.log('Total: ' + total + 'h in ' + entries.length + ' entries');
} else { console.error('Unknown command: ' + (args.join(' ') || '(none)')); process.exit(2); }
