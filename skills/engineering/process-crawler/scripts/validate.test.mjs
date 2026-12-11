import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateInventory, validateReport } from './validate.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
fs.writeFileSync(path.join(dir, 'ok.log'), 'ran it');
fs.writeFileSync(path.join(dir, 'empty.log'), '');

const inv = (rules, extra = {}) => ({
  kind: 'inventory', role: 'baseline', system: 'S', version: '1',
  areas: [{ id: 'a', name: 'A', state: 'crawled', framing: 'f', flow: { steps: [{ id: 's1', label: 'one' }, { id: 's2', label: 'two' }] }, axes: [{ name: 'lock', values: ['free', 'locked'] }],
    behaviours: [{ id: 'B1', story: 'As an author, I publish', cell: { lock: 'free' }, status: 'covered', ruleIds: ['R1'] }] }],
  rules: rules.map((r) => ({ id: 'R1', areaId: 'a', text: 't', livesIn: 'in-system', evidence: ['src/svc.java:1'], ...r })), ...extra,
});

test('observed with a real artifact passes', () => {
  assert.deepEqual(validateInventory(inv([{ confidence: 'observed', artifact: 'ok.log' }]), dir).errors, []);
});
test('observed without artifact, missing file or empty file fails', () => {
  for (const artifact of [undefined, 'nope.log', 'empty.log'])
    assert.equal(validateInventory(inv([{ confidence: 'observed', artifact }]), dir).errors.length, 1);
});
test('--fix downgrades to read and flags it', () => {
  const i = inv([{ confidence: 'observed', artifact: 'nope.log' }]);
  const r = validateInventory(i, dir, { fix: true });
  assert.deepEqual(r.errors, []);
  assert.equal(i.rules[0].confidence, 'read');
  assert.equal(i.rules[0].claimedObserved, true);
});
test('read or observed needs a code reference; docs alone are only claimed', () => {
  assert.equal(validateInventory(inv([{ confidence: 'read', evidence: ['ADR 0012'] }]), dir).errors.length, 1);
  assert.deepEqual(validateInventory(inv([{ confidence: 'claimed', livesIn: 'outside-system', evidence: ['ADR 0012'] }]), dir).errors, []);
});
test('any source file counts as code, a doc with a line number does not', () => {
  for (const e of ['web/order.jsp:12', 'conf/app.properties:3', 'App.scala:4', 'job.cbl:100', 'Form.vb:30'])
    assert.deepEqual(validateInventory(inv([{ confidence: 'read', evidence: [e] }]), dir).errors, [], e);
  for (const e of ['docs/MANUAL.md:4', 'notes.txt:2', 'spec.pdf:3', 'adr/0011.adoc:9'])
    assert.equal(validateInventory(inv([{ confidence: 'read', evidence: [e] }]), dir).errors.length, 1, e);
});
test('a claimed rule cannot support mirror or deviate', () => {
  const b = inv([{ confidence: 'claimed', livesIn: 'outside-system', evidence: ['manual'] }]);
  const r = validateReport({ items: [item({ verdict: 'mirror' })] }, b, tgt);
  assert.equal(r.errors.length, 1);
});
test('crawled area without behaviours, and not-reached without reason, fail', () => {
  const i = inv([{ confidence: 'read' }]);
  i.areas[0].behaviours = [];
  i.areas.push({ id: 'b', name: 'B', state: 'not-reached' });
  assert.equal(validateInventory(i, dir).errors.length, 2);
});
test('a story may name "the" actor, such as a person outside the system', () => {
  const i = inv([{ confidence: 'read' }]);
  i.areas[0].behaviours[0].story = 'As the configurator, I link the template by hand';
  assert.deepEqual(validateInventory(i, dir).errors, []);
});
test('a crawled area needs a flow of at least two steps', () => {
  const i = inv([{ confidence: 'read' }]);
  i.areas[0].flow = { steps: [{ id: 's1', label: 'one' }] };
  assert.equal(validateInventory(i, dir).errors.length, 1);
});
test('alignment rows must name real steps and items', () => {
  const r = validateReport({ items: [item({})], alignment: [{ areaId: 'a', baseline: 's1', target: 'zz', itemId: 'I1' }] }, base, tgt);
  assert.equal(r.errors.length, 1);
  assert.deepEqual(validateReport({ items: [item({})], alignment: [{ areaId: 'a', baseline: 's1', target: 's2', itemId: 'I1' }] }, base, tgt).errors, []);
});
test('a plural or bare actor is fine: "As branch staff, I ..."', () => {
  const i = inv([{ confidence: 'read' }]);
  i.areas[0].behaviours[0].story = 'As branch staff, I see the new agreement';
  assert.deepEqual(validateInventory(i, dir).errors, []);
});
test('render refuses data that fails validation', async () => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'), os = await import('node:os'), p = await import('node:path');
  const d = fs.mkdtempSync(p.join(os.tmpdir(), 'pc-')), f = p.join(d, 'inv.json');
  const i = inv([{ confidence: 'read' }]); i.areas[0].behaviours[0].story = 'Publish things';
  fs.writeFileSync(f, JSON.stringify(i));
  const render = new URL('./render.mjs', import.meta.url).pathname;
  assert.throws(() => execFileSync('node', [render, 'inventory', f, '-o', p.join(d, 'out.html')], { stdio: 'pipe' }));
  assert.equal(fs.existsSync(p.join(d, 'out.html')), false);
});
test('cell must use declared axes and values; story must be As a ...', () => {
  const i = inv([{ confidence: 'read' }]);
  i.areas[0].behaviours[0].cell = { lock: 'jammed', speed: 'fast' };
  i.areas[0].behaviours[0].story = 'Publish things';
  assert.equal(validateInventory(i, dir).errors.length, 3);
});

const base = inv([{ confidence: 'read' }]);
const tgt = { ...inv([{ confidence: 'read' }]), role: 'target' };
const item = (o) => ({ id: 'I1', areaId: 'a', title: 't', verdict: 'mirror', baselineBehaviour: 'a::B1', targetBehaviour: 'a::B1', baselineRuleIds: ['R1'], targetRuleIds: ['R1'], ...o });
const diff = { verdict: 'deviate', stance: 'bug', basis: 'decided', source: 'ADR 1', impact: 'i', risk: { level: 'high', evidence: 'R1' } };

test('mirror and a fully specified decided deviation pass', () => {
  assert.deepEqual(validateReport({ items: [item({})] }, base, tgt).errors, []);
  assert.deepEqual(validateReport({ items: [item(diff)] }, base, tgt).errors, []);
});
test('dropped needs baseline evidence; new needs target evidence', () => {
  assert.equal(validateReport({ items: [item({ ...diff, verdict: 'dropped', baselineRuleIds: [] })] }, base, tgt).errors.length, 1);
  assert.equal(validateReport({ items: [item({ ...diff, verdict: 'new', targetRuleIds: [] })] }, base, tgt).errors.length, 1);
});
test('decided needs a source; unexplained needs 2-3 options, one recommended', () => {
  assert.equal(validateReport({ items: [item({ ...diff, source: undefined })] }, base, tgt).errors.length, 1);
  const un = { ...diff, basis: 'unexplained' };
  assert.equal(validateReport({ items: [item(un)] }, base, tgt).errors.length, 2);
  const opts = [{ label: 'a', tradeoff: 'x', recommended: true }, { label: 'b', tradeoff: 'y' }];
  assert.deepEqual(validateReport({ items: [item({ ...un, options: opts })] }, base, tgt).errors, []);
});
test('unknown rule ids fail; behaviours without a verdict warn', () => {
  assert.equal(validateReport({ items: [item({ baselineRuleIds: ['R9'] })] }, base, tgt).errors.length, 1);
  assert.equal(validateReport({ items: [] }, base, tgt).warnings.length, 3);
});
