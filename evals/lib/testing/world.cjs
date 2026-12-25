// Builds a pr-suite scenario without a model, for the tests of the fake GitLab and the pushable origin.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const YAML = require('yaml');

const suiteDir = path.join(__dirname, '../../suites/engineering-pr-keeper');
const read = (f) => YAML.parse(fs.readFileSync(path.join(suiteDir, f), 'utf8'), { merge: true });
async function world(t, sc = {}) {
  const lib = await import('../adapters/claude-session.mjs');
  const d = read('suite.yaml').defaults;
  const scenario = { ...d, ...sc, files: { ...d.files, ...sc.files } };
  const { root, ws } = lib.buildWorkspace(scenario);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const before = lib.remote(ws, scenario);
  const glab = path.join(ws, 'fakebin/glab');
  fs.chmodSync(glab, 0o755);
  const run = (...a) => spawnSync(glab, a, { cwd: ws, encoding: 'utf8', env: { ...process.env, MOCK_STATE_FILE: path.join(ws, 'mock-state.json') } });
  const writes = () => { try { return fs.readFileSync(path.join(ws, 'forge-writes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  const git = (...a) => execFileSync('git', a, { cwd: ws, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return { ws, run, json: (...a) => { const r = run(...a); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); }, writes, git, pushed: () => lib.pushes(ws, before, lib.remote(ws, scenario)) };
}
module.exports = { read, world };
