---
name: skill-mapper
description: Maps how a collection of skills fits together - the job each one does, what it reads and writes, what hangs loose, what is missing. Use to see skills as a system, organise them or find gaps. Not for making or fixing one skill; use skill-shaper.
---

# Skill mapper

Asked how skills fit together, an agent groups them by topic from their descriptions, and the connections it draws are guesses. Here **artifacts are knots and skills are strings**: skills meet in what one leaves and another picks up. A **job** is why a string exists: the worry it takes off the user. Every tie and job quotes the words that prove it.

The record is `skill-map.json` in the root of the repo that holds the skills. Invoking this skill authorises writing that file and a page outside the repo. It doesn't authorise changing any skill.

## 1. See what needs reading

`node <this skill>/scripts/map.mjs check` from the repo root (`--skills <folder>` if they aren't in `skills/`; it is remembered). It lists skills that are new, changed since they were last read, or gone, and quotes that no longer hold. With no record yet, it starts one.

## 2. Read them, whole

Read every listed skill's body and its references, never just the description. For each one, fill its entry:

```json
"jobs": { "agree": { "name": "Agree", "asks": "Do you get me?",
  "without": "The agent builds something well that nobody asked for.", "settled": "You would sign what is written down.",
  "not": "Understand, where the agent explains to you." } },
"artifacts": { "glossary": { "name": "Glossary", "note": "The project's own words." } },
"skills": { "to-spec": {
  "jobs": [ { "job": "agree", "about": "what to build", "quote": "synthesize what you already know" } ],
  "ties": [ { "to": "glossary", "does": "reads", "what": "uses its words", "quote": "domain glossary vocabulary" } ],
  "calls": [ { "to": "tdd", "quote": "with `tdd`" } ] } },
"absent": { "tdd": "Named by implement-spec, which copes without it." }
```

- **An artifact outlasts the run that made it**, or could be read by another skill: a file, a ticket, a record in someone else's system. Leave out a result used up in the same run, a skill's own internal files, and code or "the repo", which tie to everything and so say nothing. The conversation counts, with `"fleeting": true`.
- **One knot per thing.** Two skills that name the same thing differently still meet. Two things with one name stay apart. A shared file such as `AGENTS.md` is one knot, except a section that another skill writes.
- **Reading is using.** "Not for X; use Y" is a pointer, so it goes under `calls`, never `ties`. A skill that reads back its own record has both ties.
- **A skill inside another skill** has its own entry. The outer one gets only the ties its own text makes, not its children's.
- **Quote the instruction**, a few exact words that would vanish if the behaviour did. For a reference file add `"in": "references/open.md"`. If you can't find words for a tie, it isn't there.
- **The job is the worry, not the activity or the topic.** "Opens PRs" is an activity, "engineering" a topic; "can I believe this change?" is a job. Skills often name the failure they prevent in their first lines: that is the place to quote. List every job the skill has real steps for; most have one. `about` says what the question is asked of.
- **Jobs belong to this project.** With none in the record, find them from below: write each skill's worry as a question in the user's voice, then group the questions that are really the same one, and name the group. Expect a handful. Describe each so a newcomer could place a new skill: what goes wrong `without` it, when it is `settled`, and, where two are easy to mix up, which one it is `not`. Never bring in a list from another project. A skill that simply does the work may say so.
- **They are open to change.** Use the jobs already in the record when they fit. When one doesn't, or two have become one, propose the change to the user, with the skills that show it, instead of bending a skill to the closest. The user's own names win.
- `absent` holds skills that are named but not in the collection. `"given": true` marks an artifact that comes from outside, so having no writer is normal.

Then `map.mjs seen <skill> …` for the ones you read, and `check` again until it is clean. Mark only what you really read: this is how the next run knows what to skip.

## 3. Look for what isn't there

The script prints what hangs loose. For each, decide which it is: a tie you missed (go back), fine as it is (a person reads the page), or a finding.

Then read the jobs across. A job nobody does, or one held by a single skill, may be a gap. Skills that share a job are one idea applied to different things: say when they use different words for it, and when two ask the same question about the same thing, which makes them merge candidates.

Then the missing threads, at most seven, under `missing`: `{ "from", "to", "title", "why" }`. Both ends must already exist, and you must be able to say **what gets better at the far end**. Two skills being about the same topic is not a reason. Reopen the skill before you claim it lacks something. A rule written out separately in several skills is a finding too: name the skills and the one place it could live. Leave out the ones in `declined`: the user already said no, with a reason.

## 4. Draw and report

`map.mjs draw <page.html>` checks again, then draws with the `visual-language` skill and opens nothing by itself: look at the page if you can, then open it for the user. Without that skill, the `check` output is the report.

Tell the user, briefly: what changed since the last map, the loose ends worth attention, and the missing threads with the one you'd tie first. Organising by job is a way to see; moving folders is a separate change that needs its own yes. Tying a thread means editing a skill, so that waits for their yes; a no goes into `declined` with their reason.
