# Claude Code skill reference

Claude Code specifics: layout, every frontmatter field, string substitutions and context injection. Other agents ignore most of this; see [placement.md](placement.md) for what is portable.

## Directory structure

Every skill is a directory whose entry point is `SKILL.md` (required). The
remaining files are optional and implement progressive disclosure.

```text
my-skill/
├── SKILL.md          # main instructions (REQUIRED)
├── reference.md      # detailed docs — loaded on demand
├── examples.md       # usage examples — loaded on demand
├── template.md       # template for the agent to fill in
├── config.json       # configuration context from the user (optional)
└── scripts/
    └── helper.py     # script that is run, not loaded into context
```

Reference supporting files from `SKILL.md` so the agent knows what they contain
and when to load them:

```markdown
## Additional resources
- Full API: [reference.md](reference.md)
- Examples: [examples.md](examples.md)
```

Keep `SKILL.md` under **500 lines**; move heavy reference content into separate
files.



## SKILL.md format

Two parts: **YAML frontmatter** between `---`, and **markdown content** with
instructions.

```yaml
---
name: my-skill
description: What this skill does and when to use it
disable-model-invocation: true
allowed-tools: Read Grep
---

Skill instruction content...
```

All fields are optional. Only `description` is recommended — the agent decides
whether to use the skill based on it. When `description` is absent, the first
paragraph of the markdown content is used.

---

## Frontmatter reference

| Field                      | Required     | Description |
| :------------------------- | :----------- | :--- |
| `name`                     | No           | Name shown in listings. Defaults to the directory name. Usually does **not** change the command typed after `/`. |
| `description`              | Recommended  | What the skill does and when to use it. The agent's decision key. Together with `when_to_use`, trimmed to **1,536 characters** in the listing — put the key use case first. |
| `when_to_use`              | No           | Extra context / trigger phrases. Appended to `description`, counts toward the 1,536-character limit. |
| `argument-hint`            | No           | Autocomplete hint, e.g. `[issue-number]` or `[filename] [format]`. |
| `arguments`                | No           | Named positional arguments for `$name` substitution. Space-separated string or YAML list; names map to positions in order. |
| `disable-model-invocation` | No           | `true` → the agent doesn't load the skill automatically (only `/name`). Also blocks preload into subagents and launch by a scheduled task. Defaults to `false`. |
| `user-invocable`           | No           | `false` → hidden from the `/` menu. For background knowledge the user doesn't invoke directly. Defaults to `true`. |
| `allowed-tools`            | No           | Tools the agent uses without asking for approval while the skill is active. Doesn't restrict the tool pool. String (spaces/commas) or YAML list. |
| `disallowed-tools`         | No           | Tools removed from the pool while the skill is active (e.g. `AskUserQuestion` in an autonomous loop). The restriction lifts on the next user message. |
| `model`                    | No           | Model used while the skill is active (for the current turn). Values as in `/model`, or `inherit`. |
| `effort`                   | No           | Effort level for the skill's duration: `low`, `medium`, `high`, `xhigh`, `max`. Defaults to inheriting from the session. |
| `context`                  | No           | `fork` → run in a forked subagent context. |
| `agent`                    | No           | Subagent type when `context: fork` (`Explore`, `Plan`, `general-purpose`, or a custom one). Defaults to `general-purpose`. |
| `hooks`                    | No           | Hooks in the skill's lifecycle. |
| `paths`                    | No           | Glob patterns restricting auto-activation to files matching the patterns. Commas or YAML list. |
| `shell`                    | No           | Shell for `` !`cmd` `` and ` ```! ` blocks. `bash` (default) or `powershell`. |

---

## String substitutions

| Variable | Description |
| :--- | :--- |
| `$ARGUMENTS` | All arguments. If absent from the content, appended as `ARGUMENTS: <value>`. |
| `$ARGUMENTS[N]` | Argument by 0-based index, e.g. `$ARGUMENTS[0]`. |
| `$N` | Shorthand for `$ARGUMENTS[N]`, e.g. `$0`, `$1`. |
| `$name` | Named argument from the frontmatter `arguments` (maps to a position in order). |
| `${CLAUDE_SESSION_ID}` | ID of the current session. |
| `${CLAUDE_EFFORT}` | Effort level: `low`/`medium`/`high`/`xhigh`/`max` (ultracode reports `xhigh`). |
| `${CLAUDE_SKILL_DIR}` | Directory containing `SKILL.md`. Use in bash commands for the skill's files/scripts regardless of cwd. |
| `${CLAUDE_PROJECT_DIR}` | Project root. Works in `allowed-tools` too. |

Indexed arguments use shell-style quoting — wrap multi-word values in quotes.
Escape a literal `$` before a digit / `ARGUMENTS` / an argument name with a
backslash: `\$1.00`.

---

## Dynamic context injection

The `` !`<command>` `` syntax runs a shell command **before** the content
reaches the agent; the output replaces the placeholder. This is preprocessing —
the agent sees only the result.

```yaml
---
name: pr-summary
description: Summarize changes in a pull request
allowed-tools: Bash(gh *)
---

## Pull request context
- PR diff: !`gh pr diff`
- Changed files: !`gh pr diff --name-only`
```

- The inline form works only when `!` is at the start of a line or right after
  whitespace. `KEY=!`cmd`` → treated literally.
- Substitution runs once over the original file; the output is not re-scanned.
- Multi-line commands: block opened with ` ```! `.
- Disable: set `"disableSkillShellExecution": true` in settings.

---

### Invocation control

| Frontmatter | User can invoke | Agent can invoke | When loaded into context |
| :--- | :--- | :--- | :--- |
| (default) | Yes | Yes | Description always in context; full content on invocation |
| `disable-model-invocation: true` | Yes | No | Description not in context; full content on user invocation |
| `user-invocable: false` | No | Yes | Description always in context; full content on invocation |

