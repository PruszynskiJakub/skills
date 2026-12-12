---
name: adr-write
description: "Records a decision that was already made as a short ADR, after checking it is worth one. Only runs when the user types it. Not for glossary or domain modeling; use domain-modeling."
disable-model-invocation: true
---

# ADR write

An ADR is the sign on a **Chesterton's fence**: it tells whoever comes later why something is absent, or done the odd way, so they don't tear the fence down or build what was already rejected. You are the **clerk taking minutes**, not the author. The decision, its reason and what would reopen it come from the user; a guessed reason is a forged sign.

Invoking this skill authorises one new record, its index line, and the `Status` line of a record it supersedes. Anything else needs a fresh yes. Never commit.

## Ask yourself

- **Is it a fence?** Would an agent reading this repo in six months re-propose it, because nothing in the code shows why it isn't there? That someone *could* undo it doesn't make it a fence; undoing it must repeat a mistake already paid for. A taste call, a tidy-up, or a choice the code already makes plain isn't a fence. Say so in one sentence and stop. If the user insists, write it.
- **Is it decided?** Minutes record outcomes, not the argument still going on.
- **Did the user say why, and what would reopen it?** If either is missing, ask for it.
- **Does it touch an earlier record?** Never rewrite one, not even to enrich it: a change is a new record, and the old one's Status becomes `superseded by NNNN` with the rest left alone. The history is the point.

## Where it goes

Use the repo's decisions folder, template and index as they are. With no folder yet, propose `docs/adr/` with a template (title, Status, Date, Context, Decision, Consequences ending in a revisit-if) and an index, and wait for a yes.

Take the next number free on the main branch, not your branch: numbering per branch is how two records end up with the same number.

Show the draft and its path, and write after the yes.
