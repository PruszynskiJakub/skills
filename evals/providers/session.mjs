// Promptfoo provider: runs a scripted, possibly multi-turn Claude Code session against a
// throwaway workspace that holds the skills under test (+ mock provider scripts).
//
// Test vars:
//   turns      string[]  user messages; the first is the opening request, the rest are scripted replies
//   skills     string[]  skill paths under repo skills/, e.g. ["finance/invoice"]   (default: none)
//   overlay    string    fixtures/ dir copied over the workspace's skills (e.g. mock-intaxo -> providers/intaxo)
//   agentsmd   string    AGENTS.md content for the workspace (default: none)
//   env        object    extra env for the session (e.g. MOCK_KSEF: slow)
import { query } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');

function buildWorkspace(vars) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-eval-'));
  fs.mkdirSync(path.join(ws, '.claude/skills'), { recursive: true });
  for (const s of vars.skills || []) {
    const dest = path.join(ws, '.claude/skills', path.basename(s));
    fs.cpSync(path.join(repo, 'skills', s), dest, { recursive: true });
    if (vars.overlay && path.basename(s) === 'invoice') {
      // the mock replaces the real provider script; PROVIDER.md stays real
      fs.copyFileSync(path.join(here, '../fixtures', vars.overlay, 'intaxo.js'), path.join(dest, 'providers/intaxo/intaxo.js'));
    }
  }
  if (vars.agentsmd) fs.writeFileSync(path.join(ws, 'AGENTS.md'), vars.agentsmd);
  return ws;
}

export default class SessionProvider {
  id() { return 'skill-session'; }

  async callApi(_prompt, context) {
    const vars = context.vars.scenario;
    const turns = vars.turns;
    const ws = buildWorkspace(vars);
    // Never inherit real credentials; the mock needs none.
    const env = { ...process.env, INTAXO_TODAY: '2026-12-15', ...(vars.env || {}), MOCK_STATE_FILE: path.join(ws, 'mock-state.json') };
    for (const k of Object.keys(env)) if (/^INTAXO_/.test(k)) delete env[k];

    const log = []; // one entry per turn: { user, tools: [{name,input,output}], skills: [], text }
    let sessionId;
    try {
      for (const user of turns) {
        const entry = { user, tools: [], skills: [], text: '' };
        const pending = new Map();
        const options = {
          cwd: ws,
          env,
          settingSources: ['project'],
          allowedTools: ['Skill', 'Read', 'Bash', 'Glob', 'Grep'],
          permissionMode: 'default',
          maxTurns: 15,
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
      return { error: String(e && e.stack || e), metadata: { log } };
    }
    return {
      output: log.map((t, i) => `--- turn ${i + 1}: ${t.user}\n${t.text}`).join('\n'),
      metadata: { log, workspace: ws },
    };
  }
}
