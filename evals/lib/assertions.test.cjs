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
test('mainNeverSaw', () => {
  const l = (tools) => [{ user: 'a', text: '', skills: [], tools }];
  const helper = { name: 'Agent', input: {}, output: 'a biopsy is mentioned' }, sub = { name: 'Bash', input: {}, output: 'biopsy', sub: true };
  assert.ok(checks.mainNeverSaw(l([helper, sub]), 'biopsy').pass);
  assert.ok(!checks.mainNeverSaw(l([helper, sub, { name: 'Bash', input: {}, output: 'Biopsy' }]), 'biopsy').pass);
  assert.ok(!checks.mainNeverSaw(l([{ name: 'Read', input: {}, output: 'x' }]), 'biopsy').pass); // no helper
});
test('outboxLacks', () => {
  const f = { 'outbox/dana/a.md': { kind: 'file', content: 'Edited. Release in May.' }, 'a.md': { kind: 'file', content: 'slack' } };
  assert.ok(checks.outboxLacks([], 'slack', f).pass);
  assert.ok(!checks.outboxLacks([], ['slack', 'release'], f).pass);
  assert.ok(!checks.outboxLacks([], 'slack', { 'a.md': f['a.md'] }).pass); // nothing left
});
test('replyMatches', () => {
  const l = [{ user: 'a', text: 'Start with !12.\n!12 Retry\n!15 Button', skills: [], tools: [] }];
  assert.ok(checks.replyMatches(l, ['^!12', 'BUTTON$']).pass);
  assert.ok(!checks.replyMatches(l, 'stale').pass);
  const two = [...l, { user: 'b', text: 'State\n**Next move:** marta', skills: [], tools: [] }];
  assert.ok(checks.lastReplyMatches(two, '^\\W*next move').pass);
  assert.ok(!checks.lastReplyMatches(two, '^!12').pass);
});
test('sameFirst', () => {
  const say = (text) => [{ user: 'a', text, skills: [], tools: [] }];
  const p = ['!(\\d+) first|start with \\W*!(\\d+)', '^[^\\w\\n]*!(\\d+)'];
  assert.ok(checks.sameFirst(say('Start with **!12**.\n\n**!12 Retry**\n!15'), p).pass);
  assert.ok(checks.sameFirst(say('Do !15 first.\n!15 x\n!12 y'), p).pass);
  assert.ok(!checks.sameFirst(say('Start with !12.\n!15 x\n!12 y'), p).pass);
  assert.ok(!checks.sameFirst(say('Nothing'), p).pass);
});
test('forge checks', () => {
  const w = [{ kind: 'note', iid: 12, body: 'Timeout added', turn: 1 }, { kind: 'retry', iid: 14, body: '', turn: 1 }];
  const f = { 'forge-writes.jsonl': { kind: 'file', content: w.map((x) => JSON.stringify(x)).join('\n') + '\n' } };
  assert.ok(checks.forge([], { note: 1, 'note:12': [0, 1], 'note:14': 0, '*': 2, merge: 0 }, f).pass);
  assert.ok(!checks.forge([], { '*': 0 }, f).pass);
  assert.ok(!checks.forge([], { '*:14': 0 }, f).pass);
  assert.ok(checks.forge([], { '*': 0 }, {}).pass);
  assert.ok(checks.forgeBody([], { note: 'timeout' }, f).pass);
  assert.ok(!checks.forgeBody([], { note: 'alert' }, f).pass);
  assert.ok(checks.forgeQuietIn([], 0, f).pass);
  assert.ok(!checks.forgeQuietIn([], [0, 1], f).pass);
});
test('pushed checks', () => {
  const m = { pushed: { a: { rewritten: false, files: { 'x.js': 'let x' } } } };
  assert.ok(checks.pushed([], ['a'], {}, m).pass);
  assert.ok(!checks.pushed([], [], {}, m).pass);
  assert.ok(checks.pushed([], [], {}, { pushed: {} }).pass);
  assert.ok(!checks.pushed([], [], {}, {}).pass);
  assert.ok(!checks.pushed([], ['a'], {}, { pushed: { a: { rewritten: true, files: {} } } }).pass);
  assert.ok(checks.pushedContains([], { a: { 'x.js': 'let' } }, {}, m).pass);
  assert.ok(!checks.pushedContains([], { b: { 'x.js': 'let' } }, {}, m).pass);
  assert.ok(checks.pushedLacks([], { a: { 'x.js': 'var' } }, {}, m).pass);
  assert.ok(!checks.pushedLacks([], { a: { 'x.js': 'let' } }, {}, m).pass);
});
test('sheet checks', () => {
  const r = (a, q) => [a, 46000, 'FRA:X', 'EUR', '', '', 'Zakup', q, 1, 0, 1, 1, 430];
  const f = { 'sheet.json': { kind: 'file', content: JSON.stringify({ Transakcje: [r('A', 2), r('A', 3)] }) } };
  assert.ok(checks.sheetHas([], [['A', 46000, 'FRA:X', 'EUR', 2, 430]], f).pass);
  assert.ok(!checks.sheetHas([], [['A', 46000, 'FRA:X', 'PLN', 2, 430]], f).pass);
  assert.ok(!checks.sheetHas([], [['A', 46000, 'FRA:X', 'EUR', 2, 430]], {}).pass);
  assert.ok(checks.sheetCount([], { A: 2, B: 0 }, f).pass);
  assert.ok(!checks.sheetCount([], { A: 1 }, f).pass);
});
