# evals

Behavioural evals for the skills in `../skills`, run with [Promptfoo](https://promptfoo.dev).
They test what a unit test can't: does the right skill load, are the right commands run in the
right order, does the agent wait for approval before a write.

```bash
npm install
npm test                                   # unit tests of the assertions (no model, free)
npm run eval -- finance-invoice            # every tier of one suite
npm run eval -- all                        # every suite
npm run eval -- finance-invoice --tier workflow --repeat 5 --filter "slow KSeF"
npm run eval -- finance-invoice --model claude-sonnet-5-5,claude-haiku-5-5   # compare models
```

Runs cost tokens and take a while; use `--tier`, `--filter` and `--repeat` to aim them.
Agent behaviour is flaky, so judge a change by pass rate over `--repeat 3+`, not one run.

## Layout

```
lib/
  adapters/<name>.mjs     how a target is run; every adapter returns the same trace
  assertions.cjs          named checks over the trace (+ assertions.test.cjs)
suites/<suite>/
  suite.yaml              adapter, models, defaults every case inherits, reusable flows
  cases/<tier>.yaml       cases; the file name is the tier (routing, workflow, ...)
  mocks/                  fake providers/CLIs so evals never touch real systems
run.mjs                   builds a Promptfoo config from a suite and runs it
.generated/  results/     git-ignored
```

**The trace** is the contract between adapters and assertions: `metadata.log`, one entry per
user turn: `{ user, text, tools: [{name, input, output}], skills: [] }`. Assertions only read
this, so a new kind of target needs only a new adapter.

## Adding things

- **A case:** append to `suites/<suite>/cases/<tier>.yaml`:
  ```yaml
  - description: what should hold
    scenario: { env: { MOCK_KSEF: slow } }     # optional overrides of suite defaults
    turns: [{ flow: monthly-invoice }, "a scripted user reply"]
    expect: { atMost: { 'ksef send .*--confirm': 1 }, ran: 'ksef status' }
  ```
  Scripted replies are the only "user"; write them so they answer what the agent has shown by then.
- **A suite (more skills, more workflows):** copy `suites/finance-invoice`, change `defaults.skills`,
  the mock and the cases. A workflow across several skills is just a suite that loads several.
- **A mock:** a script with the real tool's CLI surface, exit codes and dry-run behaviour, state in
  `$MOCK_STATE_FILE`, scenarios via env. Overlay it onto the skill with `defaults.overlay`.
  Provider-credential env vars (`INTAXO_*`, `GMAIL_*`, `GOOGLE_*`) are stripped unless a case sets them.
- **A model:** list it in `suite.yaml` `models:` or pass `--model`. `claude-session` runs on Claude
  models only.
- **An assertion:** add a function to `checks` in `lib/assertions.cjs`, a test next to it, and use
  its name as an `expect:` key.
- **A different kind of target** (another agent runtime, a CLI that prints JSON, another model
  vendor): add `lib/adapters/<name>.mjs` producing the trace, register it in `ADAPTERS` in `run.mjs`.
