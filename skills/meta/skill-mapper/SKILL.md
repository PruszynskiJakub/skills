---
name: skill-mapper
description: Maps how a collection of skills fits together - what each one reads and writes, what hangs loose, which connections are missing. Use to see skills as a system or find gaps between them. Not for making or fixing one skill; use skill-shaper.
---

# Skill mapper

Asked how skills fit together, an agent groups them by topic from their descriptions, and the connections it draws are guesses. Here **artifacts are knots and skills are strings**: skills meet in what one leaves and another picks up, and every string quotes the words that prove it.

The record is `skill-map.json` in the root of the repo that holds the skills. Invoking this skill authorises writing that file and a page outside the repo. It doesn't authorise changing any skill.

## 1. See what needs reading

`node <this skill>/scripts/map.mjs check` from the repo root (`--skills <folder>` if they aren't in `skills/`; it is remembered). It lists skills that are new, changed since they were last read, or gone, and quotes that no longer hold. With no record yet, it starts one.

## 2. Read them, whole

Read every listed skill's body and its references, never just the description. For each one, fill its entry:

```json
"artifacts": { "glossary": { "name": "Glossary", "note": "The project's own words." } },
"skills": { "to-spec": {
  "ties": [ { "to": "glossary", "does": "reads", "what": "uses its words", "quote": "domain glossary vocabulary" } ],
  "calls": [ { "to": "tdd", "quote": "with `tdd`" } ] } },
"absent": { "tdd": "Named by implement-spec, which copes without it." }
```

- **An artifact outlasts the run that made it**, or could be read by another skill: a file, a ticket, a record in someone else's system. Leave out a result used up in the same run, a skill's own internal files, and code or "the repo", which tie to everything and so say nothing. The conversation counts, with `"fleeting": true`.
- **One knot per thing.** Two skills that name the same thing differently still meet. Two things with one name stay apart. A shared file such as `AGENTS.md` is one knot, except a section that another skill writes.
- **Reading is using.** "Not for X; use Y" is a pointer, so it goes under `calls`, never `ties`. A skill that reads back its own record has both ties.
- **Quote the instruction**, a few exact words that would vanish if the behaviour did. For a reference file add `"in": "references/open.md"`. If you can't find words for a tie, it isn't there.
- `absent` holds skills that are named but not in the collection. `"given": true` marks an artifact that comes from outside, so having no writer is normal.

Then `map.mjs seen <skill> …` for the ones you read, and `check` again until it is clean. Mark only what you really read: this is how the next run knows what to skip.

## 3. Look for what isn't there

The script prints what hangs loose. For each, decide which it is: a tie you missed (go back), fine as it is (a person reads the page), or a finding.

Then the missing threads, at most seven, under `missing`: `{ "from", "to", "title", "why" }`. Both ends must already exist, and you must be able to say **what gets better at the far end**. Two skills being about the same topic is not a reason. Reopen the skill before you claim it lacks something. Leave out the ones in `declined`: the user already said no, with a reason.

## 4. Draw and report

`map.mjs draw <page.html>` checks again, then draws with the `visual-language` skill and opens nothing by itself: look at the page if you can, then open it for the user. Without that skill, the `check` output is the report.

Tell the user, briefly: what changed since the last map, the loose ends worth attention, and the missing threads with the one you'd tie first. Suggest merging only for skills with the same ties on the same artifacts. Tying a thread means editing a skill, so that waits for their yes; a no goes into `declined` with their reason.
