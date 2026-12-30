---
name: routine-shaper
description: Designs what an agent should do for the user regularly, and reviews the routines there are - what may run silently, what waits for a yes, what deserves a conversation. Use when something should happen every day or week, or when routines ask too much or fail unseen. Not for a job running now; use background-jobs.
---

# Routine shaper

Left alone, an agent turns "do this for me regularly" into one long prompt that asks too much, or quietly does what can't be undone. **A routine is worth having when the user can forget it**: they can, once the worst it does alone is something they can live with, and whatever needs them finds them.

This skill writes and reviews routine cards. It runs one only as a rehearsal that changes nothing.

## The model

Attention is a budget. Picture a pyramid: most steps cost the user nothing, a few need an answer, very few deserve a conversation. Ask two questions of each **step**, not of the whole routine:

- **What does it need from the user?** `nothing` → `a yes` or `a fact` → `a conversation`
- **What should they hear, and when?** `nothing` → `digest` → `now`

1. **Lowest safe level.** Spend attention only where it changes the result. A yes that is always given teaches people to click without reading.
2. **Ask before harm.** A step that is hard to undo, or that others see, needs a yes, unless it stays inside limits the user already approved.
3. **Some steps never graduate.** Moving money, anything legally binding and permanent deletion need a yes each time, whatever the amount or the record; a cap is not a yes. The user can add to this list. If they want to take something off it, say what could go wrong and let them decide.
4. **Facts get a form, thinking gets a conversation.** "Client A or B?" is one tap. "What matters today?" is a talk.
5. **Silent isn't invisible.** Every run is logged with what it did, so a wrong result can be found as well as a crash. A failure is always reported.
6. **Silence never means yes.** An unanswered item stays open, as one item however often it repeats, and comes up at the next run, digest or conversation, whichever is first.
7. **Freedom is granted, and lost by itself.** After about five yeses in a row with nothing changed, propose a standing approval with its limits. Only the user grants it. One correction takes it back.
8. **An open conversation has a clear finish.** Fix what must be true at the end and leave the way there free.

A card is an instruction, not a lock. Where a step always asks, also recommend that the scheduled agent has no access to do it alone: it can draft the refund but not send it.

## Where routines live

The `## Routines` section of `AGENTS.md`, or of the user's memory file for personal routines, names the folder:

```
cards/<name>.md   what should happen; the source of truth
settings.md       moments, what always asks, where messages go
RUN.md            what a scheduled agent follows
log.jsonl         what happened
open/             what waits for the user
```

If there is none, propose a folder that isn't in a public repo. After the user's yes, copy `assets/settings.md` and `assets/RUN.md` into it, fill in the settings and add the section (`Folder: <path>`).

A **moment** (morning, evening, weekly) is one alarm that runs every card due then. Each card still runs, fails and is logged on its own; the user gets one message. A card gets its own time only if it must be exact, runs much more often, or needs access the others shouldn't share.

## Design one

1. **Look at all of them first:** `node <this skill's folder>/scripts/check.mjs <routines folder>`, then the cards that touch the same things. Join a moment, digest or conversation that exists before adding one. Say what overlaps, what must run first, and what the new one adds to the day's questions. This is a glance, not an audit.
2. **Look at real cases before you ask.** Open the last few of what it will handle (the mails, files, sheets), reading only. How they are named, when they come and what went wrong before shape the steps. Then ask only what the user alone knows, and recommend an answer for the rest.
3. **Show the steps with both answers for each,** each existing card that touches the same things (name it, what it does to them, and which must run first or why the order doesn't matter), what is too urgent for the digest (or that nothing is), what happens when nobody answers, and what happens when a run is missed. One card per purpose. Write nothing yet.
4. **On their yes, write the card** in the format of [references/card.md](references/card.md) and run the check again. Change no other card; propose it.
5. **Prove it on the past.** Rehearse on a throwaway copy of the routines folder, with nothing sent or changed outside it: a case that went well, one that went wrong, and one where the thing is missing or late. With no past cases, make some up and say so.
   - Where the answer must be exact (amounts, dates, whether two things match), a small script works it out and the agent only passes it on. It says "not checked" when it can't tell, never "fine".
   - Show the user the messages, word for word as they would arrive, and say what the rehearsal couldn't test.
6. **The alarm:** a new moment needs one schedule in whatever scheduler the agent has. Its whole text is `Read <folder>/RUN.md and run the moment "<name>".` Creating it needs its own yes. A new card in an existing moment needs nothing.

For a routine that is a conversation, read [references/morning-chat.md](references/morning-chat.md).

## Review them all

Run the check, read every card and the log, and compare the cards with what is really scheduled, if you can see it. Then look for:

- a yes that is always given unchanged, and one that is often corrected
- a step that acts alone though it should always ask
- failures nobody was told about, moments that stopped running; say plainly that the user wasn't told, and what kept it quiet, such as a card whose steps tell them `nothing`
- questions or messages that could be one
- a routine whose purpose is gone; retiring it is a good result
- a `RUN.md` that lacks a rule `assets/RUN.md` has now; it is a copy, so it doesn't update by itself

Lead with the few changes that save the most attention or close the worst risk. Change nothing until the user picks.
