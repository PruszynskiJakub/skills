// node --test check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const settings = fs.readFileSync(path.join(here, '../assets/settings.md'), 'utf8');
// The card in the reference is the fixture, so the documented format and the check can't drift apart.
const example = fs.readFileSync(path.join(here, '../references/card.md'), 'utf8').match(/```markdown\n([\s\S]*?)```/)[1];
const card = (name, edit = (s) => s) => edit(example.replace('name: monthly-invoice', `name: ${name}`).replace('[log-hours]', '[]'));

function run(cards, extra = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'routines-'));
  try {
    fs.mkdirSync(path.join(d, 'cards'));
    fs.writeFileSync(path.join(d, 'settings.md'), settings);
    for (const [n, t] of Object.entries(cards)) fs.writeFileSync(path.join(d, 'cards', n + '.md'), t);
    for (const [n, t] of Object.entries(extra)) fs.writeFileSync(path.join(d, n), t);
    const r = spawnSync(process.execPath, [path.join(here, 'check.mjs'), d], { encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
const log = (...e) => ({ 'log.jsonl': e.map((x, i) => JSON.stringify({ at: `2026-01-0${i + 1}T08:00`, routine: 'a', result: 'ok', ...x })).join('\n') });

test('the documented card passes with the shipped settings, and its cost is counted', () => {
  const r = run({ a: card('a') });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /morning: up to 1 yes, 1 fact, 0 conversation, 1 sent now/);
});
test('refuses other words, missing parts, an unknown moment and a wrong name', () => {
  const r = run({
    a: card('b', (s) => s.replace('| a yes |', '| approval |').replace('trigger: morning', 'trigger: noon').replace('if_missed: run late\n', '')),
    c: card('c', (s) => s.replace(/## If I don't answer[\s\S]*?(?=## Done)/, '')),
  });
  assert.equal(r.code, 1);
  for (const p of [/needs "approval"/, /trigger "noon"/, /no if_missed/, /name is "b"/, /c\.md: nothing under "## If I don't answer"/]) assert.match(r.out, p);
});
test('finds a missing, a paused and a circular dependency', () => {
  const on = (d) => (s) => s.replace('depends_on: []', `depends_on: [${d}]`);
  const r = run({ a: card('a', on('b')), b: card('b', on('a')), c: card('c', on('gone')), d: card('d', on('e')), e: card('e', (s) => s.replace('status: active', 'status: paused')) });
  for (const p of [/a\.md: depends on itself/, /"gone", which has no card/, /"e", which is paused/]) assert.match(r.out, p);
});
test('a conversation needs its ends', () => {
  assert.match(run({ a: card('a', (s) => s.replace('| a fact |', '| a conversation |')) }).out, /no "## Conversation"/);
});
test('counts failures and unchanged yeses only from the newest back', () => {
  const u = { answer: 'unchanged' }, f = { result: 'failed' };
  assert.match(run({ a: card('a') }, log(f, u, { answer: 'changed' }, u, u)).out, /; 2 unchanged/);
  assert.match(run({ a: card('a') }, log(f, {}, f, f, f)).out, /FAILED 3 times/);
  assert.doesNotMatch(run({ a: card('a') }, log(f, f, {})).out, /FAILED/);
});
test('says when there are no cards to read', () => {
  assert.equal(spawnSync(process.execPath, [path.join(here, 'check.mjs'), os.tmpdir() + '/nowhere']).status, 2);
});
