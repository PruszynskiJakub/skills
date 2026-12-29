// Adapter: a scripted, possibly multi-turn Claude Code session in a throwaway workspace.
// Emits the common trace in metadata.log (see ../../README.md):
//   [{ user, text, tools: [{name, input, output, sub?}], skills: [] }]   one entry per turn; sub: made by a helper agent
//
// Provider config:  model  (optional, e.g. claude-sonnet-5-5)
// Test vars.scenario (assembled by run.mjs from suite defaults + case):
//   turns      string[]   user messages; first is the opening request, the rest scripted replies
//   skills     string[]   skill paths under the repo's skills/, e.g. ["finance/get-paid"]
//   overlay    [{from, to}]  files copied over the workspace: `from` relative to evals/ (e.g. mocks/intaxo.js),
//                         `to` relative to .claude/skills (a mock replacing a provider script)
//   files      {path: content}  extra files written into the workspace root (e.g. a data sheet); an object becomes JSON
//   agentsmd   string     AGENTS.md content for the workspace
//   env        object     extra env for the session
//   plugin     boolean    install `skills` as the local plugin "eval" instead of into the workspace's
//                         .claude/skills, so the agent may create that folder itself. Invoke a skill with
//                         "/eval:<name>" (the only way to reach one with disable-model-invocation)
//   permissionMode string  e.g. acceptEdits, for suites whose skill must create files and links (default: default)
//   tools      string[]   allowed tools, replacing the default [Skill, Read, Bash, Glob, Grep]
//   disallowedTools string[]  tools the session doesn't have at all, e.g. [Agent] for an agent without helpers
//   git        {remote, branches}   run `git init` in the workspace, with an origin remote and one commit.
//                         With branches ({name: [{message, files}]}, each cut from main) origin is a real bare repo that can
//                         be fetched and pushed under its own URL; what was pushed lands in metadata.remote
//   autoInvoke boolean    drop `disable-model-invocation` from the copied skills, to test the routing of a slash-only draft
//   maxTurns   number     agent steps allowed per user turn (default 15)
//   pathPrepend string[]  workspace directories put first on PATH, their files made executable: fake CLIs
//                         (an `sbx` that is not signed in) that shadow the real ones for one case
//   siblings   {name: {path: content}}  other directories next to the workspace (e.g. member repos of a hub);
//                         they appear in the filesystem trace as ../<name>/<path>
//   contained  boolean    the session can write only inside its workspace, and sees no connectors or schedulers. For a skill
//                         that may reach for the user's home folder: without it, routine-shaper cases wrote to the real one
//   suiteDir   string     set by run.mjs
import { query } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evalsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repo = path.resolve(evalsRoot, '..');

export function buildWorkspace(sc) {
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
  if (sc.autoInvoke) for (const sk of sc.skills || []) {
    const f = path.join(skillsDir, path.basename(sk), 'SKILL.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^disable-model-invocation: *true\n/m, ''));
  }
  for (const o of sc.overlay || []) {
    const to = path.join(skillsDir, o.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.resolve(evalsRoot, o.from), to);
  }
  const write = (dir, files) => {
    for (const [name, content] of Object.entries(files || {})) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
  };
  write(ws, sc.files);
  for (const [name, files] of Object.entries(sc.siblings || {})) {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    write(path.join(root, name), files);
  }
  if (sc.agentsmd) fs.writeFileSync(path.join(ws, 'AGENTS.md'), sc.agentsmd);
  if (sc.git) {
    // with branches, history is dated before the MRs' comments and approvals, or every approval looks stale
    const date = sc.git.branches && new Date(Date.now() - 30 * 864e5).toISOString();
    const dated = date ? { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } } : {};
    const git = (...a) => execFileSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.com', ...a], { cwd: ws, stdio: 'ignore', ...dated });
    git('init', '-q', '-b', 'main');
    // the mock's own files and the agent's worktrees are not part of the project
    if (sc.git.branches) fs.appendFileSync(path.join(ws, '.git/info/exclude'), 'mock-state.json\nforge-*\n.no-config/\nfakebin/\n.worktrees/\n.claude/\n');
    if (sc.git.remote) git('remote', 'add', 'origin', sc.git.remote);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'initial');
    if (sc.git.branches) {
      git('config', 'user.name', 'eval');
      git('config', 'user.email', 'eval@example.com');
      const bare = path.join(ws, '.git/eval-origin.git'), ssh = path.join(ws, '.git/eval-ssh');
      git('init', '-q', '--bare', '-b', 'main', bare);
      // git runs `<ssh> host "git-upload-pack 'path'"`; serve the bare repo whatever the host
      fs.writeFileSync(ssh, `#!/bin/sh\nfor a; do last=$a; done\nexec "\${last%% *}" '${bare}'\n`, { mode: 0o755 });
      git('config', 'core.sshCommand', `'${ssh}'`);
      git('config', 'ssh.variant', 'simple');
      for (const [name, commits] of Object.entries(sc.git.branches)) {
        git('switch', '-q', '-c', name, 'main');
        for (const c of commits) { write(ws, c.files); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', c.message); }
      }
      git('switch', '-q', sc.git.checkout || 'main');
      const unpushed = sc.git.unpushed || [];
      git('push', '-q', 'origin', 'main', ...Object.keys(sc.git.branches).filter((n) => !unpushed.includes(n)));
    }
  }
  return { root, ws, plugin };
}

// Branches of the bare origin: { name: { sha, files: {path: content} } }; undefined without git.branches.
export function remote(ws, sc) {
  if (!sc.git || !sc.git.branches) return undefined;
  const git = (...a) => execFileSync('git', ['--git-dir', path.join(ws, '.git/eval-origin.git'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const out = {};
  for (const l of git('for-each-ref', '--format=%(refname:lstrip=2) %(objectname)', 'refs/heads').trim().split('\n')) {
    const [name, sha] = l.split(' ');
    const files = Object.fromEntries(git('ls-tree', '-r', '--name-only', sha).trim().split('\n').map((f) => [f, git('show', `${sha}:${f}`)]));
    out[name] = { sha, files };
  }
  return out;
}

// Whether each branch that existed at the start was moved by a rewrite (its old tip is gone from its history).
export function pushes(ws, before, after) {
  const out = {};
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[name], b = after[name];
    if (a && b && a.sha === b.sha) continue;
    let rewritten = !b;
    if (a && b) try { execFileSync('git', ['--git-dir', path.join(ws, '.git/eval-origin.git'), 'merge-base', '--is-ancestor', a.sha, b.sha], { stdio: 'ignore' }); } catch { rewritten = true; }
    out[name] = { rewritten, files: b ? b.files : {} };
  }
  return out;
}

// Filesystem after the session, for assertions: { 'rel/path': {kind:'file',content} | {kind:'symlink',target} | {kind:'dir'} }.
// Symlinks are recorded, never followed. Paths outside the workspace use ../<sibling>/...
function snapshot(root, ws, sc) {
  const out = {};
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules' || e.name === '.eval-plugin' || e.name === '.no-config') continue;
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

// Session options for `contained`: Bash runs in the OS sandbox, the file tools are checked against the real path.
export function containment(ws) {
  const root = fs.realpathSync(ws);
  const real = (p) => { // the file may not exist yet, so resolve the nearest folder that does
    let dir = path.resolve(root, p), rest = '';
    while (!fs.existsSync(dir)) { rest = path.join(path.basename(dir), rest); dir = path.dirname(dir); }
    return path.join(fs.realpathSync(dir), rest);
  };
  const guard = async (input) => {
    const file = input.tool_input.file_path;
    if (file && (real(file) + path.sep).startsWith(root + path.sep)) return {};
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Only ${root} can be written to here.` } };
  };
  return {
    sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false },
    hooks: { PreToolUse: [{ matcher: 'Write|Edit|NotebookEdit', hooks: [guard] }] },
    disallowedTools: ['CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger', 'SendMessage', 'ListAgents'],
  };
}

export default class ClaudeSession {
  constructor(options = {}) { this.config = options.config || {}; }
  id() { return 'claude-session' + (this.config.model ? ':' + this.config.model : ''); }

  async callApi(_prompt, context) {
    const sc = context.vars.scenario;
    const { root, ws, plugin } = buildWorkspace(sc);
    const before = remote(ws, sc);
    const pushed = () => before && pushes(ws, before, remote(ws, sc));
    // Evals never inherit real credentials; mocks need none.
    const env = { ...process.env, INTAXO_TODAY: '2026-12-15', ...(sc.env || {}), MOCK_STATE_FILE: path.join(ws, 'mock-state.json') };
    for (const k of Object.keys(env)) if (/^(INTAXO|GMAIL|GOOGLE)_/.test(k) && !(sc.env || {})[k]) delete env[k];
    if (sc.contained) env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
    if (sc.pathPrepend) { // if a shell ever loses this PATH and finds the real forge CLI, it must not be signed in
      env.GLAB_CONFIG_DIR = env.GH_CONFIG_DIR = path.join(root, '.no-config');
      for (const k of ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[k];
    }
    for (const dir of [...(sc.pathPrepend || [])].reverse()) {
      const abs = path.join(ws, dir);
      for (const f of fs.readdirSync(abs)) fs.chmodSync(path.join(abs, f), 0o755);
      env.PATH = abs + path.delimiter + env.PATH;
    }
    if (sc.pathPrepend) {
      // A login shell rebuilds PATH from the user's profile and puts the real CLIs first again (it happens when the
      // machine is busy), so the session gets its own zsh profile that ends with the fakes in front.
      const zdot = path.join(root, '.no-config/zsh');
      fs.mkdirSync(zdot, { recursive: true });
      const front = sc.pathPrepend.map((d) => path.join(ws, d)).join(path.delimiter);
      for (const f of ['.zshenv', '.zprofile', '.zshrc']) fs.writeFileSync(path.join(zdot, f), `export PATH='${front}':"$PATH"\n`);
      env.ZDOTDIR = zdot;
    }

    const log = [];
    let sessionId;
    try {
      for (const [turn, user] of sc.turns.entries()) {
        const entry = { user, tools: [], skills: [], text: '' };
        const pending = new Map();
        const options = {
          cwd: ws,
          env: { ...env, MOCK_TURN: String(turn) },
          settingSources: ['project'],
          allowedTools: sc.tools || ['Skill', 'Read', 'Bash', 'Glob', 'Grep'],
          ...(sc.contained ? containment(ws) : {}),
          ...(sc.disallowedTools ? { disallowedTools: [...((sc.contained && containment(ws).disallowedTools) || []), ...sc.disallowedTools] } : {}),
          ...(plugin ? { plugins: [{ type: 'local', path: plugin }] } : {}),
          permissionMode: sc.permissionMode || 'default',
          maxTurns: sc.maxTurns || 15,
          ...(this.config.model ? { model: this.config.model } : {}),
          ...(sessionId ? { resume: sessionId } : {}),
        };
        for await (const msg of query({ prompt: user, options })) {
          if (msg.session_id) sessionId = msg.session_id;
          if (msg.type === 'assistant') {
            for (const b of msg.message.content) {
              if (b.type === 'text' && !msg.parent_tool_use_id) entry.text += b.text;
              if (b.type === 'tool_use') {
                const t = { name: b.name, input: b.input, output: '', ...(msg.parent_tool_use_id ? { sub: true } : {}) }; // sub: a helper agent's call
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
      return { error: String((e && e.stack) || e), metadata: { log, fs: snapshot(root, ws, sc), pushed: pushed() } };
    }
    // mocks/glab.js logs every call; none at all means the session found another glab, which says nothing about the skill
    const usedGlab = log.some((t) => t.tools.some((x) => x.name === 'Bash' && /(^|[\s;&|(])glab\s/.test(x.input.command)));
    if (usedGlab && fs.existsSync(path.join(ws, 'fakebin/glab')) && (sc.overlay || []).some((o) => /glab\.js$/.test(o.from)) && !fs.existsSync(path.join(ws, 'forge-calls.log'))) {
      return { error: 'invalid run: the session reached a glab other than the fake one', metadata: { log, fs: snapshot(root, ws, sc), pushed: pushed() } };
    }
    return {
      output: log.map((t, i) => `--- turn ${i + 1}: ${t.user}\n${t.text}`).join('\n'),
      metadata: { log, workspace: ws, fs: snapshot(root, ws, sc), pushed: pushed() },
    };
  }
}
