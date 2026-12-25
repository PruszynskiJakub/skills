# Respond: settle the doubts, refresh the proof

A doubt is settled when the person who raised it would believe the claim, not when their line has changed.

Use a check from this conversation if nothing has moved since; otherwise check first. With several PRs, use one subagent per PR, all started in one message, because each has its own branch. A subagent can't ask the user: it does the **act** work and hands back drafts and questions, which you put to the user in one go.

## Act, draft or ask

Principle 2, applied. When something fits two rows, take the lower one.

| | |
|---|---|
| **Act, then tell** | lint, formatting, typos, a rename the reviewer asked for, re-running a flaky job, a normal push to the user's own PR branch, fresh output in the body's Evidence, a reply saying what a pushed fix did |
| **Draft, show, wait** | a reply that argues or declines, a changed claim, resolving a thread, a nudge to a reviewer |
| **Stop and ask** | a change of behaviour, an API, a schema or migration, code outside the PR's diff, a retarget, rebase or force-push, reviewers who contradict each other, a red pipeline this PR did not clearly cause, a repo the user does not own |

## For each PR

1. **Read every doubt before fixing any.** The second comment often changes the right answer to the first.
2. **Weigh each one** against the code and the spec. A reviewer can be right, mistaken, or asking for a decision that isn't theirs or yours. Right, and behaviour stays as it is: fix it. Right, but the fix changes what the code does: ask, with the change you recommend, and commit nothing for it yet. Mistaken: draft a reply that shows why, with the line or output. A decision: ask the user.
3. **Fix the cause.** When the same mistake sits elsewhere in this PR's diff, fix it there too and say so. Beyond the diff, ask.
   Work only in the worktree of the PR's branch; if there is none, create one where `AGENTS.md` says worktrees live. Never use the current checkout. Uncommitted changes there: ask. Name the doubt in the commit message and push normally.
4. **Refresh the proof.** Your commit may have made it stale. Re-run what the body's Evidence shows and replace the output, or mark it as not re-run. If the fix changed what the PR does, the claim is wrong now: draft the new one.
5. **Look at the new pipeline once** and report it. Don't loop until green.
6. **Reply where it helps.** In the comment's language, short: what changed and in which commit. No thanks, no restating, no sign that an agent wrote it. Skip it when it would only repeat the commit.
   Post every reply with `python3 <this skill>/scripts/reply.py {glab|gh} <number> --to <thread or comment id> -m "<text>"`, run inside the repo, and never with the CLI directly. It reads the thread again and refuses when the user has answered in the meantime. A refusal means the user has spoken: post nothing there, and tell them. For a top-level comment it shows what they wrote, so you can judge whether it covers the point. Give a subagent that posts this command with the full path.

## End

Every time, also after a one-line fix or a second round: each PR's state in the form from `SKILL.md`, as it is now. Then what you did, the drafts waiting for a yes, and the questions, each with the answer you recommend.
