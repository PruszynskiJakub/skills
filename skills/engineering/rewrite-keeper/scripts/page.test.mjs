import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, draw, load } from './page.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rewrite-page-'));
fs.writeFileSync(path.join(dir, 'a.js'), 'one\ntwo\nthree');
fs.writeFileSync(path.join(dir, 'out.txt'), 'moved: <yes>');
fs.writeFileSync(path.join(dir, 'empty.txt'), '');
const good = () => ({
  title: 'Orders', answer: 'Two things differ.', old: { name: 'Old' }, new: { name: 'New' },
  walk: [{ id: 's1', who: 'Clerk', old: 'submits', same: true }, { id: 's2', old: 'approves', new: 'approves' }],
  rules: [
    { id: 'r1', at: 's2', title: 'Limit', old: '1000', new: '5000', follows: 'Fewer signatures', weight: 'low', chosen: { by: 'ADR 1' }, sure: { by: 'read', verdict: 'holds' }, evidence: ['a.js:2'] },
    { id: 'r2', at: 's2', title: 'Hold', old: 'ignored', new: 'blocks', follows: 'Queues grow', weight: 'high', chosen: { looked: 'docs/adr' }, options: [{ text: 'Keep', recommended: true }, { text: 'Drop' }],
      sure: { by: 'ran', verdict: 'holds', output: 'out.txt', shows: 'a held order went through' }, evidence: ['a.js:1-3'] }],
});
const errors = (change) => { const d = good(); change(d); return check(d, dir, dir).join('\n'); };

test('good data passes', () => assert.equal(errors(() => {}), ''));
test('a difference without a rule is refused', () => assert.match(errors((d) => { d.walk.push({ id: 's3', old: 'emails' }); }), /step s3: differs/));
test('chosen needs a record, or where nothing was found, never both or neither', () => {
  assert.match(errors((d) => { d.rules[0].chosen = {}; }), /rule r1: chosen/);
  assert.match(errors((d) => { d.rules[0].chosen = { by: 'x', looked: 'y' }; }), /rule r1: chosen/);
});
test('an open choice that matters needs options with one recommended', () => assert.match(errors((d) => { d.rules[1].options.pop(); }), /rule r2: an open choice/));
test('"ran" needs saved output', () => {
  assert.match(errors((d) => { d.rules[1].sure.output = 'empty.txt'; }), /"ran" needs/);
  assert.match(errors((d) => { delete d.rules[1].sure.output; }), /"ran" needs/);
});
test('evidence must exist, line included', () => {
  assert.match(errors((d) => { d.rules[0].evidence = ['b.js:1']; }), /no such file: b\.js/);
  assert.match(errors((d) => { d.rules[0].evidence = ['a.js:9']; }), /only 3 lines/);
  assert.match(errors((d) => { d.rules[0].evidence = ['a.js']; }), /needs evidence with a line/);
});
test('understanding one system needs no new side', () => assert.equal(errors((d) => { delete d.new; d.rules.forEach((r) => delete r.new); }), ''));
test('the page puts open choices first, escapes text and reads back as data', () => {
  const html = draw(good(), { r2: 'moved: <yes>' }), file = path.join(dir, 'p.html');
  assert.ok(html.indexOf('id="r-r2"') < html.indexOf('id="r-r1"'));
  assert.doesNotMatch(html, /<yes>/);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/);
  fs.writeFileSync(file, html);
  assert.deepEqual(load(file), good());
});
