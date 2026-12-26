---
name: diagnosing-bugs
description: "Load this BEFORE changing code to fix something broken, failing, flaky or slow, even when the cause looks obvious from reading. Builds a signal that goes red on the bug, proves the cause, then fixes it. Not for a failure that names its own typo."
metadata:
  credits:
    skill: diagnosing-bugs
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills/blob/main/skills/engineering/diagnosing-bugs/SKILL.md"
---

# Diagnosing bugs

A fix made from reading alone can cure a bug nobody has, and without a test the real one comes back unnoticed. So get **one command that goes red on this bug** before you form a theory, and leave a test behind that keeps it caught.

If the user asked only for the cause, stop once it is proven: report it and the fix you'd make, and change nothing.

1. **Go red.** Run a command that shows the user's exact symptom, not merely some failure nearby. For a flaky bug, loop it and raise the rate until it can be debugged; for a slow one, measure a baseline first. If only a person can trigger it, drive them with [scripts/hitl-loop.template.sh](scripts/hitl-loop.template.sh). If you can't go red at all, say what you tried and ask for access, a captured artifact, or permission to add temporary instrumentation in production. Don't guess a fix.
2. **Prove the cause.** Say what each likely cause predicts, then change one thing at a time. When a fix lowers the failure rate but doesn't clear it, there is a second cause: keep going.
3. **Test, then fix.** Write a regression test for each cause and watch it fail before you fix it. It must exercise the bug as it happens at the call site; a shallower test gives false confidence. If no place in the code allows such a test, that is a finding: report it.
4. **Go green on the original.** Re-run the command from step 1, not only the new tests. Remove your debug logs and throwaway files. The hypothesis that turned out correct is stated in the commit / PR message, so the next debugger learns.

Read `GLOSSARY.md` (if it exists) and check ADRs in the area you're touching: the odd-looking line may be deliberate.

**Redact every secret** in commands, output and captured files before you show them; captured requests carry auth headers.
