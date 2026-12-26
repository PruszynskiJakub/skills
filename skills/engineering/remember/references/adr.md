# Decision records

An ADR is the sign on a **Chesterton's fence**: it tells whoever comes later why something is absent, or done the odd way, so they don't tear the fence down or build what was already rejected.

- **Is it a fence?** Would an agent reading this repo in six months re-propose it, because nothing in the code shows why it isn't there? That someone *could* undo it doesn't make it a fence; undoing it must repeat a mistake already paid for. A taste call, a tidy-up, or a choice the code already makes plain isn't a fence. Say so in one sentence and stop. If the user insists, write it.
- **Is it decided?** Minutes record outcomes, not the argument still going on.
- **Did the user say why, and what would reopen it?** If either is missing, write `?` in its place in the draft and ask. Your own suggestion goes in the question, never in the record.
- **Does it touch an earlier record?** Never rewrite one, not even to enrich it: a change is a new record, and the old one's Status becomes `superseded by NNNN` with the rest left alone. The history is the point.

## Where it goes

List the repo's decisions folder and read its template and index before you draft, then use them as they are; a new record includes its index line. With no template but earlier records, follow their form. With neither, use [../assets/adr-template.md](../assets/adr-template.md) and offer to add it as `0000-template.md`. With no folder yet, propose `docs/adr/` with that template and an index, and wait for a yes.

Take the number after the highest one on the main branch, on this branch and on any other branch you can see. Two branches can still pick the same one, so say which number you took.
