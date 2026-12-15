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
//   plugin     boolean    install `skills` as the local plugin "eval" instead of into the workspace's
//                         .claude/skills, so the agent may create that folder itself. Invoke a skill with
//                         "/eval:<name>" (the only way to reach one with disable-model-invocation)
//   permissionMode string  e.g. acceptEdits, for suites whose skill must create files and links (default: default)
//   tools      string[]   allowed tools, replacing the default [Skill, Read, Bash, Glob, Grep]
//   git        {remote}   run `git init` in the workspace, with an origin remote and one commit
//   pathPrepend string[]  workspace directories put first on PATH, their files made executable: fake CLIs
//                         (an `sbx` that is not signed in) that shadow the real ones for one case
//   siblings   {name: {path: content}}  other directories next to the workspace (e.g. member repos of a hub);
//                         they appear in the filesystem trace as ../<name>/<path>
//   suiteDir   string     set by run.mjs
import { query } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evalsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repo = path.resolve(evalsRoot, '..');

function buildWorkspace(sc) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-eval-'));
  const ws = sc.siblings ? path.join(root, 'project') : root;
  fs.mkdirSync(path.join(ws, '.claude/skills'), { recursive: true });
  let plugin;
  if (sc.plugin) {
    fs.rmSync(path.join(ws, '.claude'), { recursive: true });
    plugin = path.join(root, '.eval-plugin');
    fs.mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'eval', version: '0.0.0' }));
  }
  const skillsDir = sc.plugin ? path.join(plugin, 'skills') : path.join(ws, '.claude/skills');
  for (const sk of sc.skills || []) {
    fs.cpSync(path.join(repo, 'skills', sk), path.join(skillsDir, path.basename(sk)), { recursive: true });
  }
  for (const o of sc.overlay || []) {
    const to = path.join(skillsDir, o.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.resolve(evalsRoot, o.from), to);
  }
  const write = (dir, files) => {
    for (const [name, content] of Object.entries(files || {})) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), content);
    }
  };
  write(ws, sc.files);
  for (const [name, files] of Object.entries(sc.siblings || {})) {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    write(path.join(root, name), files);
  }
  if (sc.agentsmd) fs.writeFileSync(path.join(ws, 'AGENTS.md'), sc.agentsmd);
  if (sc.git) {
    const git = (...a) => execFileSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.com', ...a], { cwd: ws, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    if (sc.git.remote) git('remote', 'add', 'origin', sc.git.remote);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'initial');
  }
  return { root, ws, plugin };
}

// Filesystem after the session, for assertions: { 'rel/path': {kind:'file',content} | {kind:'symlink',target} | {kind:'dir'} }.
// Symlinks are recorded, never followed. Paths outside the workspace use ../<sibling>/...
function snapshot(root, ws, sc) {
  const out = {};
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules' || e.name === '.eval-plugin') continue;
      const full = path.join(dir, e.name), rel = prefix + e.name;
      if (e.isSymbolicLink()) out[rel] = { kind: 'symlink', target: fs.readlinkSync(full) };
      else if (e.isDirectory()) { out[rel] = { kind: 'dir' }; walk(full, rel + '/'); }
      else out[rel] = { kind: 'file', content: fs.readFileSync(full, 'utf8').slice(0, 20000) };
    }
  };
  walk(ws, '');
  for (const name of Object.keys(sc.siblings || {})) walk(path.join(root, name), '../' + name + '/');
  return out;
}

export default class ClaudeSession {
  constructor(options = {}) { this.config = options.config || {}; }
  id() { return 'claude-session' + (this.config.model ? ':' + this.config.model : ''); }

  async callApi(_prompt, context) {
    const sc = context.vars.scenario;
    const { root, ws, plugin } = buildWorkspace(sc);
    // Evals never inherit real credentials; mocks need none.
    const env = { ...process.env, INTAXO_TODAY: '2026-12-15', ...(sc.env || {}), MOCK_STATE_FILE: path.join(ws, 'mock-state.json') };
    for (const k of Object.keys(env)) if (/^(INTAXO|GMAIL|GOOGLE)_/.test(k) && !(sc.env || {})[k]) delete env[k];
    for (const dir of [...(sc.pathPrepend || [])].reverse()) {
      const abs = path.join(ws, dir);
      for (const f of fs.readdirSync(abs)) fs.chmodSync(path.join(abs, f), 0o755);
      env.PATH = abs + path.delimiter + env.PATH;
    }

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
          allowedTools: sc.tools || ['Skill', 'Read', 'Bash', 'Glob', 'Grep'],
          ...(plugin ? { plugins: [{ type: 'local', path: plugin }] } : {}),
          permissionMode: sc.permissionMode || 'default',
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
      return { error: String((e && e.stack) || e), metadata: { log, fs: snapshot(root, ws, sc) } };
    }
    return {
      output: log.map((t, i) => `--- turn ${i + 1}: ${t.user}\n${t.text}`).join('\n'),
      metadata: { log, workspace: ws, fs: snapshot(root, ws, sc) },
    };
  }
}
