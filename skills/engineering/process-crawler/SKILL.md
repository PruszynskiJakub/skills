---
name: process-crawler
description: Maps how an existing system really works, from its code, into an HTML inventory of behaviours, business rules and assumptions with file:line evidence. Use before a rewrite or migration, or to understand a process.
---

# Process crawler

Docs and the user's memory describe the process they think exists. Hidden decisions, bugs and manual steps outside the system are what break a rewrite. This skill finds them and leaves a validated inventory that `process-compare` can use. Format and schema: [references/format.md](references/format.md).

Invoking this skill authorises reading the repo and docs and running probes **only against a local or sandbox copy**. Anything not clearly local, and anything that could send email, take payments, or touch production data, needs a fresh yes; fake or stub it instead. Cap each probe's time and output.

## 1. Code is the truth

Say which system is the baseline or the target. **Deduce behaviour from the code only.** Docs, ADRs, manuals, tickets and interviews are leads: use them to know where to look and record what they claim in `docClaim`, but never cite them as evidence that a system does something. Where the code disagrees with a doc, that is a surprise. Multiple baseline generations (an old app, a newer web app, unwritten practice) are separate `baselineVersion`s, never blended.

## 2. Area map, confirmed

List every area of the process in business words, as a map of lines `As a <actor>, I <do or get>`. Include actors outside the system (a person doing a manual step, another system, a timer). Confirm the map with the user using the interview procedure in the reference. The user knows the process shallowly: do not ask them to validate detail, only whether the areas are the right ones and which to skip.

## 3. Axes per area

For each area name the axes it varies along (actor, record state, a lock or hold, a dependency up or down, a feature on or off) and their values. At most 5 axes; pairwise cover the cells. Each cell becomes a behaviour: covered, not applicable, or unknown. Confirm the axes with the user.

## 4. Hypothesis, then probe

Write each rule from reading the code first, with `file:line` evidence. Then run the rules that matter and are safe to run: the system itself, or a small test. Save raw output under `artifacts/` and link it from the rule. Only then may the rule be `observed`. A run that contradicts the code or docs is a **surprise**: flag it and keep the artifact. If nothing can run, say so; everything stays `read`.

Things people do outside the system (a person links accounts by hand) can't come from code. Record them as `claimed` and `outside-system`, citing the doc or interview, or leave the area `not-reached` if nobody has said. Something a doc says the code does, but you cannot find in the code, is `claimed` with `searched` saying where you looked. Never promote a claim to `read` without a code reference.

## 5. Write, check, render

Write the area's `flow.steps` in plain words, 5-10 steps. Then write `inventory.json`, run `node <this skill>/scripts/validate.mjs inventory <file>` and fix what it reports. Never "fix" a failure by labelling a rule `observed`. Then `node <this skill>/scripts/render.mjs inventory <file> -o inventory.html`; it refuses data that fails validation. Edit only the data, never the HTML.

Finish by telling the user in a few lines: areas crawled, **not reached**, unknown cells, surprises, and rules downgraded for lack of an artifact. Do not compare systems here; hand over to `process-compare`.
