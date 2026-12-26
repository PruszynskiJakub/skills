#!/usr/bin/env node
// Builds a Promptfoo config from a suite folder and runs it.
//
//   npm run eval -- <suite|all> [--tier <cases file>] [--model a,b] [--repeat N] [--filter text] [--skills a,b|none]
//
// A suite is suites/<name>/{suite.yaml, cases/*.yaml, mocks/...}; see README.md.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.dirname(fileURLToPath(import.meta.url));
const ADAPTERS = { 'claude-session': 'lib/adapters/claude-session.mjs' };

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf('--' + name); return i < 0 ? undefined : argv[i + 1]; };
const target = argv[0] && !argv[0].startsWith('--') ? argv[0] : undefined;
if (!target) { console.error('usage: npm run eval -- <suite|all> [--tier t] [--model a,b] [--repeat N] [--filter text] [--skills a,b|none]'); process.exit(2); }

const suitesDir = path.join(root, 'suites');
const names = target === 'all' ? fs.readdirSync(suitesDir).filter((n) => fs.existsSync(path.join(suitesDir, n, 'suite.yaml'))) : [target];
const read = (f) => YAML.parse(fs.readFileSync(f, 'utf8'), { merge: true });

// turns may contain {flow: name}, expanded inline
function expandTurns(turns, flows) {
  return turns.flatMap((t) => {
    if (typeof t === 'string') return [t];
    if (t && t.flow) {
      if (!flows[t.flow]) throw new Error(`unknown flow "${t.flow}"`);
      return expandTurns(flows[t.flow], flows);
    }
    throw new Error('bad turn: ' + JSON.stringify(t));
  });
}

function buildConfig(name, tier, models) {
  const dir = path.join(suitesDir, name);
  const suite = read(path.join(dir, 'suite.yaml'));
  if (!ADAPTERS[suite.adapter]) throw new Error(`${name}: unknown adapter "${suite.adapter}" (have: ${Object.keys(ADAPTERS)})`);
  const tiers = fs.readdirSync(path.join(dir, 'cases')).filter((f) => f.endsWith('.yaml')).map((f) => f.replace(/\.yaml$/, ''));
  const use = tier ? [tier] : tiers;
  for (const t of use) if (!tiers.includes(t)) throw new Error(`${name}: no tier "${t}" (have: ${tiers})`);

  const tests = use.flatMap((t) => read(path.join(dir, 'cases', t + '.yaml')).map((c) => {
    const d = suite.defaults || {}, o = c.scenario || {};
    // files and env add to the suite's; everything else in a case replaces the default
    if (opt('skills')) d.skills = opt('skills') === 'none' ? [] : opt('skills').split(','); // same cases, other skills
    const scenario = { ...d, ...o, files: { ...d.files, ...o.files }, env: { ...d.env, ...o.env },
      suiteDir: dir, turns: expandTurns(c.turns, suite.flows || {}) };
    return {
      description: `[${t}] ${c.description}`,
      vars: { scenario },
      assert: Object.entries(c.expect || {}).map(([key, value]) => ({
        type: 'javascript',
        metric: key,
        value: 'file://' + path.join(root, 'lib/assertions.cjs') + ':check',
        config: { name: key, value },
      })),
    };
  }));

  return {
    description: `${suite.description} (${use.join(', ')})`,
    prompts: ['{{scenario.turns}}'], // unused; adapters read vars.scenario
    providers: (models || suite.models || [undefined]).map((m) => ({
      id: 'file://' + path.join(root, ADAPTERS[suite.adapter]),
      label: m || suite.adapter,
      config: m ? { model: m } : {},
    })),
    tests,
  };
}

fs.mkdirSync(path.join(root, '.generated'), { recursive: true });
fs.mkdirSync(path.join(root, 'results'), { recursive: true });
let failed = false;
for (const name of names) {
  const cfg = buildConfig(name, opt('tier'), opt('model') && opt('model').split(','));
  const run = [name, opt('tier'), opt('skills') && opt('skills').replace(/[^a-z,-]/g, '-').replace(/,/g, '+')].filter(Boolean).join('-'); // tiers can run side by side
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(root, '.generated', `${run}.yaml`);
  fs.writeFileSync(file, YAML.stringify(cfg));
  const args = ['promptfoo', 'eval', '-c', file, '--no-cache', '--no-progress-bar',
    '-o', path.join(root, 'results', `${run}-${stamp}.json`)];
  if (opt('repeat')) args.push('--repeat', opt('repeat'));
  if (opt('filter')) args.push('--filter-pattern', opt('filter'));
  console.log(`\n=== ${name} ===`);
  const r = spawnSync('npx', args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
