---
name: implement-spec
description: "Load this BEFORE building a spec that has slices or several parts that can be built and checked on their own, even when you could build it all yourself in one go. Works the slices as a task graph with fresh subagents and verifies every criterion. No slices yet: to-slices first. Not for a small change."
metadata:
  credits:
    skill: implement-spec
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills/blob/main/skills/engineering/implement-spec/SKILL.md"
---

You have been provided a spec. This spec should have slices associated with it, describing how to implement the spec.

The issue tracker is described in `AGENTS.md` (`## Issue tracker`). If absent, the slices are local files under `.scratch/`.

The goal is the entire spec implemented on a single **integration branch**, with every slice resolved the way the issue tracker closes work. **Hub:** one integration branch per member repo the slices touch (see [Hub mode](#hub-mode)).

The slices are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of slices which are ready to be grabbed.

Delegate all hands-on work, including debugging, to subagents, each started with a fresh context window. The one exception is running the project's checks: do that yourself.

A subagent's "done" is a claim. Accept it only with a **receipt**: the commit, the exact commands run, and their real output (for a long run, the summary lines and exit code). Something that could not be run is reported as **not verified**, with the reason, never as done.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, slices, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency.

## Solo or hub

Read `AGENTS.md`. If it has a `## Repos` table, this is a **hub**: the spec and slices live in the hub, the code in the member repos. Otherwise run the steps below as written.

## Steps

1. Read the spec and slices to understand the task graph.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the slices - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and slices.

4. Use a fresh **implementer subagent** for each slice, each in its own worktree on its own branch. Each implementer subagent:
   - confirms its worktree is based on the integration branch before starting, and resets onto it if not;
   - calls the Skill tool with `tdd` to build the slice, if that skill is installed, otherwise writes the test first itself;
   - merges the integration branch tip into its own branch before reporting done
   - reports with a receipt taken after that merge, covering each of the slice's acceptance criteria

5. Once an **implementer subagent** completes, merge its work to the integration branch with a **merger subagent**. Then run the project's tests on the integration branch yourself. If they fail, fix that with a fresh **implementer subagent** before starting slices that build on it.

6. If this changes the **frontier** of available slices, kick off more **implementer subagents** to work on the new slices. This allows for maximum concurrency.

7. Once all slices are complete, call the Skill tool with `code-review` on the integration branch. Fix all issues raised by the code review in a single fresh **implementer subagent**.

8. Verify the final commit, after the review fixes:
   - run the project's full checks yourself (tests, typecheck, lint, build: whatever `AGENTS.md` or CI names);
   - have a fresh **verifier subagent**, which wrote none of the code, exercise every acceptance criterion and return pass, fail or not verified for each, with a receipt.

   A failure goes to a fresh **implementer subagent**, then this step runs again on the new commit. If the same failure survives two fixes, stop and show the user.

9. Do not go on while anything fails. If a criterion is **not verified**, show it to the user, leave its slice open and keep the PR a draft unless they accept it. If a draft PR exists, rewrite its body with `pr-keeper` (keeping the closing references), comment the code review's reports and the step 8 results, with the commit they were run on, and mark it ready for review. Otherwise, resolve each slice the way the issue tracker closes work, and report the integration branch with the step 8 results.

10. Clean up all **implementer subagent** worktrees. First stop what still runs from them, with `background-jobs` if it is installed: deleting a worktree doesn't stop its servers. This run made those worktrees, so whatever runs from them is its own, listed or not: `add` it and stop it without asking. That covers nothing outside them.

## Hub mode

Differences from the steps above; everything else stands.

- **Step 1.** Each slice has a `Repo:` line. If one is missing, ask which repo it belongs to before starting; don't guess. Edges can cross repos, so the frontier is computed over the whole graph.
- **Step 3.** Create one integration branch **per member repo that has slices**, in that repo's own checkout, named after the spec. Skip members with a missing local path and say so. Editing a member repo is covered by the user running this skill on the hub; never commit to the hub itself unless a slice's repo is the hub.
- **Step 4.** An implementer's worktree is created from its slice's member repo and based on that repo's integration branch. Point it at the spec and slice in the hub by path, and at the member's own `AGENTS.md` for commands and standards.
- **Step 5.** A merger merges only into its slice's repo. A slice in repo B blocked by a slice in repo A starts once A's work is **merged to A's integration branch**, and its implementer is told the contract from A's acceptance criteria.
- **Step 7.** Call `code-review` from the hub, so it runs its nested per-repo review over each integration branch with the hub spec. Fix the findings with one fresh implementer **per repo**, each in its own repo only.
- **Step 8.** Verify each member repo on its own integration branch, with that repo's own checks. A criterion that spans repos is verified with those branches running together, or reported as not verified.
- **Step 9.** One draft PR per member repo, from its integration branch, each body written with `pr-keeper` and listing sibling PRs under `Related:`, with the safe merge order taken from the blocking edges. Post the code review's report and step 8 results for that repo on its PR. Resolve slices in the hub's tracker once their repo's PR is merged, not before.
- **Step 10.** Clean up in every member repo; each keeps its own list of jobs.
