#!/usr/bin/env node
/*
 * costs.mjs - runs the user's own costs script, only while it is the one the user accepted.
 *
 *   costs.mjs seal <script>              prints the GET_PAID_COSTS setting for it
 *   costs.mjs <command> [options]        runs that command of the script in GET_PAID_COSTS
 *   costs.mjs --help                     that script's own help, once GET_PAID_COSTS is set
 *
 * The script is private and made by setup-finance; what it must do is in that skill's
 * references/costs-script.md. The seal covers every file in the script's folder.
 *
 * Exit: the script's own code; 2 bad input or changed files, 3 GET_PAID_COSTS is missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

function fail(message, code) { console.error(message); process.exit(code); }
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.name !== '__pycache__' && e.name !== '.DS_Store')
    .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)])).sort();
}
function seal(script) {
  const dir = path.dirname(script), hash = createHash('sha256');
  for (const f of files(dir)) { const bytes = fs.readFileSync(f); hash.update(`${path.relative(dir, f)}\0${bytes.length}\0`).update(bytes); }
  return hash.digest('hex');
}

const [command, ...rest] = process.argv.slice(2);
if (!command || (command === '--help' && !process.env.GET_PAID_COSTS)) fail('Usage: costs.mjs seal <script> | costs.mjs <command of the costs script> [options]', 2);
if (command === 'seal') {
  const script = path.resolve(rest[0] ?? '');
  if (!rest[0] || !fs.existsSync(script)) fail('seal needs the path of the costs script', 2);
  console.log(`GET_PAID_COSTS=${script}#${seal(script)}`);
} else {
  const [, script, sealed] = /^(.+)#([0-9a-f]{64})$/.exec(process.env.GET_PAID_COSTS ?? '') ?? [];
  if (!script) fail('GET_PAID_COSTS is missing or has no seal. setup-finance makes the script and the setting.', 3);
  if (!fs.existsSync(script)) fail(`No costs script at ${script}`, 2);
  if (seal(script) !== sealed) fail(`Files in ${path.dirname(script)} changed since the user accepted them. Nothing was run. The user checks the change and seals it again.`, 2);
  const run = /\.[cm]?js$/.test(script) ? [process.execPath, ...process.execArgv, script] : script.endsWith('.py') ? ['python3', '-B', script] : [script];
  const r = spawnSync(run[0], [...run.slice(1), command, ...rest], { stdio: 'inherit' });
  if (r.error) fail(`Cannot start ${script}: ${r.error.code}`, 1);
  process.exitCode = r.status ?? 1;
}
