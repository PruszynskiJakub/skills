---
name: ui-lab
description: Writes a story's lab expectations before the build, runs the project's black-box UI lab and fixes the code until the judge's report passes. Use to write lab expectations, run the lab on a story or act on a lab report. Not for building the lab; use ui-lab-setup.
---

# UI lab

The lab's worth is that the bar was set before the build and never moves. The project's `lab/README.md` has its commands; this skill is how to write expectations a blind judge can hold, and how to act on what it reports.

Invoking this skill authorises writing expectations, starting and stopping the lab, spending the judge's model tokens, and editing the story's code to fix failures. Changing an approved expectations file, committing or pushing needs a fresh yes.

## Write expectations (before the build)

Put the file where `lab/README.md` says: beside the story's spec (`.agents/specs/<N>-<slug>/lab/expectations.md`) when the project keeps specs in folders, else `lab/expectations/<story>.md`. Write it from the spec's or issue's acceptance criteria, in the UI's own words (the project glossary). The judge sees only this file and the screen. Take wording from the spec, the glossary and screens that already shipped, never from the story's implementation, even when it already exists: the bar must not bend to what was built.

```
# <story>: lab expectations

What the lab cannot test here, and why (another user, a fault, a second system).

## Before
Do: log in as demo with password demo

## <one behaviour, named as a person would>
Do: a step in plain words
Expect: a behaviour judged from the screen
Never: something that fails the run if it shows
See: "exact text the spec spells out"
Absent: "exact text that must not show"
```

- **Lines are plain, never bullets, and no check under `## Before`**: a check there is never judged, and the verifier fails the run for it.
- **`See` only for text the spec spells out word for word.** For wording the spec leaves open, use `Expect`.
- **A `Never` about specific text is an `Absent`.** A quote cannot prove something is missing, and a judge will "prove" it by quoting a different row; the lab checks `Absent` itself.
- **Name what the seed holds**: rows, codes and labels from the lab's seed data, so the judge can tell right from wrong.
- **The judge plays one person in one browser.** A step only another actor can take (a mobile user raising an incident, a second user) needs seeded data or the lab's scripted actor; if the lab has neither, list the expectation under what the lab cannot test.
- **State, don't script.** Say what to reach and what must show, not which button the code uses; if a person could not find the way, the judge getting lost is a finding.
- **Order matters.** Expectations run in order from the state the last one left. Put the ones that change data last, and note at the top that a second run needs a fresh `up`.

Have the team approve the file with the spec, before implementation.

## Run and fix

1. `just lab up <N>`, then `just lab test <N>` (see `lab/README.md`).
2. On a failure, read the check, its quote and its screen (`.txt` and `.png`) in the report folder. Decide whether the code is wrong or the judge misread. For a misread (it judged the wrong element, or quoted weak evidence), propose to the user a sharper line with the same meaning; the file changes only on their yes.
3. **Change the code, never loosen an expectation.** A new expectation is added only for new behaviour the story now wants.
4. After a fix: `just lab stop`, `just lab up <N>` (the copy is taken at `up`), test again.
5. Done when every check passes on **two runs in a row**, each from a fresh `up` if the expectations change data, and `just lab stop` reports "leftovers: none".

## Read the report

- **PASS still gets a skim.** Open the screens behind each `Expect` and `Never`: a pass resting on an unrelated quote is a weak expectation to sharpen next time.
- **"Where the judge got lost"** is user research, not noise: unlabelled controls, two inputs with one name, steps nobody could find. Bring them to the user as UX findings, separately from pass or fail.
- **Text the screenshot does not show** (screen-reader-only words in the `.txt`) is not a defect by itself; check the `.png` before reporting it.

Report back with: pass or fail and the count, the report path, each failure with its quote, what you changed, and the lost findings.
