---
name: ui-lab-setup
description: Builds a black-box UI lab in a project, a second copy of the app's stack plus a blind judge agent in a Docker sandbox that uses the app in a browser against written expectations. Use when asked to set up or repair a lab, or a UI acceptance harness for agent-built changes.
---

# UI lab setup

An agent that built a change should not grade it. The lab runs a second copy of the stack from copies of the code, and a judge that has never seen the code drives it in a browser from inside a Docker sandbox (`sbx`), judging written expectations from what is on screen. Day-to-day use (writing expectations, running, fixing) is the `ui-lab` skill.

Invoking this skill authorises writing a `lab/` folder and recipes in the project, starting the lab's own containers and processes, and building one sbx template. It does not authorise touching the project's existing local stack, its databases, or any remote: stop and ask if the lab would need to.

## 0. Check what the lab needs, and say what is missing

Before reading or writing anything else, check the tools the lab cannot work without: `docker` (running), `sbx` (signed in: `sbx diagnose`), `just` if the project uses it, `git`, `python3`, and the runtimes the stack builds with. Inside an sbx sandbox (a `project-enclave`: `$PROXY_CA_CERT_B64` is set and there is no `sbx`), the judge runs as a Docker container instead, so check `docker` and the sandbox's `claude` login, not `sbx`. If any is missing, **list each with how to install it and stop**: write no `lab/` folder.

**Say plainly, never fake.** Whenever a part of the lab cannot be built for real (a port with no override, a stack that cannot run twice, a step the sandbox cannot do), tell the user which part, why, and the closest real option, and wait. Never stub, mock or simulate a piece of the lab, and never report it working without having run it: a lab that only pretends is worse than none.

## 1. Read how the stack runs today

From the project's run scripts, compose files and app configs, settle before writing anything:

- every process and port of the local stack (databases, backends, the frontend dev server), and any other local stacks that already claim ports;
- how each port, datasource URL and backend URL can be **overridden from the command line or environment**, so the lab never edits a tracked file;
- how the databases are seeded, and whether seeding fails silently;
- **every origin the browser itself calls** (the app, its API, an auth server such as Supabase), and which of them are baked into the bundle at build time: each becomes a port the judge's sandbox must be allowed, and a baked URL must be one the sandbox can reach (`host.docker.internal:<port>`);
- how the frontend reaches its API (dev proxy, `apiUrl`, same origin), and what the production build configuration changes;
- how a local user logs in (a dev profile, a test account), which the judge will be told as a hint;
- whether builds can run offline from a warmed cache;
- **actors the browser cannot play**: data that only another app creates (a mobile client raising the records the web UI shows, a second user). The lab must seed them, or drive them with a script the lab runs, not the judge; say which expectations depend on one.

Ask the user only what the code cannot answer, such as which user the judge should be.

## 2. Copy the generic parts

Copy this skill's `assets/` into the project's `lab/`: `judge/PROMPT.md`, `judge/lab.py`, `judge/Dockerfile`, `scripts/judge.sh`, `scripts/judge-image.sh`, `scripts/judge-check.sh`, `scripts/judge-docker.sh`, `scripts/egress-filter.py`, `scripts/verify.py` and its tests `scripts/verify_test.py`. The scripts pick the runtime themselves (sbx on a Mac, docker inside a sandbox; `LAB_JUDGE_RUNTIME` forces one). They are tested together; change the judge prompt only for project facts (such as a login hint) and keep `results.json`'s shape, which `verify.py` reads.

## 3. Write the project parts

- **The lab's own services:** its own namespace (a compose project name, a Supabase CLI `project_id` in the copy's `config.toml`) and ports beside every other stack, volumes removed on stop so each lab starts from the seed, init scripts mounted from the lab's copy.
- **`lab/scripts/up.sh [story]`:** copy each repo with `rev=$(git stash create); git archive ${rev:-HEAD}` (tracked files plus uncommitted changes, no `.git`) from the story's worktree or the main checkout into a short path such as `/tmp/<project>-lab`; drop agent and spec folders from the copy; build offline; **check the seed landed** (every app's database user logs in, the seeded rows are there) and fail with the fix before any build; start each app with its overrides (inside a sandbox, bound to `0.0.0.0`: the judge's container cannot reach `127.0.0.1`); record what was copied in `sources.txt`; wait until each port answers, and fail at once with the app's log if it exits.
- **`lab/scripts/stop.sh`:** stop only processes whose command line carries a lab port, `compose down -v`, remove the judge sandbox and the lab folder, then **list leftovers** (lab ports still listening, containers, volumes, sandbox, folder). A clean stop says "leftovers: none".
- **`lab/scripts/doctor.sh [--deep]`:** tools, Docker, runtimes, sbx signed in, the template, sources, free ports (or, with a lab up, that each app answers); every failure says how to fix it. `--deep` runs `judge-check.sh`, which starts the judge's sandbox and checks that Chromium and Claude answer.
- **Recipes** (a `just` module `lab` when the project uses `just`): `doctor`, `up [story]`, `test <story>` (calls `judge.sh --expectations <story's expectations> --out <beside it>/reports/<time> --port <frontend port> --path <app path> --hint "<login>"`, plus `--allow-port` for each other origin the browser calls, then copies `sources.txt` into the report folder), `stop`, `logs`, `judge-image`.
- **`lab/README.md`:** the commands, the ports table, the expectations format (from the `ui-lab` skill) and the traps below that apply.

## Traps found the hard way

- **Backgrounding:** in `( cd "$dir" && nohup cmd & echo $! )` the `&` takes the whole list, so `$!` is a subshell, not the app; it also holds the script's stdout open, so `just lab up | tail` never returns. Put `cd` on its own line, then `nohup cmd >log 2>&1 </dev/null &`.
- **Reaching the host from sbx:** the sandbox calls `host.docker.internal:<port>`, but sbx's proxy matches it as `localhost:<port>`, so the rule is `sbx policy allow network --sandbox <name> localhost:<port>`. Everything else stays denied (a 403).
- **The judge's blindfold:** `sbx create` gives a sandbox the user's skills (read-only) and registered MCP servers by default; a judge needs `--skills off --static-mcp none`, or an IDE MCP server hands it the code.
- **Source over the wire:** whatever serves the frontend must serve it minified and without source maps, or the judge can read the code through its one open port. Angular: a lab build configuration (development environment, optimisation on, `sourceMap: false`), not production, whose API base URL often differs, and allowed hosts `host.docker.internal`. esbuild or `bun build`: `--minify`, no `--sourcemap`.
- **The project's real env file:** run scripts often load a `.env` holding real secrets (`--env-file=../../.env`). The lab starts every app and seed script with explicit lab values, never through a script that loads it, and never copies it.
- **The judge image:** sbx's Claude image has Python but no Node; `judge-image.sh` installs Python Playwright, `libatomic1` and Chromium's libraries as root. Headless `claude -p` inside `sbx exec` uses sbx's own login.
- **The judge inside an enclave:** the sandbox's proxy injects the project's read tokens into any request that passes through it, so a judge that reached it could clone the code. The docker runtime puts the judge on an internal network whose only way out is `egress-filter.py` (the lab's ports, and Claude's hosts chained through the proxy); `judge-check.sh` proves it reaches nothing else. The judge's login is the sandbox's placeholder token in `CLAUDE_CODE_OAUTH_TOKEN` (a copied `.credentials.json` makes Claude refresh, which fails through the proxy); a real token is refused. Containers need the proxy's CA (`$PROXY_CA_CERT_B64`) and its IPv4 address (the name resolves to IPv6 first, which the bridge can't route).
- **Paths:** `/tmp` is `/private/tmp` on macOS and sbx mounts the real path; keep lab state short (socket paths cap near 100 characters) and outside any checkout.
- **Seeds:** a failed seed is silent, the containers still turn healthy, and it surfaces later as a login error in the app, which the judge would report as the feature failing. Hence the seed check in `up`; seeding afresh every time makes "stop, then up" the fix.
- **`grep -q` under `pipefail`:** `cmd | grep -q x` can fail even when `x` is there, because `grep` exits early and `cmd` dies of a broken pipe. Capture first: `grep -q x <<<"$(cmd)"`.

## 4. Done when

1. `doctor --deep` passes (after `judge-image` has saved the template), and `python3 -m unittest discover -s lab/scripts -p verify_test.py` passes.
2. `up` (no story) returns on its own, every app answers, and the project's usual local stack is still untouched.
3. A smoke expectations file with **one true check and one canary that must fail** (text the app never shows): the report passes the true one and fails the canary. A judge that passes the canary is not judging.
4. `stop` reports "leftovers: none".

Then hand over with the commands, the ports, and what the lab cannot test yet (error paths, other users).
