---
name: process-compare
description: Compares a baseline and a target system, for example a rewrite, into one HTML report of what is mirrored, deviated, new or dropped, with risks and decisions needed. Needs a process-crawler inventory for each side.
---

# Process compare

A rewrite silently drops or changes behaviour nobody wrote down. This skill makes every difference visible, says whether anyone decided it, and ends with the decisions a human must make. Schema, scripts and interview procedure: [../process-crawler/references/format.md](../process-crawler/references/format.md); scripts are in `../process-crawler/scripts/`.

## Before anything

Ask which side is the **baseline** and which the **target**, even for two competing solutions: the verdicts need a reference. Find an `inventory.json` for each. If either is missing or fails `validate.mjs inventory`, **stop**: say which, and offer `process-crawler`. Never compare from memory or by guessing what code does.

## Build

1. **Pair by cell.** Match baseline and target behaviours by area and axis cell. Filled on both sides: **mirror** if the rules agree, **deviate** if not. Only in the target: **new**. Only in the baseline: **dropped**. Add axis values the target introduces as target-only. If the two sides' areas don't line up, show the user the pairing in plain words first.
2. **Stance** for each non-mirror rule: `worth-mirroring`, `bug` (do not carry over) or `does-not-fit` the new process, with a one-line reason.
3. **Basis**: this is the only place docs matter. Search ADRs, specs, issues and earlier sessions for a recorded decision that the difference was intended; it says why, never what the code does. If an ADR and the code disagree, say so in the item. Found: `decided`, cite it in `source`. Not found: `unexplained`. A plausible reason only from code: `inferred`, labelled as a guess, never counted as decided. Never invent intent.
4. **Impact and risk** per difference: who notices and what breaks (an end user, an operator, an integration), reversibility after go-live, level high, medium or low with the rule ids as evidence. Thin evidence: `lowConfidence: true`.
5. **Options** for every `unexplained` item: 2-3 choices (mirror it, keep the deviation, drop it) with a one-line trade-off and one recommended.
6. **Alignment**: pair each baseline flow step with the target step that answers it, in reading order, in `alignment` (see the reference). The page shows them side by side with a verdict symbol between. Steps with no counterpart get a row with `null` on that side.

Do not write the spec and do not decide for the user. Every behaviour on either side needs an item; silent skips are the failure to avoid.

Write `judgments.json`, run `scripts/validate.mjs report <file> --baseline <inv> --target <inv>`, fix errors and read the warnings, then `scripts/render.mjs report <file> --baseline <inv> --target <inv> -o report.html`. Edit only the data.

Finish with the headline: counts per verdict, share of differences unexplained, what was not covered, and the highest-risk open decision.

## Interview, on request

When the user asks to go through the decisions, walk the open items one at a time, highest risk first, using the interview procedure in the reference. After each answer write it to `decisions` (`source: "user"`) and, when all are done or paused, validate and render again.
