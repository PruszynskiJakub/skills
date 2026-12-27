# The page

```sh
node <this skill>/scripts/page.mjs rewrite.json page.html --root <folder the evidence paths start from>
```

Write the data, never the HTML. An old page works as input too: its data is inside. Use the scratch folder unless the user says where it lives.

```json
{ "title": "How orders get approved, old and new",
  "answer": "The answer in one or two sentences, with the most urgent thing in it.",
  "old": { "name": "Old app", "version": "2009, commit ab12cd" },
  "new": { "name": "New app", "version": "branch 74", "plan": false },
  "walk": [
    { "id": "submit", "who": "Clerk", "old": "Submits an order", "same": true },
    { "id": "cancel", "who": "Night job", "old": "Cancels orders untouched for 30 days", "new": "Cancels 14 days after they were submitted" },
    { "id": "type", "who": "Accountant", "outside": true, "old": "Types foreign orders into the ledger", "new": null } ],
  "rules": [
    { "id": "clock", "at": "cancel", "title": "A comment no longer keeps an order alive", "weight": "high",
      "old": "Any change restarts the 30 days, a comment too", "new": "Counts from the day it was submitted",
      "follows": "Orders people are still discussing get cancelled.",
      "chosen": { "looked": "docs/adr, the specs, git log" },
      "options": [ { "text": "Let activity restart the clock", "cost": "Old orders can live forever", "recommended": true },
                   { "text": "Always cancel after 14 days", "cost": "Lost orders in the first week" } ],
      "sure": { "by": "ran", "verdict": "holds", "output": "proofs/clock.txt", "shows": "Two identical orders, one with a comment on day 20." },
      "evidence": [ "old/src/nightly.js:4", "new/src/orders.js:3" ] } ],
  "gaps": [ "How open orders move to the new app" ] }
```

- **Understanding one system:** leave out `new` everywhere. `rules` are then the ones worth discussing, and `chosen` says whether anybody meant them.
- **`walk`:** 5 to 12 steps in the order they happen, in the words of the people who do them. `outside` is work done by hand around the system; `null` means that side has no such step. A step is `same`, or a rule at that step explains the difference. For a bigger process, make a page per area.
- **`rules`:** one difference each, about 15 at most, the title being the point in plain words. Trivial ones go in the reply or nowhere.
- **`chosen`:** `by` names the record (open it: it must decide this very thing, not something near it), `looked` says where you searched and found none. One of the two.
- **`weight`:** how bad it is if nobody decides. The page puts the worst first.
- **`sure`:** `ran` needs the script's saved `output` (a path from the data file; its first lines are shown), `read` needs a line of code, `told` means only a person or a document says so. `verdict` is what the doubter found: `holds`, `weaker` (then write the smaller claim), or `unchecked` when nobody tried to break it.
- **`evidence`:** full paths from `--root`, with lines. The script opens each one, so abbreviations fail.
