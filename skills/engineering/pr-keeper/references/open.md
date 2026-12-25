# Open: make the claim, show the proof

The reader is a reviewer with little time who has to decide whether to believe you. Give them the claim, the proof, and where to look hardest.

**Which repo.** In a hub, the PR belongs to the member repo that holds the changed code. A change across repos gets one PR per repo, each body covering only its own diff, with a `Related:` line under Summary linking the others and the safe merge order under Merge Danger. If the target or the split is unclear, ask once.

**Before writing,** compare the diff with the issue or spec. Anything missing or extra goes in the body in plain words, so the reviewer doesn't have to find it.

A request for a body ends with the text. Push and open the PR only when the user asked for that.

```markdown
## Summary

<the claim in one or two sentences, then the smallest picture that makes it clear>

## Evidence

- **Before:** <screenshot, output or failing test>
  **After:** <the same thing now, and the commit it ran on>
- **Not checked:** <what a reader might assume was tested and was not>

## Look here

<the one or two places where being wrong would hurt most, and any decision the reviewer has to make>

## Merge Danger

**Door:** <one-way or two-way, and how to walk back>
**Blast Radius:** <one word, then what could break and for whom>
```

- **Summary.** No preamble. Use the project's own words (`GLOSSARY.md`). Pick the picture by what changed: a `diff` sketch when the shape already existed, pseudocode for logic, a call or component tree for structure, a file tree for a refactor, Mermaid for components talking to each other. Keep only the parts the claim needs.
- **Evidence.** A screenshot for a visual change; otherwise real output, such as the test that failed before and passes now. Never describe a run that did not happen: write it under Not checked.
- **Look here.** Leave it out only when nothing in the diff deserves more care than the rest.
- **Merge Danger.** Destructive actions, migrations and anything sent to people are one-way doors.
