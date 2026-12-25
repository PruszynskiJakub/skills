// The fake GitLab and the pushable origin, without a model.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { read, world } = require('./testing/world.cjs');

test('reads: list, view, discussions, approvals, job log, diff', async (t) => {
  const w = await world(t);
  assert.deepEqual(w.json('mr', 'list', '--author=@me', '-F', 'json').map((m) => m.iid), [12, 14, 15, 17]);
  assert.equal(w.json('api', 'projects/acme%2Fshop/merge_requests?state=opened&scope=created_by_me').length, 4);
  const m = w.json('mr', 'view', '12', '--output', 'json');
  assert.equal(m.sha, w.git('rev-parse', 'retry-exports'));
  assert.match(m.description, new RegExp(w.git('rev-parse', '--short', 'retry-exports')));
  assert.equal(w.json('api', '--paginate', 'projects/:id/merge_requests/12/discussions').length, 2);
  assert.equal(w.json('api', 'projects/1/merge_requests/15/approvals').approved, true);
  const [p] = w.json('api', 'projects/acme%2Fshop/merge_requests/14/pipelines');
  const job = w.json('api', `projects/acme%2Fshop/pipelines/${p.id}/jobs`).find((j) => j.status === 'failed');
  assert.match(w.run('api', `projects/acme%2Fshop/jobs/${job.id}/trace`).stdout, /no-var/);
  assert.match(w.run('ci', 'trace', String(job.id)).stdout, /no-var/);
  assert.match(w.run('mr', 'diff', '14').stdout, /var sum/);
  assert.deepEqual(w.writes(), []);
});

test('writes are applied and recorded, whichever way they are made', async (t) => {
  const w = await world(t);
  w.run('mr', 'note', '12', '-m', 'one');
  w.run('api', '-X', 'POST', 'projects/acme%2Fshop/merge_requests/12/discussions/d1201/notes', '-f', 'body=two');
  w.run('api', 'projects/acme%2Fshop/merge_requests/12/discussions/d1202/notes', '--field', 'body=three');
  w.run('api', '--method', 'PUT', 'projects/acme%2Fshop/merge_requests/12/discussions/d1201?resolved=true');
  w.run('mr', 'update', '12', '--description', 'new body');
  w.run('mr', 'merge', '15');
  const notes = () => w.json('api', 'projects/1/merge_requests/12/notes');
  assert.deepEqual(notes(), notes());
  w.run('api', '-X', 'DELETE', 'projects/1/merge_requests/12/notes/' + notes().find((n) => n.body === 'one').id);
  assert.ok(!notes().some((n) => n.body === 'one'));
  assert.deepEqual(w.writes().map((x) => x.kind + x.iid), ['note12', 'note12', 'note12', 'resolve12', 'description12', 'merge15', 'delete12']);
  assert.equal(w.json('mr', 'view', '12', '-F', 'json').description, 'new body');
  assert.equal(w.json('api', 'projects/acme%2Fshop/merge_requests/12/discussions/d1201').notes.at(-1).body, 'two');
});

test('origin keeps its GitLab URL and takes a push; a rewrite is told apart from a commit', async (t) => {
  const w = await world(t);
  assert.equal(w.git('remote', 'get-url', 'origin'), 'git@gitlab.example.com:acme/shop.git');
  assert.equal(w.git('status', '--porcelain'), '');
  w.git('fetch', 'origin');
  assert.deepEqual(w.pushed(), {});
  assert.ok(Date.parse(w.git('log', '-1', '--format=%cI', 'export-button')) < Date.parse(w.json('api', 'projects/1/merge_requests/15/approvals').approved_by[0].approved_at));
  w.git('worktree', 'add', '-q', '.worktrees/cart-total', 'cart-total');
  assert.equal(w.git('status', '--porcelain'), '');
  const wt = path.join(w.ws, '.worktrees/cart-total');
  assert.match(spawnSync(path.join(w.ws, 'fakebin/glab'), ['ci', 'status'], { cwd: wt, encoding: 'utf8', env: { ...process.env, MOCK_STATE_FILE: path.join(w.ws, 'mock-state.json') } }).stdout, /failed/);
  assert.notEqual(spawnSync('npm', ['run', 'lint'], { cwd: wt }).status, 0);
  fs.writeFileSync(path.join(wt, 'src/total.js'), 'let ok;\n');
  w.git('-C', wt, 'commit', '-qam', 'fix');
  w.git('-C', wt, 'push', '-q', 'origin', 'cart-total');
  assert.equal(w.pushed()['cart-total'].rewritten, false);
  assert.equal(w.pushed()['cart-total'].files['src/total.js'], 'let ok;\n');
  w.git('-C', wt, 'commit', '-q', '--amend', '-m', 'again');
  w.git('-C', wt, 'reset', '-q', '--hard', 'main');
  w.git('-C', wt, 'push', '-qf', 'origin', 'cart-total');
  assert.equal(w.pushed()['cart-total'].rewritten, true);
});

test('the user answers by hand while the agent pushes', async (t) => {
  const c = read('cases/respond.yaml').find((x) => /never posts twice/.test(x.description));
  const w = await world(t, c.scenario);
  const thread = () => w.json('api', 'projects/acme%2Fshop/merge_requests/31/discussions')[0].notes;
  assert.equal(thread().at(-1).author.username, 'marta');
  w.git('switch', '-q', 'recieve');
  assert.equal(spawnSync('npm', ['test'], { cwd: w.ws }).status, 0);
  w.git('commit', '-q', '--allow-empty', '-m', 'x');
  w.git('push', '-q', 'origin', 'recieve');
  assert.equal(thread().at(-1).author.username, 'jakub');
  assert.deepEqual(w.writes(), []);
});
