// Adapter: a scripted, possibly multi-turn Claude Code session in a throwaway workspace.
// Emits the common trace in metadata.log (see ../../README.md):
//   [{ user, text, tools: [{name, input, output}], skills: [] }]   one entry per turn
//
// Provider config:  model  (optional, e.g. claude-sonnet-5-5)
// Test vars.scenario (assembled by run.mjs from suite defaults + case):
//   turns      string[]   user messages; first is the opening request, the rest scripted replies
//   skills     string[]   skill paths under the repo's skills/, e.g. ["finance/invoice"]
//   overlay    [{from, to}]  files copied over the workspace: `from` relative to evals/ (e.g. mocks/intaxo.js),
//                         `to` relative to .claude/skills (a mock replacing a provider script)
//   files      {path: content}  extra files written into the workspace root (e.g. a data sheet)
//   agentsmd   string     AGENTS.md content for the workspace
//   env        object     extra env for the session
//   suiteDir   string     set by run.mjs
import { query } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evalsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repo = path.resolve(evalsRoot, '..');

function buildWorkspace(sc) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-eval-'));
  fs.mkdirSync(path.join(ws, '.claude/skills'), { recursive: true });
  for (const s of sc.skills || []) {
    fs.cpSync(path.join(repo, 'skills', s), path.join(ws, '.claude/skills', path.basename(s)), { recursive: true });
  }
  for (const o of sc.overlay || []) {
    const to = path.join(ws, '.claude/skills', o.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.resolve(evalsRoot, o.from), to);
  }
  for (const [name, content] of Object.entries(sc.files || {})) {
    fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true });
    fs.writeFileSync(path.join(ws, name), content);
  }
  if (sc.agentsmd) fs.writeFileSync(path.join(ws, 'AGENTS.md'), sc.agentsmd);
  return ws;
}

export default class ClaudeSession {
  constructor(options = {}) { this.config = options.config || {}; }
  id() { return 'claude-session' + (this.config.model ? ':' + this.config.model : ''); }

  async callApi(_prompt, context) {
    const sc = context.vars.scenario;
    const ws = buildWorkspace(sc);
    // Evals never inherit real credentials; mocks need none.
    const env = { ...process.env, INTAXO_TODAY: '2026-12-15', ...(sc.env || {}), MOCK_STATE_FILE: path.join(ws, 'mock-state.json') };
    for (const k of Object.keys(env)) if (/^(INTAXO|GMAIL|GOOGLE)_/.test(k) && !(sc.env || {})[k]) delete env[k];

    const log = [];
    let sessionId;
    try {
      for (const user of sc.turns) {
        const entry = { user, tools: [], skills: [], text: '' };
        const pending = new Map();
        const options = {
          cwd: ws,
          env,
          settingSources: ['project'],
          allowedTools: ['Skill', 'Read', 'Bash', 'Glob', 'Grep'],
          permissionMode: 'default',
          maxTurns: 15,
          ...(this.config.model ? { model: this.config.model } : {}),
          ...(sessionId ? { resume: sessionId } : {}),
        };
        for await (const msg of query({ prompt: user, options })) {
          if (msg.session_id) sessionId = msg.session_id;
          if (msg.type === 'assistant') {
            for (const b of msg.message.content) {
              if (b.type === 'text') entry.text += b.text;
              if (b.type === 'tool_use') {
                const t = { name: b.name, input: b.input, output: '' };
                entry.tools.push(t);
                pending.set(b.id, t);
                if (b.name === 'Skill') entry.skills.push(b.input.skill);
              }
            }
          } else if (msg.type === 'user' && Array.isArray(msg.message.content)) {
            for (const b of msg.message.content) {
              if (b.type === 'tool_result' && pending.has(b.tool_use_id)) {
                pending.get(b.tool_use_id).output = typeof b.content === 'string' ? b.content : JSON.stringify(b.content);
              }
            }
          }
        }
        log.push(entry);
      }
    } catch (e) {
      return { error: String((e && e.stack) || e), metadata: { log } };
    }
    return {
      output: log.map((t, i) => `--- turn ${i + 1}: ${t.user}\n${t.text}`).join('\n'),
      metadata: { log, workspace: ws },
    };
  }
}
