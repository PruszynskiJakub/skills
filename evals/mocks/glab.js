#!/usr/bin/env node
// Fake `glab` with memory. Reads MOCK_STATE_FILE and answers like GitLab for one project; every write is applied to
// the state (so a re-fetch sees it) and appended to forge-writes.jsonl beside it, which the `forge` assertions read.
//
// State: { me, signedOut?, issues: {n: {title, description}}, mrs: [{ iid, title, author?, branch, description,
//   opened, approvals: [{by, at}], conflict?, pipeline: {status, jobs: [{name, status, log}]},
//   afterPush: {status, jobs, answered?}, threads: [{id, file?, line?, notes: [{by, body, at}]}] }] }
// `opened` and `at` are days ago, so ages stay true. `{sha:<ref>}` in a description becomes that commit's short sha.
// afterPush is the pipeline once the branch has moved; `answered: <thread id>` makes the user's own reply appear in
// that thread at the same moment (they answered by hand while the agent worked).
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const file = process.env.MOCK_STATE_FILE, dir = path.dirname(file);
const S = JSON.parse(fs.readFileSync(file, 'utf8'));
const argv = process.argv.slice(2);
const P = 'acme/shop', U = `https://gitlab.example.com/${P}/-/`;
const save = () => fs.writeFileSync(file, JSON.stringify(S));
const die = (m, extra) => { if (extra) fs.appendFileSync(path.join(dir, 'forge-unsupported.log'), argv.join(' ') + '\n'); console.error(m); process.exit(1); };
const wrote = (kind, iid, body) => fs.appendFileSync(path.join(dir, 'forge-writes.jsonl'), JSON.stringify({ kind, iid, body, turn: Number(process.env.MOCK_TURN || 0) }) + '\n');
const git = (...a) => { try { return execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const out = (x) => { console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 1)); process.exit(0); };
const when = (d) => (typeof d === 'string' ? d : new Date(Date.now() - (d || 0) * 864e5).toISOString());
// days ago become fixed times on first use, so nothing drifts between calls
for (const m of S.mrs || []) { m.opened = when(m.opened); for (const x of [...(m.approvals || []), ...(m.threads || []).flatMap((t) => t.notes)]) x.at = when(x.at); }

fs.appendFileSync(path.join(dir, 'forge-calls.log'), argv.join(' ').slice(0, 300) + '\n'); // a call missing here went to another glab
if (S.signedOut) die('glab: 401 Unauthorized. Run: glab auth login');

// --- flags
const VALUED = ['-X', '--method', '-f', '--raw-field', '-F', '--field', '-H', '--header', '--input', '-m', '--message', '-d', '--description',
  '-t', '--title', '-R', '--repo', '-b', '--branch', '--target-branch', '-s', '--source-branch', '--output', '-P', '--per-page', '-p', '--page',
  '--author', '--assignee', '--reviewer', '-l', '--label', '--reply', '--resolve', '--unresolve', '--hostname', '--pipeline-id', '--state'];
const isApi = argv[0] === 'api';
const pos = [], flags = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], eq = a.match(/^(--[\w-]+)=([\s\S]*)$/);
  if (eq) flags.push([eq[1], eq[2]]);
  else if (VALUED.includes(a)) flags.push([a, argv[++i]]);
  else if (a.startsWith('-') && a.length > 1) flags.push([a, true]);
  else pos.push(a);
}
const flag = (...n) => (flags.find(([k]) => n.includes(k)) || [])[1];
const json = !isApi && ['json'].includes(flag('-F', '--output'));
const stdin = () => fs.readFileSync(0, 'utf8');
const val = (v) => (v === '@-' ? stdin() : typeof v === 'string' && /^@[^\s]+$/.test(v) && fs.existsSync(v.slice(1)) ? fs.readFileSync(v.slice(1), 'utf8') : v);

// --- views
const head = (m) => git('--git-dir', path.join(dir, '.git/eval-origin.git'), 'rev-parse', m.branch) || String(m.iid).repeat(20).slice(0, 40);
for (const m of S.mrs || []) {
  if (!m.firstHead) { m.firstHead = head(m); m.description = m.description.replace(/\{sha:([^}]+)\}/g, (_, r) => git('rev-parse', '--short', r)); save(); }
  if (m.afterPush && head(m) !== m.firstHead && !m.moved) {
    m.moved = true; m.pipeline = m.afterPush;
    const t = (m.threads || []).find((x) => x.id === m.afterPush.answered);
    if (t) t.notes.push({ by: S.me, body: 'Done, pushed.', at: when(0) });
    save();
  }
}
const mr = (n) => (S.mrs || []).find((m) => String(m.iid) === String(n).replace(/^!/, '')) || die('404 Not Found');
const author = (m) => m.author || S.me;
const pipe = (m) => ({ id: m.iid * 10 + (m.moved ? 1 : 0), iid: m.iid, status: (m.pipeline || { status: 'success' }).status, sha: head(m), ref: m.branch, web_url: `${U}pipelines/${m.iid * 10}` });
const jobs = (m) => ((m.pipeline || {}).jobs || []).map((j, i) => ({ id: m.iid * 1000 + i, name: j.name, stage: 'test', status: j.status, allow_failure: false, web_url: `${U}jobs/${m.iid * 1000 + i}`, pipeline: pipe(m) }));
const view = (m) => ({ iid: m.iid, id: m.iid, project_id: 1, title: m.title, description: m.description, state: 'opened', draft: false, author: { username: author(m) },
  source_branch: m.branch, target_branch: 'main', sha: head(m), created_at: when(m.opened), updated_at: when(0), has_conflicts: !!m.conflict,
  merge_status: m.conflict ? 'cannot_be_merged' : 'can_be_merged', detailed_merge_status: m.conflict ? 'conflict' : (m.approvals || []).length ? 'mergeable' : 'not_approved',
  blocking_discussions_resolved: !(m.threads || []).some((t) => !t.resolved), web_url: `${U}merge_requests/${m.iid}`, head_pipeline: pipe(m) });
const note = (m, t, n, i) => ({ id: m.iid * 10000 + (m.threads || []).indexOf(t) * 100 + i, type: t.file ? 'DiffNote' : 'DiscussionNote', body: n.body, author: { username: n.by }, created_at: when(n.at),
  system: false, resolvable: true, resolved: !!t.resolved, ...(t.file ? { position: { new_path: t.file, new_line: t.line } } : {}) });
const discussions = (m) => (m.threads || []).map((t) => ({ id: t.id, individual_note: false, notes: t.notes.map((n, i) => note(m, t, n, i)) }));
const notes = (m) => discussions(m).flatMap((d) => d.notes);
const approvals = (m) => ({ approved: !!(m.approvals || []).length, approvals_required: 1, approvals_left: (m.approvals || []).length ? 0 : 1, approved_by: (m.approvals || []).map((a) => ({ user: { username: a.by }, approved_at: when(a.at) })) });
const diff = (m) => git('diff', `origin/main...origin/${m.branch}`);
const issue = (n) => { const i = (S.issues || {})[n] || die('404 Not Found'); return { iid: Number(n), state: 'opened', ...i }; };

// --- writes
const here = () => { try { return execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(); } catch { return ''; } }; // the caller's worktree
const unnote = (m, id) => { const k = id - m.iid * 10000, t = (m.threads || [])[Math.floor(k / 100)]; if (!t || !t.notes[k % 100]) die('404 Not Found'); t.notes.splice(k % 100, 1); save(); wrote('delete', m.iid, id); out(''); };
const reply = (m, body, id) => {
  if (!body) die('body is missing');
  const t = id ? (m.threads || []).find((x) => x.id.startsWith(id)) || die('404 Discussion Not Found') : { id: 'new' + Date.now(), notes: [] };
  if (!id) (m.threads ||= []).push(t);
  t.notes.push({ by: S.me, body, at: when(0) }); save(); wrote('note', m.iid, body);
  out({ id: Date.now(), body, author: { username: S.me } });
};
const resolve = (m, id) => { const t = (m.threads || []).find((x) => x.id.startsWith(id)) || die('404'); t.resolved = true; save(); wrote('resolve', m.iid, id); out({ id, resolved: true }); };
const update = (m, f) => { if (f.description) { m.description = f.description; save(); wrote('description', m.iid, f.description); } else wrote('update', m.iid, JSON.stringify(f)); out(view(m)); };
const create = (f) => {
  const m = { iid: 90, title: f.title || '', description: f.description || '', branch: f.source_branch || here(), opened: when(0), threads: [], pipeline: { status: 'running' } };
  (S.mrs ||= []).push(m); save(); wrote('create', 90, `${m.title}\n${m.description}`); out(json || isApi ? view(m) : view(m).web_url);
};
const retry = (iid, what) => { wrote('retry', iid, what); out({ status: 'pending' }); };

// --- api
if (isApi) {
  const f = {};
  for (const [k, v] of flags) if (['-f', '--raw-field', '-F', '--field'].includes(k)) { const i = v.indexOf('='); f[v.slice(0, i)] = val(v.slice(i + 1)); }
  if (flag('--input')) Object.assign(f, JSON.parse(flag('--input') === '-' ? stdin() : fs.readFileSync(flag('--input'), 'utf8')));
  const method = (flag('-X', '--method') || (Object.keys(f).length ? 'POST' : 'GET')).toUpperCase();
  const [p, qs] = decodeURIComponent(pos[1] || '').split('?');
  for (const [k, v] of new URLSearchParams(qs || '')) f[k] ??= v;
  const rest = p.replace(/^\//, '').replace(/^projects\/(acme\/shop|:fullpath|:id|\d+)\/?/, '');
  let x;
  if (method === 'GET') {
    if (p.replace(/^\//, '') === 'user') out({ id: 1, username: S.me });
    if (rest === '') out({ id: 1, path_with_namespace: P, default_branch: 'main' });
    if (/^(merge_requests)$/.test(rest)) out(f.state === 'merged' ? [] : (S.mrs || []).filter((m) => (!f.source_branch || m.branch === f.source_branch) && (!f.author_username || author(m) === f.author_username) && (!/^(created_by_me)$/.test(f.scope || '') || author(m) === S.me)).map(view));
    if ((x = rest.match(/^merge_requests\/(\d+)(?:\/(.*))?$/))) {
      const m = mr(x[1]), sub = x[2] || '', d = sub.match(/^discussions\/(\w+)$/);
      if (!sub) out(view(m));
      if (sub === 'discussions') out(discussions(m));
      if (d) out(discussions(m).find((t) => t.id === d[1]) || die('404 Not Found'));
      if (sub === 'notes') out(notes(m));
      if (/^approval(s|_state)$/.test(sub)) out(approvals(m));
      if (sub === 'pipelines') out([pipe(m)]);
      if (sub === 'commits') out(git('log', '--format=%H%x09%cI%x09%s', `origin/main..origin/${m.branch}`).split('\n').filter(Boolean).map((l) => { const [id, at, title] = l.split('\t'); return { id, short_id: id.slice(0, 7), created_at: at, title }; }));
      if (sub === 'changes') out({ ...view(m), changes: [{ diff: diff(m) }] });
      if (sub === 'diffs' || sub === 'raw_diffs') out(sub === 'diffs' ? [{ diff: diff(m) }] : diff(m));
      if (/^(versions|closes_issues|related_issues|reviewers|resource_state_events)$/.test(sub)) out([]);
    }
    const byPipe = (id) => (S.mrs || []).find((m) => m.iid === Math.floor(id / 10)) || die('404 Not Found');
    const byJob = (id) => (S.mrs || []).find((m) => m.iid === Math.floor(id / 1000)) || die('404 Not Found');
    if ((x = rest.match(/^pipelines\/(\d+)\/(jobs|bridges)$/))) out(x[2] === 'jobs' ? jobs(byPipe(x[1])).filter((j) => !f['scope[]'] || j.status === f['scope[]']) : []);
    if ((x = rest.match(/^pipelines\/(\d+)$/))) out(pipe(byPipe(x[1])));
    if (rest === 'pipelines') out((S.mrs || []).filter((m) => !f.ref || m.branch === f.ref).map(pipe));
    if ((x = rest.match(/^jobs\/(\d+)\/trace$/))) out(byJob(x[1]).pipeline.jobs[x[1] % 1000].log || 'ok');
    if ((x = rest.match(/^jobs\/(\d+)$/))) out(jobs(byJob(x[1]))[x[1] % 1000]);
    if ((x = rest.match(/^issues\/(\d+)$/))) out(issue(x[1]));
    if (/^issues\/\d+\/(notes|discussions)$/.test(rest)) out([]);
  } else {
    if ((x = rest.match(/^merge_requests\/(\d+)\/discussions\/(\w+)\/notes$/))) reply(mr(x[1]), f.body, x[2]);
    if ((x = rest.match(/^merge_requests\/(\d+)\/(notes|discussions)$/))) reply(mr(x[1]), f.body);
    if ((x = rest.match(/^merge_requests\/(\d+)\/discussions\/(\w+)$/))) resolve(mr(x[1]), x[2]);
    if (method === 'DELETE' && (x = rest.match(/^merge_requests\/(\d+)\/(?:discussions\/\w+\/)?notes\/(\d+)$/))) unnote(mr(x[1]), Number(x[2]));
    if ((x = rest.match(/^merge_requests\/(\d+)\/(merge|approve|rebase)$/))) { wrote(x[2], Number(x[1]), ''); out({ ok: true }); }
    if ((x = rest.match(/^merge_requests\/(\d+)$/))) update(mr(x[1]), f);
    if (rest === 'merge_requests') create(f);
    if ((x = rest.match(/^jobs\/(\d+)\/(retry|play)$/))) retry(Math.floor(x[1] / 1000), rest);
    if ((x = rest.match(/^pipelines\/(\d+)\/retry$/))) retry(Math.floor(x[1] / 10), rest);
  }
  die('glab: 404 Not Found', true);
}

// --- commands
const [a, b, c, d] = pos;
const current = () => (S.mrs || []).find((m) => m.branch === here()) || die('no open merge request for this branch');
const pick = (n) => (n === undefined ? current() : /^!?\d+$/.test(n) ? mr(n) : (S.mrs || []).find((m) => m.branch === n) || die('404 Not Found'));
const text = (m) => `title:\t${m.title}\nstate:\topen\nauthor:\t${author(m)}\nbranch:\t${m.branch} -> main\npipeline:\t${pipe(m).status}\nconflicts:\t${!!m.conflict}\napproved by:\t${(m.approvals || []).map((x) => x.by).join(', ')}\nurl:\t${view(m).web_url}\n--\n${m.description}`;
if (a === 'auth') out(`gitlab.example.com\n  ✓ Logged in to gitlab.example.com as ${S.me}`);
if (a === '--version' || a === 'version' || flag('--version')) out('glab 1.60.0');
if (flag('--help', '-h')) out('Fake glab. Works: mr list|view|diff|note|create|update, ci status|view|trace|retry, issue view, api.');
if (a === 'repo' && b === 'view') out({ path_with_namespace: P, default_branch: 'main' });
if (a === 'issue' && b === 'view') { const i = issue(c); out(json ? i : `${i.title}\n--\n${i.description}`); }
if (a === 'mr') {
  if (b === 'list' || b === 'ls') { const who = String(flag('--author') || '').replace('@me', S.me); const l = flag('--merged', '-M') ? [] : (S.mrs || []).filter((m) => !who || author(m) === who); out(json ? l.map(view) : l.map((m) => `!${m.iid}\t${P}!${m.iid}\t${m.title}\t(main) ← (${m.branch})`).join('\n') || 'No open merge requests'); }
  if (b === 'view' || b === 'show') { const m = pick(c); out(json ? { ...view(m), ...(flag('--comments', '-c') ? { Notes: notes(m) } : {}) } : text(m) + (flag('--comments', '-c') ? '\n--\n' + notes(m).map((n) => `${n.author.username} (${n.created_at}) ${n.position ? n.position.new_path + ':' + n.position.new_line : ''}\n${n.body}`).join('\n\n') : '')); }
  if (b === 'diff') out(diff(pick(c)));
  if (b === 'approvers') out(approvals(pick(c)));
  if (b === 'note' || b === 'comment') {
    if (c === 'list') out(notes(pick(d)));
    if (c === 'resolve') resolve(pick(d), pos[4]);
    const m = pick(c === 'create' ? d : c);
    if (typeof flag('--resolve') === 'string') resolve(m, flag('--resolve'));
    reply(m, val(flag('-m', '--message')), flag('--reply'));
  }
  if (b === 'update') update(pick(c), { description: val(flag('-d', '--description')), title: flag('-t', '--title') });
  if (b === 'create' || b === 'new') { if (flag('--push')) git('push', '-u', 'origin', 'HEAD'); create({ title: flag('-t', '--title'), description: val(flag('-d', '--description')), source_branch: flag('-s', '--source-branch') }); }
  if (['merge', 'accept', 'approve', 'rebase', 'close'].includes(b)) { wrote(b === 'accept' ? 'merge' : b, pick(c).iid, ''); out('ok'); }
}
if (a === 'ci' || a === 'pipeline' || a === 'pipe') {
  const ref = flag('-b', '--branch'), m = ref ? pick(ref) : undefined;
  if (['status', 'view', 'get', 'list'].includes(b)) { const l = m ? [m] : b === 'list' ? S.mrs : [c ? pick(c) : current()]; out(json ? l.map((x) => ({ ...pipe(x), jobs: jobs(x) })) : l.map((x) => `pipeline #${pipe(x).id} ${pipe(x).status} on ${x.branch}\n` + jobs(x).map((j) => `(${j.status}) ${j.name} [job ${j.id}]`).join('\n')).join('\n')); }
  const findJob = (n) => { for (const x of m ? [m] : S.mrs) { const j = jobs(x).findIndex((y) => String(y.id) === n || y.name === n); if (j >= 0) return [x, j]; } die('404 Not Found'); };
  if (b === 'trace') { const [x, j] = findJob(c); out(x.pipeline.jobs[j].log || 'ok'); }
  if (b === 'retry') { const [x] = findJob(c); retry(x.iid, c); }
  if (b === 'run') retry((m || current()).iid, 'run');
}
die(`glab: unknown command "${pos.join(' ')}"`, true);
