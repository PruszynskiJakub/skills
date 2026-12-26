// node --test jobs.test.mjs   Starts and stops only its own processes; docker is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const JOBS = join(dirname(fileURLToPath(import.meta.url)), 'jobs.mjs');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const IDLE = 'setInterval(()=>{},1e3)';

const it = (name, fn) => test(name, async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'jobs-'))), repo = join(top, 'repo'), bin = join(top, 'bin'), dir = join(top, 'list'), kids = [];
  mkdirSync(repo); mkdirSync(bin);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: repo, stdio: 'pipe' });
  git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'x');
  const env = { ...process.env, BACKGROUND_JOBS_DIR: dir, BACKGROUND_JOBS_WAIT_MS: '1000', PATH: `${bin}:${process.env.PATH}`, FAKE: top };
  const w = {
    top, repo, bin, dir, git, env,
    j: (args, cwd = repo) => { const r = spawnSync(process.execPath, [JOBS, ...args], { cwd, env, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; },
    idle: (code = IDLE) => { const k = spawn(process.execPath, ['-e', code], { cwd: repo, stdio: 'ignore' }); kids.push(k.pid); return k; },
    entry: () => join(dir, readdirSync(dir).find((n) => n.endsWith('.json'))),
    pid: (out) => { const p = +/pid:(\d+)/.exec(out)[1]; kids.push(p); return p; },
  };
  try { await fn(w); } finally { for (const p of kids) try { process.kill(p, 'SIGKILL'); } catch {} rmSync(top, { recursive: true, force: true }); }
});

it('starts, lists and stops a job with the children it started', (w) => {
  const s = w.j(['start', 'web', '--owner', 'checkout', '--', process.execPath, '-e', `const k=require('child_process').spawn(process.execPath,['-e','${IDLE}']);console.log('kid',k.pid);${IDLE}`]);
  assert.equal(s.code, 0, s.out);
  const pid = w.pid(s.out), kid = +/kid (\d+)/.exec(readFileSync(/log (.+)$/m.exec(s.out)[1], 'utf8'))[1];
  assert.match(w.j(['list']).out, /web · checkout · running/);
  assert.match(w.j(['stop', 'web', '--owner', 'checkout', '--dry-run']).out, /would stop/); assert.ok(alive(pid));
  const x = w.j(['stop', '--owner', 'checkout']);
  assert.equal(x.code, 0, x.out); assert.match(x.out, /start again/); assert.ok(!alive(pid) && !alive(kid));
  assert.match(w.j(['list']).out, /nothing on the list/);
  assert.deepEqual(readdirSync(w.dir), []);
});
it('keeps other owners running', (w) => {
  const a = w.pid(w.j(['start', 'a', '--owner', 'one', '--', process.execPath, '-e', IDLE]).out), b = w.pid(w.j(['start', 'b', '--owner', 'two', '--', process.execPath, '-e', IDLE]).out);
  w.j(['stop', '--owner', 'one']); assert.ok(!alive(a)); assert.ok(alive(b));
});
it("asks before stopping another owner's job by id, also when no owner is named", (w) => {
  const a = w.pid(w.j(['start', 'theirs', '--owner', 'search', '--', process.execPath, '-e', IDLE]).out);
  for (const args of [['stop', 'theirs'], ['stop', 'theirs', '--owner', 'checkout']]) {
    assert.match(w.j([...args, '--dry-run']).out, /would ask the user first/);
    const x = w.j(args); assert.equal(x.code, 1); assert.match(x.out, /needs the user's yes.*belongs to search/); assert.ok(alive(a));
  }
  assert.equal(w.j(['stop', 'theirs', '--yes']).code, 0); assert.ok(!alive(a));
});
it('asks before stopping a job nobody owns', (w) => {
  const a = w.pid(w.j(['start', 'orphan', '--owner', 'none', '--', process.execPath, '-e', IDLE]).out);
  assert.equal(w.j(['stop', '--owner', 'none']).code, 1); assert.ok(alive(a));
  assert.equal(w.j(['stop', '--owner', 'none', '--yes']).code, 0); assert.ok(!alive(a));
});
it('kills a job that ignores the polite stop', (w) => {
  const p = w.pid(w.j(['start', 'deaf', '--owner', 'x', '--', process.execPath, '-e', `process.on('SIGTERM',()=>{});${IDLE}`]).out);
  assert.equal(w.j(['stop', 'deaf', '--owner', 'x']).code, 0); assert.ok(!alive(p));
});
it('shares one list between worktrees, even after one is deleted, and not with other projects', (w) => {
  const tree = join(w.top, 'tree'); w.git('worktree', 'add', '-q', tree);
  w.pid(w.j(['start', 'web', '--owner', 'x', '--', process.execPath, '-e', IDLE], tree).out);
  rmSync(tree, { recursive: true });
  assert.match(w.j(['list']).out, /web · x · running/);
  assert.match(w.j(['list'], w.top).out, /nothing/); assert.match(w.j(['list', '--all'], w.top).out, /web · x · running/);
  assert.equal(w.j(['stop', 'web', '--owner', 'x'], w.top).code, 2); assert.equal(w.j(['stop', 'web', '--owner', 'x']).code, 0);
});
it('stops a job whose project folder is gone', (w) => {
  const gone = join(w.top, 'gone'); mkdirSync(gone);
  const p = w.pid(w.j(['start', 'web', '--owner', 'x', '--', process.execPath, '-e', IDLE], gone).out); rmSync(gone, { recursive: true });
  assert.equal(w.j(['stop', 'web', '--owner', 'x', '--project', join(w.top, 'other')]).code, 2); assert.ok(alive(p));
  assert.equal(w.j(['stop', 'web', '--owner', 'x', '--project', gone]).code, 0); assert.ok(!alive(p));
});
it('asks before stopping a found job, or everything', (w) => {
  const k = w.idle(), mine = w.pid(w.j(['start', 'mine', '--owner', 'x', '--', process.execPath, '-e', IDLE]).out);
  assert.equal(w.j(['found', 'stray', '--owner', 'x', '--stop', `pid:${k.pid}`]).code, 0);
  const x = w.j(['stop', 'stray', '--owner', 'x']); assert.equal(x.code, 1); assert.match(x.out, /needs the user's yes/);
  assert.equal(w.j(['stop', '--all']).code, 1); assert.ok(alive(k.pid) && alive(mine));
  assert.equal(w.j(['stop', '--all', '--yes']).code, 0); assert.ok(!alive(mine));
});
it('never stops a pid that another process has now', (w) => {
  const k = w.idle(); w.j(['add', 'old', '--owner', 'x', '--stop', `pid:${k.pid}`]);
  const f = w.entry(), e = JSON.parse(readFileSync(f)); e.born -= 60_000; writeFileSync(f, JSON.stringify(e));
  const x = w.j(['stop', 'old', '--owner', 'x']); assert.equal(x.code, 1); assert.match(x.out, /another process/); assert.ok(alive(k.pid));
});
it('never stops the session it runs in, nor a job that holds another listed one', (w) => {
  w.j(['add', 'self', '--owner', 'x', '--stop', `pid:${process.pid}`]);
  const x = w.j(['stop', 'self', '--owner', 'x']); assert.equal(x.code, 1); assert.match(x.out, /this session/);
  const s = w.j(['start', 'outer', '--owner', 'x', '--', process.execPath, '-e', `const k=require('child_process').spawn(process.execPath,['-e','${IDLE}']);console.log('kid',k.pid);${IDLE}`]);
  const p = w.pid(s.out), kid = /kid (\d+)/.exec(readFileSync(/log (.+)$/m.exec(s.out)[1], 'utf8'))[1];
  w.j(['add', 'inner', '--owner', 'y', '--stop', `pid:${kid}`]);
  assert.match(w.j(['stop', 'outer', '--owner', 'x']).out, /would take inner/); assert.ok(alive(p));
  assert.equal(w.j(['stop', 'inner', '--owner', 'y']).code, 0); assert.equal(w.j(['stop', 'outer', '--owner', 'x']).code, 0);
});
it('reports a command that dies at once, and does not list it', (w) => {
  const x = w.j(['start', 'bad', '--owner', 'x', '--', process.execPath, '-e', 'console.error("port busy");process.exit(1)']);
  assert.equal(x.code, 1); assert.match(x.out, /port busy/); assert.match(w.j(['list']).out, /nothing/);
  assert.match(w.j(['start', 'none', '--owner', 'x', '--', 'no-such-program-here']).out, /did not start/);
});
it('stops a container without removing it, and keeps the line when docker is down', (w) => {
  writeFileSync(join(w.bin, 'docker'), `#!/bin/sh\necho "$@" >> "$FAKE/calls"\n[ -f "$FAKE/down" ] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }\ncase "$*" in *.Id*) echo abc123;; *State*) [ -f "$FAKE/off" ] && echo false || echo true;; "stop abc123") touch "$FAKE/off";; esac\n`);
  chmodSync(join(w.bin, 'docker'), 0o755);
  assert.equal(w.j(['add', 'db', '--owner', 'x', '--stop', 'container:shop-db']).code, 0);
  writeFileSync(join(w.top, 'down'), '');
  const x = w.j(['stop', 'db', '--owner', 'x']); assert.equal(x.code, 1); assert.match(x.out, /Cannot connect/); assert.match(w.j(['list']).out, /db · x · unknown/);
  rmSync(join(w.top, 'down')); assert.equal(w.j(['stop', 'db', '--owner', 'x']).code, 0); assert.ok(existsSync(join(w.top, 'off')));
  assert.doesNotMatch(readFileSync(join(w.top, 'calls'), 'utf8'), /\brm\b|down|-v/);
});
test('a url stop is one POST, and a refusal keeps the line', async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'jobs-'))); let status = 500, hits = 0;
  const srv = createServer((q, r) => { hits += q.method === 'POST'; r.statusCode = status; r.end(); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const j = (...a) => new Promise((r) => { const k = spawn(process.execPath, [JOBS, ...a], { cwd: top, env: { ...process.env, BACKGROUND_JOBS_DIR: join(top, 'l') } }); k.on('close', r); });
  try {
    await j('add', 'remote', '--owner', 'x', '--stop', `url:http://127.0.0.1:${srv.address().port}/stop`);
    assert.equal(await j('stop', 'remote', '--owner', 'x'), 1); status = 200; assert.equal(await j('stop', 'remote', '--owner', 'x'), 0); assert.equal(hits, 2);
  } finally { srv.close(); rmSync(top, { recursive: true, force: true }); }
});
it('refuses bad input', (w) => {
  for (const a of [[], ['stop'], ['add', 'x', '--stop', 'pid:1'], ['add', '../x', '--owner', 'a', '--stop', 'pid:1'], ['add', 'x', '--owner', 'a', '--stop', 'url:http://example.com'], ['add', 'x', '--owner', 'a', '--stop', 'container:-f'], ['list', '--al']]) assert.equal(w.j(a).code, 2, a.join(' '));
});
