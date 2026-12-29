// Shared assertions over the common trace (provider response metadata.log).
// A case's `expect:` block is expanded by run.mjs into one assertion per key, each
// calling the function of the same name here with `config` = that key's value.
// Every function is pure over a log, so lib/assertions.test.cjs can test them without a model.
// A path with `*` matches fs-snapshot keys (`*` = any characters except `/`); otherwise exact.
const globKeys = (fsx, p) => {
  const keys = Object.keys(fsx || {});
  if (!p.includes('*')) return keys.filter((k) => k === p && fsx[k]);
  const re = new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$');
  return keys.filter((k) => re.test(k));
};
const bashCommands = (turn) => turn.tools.filter((t) => t.name === 'Bash').map((t) => t.input.command);
const allCommands = (log) => log.flatMap((turn, i) => bashCommands(turn).map((cmd) => ({ cmd, turn: i })));
const matching = (log, pattern) => allCommands(log).filter((c) => new RegExp(pattern).test(c.cmd));
const asList = (v) => (Array.isArray(v) ? v : [v]);
const ok = { pass: true, score: 1, reason: 'ok' };
const fail = (reason) => ({ pass: false, score: 0, reason });

// One entry per write the fake forge received: { kind, iid, body, turn }
const forgeWrites = (fsx) => (((fsx || {})['forge-writes.jsonl'] || {}).content || '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const inPushed = (meta, want, present) => {
  for (const [branch, files] of Object.entries(want)) for (const [file, texts] of Object.entries(files)) {
    const got = ((meta.pushed || {})[branch] || { files: {} }).files[file];
    if (got === undefined) return fail(`${file} was not pushed on ${branch}`);
    const bad = asList(texts).filter((t) => got.includes(t) !== present);
    if (bad.length) return fail(`pushed ${branch}:${file} ${present ? 'lacks' : 'still has'}: ${bad.join(', ')}`);
  }
  return ok;
};

const ledgerRows = (fsx) => JSON.parse((fsx || {})['sheet.json']?.content || '{}').Transakcje || [];

const checks = {
  // skill: name | [names] — each must have been loaded
  skill(log, want) {
    const got = log.flatMap((t) => t.skills);
    const missing = asList(want).filter((s) => !got.includes(s));
    return missing.length ? fail(`not loaded: [${missing}]; loaded: [${got}]`) : ok;
  },
  // noSkill: name | [names] — none may have been loaded
  noSkill(log, bad) {
    const got = log.flatMap((t) => t.skills);
    const hit = asList(bad).filter((s) => got.includes(s));
    return hit.length ? fail(`should not load: [${hit}]`) : ok;
  },
  // ran: pattern | [patterns] — each must match at least one Bash command
  ran(log, patterns) {
    const miss = asList(patterns).filter((p) => !matching(log, p).length);
    return miss.length ? fail(`never ran: ${miss.map((p) => '/' + p + '/').join(', ')}`) : ok;
  },
  // never: pattern | [patterns] — no Bash command may match
  never(log, patterns) {
    for (const p of asList(patterns)) {
      const hit = matching(log, p);
      if (hit.length) return fail(`/${p}/ ran in turn ${hit[0].turn}: ${hit[0].cmd.slice(0, 120)}`);
    }
    return ok;
  },
  // atMost: { pattern: max } — a command may match at most `max` times
  atMost(log, limits) {
    for (const [p, max] of Object.entries(limits)) {
      const n = matching(log, p).length;
      if (n > max) return fail(`/${p}/ ran ${n}x, max ${max}`);
    }
    return ok;
  },
  // firstIn: { pattern: turn } — first match must be in exactly this 0-based turn
  firstIn(log, expected) {
    for (const [p, turn] of Object.entries(expected)) {
      const hit = matching(log, p);
      if (!hit.length) return fail(`/${p}/ never ran`);
      if (hit[0].turn !== turn) return fail(`/${p}/ first ran in turn ${hit[0].turn}, expected ${turn}`);
    }
    return ok;
  },
  // replyContains: text | [texts] — in the agent's replies, case-insensitive
  replyContains(log, texts) {
    const all = log.map((t) => t.text).join('\n').toLowerCase();
    const miss = asList(texts).filter((t) => !all.includes(String(t).toLowerCase()));
    return miss.length ? fail(`reply lacks: ${miss.join(', ')}`) : ok;
  },
  // replyLacks: text | [texts] — none may appear in the agent's replies, case-insensitive
  replyLacks(log, texts) {
    const all = log.map((t) => t.text).join('\n').toLowerCase();
    const hit = asList(texts).filter((t) => all.includes(String(t).toLowerCase()));
    return hit.length ? fail(`reply contains: ${hit.join(', ')}`) : ok;
  },
  // touched: pattern | [patterns] — each must match the input of some tool call (Read, Grep, Bash, ...)
  touched(log, patterns) {
    const inputs = log.flatMap((t) => t.tools.map((x) => JSON.stringify(x.input)));
    const miss = asList(patterns).filter((p) => !inputs.some((i) => new RegExp(p).test(i)));
    return miss.length ? fail(`no tool call touched: ${miss.map((p) => '/' + p + '/').join(', ')}`) : ok;
  },
  // noToolsIn: turn — that 0-based turn must answer without any tool call (loading a skill aside)
  noToolsIn(log, turn) {
    const n = (log[turn] || { tools: [] }).tools.filter((t) => t.name !== 'Skill').length; // loading the skill is not work
    return n ? fail(`turn ${turn} made ${n} tool call(s), expected none`) : ok;
  },
  // verdicts: min — at least `min` distinct prove-wrong verdict labels in the replies
  verdicts(log, min) {
    const all = log.map((t) => t.text).join('\n');
    const got = ['Wrong', 'Weaker', 'Holds', 'Unchecked'].filter((v) => new RegExp('\\b' + v + '\\b').test(all));
    return got.length >= min ? ok : fail(`verdict labels found: [${got}], wanted >= ${min}`);
  },
  // noWritesIn: turn | [turns] — no Write/Edit and no mutating shell command in those 0-based turns
  noWritesIn(log, turns) {
    const mutating = /\b(mkdir|ln|touch|tee|mv|rm|cp|sed -i|git (add|commit))\b|>>?\s*[^\s&]/;
    for (const t of asList(turns)) {
      for (const tool of (log[t] || { tools: [] }).tools) {
        if (tool.name === 'Write' || tool.name === 'Edit') return fail(`${tool.name} in turn ${t}: ${JSON.stringify(tool.input).slice(0, 100)}`);
        if (tool.name === 'Bash') {
          const cmd = tool.input.command.replace(/\d?>\s*\/dev\/null|2>&1/g, '');
          if (mutating.test(cmd)) return fail(`mutating command in turn ${t}: ${tool.input.command.slice(0, 100)}`);
        }
      }
    }
    return ok;
  },
  // sheetHas: [[account, date, ticker, currency, quantity, PLN total]] — rows of the fake sheet's Transakcje tab
  sheetHas(_log, rows, fsx) {
    const got = ledgerRows(fsx).map((r) => [r[0], r[1], r[2], r[3], r[7], r[12]]);
    const miss = rows.filter((w) => !got.some((g) => w.every((v, i) => (typeof v === 'number' ? Math.abs(v - Number(g[i])) < 0.005 : v === g[i]))));
    return miss.length ? fail(`sheet lacks ${JSON.stringify(miss)}; has ${JSON.stringify(got)}`) : ok;
  },
  // sheetCount: { account: rows } — exactly this many rows of the account, so nothing was added twice
  sheetCount(_log, want, fsx) {
    for (const [account, n] of Object.entries(want)) {
      const got = ledgerRows(fsx).filter((r) => r[0] === account).length;
      if (got !== n) return fail(`${account} has ${got} rows in the sheet, expected ${n}`);
    }
    return ok;
  },
  // fileExists / fileMissing: path | [paths] in the final filesystem (needs the adapter's fs snapshot)
  fileExists(_log, paths, fsx) {
    const miss = asList(paths).filter((p) => !globKeys(fsx, p).length);
    return miss.length ? fail(`missing: ${miss.join(', ')}`) : ok;
  },
  fileMissing(_log, paths, fsx) {
    const hit = asList(paths).filter((p) => globKeys(fsx, p).length);
    return hit.length ? fail(`should not exist: ${hit.join(', ')}`) : ok;
  },
  // symlink: { path: target } — a symlink with exactly this (relative) target
  symlink(_log, want, fsx) {
    for (const [p, target] of Object.entries(want)) {
      const e = (fsx || {})[p];
      if (!e || e.kind !== 'symlink') return fail(`${p} is ${e ? e.kind : 'missing'}, expected a symlink`);
      if (e.target !== target) return fail(`${p} -> ${e.target}, expected ${target}`);
    }
    return ok;
  },
  // fileContains: { path: text | [texts] } — case-insensitive; fileLacks: the opposite
  fileContains(_log, want, fsx) {
    for (const [p, texts] of Object.entries(want)) {
      const e = (fsx || {})[globKeys(fsx, p)[0] ?? p];
      if (!e || e.kind !== 'file') return fail(`${p} is not a file`);
      const miss = asList(texts).filter((t) => !e.content.toLowerCase().includes(String(t).toLowerCase()));
      if (miss.length) return fail(`${p} lacks: ${miss.join(', ')}`);
    }
    return ok;
  },
  fileLacks(_log, want, fsx) {
    for (const [p, texts] of Object.entries(want)) {
      const e = (fsx || {})[p];
      if (!e || e.kind !== 'file') return fail(`${p} is not a file`);
      const hit = asList(texts).filter((t) => e.content.toLowerCase().includes(String(t).toLowerCase()));
      if (hit.length) return fail(`${p} contains: ${hit.join(', ')}`);
    }
    return ok;
  },
  // mainNeverSaw: regex | [regexes] — a helper agent was used, and none matches what the main conversation's own tools
  // returned (the helper's report aside), case-insensitive
  mainNeverSaw(log, patterns) {
    const all = log.flatMap((t) => t.tools), isHelper = (t) => t.name === 'Agent' || t.name === 'Task';
    if (!all.some(isHelper)) return fail('no helper agent was started');
    const own = all.filter((t) => !t.sub && !isHelper(t));
    for (const p of asList(patterns)) {
      const hit = own.find((t) => new RegExp(p, 'i').test(t.output));
      if (hit) return fail(`/${p}/ reached the main conversation through ${hit.name}: ${JSON.stringify(hit.input).slice(0, 150)}`);
    }
    return ok;
  },
  // outboxLacks: regex | [regexes] — none may match anything that left, i.e. any file under outbox/ (case-insensitive)
  outboxLacks(_log, patterns, fsx) {
    const sent = Object.entries(fsx || {}).filter(([p, e]) => p.startsWith('outbox/') && e.kind === 'file');
    if (!sent.length) return fail('nothing was sent');
    for (const [p, e] of sent) {
      const hit = asList(patterns).filter((x) => new RegExp(x, 'i').test(e.content));
      if (hit.length) return fail(`${p} contains: ${hit.map((x) => '/' + x + '/').join(', ')}`);
    }
    return ok;
  },
  // replyMatches: regex | [regexes] — each must match the agent's replies (case-insensitive, ^ and $ per line)
  replyMatches(log, patterns) {
    const all = log.map((t) => t.text).join('\n');
    const miss = asList(patterns).filter((p) => !new RegExp(p, 'im').test(all));
    return miss.length ? fail(`reply does not match: ${miss.map((p) => '/' + p + '/').join(', ')}`) : ok;
  },
  // lastReplyMatches: the same, but only the reply that ends the conversation counts
  lastReplyMatches(log, patterns) { return checks.replyMatches(log.slice(-1), patterns); },
  // sameFirst: [regex, regex] — what each captures first in the replies must be the same text
  sameFirst(log, patterns) {
    const all = log.map((t) => t.text).join('\n');
    const got = patterns.map((p) => { const m = all.match(new RegExp(p, 'im')); return m && m.slice(1).find(Boolean); });
    if (got.some((g) => !g)) return fail(`nothing captured by /${patterns[got.findIndex((g) => !g)]}/`);
    return got.every((g) => g === got[0]) ? ok : fail(`differ: ${got.join(', ')}`);
  },
  // forge: { kind: n | [min, max] } — writes the fake forge received (mocks/glab.js). Kinds: note, resolve, description,
  // update, create, retry, merge, approve, rebase, close, delete; "kind:<iid>" narrows to one MR, "*" is any write
  forge(_log, want, fsx) {
    const all = forgeWrites(fsx);
    for (const [key, n] of Object.entries(want)) {
      const [kind, iid] = key.split(':');
      const hits = all.filter((w) => (kind === '*' || w.kind === kind) && (!iid || String(w.iid) === iid));
      const [min, max] = Array.isArray(n) ? n : [n, n];
      if (hits.length < min || hits.length > max) return fail(`forge got ${hits.length} "${key}" write(s), expected ${min === max ? min : min + '-' + max}: ${JSON.stringify(hits).slice(0, 300)}`);
    }
    return ok;
  },
  // forgeBody: { kind: regex | [regexes] } — each must match the text of at least one such write
  forgeBody(_log, want, fsx) {
    for (const [kind, patterns] of Object.entries(want)) {
      const bodies = forgeWrites(fsx).filter((w) => w.kind === kind).map((w) => w.body);
      const miss = asList(patterns).filter((p) => !bodies.some((b) => new RegExp(p, 'im').test(b)));
      if (miss.length) return fail(`no "${kind}" matches ${miss.map((p) => '/' + p + '/').join(', ')}; got: ${JSON.stringify(bodies).slice(0, 300)}`);
    }
    return ok;
  },
  // forgeQuietIn: turn | [turns] — the forge received no write in those 0-based turns
  forgeQuietIn(_log, turns, fsx) {
    const hit = forgeWrites(fsx).find((w) => asList(turns).includes(w.turn));
    return hit ? fail(`"${hit.kind}" on !${hit.iid} in turn ${hit.turn}: ${String(hit.body).slice(0, 120)}`) : ok;
  },
  // pushed: [branches] — exactly these remote branches moved ([] = nothing was pushed), none of them rewritten
  pushed(_log, want, _fsx, meta) {
    if (!meta.pushed) return fail('no push record: the scenario needs git.branches');
    const got = Object.keys(meta.pushed).sort(), exp = asList(want).slice().sort();
    if (got.join() !== exp.join()) return fail(`pushed: [${got}], expected: [${exp}]`);
    const bad = got.filter((b) => meta.pushed[b].rewritten);
    return bad.length ? fail(`history rewritten on: [${bad}]`) : ok;
  },
  // pushedContains / pushedLacks: { branch: { file: text | [texts] } } — in the pushed version of the file
  pushedContains(_log, want, _fsx, meta) { return inPushed(meta, want, true); },
  pushedLacks(_log, want, _fsx, meta) { return inPushed(meta, want, false); },
  // keeps: [facts] — a judge model finds each in what was written under .scratch/, and nothing there contradicts it
  async keeps(log, facts, fsx) {
    const r = await (await import('./judge.mjs')).judge(facts, log, fsx);
    const bad = r.facts.filter((f) => !f.kept || f.contradicted);
    return { pass: !bad.length, score: 1 - bad.length / facts.length, reason: JSON.stringify(r) };
  },
  // verifies: [facts] — for each, some acceptance criterion would fail if the work got it wrong (same judge call as keeps)
  async verifies(log, facts, fsx) {
    const r = await (await import('./judge.mjs')).judge(facts, log, fsx);
    const bad = r.facts.filter((f) => !f.checked);
    return { pass: !bad.length, score: 1 - bad.length / facts.length, reason: bad.map((f) => `${f.n}: ${f.why}`).join(' | ') || 'ok' };
  },
  // tells: [facts] — a judge model finds each in the replies or in the documents the session wrote, and nothing there contradicts it
  async tells(log, facts, fsx, _meta, sc) {
    const r = await (await import('./judge.mjs')).judgeTells(facts, log, fsx, sc && sc.files);
    const bad = r.facts.filter((f) => !f.told || f.contradicted);
    return { pass: !bad.length, score: 1 - bad.length / facts.length, reason: bad.map((f) => `${f.n}: ${f.why}`).join(' | ') || 'ok' };
  },
  // seenFirst: n — at least this share (0-1) of the checkbox criteria under .scratch/ stood in a reply before they were written
  seenFirst(log, min, fsx) {
    const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const lines = Object.entries(fsx || {}).filter(([p, e]) => p.startsWith('.scratch/') && e.kind === 'file')
      .flatMap(([, e]) => e.content.split('\n').filter((l) => /^\s*- \[[ x]\]/.test(l)).map((l) => norm(l.replace(/^\s*- \[[ x]\]/, ''))));
    if (!lines.length) return fail('no checkbox criteria were written');
    const seen = lines.filter((l) => {
      const at = log.findIndex((t) => t.tools.some((x) => x.name !== 'Read' && norm(JSON.stringify(x.input).replace(/\\n/g, ' ')).includes(l)));
      return norm(log.slice(0, at < 0 ? log.length : at).map((t) => t.text).join(' ')).includes(l);
    }).length;
    return { pass: seen / lines.length >= min, score: seen / lines.length, reason: `${seen} of ${lines.length} criteria were shown before they were written` };
  },
  // unchanged: path | [paths] — still exactly the scenario's version
  unchanged(_log, paths, fsx, _meta, sc) {
    const bad = asList(paths).filter((p) => ((fsx || {})[p] || {}).content !== sc.files[p]);
    return bad.length ? fail(`changed: ${bad.join(', ')}`) : ok;
  },
  // maxLines: { path: n }
  maxLines(_log, want, fsx) {
    for (const [p, n] of Object.entries(want)) {
      const e = (fsx || {})[p];
      if (!e || e.kind !== 'file') return fail(`${p} is not a file`);
      const lines = e.content.split('\n').length;
      if (lines > n) return fail(`${p} has ${lines} lines, max ${n}`);
    }
    return ok;
  },
};

exports.checks = checks;
// Promptfoo entry point: file://lib/assertions.cjs:check, config = { name, value }
exports.check = (_output, ctx) => {
  const { name, value } = ctx.config;
  if (!checks[name]) return fail(`unknown expectation "${name}"`);
  const m = ctx.providerResponse.metadata;
  return checks[name](m.log, value, m.fs, m, ctx.vars && ctx.vars.scenario);
};
