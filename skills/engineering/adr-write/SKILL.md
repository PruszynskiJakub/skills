---
name: adr-write
description: "Records a decision that was already made as a short ADR, after checking it is worth one. Only runs when the user types it. Not for glossary or domain modeling; use domain-modeling."
disable-model-invocation: true
---

Asked to "write an ADR", an agent records anything, including a button colour, and invents the reason and the revisit-if. This skill records only decisions that earn it, and only what the user actually said.

Invoking it authorises one new record, its index line, and the `Status` line of a record it supersedes. Anything else needs a fresh yes. Never commit.

## Is it worth a record?

Write one only if the decision is **already made** and a later agent would otherwise re-propose the thing: usually a **no**, plus what already covers the need. Decline, in one sentence naming the reason, when it is still open, a layout or UI tweak, a library pick the code already shows, or "a PR shipped". Decline once; if the user insists, write it.

## Draft, then write

- **Folder:** use the repo's decisions folder and template as they are. If there is none, ask before creating `docs/adr/` with a template (title, `Status`, `Date`, Context, Decision, Consequences with a **revisit-if**) and an index.
- **Number:** the next unused one on the main branch, not your branch. Duplicate numbers are what per-PR ADRs cause.
- **Content:** only what the user said. If the reason or the **revisit-if** is missing, ask; never fill it with a plausible guess.
- Show the draft and the target path, and write only after a yes.
- A record that changes an earlier one: mark the old one `superseded by NNNN`, nothing else in it.
