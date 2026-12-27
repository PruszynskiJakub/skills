const test = require('node:test');
const assert = require('node:assert');

test('documents: what the session wrote for the user, not the fixture, the skill or package files', async () => {
  const { documents } = await import('./judge.mjs');
  const file = (content) => ({ kind: 'file', content });
  const fsx = {
    'old/README.md': file('same'), 'old/MANUAL.md': file('edited'), 'docs/process/orders.md': file('findings'),
    '.claude/skills/x/SKILL.md': file('skill'), 'new/package.json': file('{}'), 'new/a.js': file('code'), docs: { kind: 'dir' },
  };
  const out = documents(fsx, { 'old/README.md': 'same', 'old/MANUAL.md': 'original' });
  assert.match(out, /findings/);
  assert.match(out, /edited/);
  assert.doesNotMatch(out, /same|skill|\{\}|code/);
});

test('tellsPrompt: numbers the facts and carries the replies', async () => {
  const { tellsPrompt } = await import('./judge.mjs');
  const p = tellsPrompt(['one', 'two'], [{ user: 'q', text: 'the reply' }], {}, {});
  assert.match(p, /1\. one\n2\. two/);
  assert.match(p, /ASSISTANT: the reply/);
  assert.match(p, /\(none\)/);
});
