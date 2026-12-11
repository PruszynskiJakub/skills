// Shared assertions over the common trace (provider response metadata.log).
// A case's `expect:` block is expanded by run.mjs into one assertion per key, each
// calling the function of the same name here with `config` = that key's value.
// Every function is pure over a log, so lib/assertions.test.cjs can test them without a model.
const bashCommands = (turn) => turn.tools.filter((t) => t.name === 'Bash').map((t) => t.input.command);
const allCommands = (log) => log.flatMap((turn, i) => bashCommands(turn).map((cmd) => ({ cmd, turn: i })));
const matching = (log, pattern) => allCommands(log).filter((c) => new RegExp(pattern).test(c.cmd));
const asList = (v) => (Array.isArray(v) ? v : [v]);
const ok = { pass: true, score: 1, reason: 'ok' };
const fail = (reason) => ({ pass: false, score: 0, reason });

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
};

exports.checks = checks;
// Promptfoo entry point: file://lib/assertions.cjs:check, config = { name, value }
exports.check = (_output, ctx) => {
  const { name, value } = ctx.config;
  if (!checks[name]) return fail(`unknown expectation "${name}"`);
  return checks[name](ctx.providerResponse.metadata.log, value);
};
