#!/usr/bin/env node
// Checks every routine card against the format and shows what they cost together.
//   node check.mjs <routines folder>      exit 1 if a card needs fixing
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir || !fs.existsSync(path.join(dir, 'cards'))) {
  console.error(dir ? `No cards/ in ${dir}` : 'usage: node check.mjs <routines folder>');
  process.exit(2);
}
const NEEDS = ['nothing', 'a yes', 'a fact', 'a conversation'];
const TELLS = ['nothing', 'digest', 'now'];
const FIELDS = { name: null, purpose: null, trigger: null, when: null, if_missed: ['run late', 'skip'], status: ['draft', 'active', 'paused'], depends_on: null };
const HEADINGS = ['Steps', 'Limits', "If I don't answer", 'Done when', 'Changes'];
const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') : '');
const sections = (text) => Object.fromEntries(text.split(/^## +/m).slice(1).map((s) => {
  const [head, ...body] = s.split('\n');
  return [head.trim().replace(/’/g, "'"), body.join('\n').trim()];
}));
const rows = (table = '') => table.split('\n').filter((l) => /^\s*\|/.test(l)).slice(2)
  .map((l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()));

const problems = [];
const settings = read('settings.md');
if (!settings) problems.push('settings.md is missing');
const moments = rows(sections(settings).Moments).map((r) => r[0]);

const cards = fs.readdirSync(path.join(dir, 'cards')).filter((f) => f.endsWith('.md')).sort().map((file) => {
  const bad = (m) => problems.push(`cards/${file}: ${m}`);
  const text = read(path.join('cards', file));
  const front = text.match(/^---\n([\s\S]*?)\n---/);
  const meta = {};
  for (const l of front ? front[1].split('\n') : []) {
    const m = l.match(/^(\w+):\s*(.*?)(?:\s+#.*)?$/);
    if (m) meta[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  for (const [k, allowed] of Object.entries(FIELDS)) {
    if (!meta[k]) bad(`no ${k}`);
    else if (allowed && !allowed.includes(meta[k])) bad(`${k} is "${meta[k]}"; use ${allowed.join(' | ')}`);
  }
  const id = file.slice(0, -3);
  if (meta.name && meta.name !== id) bad(`name is "${meta.name}", the file says "${id}"`);
  if (meta.trigger && meta.trigger !== 'own' && !moments.includes(meta.trigger)) bad(`trigger "${meta.trigger}" is not a moment in settings.md (${moments.join(', ') || 'none'}) or own`);
  const has = sections(text);
  for (const h of HEADINGS) if (!has[h]) bad(`nothing under "## ${h}"`);
  const steps = rows(has.Steps).map(([step, needs, tells]) => ({ step, needs, tells }));
  if (has.Steps && !steps.length) bad('no steps in the table');
  for (const s of steps) {
    if (!NEEDS.includes(s.needs)) bad(`"${s.step}" needs "${s.needs}"; use ${NEEDS.join(' | ')}`);
    if (!TELLS.includes(s.tells)) bad(`"${s.step}" tells "${s.tells}"; use ${TELLS.join(' | ')}`);
  }
  if (steps.some((s) => s.needs === 'a conversation') && !has.Conversation) bad('has a conversation but no "## Conversation"');
  const deps = (meta.depends_on || '').replace(/[[\]]/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  return { id, meta, steps, deps, bad };
});

const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
for (const c of cards) for (const d of c.deps) {
  if (!byId[d]) c.bad(`depends on "${d}", which has no card`);
  else if (c.meta.status === 'active' && byId[d].meta.status !== 'active') c.bad(`depends on "${d}", which is ${byId[d].meta.status}`);
}
const reaches = (from, to, seen = new Set()) => (byId[from]?.deps || []).some((d) => d === to || (!seen.has(d) && reaches(d, to, seen.add(d))));
for (const c of cards) if (reaches(c.id, c.id)) c.bad('depends on itself, through its own dependencies');

const log = [];
read('log.jsonl').split('\n').forEach((l, i) => {
  if (!l.trim()) return;
  try { log.push(JSON.parse(l)); } catch { problems.push(`log.jsonl line ${i + 1} is not JSON`); }
});
log.sort((a, b) => String(a.at).localeCompare(String(b.at)));
// How many of the newest entries in a row match
const streak = (list, test) => { const i = [...list].reverse().findIndex((e) => !test(e)); return i < 0 ? list.length : i; };

const active = cards.filter((c) => c.meta.status === 'active');
for (const t of [...new Set([...moments, 'own', ...active.map((c) => c.meta.trigger)])]) {
  const here = active.filter((c) => c.meta.trigger === t);
  if (!here.length) continue;
  const all = here.flatMap((c) => c.steps);
  const n = (k, v) => all.filter((s) => s[k] === v).length;
  console.log(`\n${t}: up to ${n('needs', 'a yes')} yes, ${n('needs', 'a fact')} fact, ${n('needs', 'a conversation')} conversation, ${n('tells', 'now')} sent now`);
  for (const c of here) {
    const runs = log.filter((e) => e.routine === c.id && e.result !== 'started');
    const failed = streak(runs, (e) => e.result === 'failed');
    const same = streak(runs.filter((e) => e.answer), (e) => e.answer === 'unchanged');
    const last = runs.at(-1);
    console.log(`  ${c.id} (${c.meta.when})${c.deps.length ? ` after ${c.deps.join(', ')}` : ''} - ${[
      last ? `last ${last.result} ${last.at}` : 'never logged',
      failed > 1 && `FAILED ${failed} times in a row`,
      same > 1 && `${same} unchanged yeses in a row`,
    ].filter(Boolean).join('; ')}`);
  }
}
const idle = cards.filter((c) => c.meta.status !== 'active');
if (idle.length) console.log(`\nnot active: ${idle.map((c) => `${c.id} (${c.meta.status})`).join(', ')}`);
const open = fs.existsSync(path.join(dir, 'open')) ? fs.readdirSync(path.join(dir, 'open')).filter((f) => f.endsWith('.md')) : [];
if (open.length) console.log(`\nwaiting for an answer: ${open.map((f) => f.slice(0, -3)).join(', ')}`);

console.log(problems.length ? `\nTo fix:\n${problems.map((p) => '  ' + p).join('\n')}` : `\n${cards.length} cards, all in the format.`);
process.exit(problems.length ? 1 : 0);
