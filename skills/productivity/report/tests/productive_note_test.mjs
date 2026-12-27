// node --test tests/productive_note_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/productive/productive.js');
const fake = 'data:text/javascript,' + encodeURIComponent(`
  globalThis.fetch = async (url, o = {}) => {
    if ((o.method || 'GET') !== 'GET') console.error('SENT ' + o.body);
    const body = { data: { id: '5', type: 'time_entries', attributes: { time: 480, date: '2026-12-15', note: 'old' },
      relationships: { person: { data: { type: 'people', id: '9' } } } }, included: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };`);
const run = (...a) => spawnSync('node', ['--import', fake, cli, 'edit', '5', ...a], { encoding: 'utf8',
  env: { ...process.env, PRODUCTIVE_TOKEN: 'x', PRODUCTIVE_ORG_ID: '1', PRODUCTIVE_PERSON_ID: '9' } });

test('adds to the old note and touches nothing else', () => {
  const r = run('--append-note', 'new', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stderr.match(/SENT (.*)/)[1]).data.attributes, { note: 'old; new' });
});
test('dry run sends nothing', () => {
  const r = run('--append-note', 'new');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /old; new/);
  assert.doesNotMatch(r.stderr, /SENT/);
});
test('refuses the same note twice, and --note with --append-note', () => {
  assert.notEqual(run('--append-note', 'old', '--confirm').status, 0);
  assert.notEqual(run('--append-note', 'new', '--note', 'x').status, 0);
});
