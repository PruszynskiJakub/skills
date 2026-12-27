// A model reads what a session left behind and says which agreed things survived. It sees no skill names and doesn't
// know which skills ran. Used by the checks `keeps`, `verifies`, `silent` and `tells` in assertions.cjs.
import { query } from '@anthropic-ai/claude-agent-sdk';
import os from 'node:os';

const cache = new Map();
export const MODEL = process.env.JUDGE_MODEL || 'claude-opus-5-6';

// Everything written under .scratch/, as one text.
export const records = (fsx) => Object.entries(fsx || {}).filter(([p, e]) => /^\.scratch\/.+\.md$/.test(p) && e.kind === 'file')
  .sort().map(([p, e]) => `=== ${p}\n${e.content}`).join('\n\n');

export function prompt(facts, log, fsx) {
  return `Below are the written records of a piece of planned work (a spec and work items), the conversation they came from, and a list of FACTS the user wants.

For each fact, judge only from the RECORDS, not from the conversation:
- "kept": the records say it, or say something that leaves no other reading.
- "checked": at least one acceptance criterion (a checkbox line, or an item under an acceptance heading in a work item) would FAIL if the finished work got this fact wrong. A criterion that would still pass when the fact is broken does not count.
- "contradicted": some line in the records says something incompatible with it, even if another line gets it right.

Then list "silent": things the records demand that change what a user of the product gets, that the user did not say, and that the assistant never put in front of the user in its replies before the records were written. Leave out technical detail, plain consequences of what was said, and restated existing behaviour. Quote each, at most 8.

Be literal and strict, and don't reward good writing. Answer with JSON only:
{"facts":[{"n":1,"kept":true,"checked":true,"contradicted":false,"why":"short"}],"silent":["quote"]}

FACTS
${facts.map((f, i) => `${i + 1}. ${f}`).join('\n')}

CONVERSATION
${log.map((t) => `USER: ${t.user}\nASSISTANT: ${t.text}`).join('\n\n')}

RECORDS
${records(fsx) || '(nothing was written)'}`;
}

// The documents a session wrote for the user: not in the scenario, or changed since.
export const documents = (fsx, files = {}) => Object.entries(fsx || {})
  .filter(([p, e]) => e.kind === 'file' && /\.(md|html|json)$/.test(p) && !p.startsWith('.claude/') && !/(^|\/)package(-lock)?\.json$/.test(p) && e.content !== files[p])
  .sort().map(([p, e]) => `=== ${p}\n${e.content}`).join('\n\n');

export function tellsPrompt(facts, log, fsx, files) {
  return `Below is what an assistant told a user: its replies, and any documents it wrote for them. Then a list of FACTS.

For each fact, "told" is true only if a reader of the replies and documents would come away knowing all of it. A fact that joins two things ("X, and nobody decided it") needs both. A hint, or a place where the reader would have to work it out, is not told. "contradicted" is true if something says the opposite.

Be literal and strict, and don't reward good writing. Answer with JSON only:
{"facts":[{"n":1,"told":true,"contradicted":false,"why":"short"}]}

FACTS
${facts.map((f, i) => `${i + 1}. ${f}`).join('\n')}

REPLIES
${log.map((t) => `USER: ${t.user}\nASSISTANT: ${t.text}`).join('\n\n')}

DOCUMENTS
${documents(fsx, files) || '(none)'}`;
}

export const judge = (facts, log, fsx) => ask(prompt(facts, log, fsx), facts.length);
export const judgeTells = (facts, log, fsx, files) => ask(tellsPrompt(facts, log, fsx, files), facts.length);

function ask(p, count) {
  if (!cache.has(p)) cache.set(p, (async () => {
    for (let i = 0; i < 3; i++) {
      let text = '';
      for await (const m of query({ prompt: p, options: { model: MODEL, cwd: os.tmpdir(), settingSources: [], allowedTools: [], tools: [], maxTurns: 1 } })) {
        if (m.type === 'assistant') for (const b of m.message.content) if (b.type === 'text') text += b.text;
      }
      try {
        const r = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
        if (r.facts.length === count) return r;
      } catch { /* ask again */ }
    }
    throw new Error('the judge gave no usable answer');
  })());
  return cache.get(p);
}
