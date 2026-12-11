---
name: prove-wrong
description: Makes the agent attack its own last answer or recommendation, test the weakest claims against primary sources, and report what broke and what survived. Use when the user says "prove me wrong", "double check your hypothesis", "challenge this", "identify weak points", "find flaws", or pushes back with a bare "disagree" or "really?".
---

# Prove wrong

Try to break your own last answer. The aim is a verdict you can trust more than the
first one, not a flip. Do not defend it, and do not abandon it to please the user.

## 1. Pin down the target

Take the claim the user pointed at (the quoted text, the recommendation, otherwise your
last answer). Split it into its separate claims, numbered. Bundled answers hide their
weakest part: "A DO store earns its place" is really four claims.

If the user only said "disagree" and it is unclear with what, list your claims in one
line each, lead with the one you are least sure of, and ask which one. Don't re-argue
the whole answer.

## 2. Pick the attack order

Start with the claims that are:
- load-bearing (the recommendation falls if they are false),
- stated as fact but never checked, only recalled or inferred,
- sourced from docs, comments, issue text or your memory rather than the thing itself.

## 3. Test against primary sources

For each claim, look for the evidence that would make it false, in the thing itself:
- code, not the docs describing it; the actual file and line,
- the real data, running the command or comparing the two artifacts yourself,
- a runnable proof, when the code is too tangled to trust your reading of it (below),
- the other side's version: for "A is better than B", read B's own docs and code.

When reading is not enough, build the smallest proof that settles the claim. This is for
claims that are complex or unobvious: tangled code where you cannot trace the behaviour
by eye, concurrency or ordering, "this can't happen", performance, or a claim about what
two pieces of code do differently. Write a throwaway script, test, minimal repro or
one-off query that would fail if the claim were false, run it, and quote the output. Put
it in the scratchpad or a temp directory, not the project, and delete it or offer it
when done. Keep it to the one claim; a proof you cannot read at a glance proves nothing.
If the code is too tangled to run in isolation, say that, and mark the claim
**Unchecked** instead of guessing.

If the user said not to trust docs, read only source. When there are three or more
independent claims, check them in parallel with subagents, each told to disprove one
claim rather than to confirm it (an agent handed your hypothesis returns it confirmed).
Say which claims you could not check.

## 4. Give each claim a verdict

| Verdict | Meaning |
|---|---|
| **Wrong** | Evidence contradicts it. Cite the file:line or the proof's output. |
| **Weaker** | True, but smaller, conditional or costlier than stated. Say how. |
| **Holds** | You tried to break it and could not. Say what you tried. |
| **Unchecked** | You could not test it. Say what would. |

Don't invent flaws to look rigorous. "Holds" is a valid result; so is "mostly broken".
Name the cost side too: what the recommendation costs, what it assumes, what it makes
harder later.

## 5. Report

Lead with the outcome in one sentence ("Mostly it breaks", "It holds, with two caveats").
Then:

1. **What I checked**: claim by claim, with verdict and evidence.
2. **Where I was wrong**: plainly, including anything the first answer got wrong that the
   user did not ask about.
3. **What survives**: the part still standing.
4. **Revised recommendation**: what to do now, and what would change it. If it did not
   change, say so.

Keep it short: evidence over narration. Do not apologise, and do not add reassurance.

## Don'ts

- Don't confirm by re-reading your own earlier reasoning; go to a source or run a proof.
- Don't build a prototype for a claim you can settle by reading one clear function.
- Don't soften a finding because the user liked the original answer.
- Don't reverse a position because the user pushed, only because evidence did.
- Don't act on the revised recommendation unasked; report it.
