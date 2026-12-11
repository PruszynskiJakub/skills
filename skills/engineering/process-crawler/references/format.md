# Shared format and interview procedure

Used by `process-crawler` and `process-compare`. Scripts live in `process-crawler/scripts/`: `validate.mjs`, `render.mjs`.

## Files

Default folder `docs/process/<system>/` (ask if the repo has a better home):

- `inventory.json`: the data you edit. `inventory.html`: rendered from it, never edited by hand. The page embeds the same data in `<script id="process-data">`, so either file can be passed to the scripts.
- `artifacts/`: raw output of every probe (command log, test output, DB before/after dump). Probe scripts go in `probes/`.
- Comparison: `docs/process/<baseline>-to-<target>/judgments.json` and `report.html`.

## Inventory data

```json
{ "kind": "inventory", "role": "baseline|target", "system": "<system name>", "version": "<release, or unversioned @<short commit>>", "commit": "<full commit>", "crawledAt": "2026-12-11",
  "areas": [{
    "id": "approval", "name": "Order approval (submitted -> approved)",
    "state": "crawled|skipped|not-reached", "reason": "required unless crawled",
    "framing": "Why the area exists and who touches it, plain words.",
    "flow": { "steps": [
      { "id": "s1", "label": "Clerk submits an order", "kind": "step", "note": "One line of detail." },
      { "id": "s2", "label": "Is the order on hold?", "kind": "decision", "note": "Approve never asks." },
      { "id": "s3", "label": "Accountant re-enters the order in the ledger by hand", "kind": "outside" }] },
    "axes": [{ "name": "hold", "values": ["none", "on hold"] }],
    "behaviours": [{ "id": "B3", "story": "As a manager, I approve an order that is on hold",
      "cell": { "hold": "on hold" }, "status": "covered|not-applicable|unknown", "ruleIds": ["R7"] }],
    "keepInMind": "Cross-area dependencies and gotchas." }],
  "rules": [{ "id": "R7", "areaId": "approval", "text": "Approve does not check the hold flag.",
    "assumption": "Optional: what the rule takes for granted.",
    "livesIn": "in-system|outside-system|implicit",
    "baselineVersion": "<one generation: e.g. current web app | old desktop app | practice>",
    "confidence": "read|observed|claimed",
    "evidence": ["src/orders/ApproveOrder.java:40"],
    "docClaim": "What a doc, ADR or ticket says about this, if anything.",
    "searched": "Only for claimed in-system rules: where in the code you looked and found nothing.",
    "artifact": "artifacts/R7-approve-on-hold.log", "surprise": true, "knownBug": false }] }
```

- **Stories** are `As a <actor>, I <do or get>`. Actors may be a human outside the system or the system itself ("As the nightly job, I cancel ..."). Never write a "so that": intent is a `basis` question for the comparison.
- **Axes**: at most 5 per area, values in business words. Cover every pair of values at least once, not every full combination. A cell nobody can explain is `unknown`: keep it, it is a hidden decision.
- **Code is the only source of truth for what a system does.** Confidence: `read` = you read the code and cite `path/file.ext:line` in `evidence`; `observed` = you ran it and saw it, with a non-empty `artifact` file (the validator rejects it otherwise; `--fix` downgrades to `read`, flagged "claimed observed, not backed"); `claimed` = only a doc, ADR, ticket or interview says so. The validator requires a code reference for `read` and `observed`.
- **Docs are leads, not evidence.** Use them to know where to look. Put what they say in `docClaim`, and when the code disagrees set `surprise`. A `claimed` rule must be `outside-system` (a person or another system, which code cannot show) or carry `searched` (where you looked in the code and found nothing). Claimed rules are listed apart as unverified and can never support a mirror or deviate verdict.
- **Surprise**: a run contradicted the code or the docs. Always set it, always keep the artifact.
- **`version`**: the release or package version; with none, use the short commit (`unversioned @<short commit>`).
- **`livesIn: implicit`**: a side effect nobody calls on purpose (a trigger, a cascade, a default). **`knownBug`**: a ticket or the user already calls it a bug; cite it in `docClaim`.
- Rules shared by several behaviours are written once; list the id in each behaviour's `ruleIds`.
- **Flow**: 5-10 steps in the order they happen, in business words. `kind` is `step`, `decision` (a question the process asks) or `outside` (a person or another system). The page draws them as a plain rail, so write what happens, not graph syntax. Split the area past about 10 steps.

## Comparison data (`judgments.json`)

```json
{ "kind": "report", "generatedAt": "2026-12-11",
  "alignment": [
    { "areaId": "approval", "baseline": "s1", "target": "t1", "itemId": "I1" },
    { "areaId": "approval", "baseline": null, "target": "t2", "itemId": "I10" },
    { "areaId": "approval", "baseline": "s3", "target": null, "itemId": "I8" }],
  "items": [{ "id": "I12", "areaId": "approval", "title": "Approve an order on hold",
    "verdict": "mirror|deviate|new|dropped",
    "baselineBehaviour": "approval::B3", "targetBehaviour": "approval::B3",
    "baselineRuleIds": ["R7"], "targetRuleIds": ["R4"],
    "stance": "worth-mirroring|bug|does-not-fit",
    "basis": "decided|unexplained|inferred", "source": "<ADR, spec or ticket id> (required when decided: says the difference was intended, not what the code does)",
    "impact": "Who notices and what breaks.",
    "risk": { "level": "high|medium|low", "evidence": "R7, R4", "lowConfidence": false },
    "options": [{ "label": "Check the hold", "tradeoff": "One line.", "recommended": true }] }],
  "decisions": [{ "itemId": "I12", "status": "decided|ask-po", "chosen": "Check the hold", "source": "user", "date": "2026-12-11", "note": "" }] }
```

`alignment` pairs each baseline flow step with the target step that answers it, one row per line of the side-by-side flow, in reading order. `null` on one side means the step has no counterpart. `itemId` links the row to its verdict; the symbol between the columns comes from it. Every non-mirror item should appear in a row.

Mirror items need only ids, behaviours and rule ids on both sides. Every other verdict needs stance, basis, impact and risk. `unexplained` needs 2-3 options with exactly one recommended. Behaviour keys are `<areaId>::<behaviourId>`. A behaviour on either side with no item is a silent skip: the validator warns.

## Interview procedure

For confirming the area map and axes, and for the closing decisions phase of `process-compare`:

1. One question at a time. Never batch.
2. Each question says what the thing is, why it matters to the user in business words, the options, and your recommended answer first.
3. The user may not know the process: "ask the PO" is a valid answer. Record it as `ask-po` with the question worded so it can be forwarded.
4. In `process-compare`, write each answer to `decisions` (`source: "user"`, date), not just to chat. In the crawler, the confirmed map and axes are the record.
5. Order decisions by risk, high first.
