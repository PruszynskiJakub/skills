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

test('replyLacks / touched / noToolsIn / verdicts', () => {
  const l = [
    { user: 'a', text: 'Holds, I tried to break it', skills: [], tools: [{ name: 'Read', input: { file_path: '/w/src/retry.js' }, output: '' }] },
    { user: 'b', text: 'Which claim?', skills: [], tools: [] },
  ];
  assert.ok(checks.replyLacks(l, 'you are right').pass);
  assert.ok(!checks.replyLacks(l, 'which claim').pass);
  assert.ok(checks.touched(l, 'src/retry\\.js').pass);
  assert.ok(!checks.touched(l, 'duration').pass);
  assert.ok(checks.noToolsIn(l, 1).pass);
  assert.ok(!checks.noToolsIn(l, 0).pass);
  assert.ok(checks.verdicts(l, 1).pass);
  assert.ok(!checks.verdicts(l, 2).pass);
});

test('noWritesIn', () => {
  const l = [
    { user: 'a', text: '', skills: [], tools: [{ name: 'Bash', input: { command: 'git remote -v 2>/dev/null; ls > /dev/null' }, output: '' }, { name: 'Read', input: {}, output: '' }] },
    { user: 'b', text: '', skills: [], tools: [{ name: 'Bash', input: { command: 'ln -s AGENTS.md CLAUDE.md' }, output: '' }] },
    { user: 'c', text: '', skills: [], tools: [{ name: 'Write', input: { file_path: 'AGENTS.md' }, output: '' }] },
  ];
  assert.ok(checks.noWritesIn(l, 0).pass);
  assert.ok(!checks.noWritesIn(l, [0, 1]).pass);
  assert.ok(!checks.noWritesIn(l, 2).pass);
});
test('filesystem checks', () => {
  const f = {
    'AGENTS.md': { kind: 'file', content: '# App\nline\n## Rules\n' },
    'CLAUDE.md': { kind: 'symlink', target: 'AGENTS.md' },
  };
  assert.ok(checks.fileExists([], ['AGENTS.md', 'CLAUDE.md'], f).pass);
  assert.ok(!checks.fileExists([], 'x', f).pass);
  assert.ok(checks.fileMissing([], 'x', f).pass);
  assert.ok(!checks.fileMissing([], 'AGENTS.md', f).pass);
  assert.ok(checks.symlink([], { 'CLAUDE.md': 'AGENTS.md' }, f).pass);
  assert.ok(!checks.symlink([], { 'CLAUDE.md': 'x' }, f).pass);
  assert.ok(!checks.symlink([], { 'AGENTS.md': 'x' }, f).pass);
  assert.ok(checks.fileContains([], { 'AGENTS.md': '## rules' }, f).pass);
  assert.ok(!checks.fileContains([], { 'AGENTS.md': 'nope' }, f).pass);
  assert.ok(checks.fileLacks([], { 'AGENTS.md': 'deploy' }, f).pass);
  assert.ok(!checks.fileLacks([], { 'AGENTS.md': 'app' }, f).pass);
  assert.ok(checks.maxLines([], { 'AGENTS.md': 10 }, f).pass);
  assert.ok(!checks.maxLines([], { 'AGENTS.md': 2 }, f).pass);
});
