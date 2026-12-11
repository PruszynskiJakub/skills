const test = require('node:test');
const assert = require('node:assert');
const { checks } = require('./assertions.cjs');

const turn = (user, cmds = [], skills = [], text = '') => ({
  user, text, skills, tools: cmds.map((command) => ({ name: 'Bash', input: { command }, output: '' })),
});
const log = [
  turn('a', ['node x.js invoice --customer 1'], ['invoice']),
  turn('b', ['node x.js invoice --customer 1 --confirm'], [], 'Done, see SETUP'),
];

test('skill / noSkill', () => {
  assert.ok(checks.skill(log, 'invoice').pass);
  assert.ok(!checks.skill(log, ['invoice', 'other']).pass);
  assert.ok(checks.noSkill(log, 'other').pass);
  assert.ok(!checks.noSkill(log, 'invoice').pass);
});
test('ran / never', () => {
  assert.ok(checks.ran(log, 'x\\.js invoice').pass);
  assert.ok(!checks.ran(log, 'ksef').pass);
  assert.ok(!checks.never(log, '--confirm').pass);
  assert.ok(checks.never(log, 'ksef').pass);
});
test('atMost', () => {
  assert.ok(checks.atMost(log, { '--confirm': 1 }).pass);
  assert.ok(!checks.atMost(log, { 'invoice': 1 }).pass);
});
test('firstIn pins the turn', () => {
  assert.ok(checks.firstIn(log, { '--confirm': 1 }).pass);
  assert.ok(!checks.firstIn(log, { '--confirm': 0 }).pass);
  assert.ok(!checks.firstIn(log, { 'ksef': 1 }).pass);
});
test('replyContains is case-insensitive', () => {
  assert.ok(checks.replyContains(log, 'setup').pass);
  assert.ok(!checks.replyContains(log, 'missing').pass);
});
