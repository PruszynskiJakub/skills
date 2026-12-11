---
name: prove-wrong
description: Load this BEFORE replying whenever the user pushes back on, doubts or asks to re-check something you said ("prove me wrong", "are you sure?", "double check", "find flaws", "I disagree", "no, I think it's X", "really?", "verify that"), even in one casual line, even when you feel certain. Without it you re-read your own reasoning and either defend it or cave. Tests your weakest claims against the code, real output or a minimal proof, and labels each Wrong, Weaker, Holds or Unchecked. Not for questioning the user's own plan.
---

# Prove wrong

Without this, the agent re-reads its own reasoning, finds it sound, and confirms itself.
Try to break the answer; don't defend it, and don't drop it just because the user pushed.

## 1. Split the target

Take the claim the user pointed at (the quoted text, else your last answer) and number its
separate claims. Bundled answers hide their weakest part. Attack first the claims that
are load-bearing, stated as fact but never checked, or sourced from docs or memory.

A bare "disagree" with no target: list your claims in one line each, lead with the one
you are least sure of, and ask which. Make no tool call before they answer; this
overrides step 2.

## 2. Test against primary sources

Look for the evidence that would make each claim false, in the thing itself. A claim you
first answered from a README, comment or memory is not tested until you have opened the code
it describes, and is never **Unchecked** when a file read or command in the repo would
settle it. The thing itself is the code (file and line), not the docs about it; the real data or command output; for "A beats B",
B's own code. If the user said not to trust docs, read only source.

With three or more independent claims, use parallel subagents, each told to *disprove*
one claim (handed your hypothesis, an agent confirms it).

## 3. Build a proof when reading isn't enough

For tangled code, concurrency or ordering, "this can't happen", performance, or two
pieces of code said to differ, build the smallest proof: a throwaway script, test, repro
or query that fails if the claim is false. Run it and quote the output. Keep it in the scratchpad, to one claim, readable at a glance. If the code is too
tangled to run in isolation, say so and mark the claim **Unchecked**. Don't build one for
a claim a single clear function settles.

## 4. Verdict per claim

Every reply, including a pushback with no new evidence, labels each claim with one of
these four words in bold. Don't concede or restate without a label.

- **Wrong**: evidence contradicts it; cite file:line or the proof's output.
- **Weaker**: true but smaller, conditional or costlier than stated; say how.
- **Holds**: you tried to break it and couldn't; say what you tried.
- **Unchecked**: you couldn't test it; say what would.

"Holds" is a valid result; don't invent flaws. Include costs and assumptions the first
answer left out.

## 5. Report

Open with the outcome in one sentence ("Mostly it breaks", "Holds, with two caveats").
Then: what you checked (claim, verdict, evidence), where you were wrong (including errors
the user didn't ask about), what survives, and the revised recommendation, or that it is
unchanged. Report it; don't act on it unasked.
