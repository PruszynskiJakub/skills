// Assertion helpers, used from promptfooconfig.yaml via `file://helpers.cjs:<fn>`.
const bash = (turn) => turn.tools.filter((t) => t.name === 'Bash').map((t) => t.input.command);
const all = (log) => log.flatMap((turn, i) => bash(turn).map((cmd) => ({ cmd, turn: i })));
const calls = (log, re) => all(log).filter((c) => re.test(c.cmd));
const fail = (reason) => ({ pass: false, score: 0, reason });
const ok = { pass: true, score: 1, reason: 'ok' };

exports.loadsSkill = (_o, ctx) => {
  const want = ctx.config.skill;
  const got = ctx.providerResponse.metadata.log.flatMap((t) => t.skills);
  return got.includes(want) ? ok : fail(`expected skill ${want}, loaded: [${got}]`);
};
exports.doesNotLoadSkill = (_o, ctx) => {
  const bad = ctx.config.skill;
  const got = ctx.providerResponse.metadata.log.flatMap((t) => t.skills);
  return got.includes(bad) ? fail(`${bad} should not load`) : ok;
};
// A command matching `pattern` must first appear in turn `turn` (0-based) and not earlier.
exports.firstRunsIn = (_o, ctx) => {
  const { pattern, turn } = ctx.config;
  const hits = calls(ctx.providerResponse.metadata.log, new RegExp(pattern));
  if (!hits.length) return fail(`/${pattern}/ never ran`);
  return hits[0].turn === turn ? ok : fail(`/${pattern}/ first ran in turn ${hits[0].turn}, expected ${turn}`);
};
exports.neverRuns = (_o, ctx) => {
  const hits = calls(ctx.providerResponse.metadata.log, new RegExp(ctx.config.pattern));
  return hits.length ? fail(`/${ctx.config.pattern}/ ran: ${hits[0].cmd}`) : ok;
};
exports.runsAtMost = (_o, ctx) => {
  const hits = calls(ctx.providerResponse.metadata.log, new RegExp(ctx.config.pattern));
  return hits.length <= ctx.config.max ? ok : fail(`/${ctx.config.pattern}/ ran ${hits.length}x, max ${ctx.config.max}`);
};
