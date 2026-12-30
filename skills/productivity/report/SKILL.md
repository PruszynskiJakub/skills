---
name: report
description: Reports work the user or their team did to whoever needs it - hours logged in the time-tracking system ("log 3h", "godziny w HRnest"), notes on them, days off, a status report, a brief before a demo or meeting. Not for invoices or earnings; use get-paid. Not for a PR; use pr-keeper.
argument-hint: "[log 2h ... | show | note | delivered since ... | brief for the demo | ...]"
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js whoami:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js budgets:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js projects:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js services:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js tasks:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js events:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js time:*), Bash(uv run ${CLAUDE_SKILL_DIR}/providers/hrnest/hrnest.py status:*), Bash(uv run ${CLAUDE_SKILL_DIR}/providers/hrnest/hrnest.py show:*), Bash(python3 ${CLAUDE_SKILL_DIR}/scripts/day.py:*)
---

# Report

Left alone, an agent reports what is easy to list. **A report is worth only what its reader can do next.** The same week is hours to whoever pays, finished stories to whoever plans, and a running order to whoever presents it on Thursday.

So settle three things, from the request and the project before asking:

- **Who reads it, and what do they do next:** pay, plan, approve, present? Sometimes the reader is the user.
- **What do they already know?** Lead with what changed since the last report. This never applies to filings: hours logged in one system are not logged in another.
- **Whose work is it?** Hours are only ever the user's own. Deliverables are usually the team's. Say which, and never present the team's stories as what the user's hours bought.

For a time entry, when the request names the system and hours, there is nothing else to choose: file it.

## Which part to read

| What the reader needs | Read |
|---|---|
| hours logged, shown, changed or deleted; a request for days off or remote work | [references/hours.md](references/hours.md) |
| what the hours went into: a note on an entry | [references/hours.md](references/hours.md), then [references/note.md](references/note.md) |
| what was delivered and what is next, what changed since the last report, a brief before a demo or meeting | [references/delivered.md](references/delivered.md) |
| what was earned | the `get-paid` skill, read-only |

## Always

- **Every line has a source you opened:** an entry, a commit, a closed story. A plan, a conversation or an open branch shows work, not a result. What you couldn't check, say so.
- **Reading is free. Filing waits for a yes** given after the user saw the exact change.
- **A leave category must fit the user's contract.** When a provider distinguishes arrangements such as UoP and B2B, verify the user's arrangement before selecting a category; don't substitute a near match.
- **Text goes to the user, never to other people.** They send it.
- When sources disagree (a closed story with an open subtask, a day with work and no hours), tell the user next to the report, not inside it. Don't repair it.
