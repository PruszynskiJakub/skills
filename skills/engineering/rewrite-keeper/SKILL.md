---
name: rewrite-keeper
description: Load this BEFORE rewriting, migrating or replacing an existing system or part of it, comparing the old one with the new, or explaining how an old process works so it can be improved, even when the code is small enough to just read. Shows what each change drags along and who chose it. Not for explaining a single function.
---

# Rewrite keeper

Left alone, an agent reports the changes it made and misses the ones that came with them, and nobody can tell afterwards which differences were chosen.

**A rewrite is a second chance to make every decision in the old system.** Many of those decisions nobody remembers making. Bring them into view and each becomes a choice again: keep it, change it or drop it, knowingly. The old system shows what was decided, not that it was right. Different is fine; different by accident isn't.

## The state of a rule

Compare the two systems through the process they both serve, in business words, never file by file. For each rule that differs, or that is worth discussing:

```
Approving an order on hold
Old        allowed in bulk, only the button is hidden   approve.js:14
New        blocked
Follows    branches that cleared held orders in bulk will be stuck
Chosen?    nobody has said; the new code happens to match the old manual
Next move  YOU: keep the block, or allow it as before (I'd keep it)
```

`New` can be a plan, a finished system, or empty while you are still learning the old one. Use the form for the few rules that matter most, worst consequence first, and a line each for the rest. The reader knows the process only roughly: open with a short walk through it, write in their words, and keep code references at the end of a line, never inside the sentence.

## Principles

1. **Three sources, three questions.** Code says what happens. Docs say what somebody believed. Only a recorded decision (an ADR, a spec, a ticket) or the user says what was chosen, so before you call a difference anything, search the whole project for one, not only the two systems' folders. A reason in a code comment is not a decision, and neither is agreeing with an old doc. "Nobody has said" is a claim too: say where you looked.
2. **Follow what it leaves, not who calls it.** Before you remove or change a thing, list everything it writes, a date or a status touched in passing included, and find who reads that. Then look outside the code: who does something by hand because the old system didn't? "Nothing else used it" may be said only after both.
3. **The changes asked for are yours to make; every other difference is the user's.** "The rest stays" means as the code does it, oddities too. When the user leaves a choice to you, keep the old behaviour unless they would plainly not want it, and list it as your choice, not as a fix.
4. **A gap is a finding.** What you couldn't read, run or explain goes in the answer as that. Never supply an intention.

Run the old system only as a local copy. Anything that could send, pay or touch real data needs a fresh yes.

## Too big for one reading

Split the work among fresh subagents, by area of the process ("publishing a template"), never by folder: rules cross folders. You draw the map of areas first, and each reader gets one.

- **Readers,** one per area, side by side. When comparing, the same reader takes both systems, or nobody sees the common ground. Each returns the rules in the form above with `file:line`, **what the area writes, what it reads,** and what it couldn't explain.
- **One searcher for decisions,** across the project's docs, history and tickets, who doesn't need to read the code.
- **You join them.** Match what one area writes with what another reads: effects between areas are the ones no single reader can see.
- **A doubter,** last, who gets your riskiest claims, and every "nobody uses it" and "nobody has said", without your reasoning, and tries to break each against the code and the records, with the `prove-wrong` skill if it is installed. Correct what falls.

## A claim you can run

Reading misleads most where order, time, amounts or shared state decide. For such a claim, a short script beats another opinion: copy the lines that matter into the scratch folder, stub the rest, and feed it the case. When the two systems are said to differ, feed one input to both and print what each does. Keep the script and its output. It proves only the lines you copied, so say what you stubbed. A rule that one clear function settles needs no script.

## Where it ends

- **Understanding the old one:** with what is worth discussing, the rules that look accidental and the work people do around the system first. Change nothing.
- **Rewriting:** with every difference nobody asked for, those that follow from the asked ones first. Settle the ones that are hard to undo before you build.
- **Comparing:** with chosen and unchosen differences apart, and what must be settled before the switch.

**Understanding and comparing end in a page,** even for a small system: people see a process faster than they read one. It shows the process as a walk, old beside new once there is a new, with a mark wherever nobody decided. Only a question about one or two rules is answered in the reply alone. Write the data and run `scripts/page.mjs`, as [references/page.md](references/page.md) says. The script refuses a claim with nothing behind it; fix the claim, never the label. Open the page for the user, and keep the reply to the answer and the first thing to settle.

A rewrite outlasts a conversation. The page holds its own data, so if the project already keeps one, read it first and update it; if not, offer once to keep it beside the project's other docs.
