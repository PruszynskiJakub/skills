---
name: code-review
description: "Load this BEFORE judging a change (a branch, PR or work in progress), also when reviewing is your whole task or the diff is small enough to just read. Reviews it since a fixed point on two separate axes, Standards and Spec; in a hub, each changed member repo by its own rules."
metadata:
  credits:
    skill: code-review
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills/blob/main/skills/engineering/code-review/SKILL.md"
---

Two-axis review of the changes since a fixed point the user supplies:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating issue / spec?

Both axes run as **parallel sub-agents** so they don't pollute each other's context, then this skill aggregates their findings. Start every sub-agent with a fresh context window.

The issue tracker is described in `AGENTS.md` (`## Issue tracker`). If absent, specs and tickets are local files under `.scratch/`.

## Solo or hub

Read `AGENTS.md`. If it has a `## Repos` table, this is a **hub**: the code lives in member repos, so follow [Hub mode](#hub-mode) after step 1. Otherwise run steps 1-5 on this repo.

## Process

### 1. Pin the fixed point

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `main`, `HEAD~5`, etc.). If they didn't specify one, ask for it.

The diff is `git diff --merge-base <fixed-point>` plus the untracked files (`git ls-files --others --exclude-standard`). List the commits with `git log <fixed-point>..HEAD --oneline`.

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty. A bad ref or empty diff should fail here, not inside two parallel sub-agents.

### 2. Identify the spec source

Look for the originating spec, in this order:

1. Issue references in the commit messages (`#123`, `Closes #45`, GitLab `!67`, etc.), fetched via the tracker described in `AGENTS.md`.
2. A path the user passed as an argument.
3. A spec file under `docs/`, `specs/`, or `.scratch/` matching the branch name or feature.
4. If nothing is found, ask the user where the spec is. If they say there isn't one, the **Spec** sub-agent will skip and report "no spec available".

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

Beyond what the repo documents, the Standards axis may name code smells. A smell is a judgement call, never a violation, and a documented standard overrides it. Skip anything tooling already enforces.

### 4. Spawn both sub-agents in parallel

Issue both sub-agent calls together, in the foreground, and aggregate the reports they return.

**Standards sub-agent prompt** should include:

- Both diff commands and the commit list.
- The list of standards-source files you found in step 3.
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any code smell you spot: name it, quote the hunk and mark it as a judgement call; a documented standard overrides it. Skip anything tooling enforces. Under 400 words."

**Spec sub-agent prompt** should include:

- Both diff commands and the commit list.
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Under 400 words."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

### 5. Aggregate

Present the two reports under `## Standards` and `## Spec` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, so that a change that follows every standard can't hide that it builds the wrong thing, or the reverse.

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes.

## Hub mode

A hub holds shared context and specs; the code and its standards live in the member repos. Review each changed member as a **nested** review, so each repo is judged by its own standards.

1. **Pin a fixed point per member.** Take the user's fixed point as the default and ask only where a member needs another one (a different default branch, say). Resolve each member's path from `## Repos`; skip members whose path doesn't exist locally and say so.
2. **Drop unchanged members.** Run step 1's check inside each member. A member with an empty diff is skipped, not reviewed.
3. **Find the spec once, in the hub.** Look under the hub's `docs/`, `specs/` or `.scratch/` and in its tracker. Pass each nested review the whole spec plus the tickets whose `Repo:` is that member, so the Spec axis checks only that repo's share.
4. **Spawn one nested review per changed member, in parallel, each with a fresh context.** Each runs this skill's steps 1-5 inside its own repo: it reads that repo's own `AGENTS.md` and standards files, and spawns its own Standards and Spec sub-agents. If a nested agent can't spawn sub-agents, it runs the two axes itself, one after the other, with the same briefs.
5. **Add one cross-repo check** if the spec describes a contract between members (an API shape, an event, a schema): a single sub-agent reads the contract in the spec and both sides' diffs, and reports mismatches. Skip it when no contract is described.
6. **Aggregate per repo.** One `## <repo>` section each, with its `### Standards` and `### Spec` inside, then `## Cross-repo` if step 5 ran. Never merge findings across repos or axes. End with one summary line per repo.
