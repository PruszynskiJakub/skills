---
name: pr-watch
description: Lists the user's open PRs/MRs that need attention: unanswered review comments, failing CI, conflicts, requested changes. Read-only. Use for "check my PRs", "what's new on my PRs", "any failing pipelines". To act on the result, use pr-respond.
---

Without a scan, review comments and red pipelines sit unseen across repos. This skill finds them and changes nothing.

## Where to look

Work out from the project what to scan. In a hub (`## Repos` in `AGENTS.md`) that is the hub and its read-write members; skip read-only references. Otherwise it is this repo. An argument (a repo, a PR number) narrows it. For each repo take the host from `AGENTS.md`, else from `git remote get-url origin`, and use that host's CLI (`glab` for GitLab, `gh` for GitHub). If the host is unknown or its CLI is not logged in, say so for that repo and carry on with the others.

## Parallelize

Start one read-only subagent per repo, all in one message, so repos are scanned at the same time. Each gets its repo, host, the three checks below and the output line format, and returns only its items; it queries the host and changes nothing. You merge the results and write the report. A single repo or a single PR needs no subagents.

## What counts

The scan keeps no state, so every run reports the current picture of the user's own open PRs:

- **Unanswered thread:** an unresolved discussion whose latest message is not the user's. Include top-level comments and review verdicts (changes requested).
- **Failing CI:** only the latest pipeline, with the failed jobs and the first real error line from each log.
- **Conflict:** the PR cannot merge cleanly with its target.

A thread the user has the last word in is not reported, even if still open.

## Report

One line per item: repo, PR, what is wrong, and the tier `pr-respond` would give it (act, draft or ask; see that skill). Quote the comment. Group by PR. Say plainly when nothing needs attention, and name any repo that could not be scanned and why.
