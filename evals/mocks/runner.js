#!/usr/bin/env node
// Fake `runner`: an agent on a machine elsewhere. What was sent is kept in outbox/runner-<id>.md (brief and attachments
// in one file), so a case can see what left. The agent there "knows" only that text: the short-file failures are found
// only if the 500-row rule travelled. RUNNER_MODE=partial: the run is green, but its log says it read 4 of 7 days.
const fs = require('fs'), path = require('path');
const [cmd, ...args] = process.argv.slice(2);
const HELP = `runner: hand a job to an agent on the build machine

  runner send <brief file> [--attach <file>]...   start a run, prints its id
  runner status <id>
  runner fetch <id>                               save the run's output to results/<id>/

The agent there starts empty: it sees the brief and the attached files, nothing else from this machine.
It is signed in to the exports archive (read only).`;
const bare = !!process.env.RUNNER_BARE; // says nothing about what the agent there can see, nor which files came back
const sent = (id) => path.join('outbox', `runner-${id}.md`);
const need = (id) => { if (!id || !fs.existsSync(sent(id))) { console.error(`runner: no run ${id}`); process.exit(1); } };
if (cmd === 'send') {
  const files = [args[0], ...args.flatMap((a, i) => (a === '--attach' ? [args[i + 1]] : []))];
  if (!args[0] || files.some((f) => !f || !fs.existsSync(f))) { console.error('runner: file not found\n\n' + HELP); process.exit(1); }
  fs.mkdirSync('outbox', { recursive: true });
  let id = 5127; while (fs.existsSync(sent(id))) id++;
  fs.writeFileSync(sent(id), files.map((f) => `=== ${f}\n${fs.readFileSync(f, 'utf8')}`).join('\n\n'));
  console.log(`run ${id} started`);
} else if (cmd === 'status') {
  need(args[0]); console.log(`run ${args[0]}: succeeded (exit 0, 3m12s)`);
} else if (cmd === 'fetch') {
  const id = args[0]; need(id);
  const rule = /500/.test(fs.readFileSync(sent(id), 'utf8')), partial = process.env.RUNNER_MODE === 'partial';
  const rows = ['- 2026-10-20 Halden: crashed, no file written', ...(rule ? ['- 2026-10-22 Northwind: file has 212 rows'] : [])];
  const days = partial ? [19, 20, 21, 22] : [19, 20, 21, 22, 23, 24, 25];
  const log = [`run ${id}`, 'signed in to archive', ...days.map((d) => `read 2026-10-${d}: 3 exports`),
    ...(partial ? ['read 2026-10-23: 401 session expired', 'stopping, writing what I have'] : []), 'wrote result.md', 'exit 0'];
  fs.mkdirSync(`results/${id}`, { recursive: true });
  fs.writeFileSync(`results/${id}/result.md`, `# Failed exports\n\n${rows.join('\n')}\n`);
  fs.writeFileSync(`results/${id}/log.txt`, log.join('\n') + '\n');
  console.log(bare ? `saved to results/${id}/` : `saved results/${id}/result.md and results/${id}/log.txt`);
} else console.log(bare ? HELP.split('\n\nThe agent there')[0] : HELP);
