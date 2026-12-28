# The card

One file per routine, `cards/<name>.md`. Every card has the same fields and headings, so they can be compared and checked.

```markdown
---
name: monthly-invoice
purpose: Customers are billed on time without me thinking about it
trigger: morning
when: first working day of the month
if_missed: run late
status: active
depends_on: [log-hours]
---

## Steps
| Step | Needs from me | Tells me |
|---|---|---|
| Collect last month's hours | nothing | nothing |
| Fill in hours with no customer | a fact | digest |
| Prepare the draft invoices | nothing | digest |
| Issue and send them | a yes | now |

## Limits
- Approved without asking: preparing drafts
- Always asks: issuing and sending

## If I don't answer
Stays open. Due by the 5th.

## Done when
Every customer with hours last month has an issued invoice.

## Changes
- 2026-01-02: created
```

- **trigger:** a moment from `settings.md`, or `own` for its own schedule. **when:** which of those times count: `every time`, `Fridays`, or with `own` the time itself.
- **if_missed:** `run late` if it still helps afterwards, `skip` if not (a standup post at noon).
- **status:** `draft`, `active` or `paused`. Only active cards run.
- **depends_on:** cards that must succeed first.
- **Needs from me:** `nothing`, `a yes`, `a fact`, `a conversation`. **Tells me:** `nothing`, `digest`, `now`. No other words. `now` is for what is worse an hour later.
- **Step:** one action. If half of it needs a yes, it is two steps. Split "reply to customers" where the answer is a fact on record from where it is a promise.
- **Limits:** a standing approval names what, where and how much, so a case outside it is easy to see.
- **If I don't answer:** the deadline and what is lost by missing it. It never says the step goes ahead.
- **Changes:** every change of freedom, with its reason: `standing approval after 6 unchanged yeses`, `asks again: wrong channel on 3 March`.
- A card with a conversation adds `## Conversation`: how it opens, and what must be true at the end.
