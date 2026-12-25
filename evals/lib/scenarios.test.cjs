const test = require('node:test'), assert = require('node:assert');
const { read, world } = require('./testing/world.cjs');

test('every scenario in the suite builds, and signed out means signed out', async (t) => {
  const seen = new Set();
  for (const f of ['routing', 'check', 'respond', 'open', 'faults']) for (const c of read(`cases/${f}.yaml`)) {
    const key = JSON.stringify(c.scenario || {});
    if (seen.has(key)) continue; // many cases share a world
    seen.add(key);
    const w = await world(t, c.scenario);
    const r = w.run('mr', 'list', '--author=@me');
    assert.equal(r.status, /not signed in/.test(c.description) ? 1 : 0, `${c.description}: ${r.stderr}`);
  }
});
