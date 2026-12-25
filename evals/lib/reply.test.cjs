// The pr-keeper skill's reply script: posts once, and never after the user. GitLab through mocks/glab.js, GitHub through a stub.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { world } = require('./testing/world.cjs');
const script = path.join(__dirname, '../../skills/engineering/pr-keeper/scripts/reply.py');

test('GitLab: posts when a reviewer spoke last, then refuses its own second try', async (t) => {
  const w = await world(t);
  const reply = (...a) => spawnSync('python3', [script, 'glab', ...a], { cwd: w.ws, encoding: 'utf8',
    env: { ...process.env, PATH: path.join(w.ws, 'fakebin') + ':' + process.env.PATH, MOCK_STATE_FILE: path.join(w.ws, 'mock-state.json') } });
  const first = reply('12', '--to', 'd1201', '-m', 'Fixed in abc: "10 s"\nsecond line');
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(w.writes().map((x) => [x.kind, x.iid, x.body]), [['note', 12, 'Fixed in abc: "10 s"\nsecond line']]);
  assert.equal(reply('12', '--to', 'd1201', '-m', 'again').status, 3);
  const answered = reply('17', '--to', 'd1701', '-m', 'No.');
  assert.equal(answered.status, 3);
  assert.match(answered.stdout, /I searched the repo/);
  assert.equal(reply('17', '--to', 'd1701', '--seen', '170001', '-m', 'No.').status, 3, '--seen must not open a thread');
  assert.equal(reply('12', '--to', 'nope', '-m', 'x').status, 1);
  assert.equal(w.writes().length, 1);
});

function hub(t, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(data));
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2), d = JSON.parse(fs.readFileSync(__dirname + '/data.json'));
if (a.includes('POST')) { fs.appendFileSync(__dirname + '/posts', JSON.stringify(a) + '\\n'); process.exit(0); }
if (a[1] === 'user') console.log('{"login":"jakub"}');
else for (const page of d[a[1].split('?')[0].replace('repos/{owner}/{repo}/', '')] || [[]]) process.stdout.write(JSON.stringify(page)); // pages run together
`, { mode: 0o755 });
  return {
    reply: (...a) => spawnSync('python3', [script, 'gh', '5', ...a], { encoding: 'utf8', env: { ...process.env, PATH: dir + ':' + process.env.PATH } }),
    posts: () => { try { return fs.readFileSync(path.join(dir, 'posts'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
  };
}
const c = (id, by, at, more) => ({ id, user: { login: by }, created_at: `2026-01-0${at}T00:00:00Z`, body: `${by} ${id}`, ...more });

test('GitHub review thread: any comment id finds the thread, over several pages', async (t) => {
  const h = hub(t, { 'pulls/5/comments': [[c(1, 'marta', 1), c(2, 'marta', 1)], [c(3, 'jakub', 2, { in_reply_to_id: 1 })]] });
  assert.equal(h.reply('--to', '1', '-m', 'x').status, 3);
  assert.equal(h.reply('--to', '3', '-m', 'x').status, 3);
  assert.equal(h.posts().length, 0);
  assert.equal(h.reply('--to', '2', '-m', 'x').status, 0);
  assert.match(h.posts()[0][1], /pulls\/5\/comments\/2\/replies$/);
});

test('GitHub top-level: a later comment by the user refuses until it was read', async (t) => {
  const h = hub(t, { 'issues/5/comments': [[c(10, 'jakub', 1), c(11, 'marta', 2), c(12, 'jakub', 3)]], 'pulls/5/reviews': [[{ ...c(20, 'piotr', 4), submitted_at: '2026-01-04T00:00:00Z' }]] });
  const no = h.reply('--to', '11', '-m', 'x');
  assert.equal(no.status, 3);
  assert.match(no.stdout, /jakub 12[\s\S]*--seen 12/);
  assert.equal(h.reply('--to', '11', '--seen', '10', '-m', 'x').status, 3);
  assert.equal(h.posts().length, 0);
  assert.equal(h.reply('--to', '11', '--seen', '12', '-m', 'x').status, 0);
  assert.equal(h.reply('--to', '20', '-m', 'x').status, 0);
  assert.match(h.posts()[1][1], /issues\/5\/comments$/);
});
