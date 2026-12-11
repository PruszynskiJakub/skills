---
name: implement-spec
description: "Implement the result of /to-spec and /to-slices in code. In a hub repo, works the slices across the member repos, one integration branch and one PR per repo."
disable-model-invocation: true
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

Delegate all hands-on work, including debugging, to subagents, each started with a fresh context window.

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

5. Once an **implementer subagent** completes, merge its work to the integration branch with a **merger subagent**.

6. If this changes the **frontier** of available slices, kick off more **implementer subagents** to work on the new slices. This allows for maximum concurrency.

7. Once all slices are complete, call the Skill tool with `code-review` on the integration branch. Fix all issues raised by the code review in a single fresh **implementer subagent**.

8. If a draft PR exists, rewrite its body with `open-pr` (keeping the closing references), comment the code review's reports on it and mark it ready for review. Otherwise, resolve each slice the way the issue tracker closes work, and report the integration branch.

9. Clean up all **implementer subagent** worktrees.

## Hub mode

Differences from the steps above; everything else stands.

- **Step 1.** Each slice has a `Repo:` line. If one is missing, ask which repo it belongs to before starting; don't guess. Edges can cross repos, so the frontier is computed over the whole graph.
- **Step 3.** Create one integration branch **per member repo that has slices**, in that repo's own checkout, named after the spec. Skip members with a missing local path and say so. Editing a member repo is covered by the user running this skill on the hub; never commit to the hub itself unless a slice's repo is the hub.
- **Step 4.** An implementer's worktree is created from its slice's member repo and based on that repo's integration branch. Point it at the spec and slice in the hub by path, and at the member's own `AGENTS.md` for commands and standards.
- **Step 5.** A merger merges only into its slice's repo. A slice in repo B blocked by a slice in repo A starts once A's work is **merged to A's integration branch**, and its implementer is told the contract from A's acceptance criteria.
- **Step 7.** Call `code-review` from the hub, so it runs its nested per-repo review over each integration branch with the hub spec. Fix the findings with one fresh implementer **per repo**, each in its own repo only.
- **Step 8.** One draft PR per member repo, from its integration branch, each body written with `open-pr` and listing sibling PRs under `Related:`, with the safe merge order taken from the blocking edges. Post the code review's report for that repo on its PR. Resolve slices in the hub's tracker once their repo's PR is merged, not before.
- **Step 9.** Clean up the worktrees in every member repo.
