---
name: pr-respond
description: Fixes and answers review comments and failing CI on the user's open PRs/MRs, and asks before anything with wider impact. Use for "respond to my PR comments", "fix my failing pipelines", "handle !1234". Scanning only: use pr-watch.
---

Work from a `pr-watch` report already in the conversation. If there is none, run the `pr-watch` scan first. An argument naming one PR skips the full scan. Work in parallel across PRs, one subagent per PR, all started in one message. A PR is the unit because each has its own branch and worktree, so subagents never touch the same files; items within one PR stay sequential in its subagent. A subagent cannot ask the user, so it does the tier 1 work and returns tier 2 drafts and tier 3 questions to you untouched. You put those to the user, then act on the answers (a subagent again, or yourself for one item). With a single PR, skip the subagents. End with one summary: what was fixed, what was posted, what is drafted for approval, what you are asking.

## Tiers

1. **Act, then tell:** mechanical fixes (lint, formatting, typos, a rename the reviewer asked for, a stub or version bump), re-running a flaky job, pushing to the user's own PR branch, replying to a comment the fix answers.
2. **Draft and show before posting:** any reply that argues, disagrees or declines; resolving a thread.
3. **Stop and ask:** a change of behavior, API, schema or migration; a fix reaching beyond the lines the comment points at; a retarget, rebase or force-push; comments that conflict; a failing pipeline this PR did not clearly cause; any repo the user does not own.

Never merge or approve.

## Fixing

Edit only in the worktree of the PR's source branch. If none exists, create one where `AGENTS.md` says worktrees live. Never touch the current checkout; if the worktree has uncommitted changes, the fix becomes tier 3. Commit with a message that refers to the comment, push normally (never force), check the new pipeline once and report its result. Do not loop until green.

## Replying

Match the language of the comment. Keep it short and factual: what changed with the commit, or why not. No thanks, no restating, no marker that an agent wrote it.

Do not post twice for the same issue. The subagent that posts does this check, not you beforehand. Immediately before posting, re-fetch the thread: if its last message is the user's, post nothing; only a newer message from someone else reopens it. For a top-level comment, skip if the user's latest comment already covers the point, and show it to the user when unsure. Pushing a fix needs no reply when the reply would only repeat the commit.
