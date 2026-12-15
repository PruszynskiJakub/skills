# Solo repo

The repo holds its own `AGENTS.md` and `.agents/`. The risk is a bloated `AGENTS.md` that repeats what the code, linters and docs already say, while it misses the traps an agent can't see.

## Ask

After the shared questions, ask only what the directory can't answer:

1. **New project only:** a one-sentence purpose and the stack.
2. **Where conventions already live:** `docs/`, `CONTRIBUTING.md`, lint and format config, an existing rules folder. Point at them; never copy them.
3. **Constraints the code can't show:** the oldest runtime or database version in production that code must still run on, areas that must match their existing structure rather than a generic pattern, the language for code, docs and user-facing text.
4. **How changes land:** squash or merge, commit and PR title format, changelog entries, CI checks that can't be run locally.
5. **Monorepo:** packages with their own commands or rules. Each one gets a short nested `AGENTS.md`; the root one lists them.

## Write

Keep the root `AGENTS.md` to what every session needs, and put the rest behind pointers that say *when* to read them:

- `## Conventions`: one line per document ("before UI work, read `docs/conventions/ui/`"), never the rules themselves. Conventions spread over several files get an index `README.md`.
- `## Constraints`: the answers to question 3, in the user's words.
- `## Changes`: the answers to question 4. Add it to `## Rules` instead if the repo is a business one.
- A known-failures file, only if the user wants one, for example `MISTAKES.md`. The pointer says: don't read it up front; when a command fails, grep it for the error text; append an entry (exact error, cause, fix) when a trap cost real time and would hit a fresh session again.
