# Hub repo

A hub holds what spans several repos: shared context, skills, specs and decisions. Each member keeps its own code, history, remote and conventions. The hub's job is to route an agent to the right member and stop it copying a member's rules or leaking hub material into it.

## Ask

After the shared questions, in this order:

1. **Members:** name, remote, forge, one-line role, stack. Read the forge from the remote and confirm it: GitHub, GitLab, Bitbucket or other, the host when it is self-hosted, and the CLI agents should use (`gh`, `glab`). Do the same for the hub's own remote. Then, for each one, **read-write** or **read-only reference** (read to understand it, never branched or changed).
2. **Who owns the members?** Your team, or someone else (a client, another team, upstream). This decides whether the hub may write into them at all (see "Member repos" below).
3. **Layout.** Recommend member clones *inside* the hub and gitignored, so one session sees everything through short relative paths. Alternatives: sibling folders, or git submodules when a pinned commit matters (for example a shared model or template).
4. **Bootstrap:** how a fresh machine gets the members, logins, VPN and caches. Recommend one idempotent setup command that clones the missing members and skips the ones already there, plus a check command whose failures say how to fix them, when logins or network access can break.
5. **Cross-repo work:** does one task that touches several members get the same branch name in each? Where do worktrees go? Default: `.agents/worktrees/<task>/<repo>/`, gitignored.
6. **Code in the hub:** none, or its own (prototypes, cross-repo test suites, a local stack that runs several members together). Hub-only tasks skip the members.
7. **Visibility:** may member commits, PRs and branches mention the hub? If the hub is private to your team, they never do.

## Write

`AGENTS.md`, in addition to the shared sections:

- `## Bootstrap`: the confirmed setup and check commands, and "if a member is missing, run <setup>".
- `## Repos`: one entry per member: name, path, forge (for example `GitHub, gh` or `GitLab at gitlab.acme.io, glab`), role, stack, and either "read its `AGENTS.md` before changing it" or **read-only reference** with what it is read for. List the members; never copy their commands or conventions here.
- `## What goes where`: here goes what holds for more than one repo (shared standards, glossary, ADRs, skills, specs). The member gets what holds for it alone (its commands, conventions, skills).
- `## Working across repos`: how to tell which repo a task belongs to, the branch and worktree convention, hub-only tasks, the hub's own forge and CLI, and review rules per forge when they differ (for example GitHub for the hub and GitLab for the members). Write the forge down even when every repo uses the same one: an agent in a member clone should not have to guess it from the remote.

When the cross-repo workflow outgrows about 60 lines, move it into `docs/` or a skill and leave one pointer line.

Other files, listed in the plan:

- `.gitignore`: one line per nested member clone and `.agents/worktrees/`. Comment that it must stay in step with the setup command's member list.
- A setup script or recipe, only if the user wants one. Keep the member remotes in it, in one list.
- `.gitmodules` for submodule members, with the branch if one was named.

## Member repos

- **Owned, read-write:** for each member whose path exists, offer this line in its `AGENTS.md` (create the file if it is absent). Ask per repo and never commit:

  ```markdown
  Shared context, skills and decisions live in the hub repo: <path or remote>. Read its `AGENTS.md` first.
  ```

- **Not owned:** write nothing tracked into them. If hub material is ever copied into a member clone (a spec, notes), put it under a path listed in that clone's `.git/info/exclude`. The exclude file applies to that clone and its worktrees and is never pushed. Offer to have the setup command add that path to the exclude file.
- **Read-only reference:** nothing, ever.
