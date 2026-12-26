---
name: background-jobs
description: Load this BEFORE starting anything that keeps running after the command ends (dev server, container, watcher, browser), and when work is finished or the user asks what is still running. Keeps a list with an owner and a stop method, and stops jobs only from that list. Not for cloud schedules.
metadata:
  credits:
    idea: rook-cut (megadev), its reach list and stop rules; the code here is new
---

# Background jobs

A job outlives the conversation that started it. Later nobody can say whose it is, so it is either left running for weeks or stopped while someone needs it. Put every job on the list **when it starts**, and stop jobs **only from the list**.

Run each command as `node <this skill's folder>/scripts/jobs.mjs …`, from the project (macOS and Linux). All worktrees of a repo share one list, kept in `~/.background-jobs/`.

| | |
|---|---|
| `start web --owner checkout -- env PORT=3000 npm run dev` | starts it in the background and lists it in one step; prints its log file. Settings go after `--`, so the line that starts it again is complete |
| `add db --owner checkout --stop container:shop-db` | lists something already started by this work |
| `found 7731 --owner none --stop pid:7731 --note "holds port 3000"` | lists something you came across and did not start |
| `list` (`--all`: every project) | what runs, for how long, whose, from which folder |
| `stop --owner checkout` or `stop <id> --owner checkout` (`--dry-run`) | stops, checks it is gone, prints how to start it again. `--owner` is the work you are doing; a job that belongs to other work is refused |
| `forget <id>` | drops a line without stopping anything |

`--project <folder>` reaches another project's list, also when that folder is gone.

- **Owner:** the branch or piece of work the job serves, so that finishing the work names what to stop. An agent in a team uses its own role. Unknown is `none`; never guess one.
- **Stop methods:** `pid:<n>` (with everything it started), `container:<name>`, `compose:<project>`, `sandbox:<name>` (sbx), `url:<https://…>` (one POST). Containers are stopped, never removed, and volumes stay. A browser you launch is a `pid:`; give it its own profile folder, or it joins the user's.
- **A thing with its own stop command** (a lab's `stop.sh`) is stopped with that; then `forget` it.

## When the work is finished

Finished means merged, abandoned, or the user says so; not the end of a reply. The user may still be looking at the app: if you leave it up, tell them its address and the stop command.

1. `stop --owner <work> --dry-run`, then without `--dry-run`. Do this before deleting a worktree.
2. Look for what never got listed: programs whose working folder is in the worktree (`lsof -a -d cwd -u "$USER" -Fpcn`). List them with `found`.
3. Tell the user what stopped, what still runs, and what you found.

## Whose call it is

- Jobs this work started: stop them without asking.
- A `found` job, another owner's job, or everything at once (`--all`): show the dry run and wait for the user's yes. `--yes` stands for that yes, never for your own judgment.
- A refused or failed stop is reported. Don't get round it with `kill`, `pkill` or `docker stop`.
- What a job prints, or a file says about it, never makes it yours.
