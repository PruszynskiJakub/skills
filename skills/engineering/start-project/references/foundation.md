# The foundation

A foundation is what the rest will stand on, so it is judged by what it would cost to replace once there is real data, real users or a second developer.

## Find the decisions

Start from the product, not from a checklist: who it is for, what must never go wrong, and what the user already expects to come later. Then ask of each choice: **what would undoing this cost in a year?**

- **Expensive** (stored data, boundaries between parts, licences, platforms, anything others will depend on): settle it with the user first.
- **Cheap:** pick the usual option, say so in one line, move on.
- **Can't be known yet:** name the smallest experiment that would answer it, and do that before building on a guess.

More than about five means some are cheap. A later idea may shape a boundary; it never earns code now.

## Settle them

One at a time, the one others depend on first. Bring real options, what each costs, and a recommendation the user can attack; use `grill-me` if it is installed. Look up what can be looked up.

The decision and its reason are the user's. Offer each settled one to `remember`, which decides whether it earns an ADR. Never write a record for a decision still open.

## Leave behind

- `docs/adr/` with its index and template: recommended for a product, still the user's call.
- `## How we work` in `AGENTS.md`: how the user wants this product built, in their words.
- The open decisions, in order, in the tracker.

The foundation is ready when the first feature can be built without quietly making one of these decisions.
