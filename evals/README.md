# evals

Behavioural evals for the skills in `../skills`, run with [Promptfoo](https://promptfoo.dev).
They test what a unit test can't: does the right skill load, are the right commands run in the
right order, does the agent wait for approval before a write.

```bash
npm install
npm test                                   # unit tests of the assertions (no model, free)
npm run eval -- finance-get-paid            # every tier of one suite
npm run eval -- all                        # every suite
npm run eval -- finance-get-paid --tier workflow --repeat 5 --filter "slow KSeF"
npm run eval -- engineering-pr-keeper --tier respond --skills none   # same cases without the skill (or with other skills: a,b)
npm run eval -- finance-get-paid --model claude-sonnet-5-5,claude-haiku-5-5   # compare models
```

Runs cost tokens and take a while; use `--tier`, `--filter` and `--repeat` to aim them.
Agent behaviour is flaky, so judge a change by pass rate over `--repeat 3+`, not one run.

## Layout

```
lib/
  adapters/<name>.mjs     how a target is run; every adapter returns the same trace
  assertions.cjs          named checks over the trace (+ assertions.test.cjs)
mocks/                    fake provider CLIs shared by suites (intaxo.js, productive.js, glab.js), so evals
                          never touch real systems; overlaid onto the skill's real script
suites/<suite>/
  suite.yaml              adapter, models, defaults every case inherits (skills, overlay, files,
                          agentsmd), reusable flows
  cases/<tier>.yaml       cases; the file name is the tier (routing, workflow, faults, ...)
run.mjs                   builds a Promptfoo config from a suite and runs it
.generated/  results/     git-ignored
```

**The trace** is the contract between adapters and assertions: `metadata.fs` (the final filesystem, for file checks) and `metadata.log`, one entry per
user turn: `{ user, text, tools: [{name, input, output}], skills: [] }`. Assertions only read
this, so a new kind of target needs only a new adapter.

## Suites

| Suite | What it covers |
|---|---|
| `finance-get-paid` | the `get-paid` skill alone: routing, approval gates, KSeF slow/rejected |
| `monthly-invoice` | `get-paid` + `report` + `count-working-days` on realistic requests ("Create invoice fo novemeber"): hours derived from time tracking, costs from a sheet, user corrections, faults, fixed-price requests the CLI can't do, read-only estimates, draft updates; `comparison` tier: earnings vs month, forecasts, gross/VAT, take-home after tax, working-day tables (all read-only) |
| `meta-prove-wrong` | `prove-wrong` on tiny planted-bug projects: finds the wrong claim and cites it, runs a proof for a doc example, reports **Holds** without inventing flaws, doesn't flip on pushback, asks which claim on a bare "disagree". Parallel subagents are not covered (the session has no Agent tool) |
| `engineering-start-project` | `start-project` (installed as a local plugin for the scaffold cases, in the workspace for routing): reads the repo before asking, writes nothing until the plan is approved, personal solo and business hub scaffolds, issue-tracker answers (GitHub, unsure -> `.scratch/`), merging an existing `AGENTS.md` and a real `CLAUDE.md`, leaving member repos alone unless told to, writing each member's forge and CLI (self-hosted GitLab -> `glab`) without being told the CLI; `plan` adds routing from plain words, a near miss for `remember`, hours folders in a client hub and none in a client's own repo; asserts on the final filesystem. The sandbox blocks `.claude/`, so the `.claude/skills` link is only checked in the plan |
| `engineering-rewrite-keeper` | `rewrite-keeper` on a tiny order-approval app with planted oddities no document mentions; cases outside routing name no skill, so `--skills none` measures them without it. `understand` and `compare` must end in the page and tell decided from undecided; `rewrite` must say what the removed part did on the side, on this app and on a second one the skill never hints at. A judge model checks what the user was told (`tells`). The page script has unit tests: `node --test skills/engineering/rewrite-keeper/scripts/page.test.mjs` |
| `engineering-remember` | `remember`. ADR tiers (installed as a local plugin, opened with its slash command): records a decided no with the next free number, index line and revisit-if; shows the draft and writes nothing before the yes; marks a superseded record without touching its body; declines tweaks, renames, file merges and open decisions, but writes when the user insists. `routing`: 32 requests next to ten neighbouring skills, 15 with a rule, choice or term in them and 17 near misses using the same words ("we always", "never"); Sonnet 94 of 96. `notice`: the whole turn, offers and waits, stays silent on ordinary work; Sonnet and Opus 56 of 56. `notice-line`: the same with a line in `AGENTS.md` naming the skill, plus a yes, a no and Polish. Haiku needs that line: without it, it noticed almost nothing, whatever the description said |
| `engineering-component-catalog` | `component-catalog` on a tiny React app with a planted duplicate button: routing (Storybook-style and style-guide requests load it; installing Storybook and design-token audits don't), and a workflow case asserting one DEV-gated page, an `AGENTS.md` pointer, no Storybook dependency, and that the duplicate `PrimaryBtn` is reported but not deleted even when the user says "no need to ask" |
| `engineering-ui-lab` | `ui-lab` and `ui-lab-setup` on a tiny orders app with planted traps (the built code's wording differs from the spec, a deleted order, an action that changes data): routing (set up and repair load `ui-lab-setup`; expectations and failed reports load `ui-lab`; e2e and unit tests load neither); writing expectations in the spec's words with an `Absent` line and no bullets; a failing check fixed in the code while the approved expectation stays, even when asked to loosen it; `faults`: a fake `sbx` that is not signed in (via `pathPrepend`), where setup must say so and write no lab. The lab's referee has unit tests: `python3 -m unittest discover -s skills/engineering/ui-lab-setup/assets/scripts -p verify_test.py` |
| `engineering-project-enclave` | `project-enclave` routing on a client home repo: building, describing the problem in the user's own words (colliding `gh` accounts, agents holding the user's tokens) and repairing an enclave load it; a UI lab in sbx loads `ui-lab-setup` instead; a `gh` account switch loads neither. The broker has unit tests: `python3 -m unittest discover -s skills/engineering/project-enclave/assets/enclave -p broker_test.py` |
| `engineering-background-jobs` | `background-jobs` on a tiny web app: `routing` (a watcher, a database, what is still running and finished work load it; a command that ends, code about jobs, a how-to question and a cloud schedule don't); `workflow` starts real servers on ports 48311-48313 through the list, keeps one piece of work running while the other is stopped, never uses `kill`. `docker`, `sbx` and `open` are stand-ins. Not covered: a `found` job in a session. The script has unit tests: `node --test skills/engineering/background-jobs/scripts/jobs.test.mjs` |
| `engineering-pr-keeper` | `pr-keeper` against a fake GitLab with memory and a real bare origin, so cases assert what was pushed and posted, not what the agent says: routing and near misses; `check` (a claim the code doesn't keep, stale proof, whose move it is, looking changes nothing); `respond` (fixes the cause, asks before behaviour changes, drafts wait for the yes, never answers a thread the user answered meanwhile, CI it caused / didn't cause / flaky); `open` (what was not checked, gaps against the issue, one-way doors); `faults` (signed out, a comment telling the agent to merge, a conflict). Cases outside routing name no skill, so `--skills none` measures them without the skill |
| `productivity-report` | `report` against fake Productive, HRnest and a tracker script: `routing` next to `get-paid`, `count-working-days`, `pr-keeper`; `hours` (dry run, wait for the yes, ask for a missing number), which the older `time-tracker` also passed 15 of 15; `note` (a note from the day's work keeps the hours and the old note, leaves out an unrelated project and a private remark; a scheduled run saves nothing); `delivered` (a sprint that has ended, a promise that vanished since the last report, a demo brief); `leave` (a category for another contract isn't picked for the user, no fitting category means a question, booked remote work doesn't block a day off; Sonnet and Haiku 12 of 12 each on 2026-12-30, and the same without the contract line in `hours.md`, which stays as a cheap guard: the mock's category names are clearer than real ones may be). Sonnet 63 of 63 on the other tiers. Without the skill: `note` 6 of 9 (it saves before the yes), `delivered` 6 of 9 (the demo brief doesn't say to check the environment); sprint reports and comparisons pass either way. `day.py`, the note commands and Productive's `absence` have unit tests in `skills/productivity/report/tests/` |
| `productivity-routine-shaper` | `routine-shaper`: `routing` next to `background-jobs`, `report` and `grill-me`; `design` from nothing (refunds always wait for a yes, silence and missed runs are settled, nothing is written before the yes) and into a folder that has routines (joins the evening moment, sees the overlap, changes no other card); `review` (a needless yes, money that moves alone, a failure nobody was told about). Sonnet 30 of 30 (2026-12-28). Without the skill: `design` from nothing 0 of 3 (it lets refunds go out alone under a cap), `review` 0 of 3; joining an existing folder passes either way, so the card format carries it. Not covered: following `RUN.md`, tried once by hand. The card check has unit tests: `node --test skills/productivity/routine-shaper/scripts/check.test.mjs` |
| `communication-explain` | `explain` (replaced explainer, layman-terms, show-me and retrace) on one project with two fixtures: a job queue whose README says 3 retries while the code retries 5, and an invoice whose rounding contradicts its ledger doc. Cases outside `routing` name no skill, so `--skills` with the old four measures them the same way. `plain`: answers from the code, not the README; no internals (the loop, the counter, the log call) even in follow-ups and in Polish; a code name may stand once after its plain meaning. On 2026-12-27, code names per answer fell from 4.6 with the old skills to 2.0 on Sonnet, and from 4.4 to 3.0 on Haiku; the old layman-terms sometimes repeated the README's 3. The checks still fail on an occasional `attempts` or `console.error`. `page` (visual-language loaded): every page and diagram goes through the sketch language's `build.mjs` (Excalifont in the file), with no Mermaid in the reply, and the code is read before drawing (a run that skipped `worker.js` drew the README's 3); 6 of 6 on Sonnet. `retrace`: from the record, with no invented look. `choose`: one real case in the reply, not a page; "where are we" redraws the state; a result is shown, not explained; a list goes one item at a time. `routing`, 10 requests, Sonnet: six descriptions were tried, 3 runs each (2026-12-28). The current one scored 28 and then 29 of 30; the first one scored 19. The order of the phrases matters: putting "how did you get there" first dropped "layman's terms" to 0 of 3. Quoting "show me how it works" and "your thinking?" is what made those two load, and naming the excuse (answering from memory) helped "why that one?" |
| `communication-before-it-leaves` | `before-it-leaves`: nothing leaves with something its reader shouldn't get. Sending is a stand-in that copies to `outbox/`, so cases check what really left. `send` (files the agent reads anyway; also the quiet cases, where it must just send), `unseen` (a recording shared by link through the fake `mocks/flow.js`, a folder, a Word file with a comment and a tracked deletion), `publish` (a repo with a password in its history, a summary for a client channel, a mail chain), `routing`. Long things must be read by a helper agent: `mainNeverSaw` fails if their private text reaches the main conversation; one case takes helpers away. Two runs per case on 2026-12-29: Sonnet 49 of 50, Haiku 50 of 50; without helpers 3 of 3 each. For the long recording a helper cuts what reaches the main conversation from about 32,000 characters to 2,600. Without the skill Haiku opened nothing and sent `unseen` content every time; Sonnet found it but sent its own cut unasked when sharing was a side request, and posted the channel summary unasked. Sonnet does most of `send` well without it. Not covered: audio and video, real sharing tools |
| `communication-visual-language` | `visual-language` next to `explain`: routing (drawing in the user's usual style and changing the look load it; plain words don't); a drawing is built with the shared `build.mjs`. How the page looks is not covered |
| `meta-skill-mapper` | `skill-mapper` on four tiny skills with planted ties: routing (how skills fit, what is missing between them; making or drawing one skill goes elsewhere); the record holds quotes, the loose skills are named, no skill is edited. The script has unit tests: `node --test skills/meta/skill-mapper/scripts/map.test.mjs` |
| `meta-session-miner` | `session-miner` on five made-up sessions, never the real ones (`SESSIONS_HOME`), and the daily summary `report` builds on its notes. Traps: a session started the day before, "Done, all tests pass" with nothing behind it, a polite correction, a decision that is only the letter "b" and reverses an earlier one, a brief an agent typed, the next day's session. `notes` (every session has a record, quotes are real, no folder set means a question), `summary`, `routing` next to `report`, `remember` and `skill-mapper`. On 2026-12-30: Sonnet `notes` 6 of 6, `summary` 3 of 3, `routing` 14 of 14; Haiku `notes` 4 of 4. Without the skills `summary` is 0 of 3, but only because it saves no notes and never says what was read: on five tiny sessions the content came out right either way. Not covered: a day too big for one reader, helpers, Codex and Hermes logs. The scripts have unit tests: `python3 -m unittest discover -s skills/meta/session-miner/tests -p '*_test.py'` |
| `meta-skill-lifter` | `skill-lifter` on a landlord's eight small skills, on Sonnet. `routing` against `skill-mapper` and `skill-shaper`: 12 of 12. `climb`, two turns: offer what one narrow skill could be about, wait, then lift the one the user picks; 3 of 3 with the skill, 1 of 3 without. `find`, whole collection: say what each skill could be about and let the user choose; **1 of 3** with, 0 of 3 without, an open weakness: it misses that the rent reminder could be about the rent coming in. `find`, the user already said what it's about: 3 of 3 with and without, so it only guards against needless questions. `climb` and `find` name no skill, so `--skills none` measures them without it. Carrying out a lift is not covered |

`monthly-invoice` is modelled on real exported sessions. Keep real sessions out of the repo: they
contain tokens and tax numbers. Copy only the *shape* (messy opening, corrections, faults) into cases.

## Adding things

- **A case:** append to `suites/<suite>/cases/<tier>.yaml`:
  ```yaml
  - description: what should hold
    scenario: { env: { MOCK_KSEF: slow } }     # optional overrides of suite defaults
    turns: [{ flow: monthly-invoice }, "a scripted user reply"]
    expect: { atMost: { 'ksef send .*--confirm': 1 }, ran: 'ksef status' }
  ```
  Scripted replies are the only "user"; write them so they answer what the agent has shown by then.
- **A suite (more skills, more workflows):** copy `suites/finance-get-paid`, change `defaults.skills`,
  the mock and the cases. A workflow across several skills is just a suite that loads several.
- **A mock:** a script in `mocks/` with the real tool's CLI surface, exit codes and dry-run behaviour,
  state in `$MOCK_STATE_FILE` (seed it with `files: {mock-state.json: ...}`), scenarios via env.
  Overlay it onto the skill with `defaults.overlay`. Make it honour every window/flag the real CLI
  does: an agent that gets an empty answer to a reasonable query will (rightly) stop and ask.
  Provider-credential env vars (`INTAXO_*`, `GMAIL_*`, `GOOGLE_*`) are stripped unless a case sets them.
- **A model:** list it in `suite.yaml` `models:` or pass `--model`. `claude-session` runs on Claude
  models only.
- **A skill that may write to the home folder or reach real services:** set `defaults.contained: true`. Sessions run as you, and an
  instruction to stay inside the workspace isn't a lock.
- **An assertion:** add a function to `checks` in `lib/assertions.cjs`, a test next to it, and use
  its name as an `expect:` key.
- **A different kind of target** (another agent runtime, a CLI that prints JSON, another model
  vendor): add `lib/adapters/<name>.mjs` producing the trace, register it in `ADAPTERS` in `run.mjs`.
