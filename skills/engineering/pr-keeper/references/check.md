# Check: what is missing, and who moves next

This part changes nothing: no push, comment, re-run, resolve or edit.

Cover every open PR the user authored, not only the ones with complaints. A PR that is approved and green is waiting on the user, and one nobody has reviewed is waiting too; both are easy to miss because nothing is red.

With several repos, start one read-only subagent per repo, all in one message, each given the state and its form from `SKILL.md`. A single repo needs none.

For each PR read the body, the linked issue, all threads with who spoke last and when, the approvals and the commit they were given on, the latest pipeline, and whether it merges cleanly. For a red job read the log to the first real error: one job can hide two causes, and two jobs can share one.

## Report

Lead with one sentence: how many PRs need the user, and which to do first. Then the PRs, grouped by whose move it is: **you**, then **others**, longest wait first. Each in the form from `SKILL.md`.

- Quote the comment or error line behind each doubt.
- When the user's next move is something you could do for them, end the line with act, draft or ask (principle 2).
- For someone else's move, name them and how many days it has been.
- A PR with nothing in the way gets one line: ready to land, and since when.
- "Nothing needs you" is only true for what you read.

End by offering the first move. Don't start it.
