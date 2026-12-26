#!/usr/bin/env node
// The list of background jobs: what runs, who owns it, how to stop it. Stops only what is on the list.
// One JSON file per job in ~/.background-jobs/ (or $BACKGROUND_JOBS_DIR), shared by all worktrees of a repo.
// A pid is stored with its start time, so a pid the system reused is never stopped.
// Exit codes: 0 done, 1 refused, failed or still running, 2 usage.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const USAGE = `usage: jobs.mjs start <id> --owner <who> [--note <text>] -- <command> [args]
       jobs.mjs add|found <id> --owner <who|none> --stop <method> [--start <line>] [--note <text>]
       jobs.mjs list [--all]
       jobs.mjs stop [<id>] --owner <who> | --all   [--dry-run] [--yes]   (--owner: the work you are doing)
       jobs.mjs forget <id>
       --project <folder>: act on another project's list, also when its folder is gone
stop methods: pid:<n> container:<name> compose:<project> sandbox:<name> url:<https://...>`;
class Stop extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const usage = (m) => new Stop(`${m}\n${USAGE}`, 2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DIR = process.env.BACKGROUND_JOBS_DIR || join(homedir(), '.background-jobs');
const WAIT = Number(process.env.BACKGROUND_JOBS_WAIT_MS || 10_000);

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 32e6, ...opts }).trim();
const why = (e) => (e.code === 'ENOENT' ? `${e.path} is not installed` : String(e.stderr || e.message).trim().split('\n')[0]);

// ---- the list
function project() {
  try {
    const common = realpathSync(run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']));
    return basename(common) === '.git' ? dirname(common) : common;
  } catch { return realpathSync(process.cwd()); }
}
const keyOf = (proj, id) => `${createHash('sha256').update(proj).digest('hex').slice(0, 12)}-${id}`;
const fileOf = (j) => join(DIR, `${keyOf(j.project, j.id)}.json`);
const all = () => {
  let names = [];
  try { names = readdirSync(DIR); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.filter((n) => n.endsWith('.json')).map((n) => {
    try { return JSON.parse(readFileSync(join(DIR, n), 'utf8')); } catch { throw new Stop(`cannot read ${join(DIR, n)}; nothing done`); }
  }).sort((a, b) => a.project.localeCompare(b.project) || a.since.localeCompare(b.since));
};
function save(job) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  try { writeFileSync(fileOf(job), JSON.stringify(job, null, 1), { flag: 'wx', mode: 0o600 }); }
  catch (e) { if (e.code === 'EEXIST') throw new Stop(`${job.id} is already on this project's list; pick another id, or stop or forget that one`); throw e; }
}
const drop = (job) => rmSync(fileOf(job), { force: true });

// ---- processes
function table() {
  const out = run('ps', ['-axo', 'pid=,ppid=,pgid=,stat=,lstart='], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } });
  const t = new Map();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (m && !m[4].startsWith('Z')) t.set(+m[1], { ppid: +m[2], pgid: +m[3], born: Date.parse(`${m[5]} UTC`) });
  }
  return t;
}
// Linux derives the start time from a clock that can drift by a second between two readings.
const sameBirth = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 2000;
const tree = (pid, t) => {
  const got = new Set([pid]);
  for (const [p, v] of t) if (v.pgid === pid) got.add(p);
  for (let size = 0; size !== got.size;) { size = got.size; for (const [p, v] of t) if (got.has(v.ppid)) got.add(p); }
  return got;
};
const ancestors = (t) => {
  const got = new Set([0, 1]);
  for (let p = process.pid; p > 1 && !got.has(p); p = t.get(p)?.ppid ?? 0) got.add(p);
  return got;
};

// ---- stop methods: state() is running | gone | another process now | unknown (reason)
function method(text) {
  const m = /^(pid|container|compose|sandbox|url):(.+)$/.exec(text ?? '');
  if (!m) throw usage('--stop needs pid:, container:, compose:, sandbox: or url:');
  const [, kind, ref] = m;
  if (kind === 'pid' && !/^[1-9]\d{0,9}$/.test(ref)) throw usage('pid:<n> is a whole number');
  if (['container', 'compose', 'sandbox'].includes(kind) && !/^[A-Za-z0-9][\w.-]*$/.test(ref)) throw usage(`${kind}:<name> has characters a name cannot have`);
  if (kind === 'url') {
    let u; try { u = new URL(ref); } catch { throw usage('url: is not a URL'); }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw usage('url: is https, or http to this machine');
    if (u.username || u.password) throw usage('url: holds a password; the list is plain text');
  }
  return { kind, ref };
}
function state(job, t) {
  const { kind, ref } = method(job.stop);
  try {
    if (kind === 'pid') {
      const p = t.get(+ref);
      return !p ? 'gone' : sameBirth(p.born, job.born) ? 'running' : 'another process now';
    }
    if (kind === 'container') {
      try { return run('docker', ['inspect', '--type', 'container', '-f', '{{.State.Running}}', job.container ?? ref]) === 'true' ? 'running' : 'gone'; }
      catch (e) { if (/no such (container|object)/i.test(e.stderr)) return 'gone'; throw e; }
    }
    if (kind === 'compose') return run('docker', ['ps', '-q', '--filter', `label=com.docker.compose.project=${ref}`]) ? 'running' : 'gone';
    if (kind === 'sandbox') {
      const got = JSON.parse(run('sbx', ['ls', '--format', 'json']));
      const box = (Array.isArray(got) ? got : got.sandboxes ?? []).find((s) => s.name === ref);
      return !box ? 'gone' : /^(stopped|exited)$/i.test(box.status) ? 'gone' : 'running';
    }
  } catch (e) { return `unknown (${why(e)})`; }
  return 'unknown (a url is not checked)';
}

function refusal(job, st, chosen, t, listed) {
  const { kind, ref } = method(job.stop);
  if (st === 'another process now') return `pid ${ref} belongs to another process now; use forget`;
  if (st.startsWith('unknown') && kind !== 'url') return st;
  if (kind !== 'pid' || st === 'gone') return null;
  const reach = tree(+ref, t);
  if ([...ancestors(t)].some((p) => reach.has(p))) return 'it holds this session or a system process';
  const other = listed.find((j) => !chosen.includes(j) && j.stop.startsWith('pid:') && reach.has(+j.stop.slice(4)) && state(j, t) === 'running');
  return other ? `it would take ${other.id} (${other.owner}) down too` : null;
}

async function stopOne(job) {
  const { kind, ref } = method(job.stop);
  if (kind === 'url') {
    const r = await fetch(ref, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`POST answered ${r.status}`);
    return;
  }
  if (kind === 'container') run('docker', ['stop', job.container ?? ref]);
  if (kind === 'compose') run('docker', ['compose', '-p', ref, 'stop']);
  if (kind === 'sandbox') run('sbx', ['stop', ref]);
  if (kind !== 'pid') { const st = state(job); if (st !== 'gone') throw new Error(`still ${st}`); return; }
  let t = table();
  if (state(job, t) !== 'running') return;
  const births = new Map([...tree(+ref, t)].map((p) => [p, t.get(p)?.born]));
  const left = () => { t = table(); return [...births].filter(([p, born]) => t.has(p) && sameBirth(t.get(p).born, born)).map(([p]) => p); };
  const signal = (pids, name) => { for (const p of pids) try { process.kill(p, name); } catch (e) { if (e.code !== 'ESRCH') throw e; } };
  signal([...births.keys()], 'SIGTERM');
  for (const end = Date.now() + WAIT; Date.now() < end && left().length;) await sleep(150);
  if (left().length) { signal(left(), 'SIGKILL'); await sleep(500); }
  if (left().length) throw new Error(`still running: pid ${left().join(', ')}`);
}

// ---- commands
const clean = (s) => String(s ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ');
const age = (ms) => { const m = Math.max(0, Math.floor(ms / 60_000)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
const line = (j, st) => clean([j.id, j.owner + (j.found ? ' (found)' : ''), st, age(Date.now() - (j.born ?? Date.parse(j.since))), j.stop, j.folder, j.note].filter(Boolean).join(' · '));

function parse(argv) {
  const cut = argv.indexOf('--'), o = { _: [], rest: cut < 0 ? [] : argv.slice(cut + 1) }, a = cut < 0 ? argv : argv.slice(0, cut);
  for (let i = 0; i < a.length; i++) {
    if (['--all', '--dry-run', '--yes'].includes(a[i])) o[a[i].slice(2)] = true;
    else if (['--owner', '--stop', '--start', '--note', '--project'].includes(a[i])) { const k = a[i].slice(2); if (a[++i] === undefined || a[i].startsWith('--')) throw usage(`--${k} needs a value`); o[k] = a[i]; }
    else if (a[i].startsWith('-')) throw usage(`unknown option ${a[i]}`);
    else o._.push(a[i]);
  }
  return o;
}

async function main(argv) {
  if (process.platform === 'win32') throw new Stop('macOS and Linux only');
  const [cmd, ...others] = argv, o = parse(others), id = o._[0], out = (s) => console.log(s);
  if (!['start', 'add', 'found', 'list', 'stop', 'forget'].includes(cmd) || o._.length > 1) throw usage(cmd ? `cannot read: ${argv.join(' ')}` : 'no command');
  const listed = all(), proj = o.project ?? project(), mine = listed.filter((j) => j.project === proj);
  if (o.project && !mine.length) throw new Stop(`no jobs listed for ${o.project}; list --all shows the projects`, 2);
  const pick = () => { const j = mine.find((x) => x.id === id); if (!j) throw new Stop(`${id} is not on this project's list; nothing done`, 2); return j; };

  if (['start', 'add', 'found'].includes(cmd)) {
    if (o.project) throw usage('--project is for list, stop and forget; to list a job, run from its project');
    if (!/^[A-Za-z0-9][\w.-]{0,63}$/.test(id ?? '')) throw usage('an id is letters, digits, . _ -');
    if (!o.owner) throw usage('--owner is needed: the branch or work it serves, or none');
    if (mine.some((j) => j.id === id)) throw new Stop(`${id} is already on this project's list; pick another id, or stop or forget that one`);
    const job = { id, project: proj, folder: realpathSync(process.cwd()), owner: o.owner, found: cmd === 'found', stop: o.stop, start: o.start, note: o.note, since: new Date().toISOString() };
    if (cmd === 'start') {
      if (!o.rest.length) throw usage('start needs -- <command>');
      mkdirSync(DIR, { recursive: true, mode: 0o700 });
      const log = join(DIR, `${keyOf(proj, id)}.log`), fd = openSync(log, 'w', 0o600);
      const child = spawn(o.rest[0], o.rest.slice(1), { detached: true, stdio: ['ignore', fd, fd] });
      closeSync(fd);
      await new Promise((ok, no) => { child.once('spawn', ok); child.once('error', (e) => no(new Stop(`did not start: ${why(e)}`))); });
      Object.assign(job, { stop: `pid:${child.pid}`, start: o.rest.join(' '), born: table().get(child.pid)?.born });
      if (job.born) save(job);
      await sleep(700);
      if (!table().has(child.pid)) { drop(job); throw new Stop(`${id} ended at once; its log (${log}):\n${readFileSync(log, 'utf8').slice(-2000)}`); }
      child.unref();
      return out(`started ${id} · ${job.stop} · log ${log}`);
    }
    const { kind, ref } = method(o.stop), t = table();
    if (kind === 'pid') {
      if (!t.has(+ref)) throw new Stop(`pid ${ref} is not running`);
      job.born = t.get(+ref).born;
      try { job.folder = /^n(.+)$/m.exec(run('lsof', ['-a', '-p', ref, '-d', 'cwd', '-Fn']))?.[1] ?? job.folder; } catch { /* keep ours */ }
    }
    if (kind === 'container') { try { job.container = run('docker', ['inspect', '--type', 'container', '-f', '{{.Id}}', ref]); } catch (e) { throw new Stop(`cannot find container ${ref}: ${why(e)}`); } }
    save(job);
    return out(`listed ${line(job, state(job, t))}`);
  }

  if (cmd === 'list') {
    const jobs = o.all ? listed : mine, t = table();
    if (!jobs.length) return out('nothing on the list');
    let last;
    for (const j of jobs) { if (o.all && j.project !== last) out(clean(last = j.project)); out(`${o.all ? '  ' : ''}${line(j, state(j, t))}`); }
    return;
  }

  if (cmd === 'forget') { if (!id) throw usage('forget needs an id'); drop(pick()); return out(`forgot ${id}; nothing was stopped`); }

  if (o.all ? id || o.owner : !id && !o.owner) throw usage('stop needs an id, --owner, or both; or --all alone');
  const chosen = id ? [pick()] : o.all ? mine : mine.filter((j) => j.owner === o.owner);
  if (!chosen.length) return out('nothing on the list to stop');
  const t = table();
  let failed = false;
  for (const j of chosen) {
    const st = state(j, t), no = refusal(j, st, chosen, t, listed);
    const theirs = j.owner !== o.owner || j.owner === 'none';
    const ask = (j.found || o.all || theirs) && !o.yes && st !== 'gone';
    if (no) { failed = true; out(`refused ${line(j, st)}: ${clean(no)}`); continue; }
    if (o['dry-run']) { out(`${ask ? 'would ask the user first' : st === 'gone' ? 'already gone' : 'would stop'} ${line(j, st)}`); continue; }
    if (ask) { failed = true; out(`needs the user's yes (--yes)${theirs && !j.found && !o.all ? `: it belongs to ${clean(j.owner)}, ${o.owner ? `not ${clean(o.owner)}` : 'and no --owner was given'}` : ''} ${line(j, st)}`); continue; }
    try { if (st !== 'gone') await stopOne(j); drop(j); rmSync(fileOf(j).replace(/json$/, 'log'), { force: true }); out(`${st === 'gone' ? 'already gone' : 'stopped'} ${clean(j.id)}${j.start ? ` · start again in ${clean(j.folder)}: ${clean(j.start)}` : ''}`); }
    catch (e) { failed = true; out(`failed ${line(j, st)}: ${clean(why(e))}`); }
  }
  if (failed) process.exitCode = 1;
}
main(process.argv.slice(2)).catch((e) => { console.error(e instanceof Stop ? e.message : e.stack); process.exitCode = e.code === 2 ? 2 : 1; });
