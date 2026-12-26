---
name: remember
description: Load this AS SOON AS a message says how things are done here, rules something out with a reason, or says what a thing is called, even inside a request for code. Following it in the code isn't enough; the next session won't know. Also for ADRs. Not for reminders or progress notes.
---

# Remember

A conversation ends, and what was settled in it ends too, unless it is put where the next one will look. **Keep only what the next person couldn't work out from the thing itself:** the reason, the road not taken, the word that was chosen, the taste. The rest is noise that hides it.

You are the clerk, not the author. The decision and its reason are the user's. If the reason is missing, ask: a guessed reason is worse than none, because the next reader will trust it.

## Where it belongs

Ask **who will need this, and what they will have open when they do.** Put it there, in the form that place already uses.

- **They would repeat a mistake already paid for,** because nothing in the code warns them: a decision record. Every choice has a reason, so a reason alone doesn't earn one. Ask what it would cost someone who undid it unknowing: if they'd notice soon and put it back, it was a tidy-up, and the answer is "nowhere" below. Read [references/adr.md](references/adr.md) first.
- **They would use another word for the same thing:** `GLOSSARY.md`.
- **They would write it the way the user just corrected:** a check, where a tool can catch it; otherwise the project's standards, or `AGENTS.md` if it has none.
- **They would draw it in a way the user dislikes:** the precedents of the `visual-language` skill, if it is installed.
- **They would see it for themselves in the code:** nowhere. If the user asked for a record, say so in a sentence; if nobody asked, don't mention it.

Open that place before you draft, listing the folders `AGENTS.md` names or that usually hold it (`docs/`, `docs/adr/`), since a search by file name misses them. What is already there sets the form, and there must never be two answers left standing. A rule that was written down and still got broken needs a stronger place, not better wording.

A remark about one case isn't a rule. If you can't tell, ask: "just here, or always?"

## A yes to the exact words

Finish what the user asked for first. Then offer, once, everything you noticed: each entry as it would be written, and where. **Then end your turn.** Write only after the user has seen those words and said yes to them; being asked to record something, or told what was decided, is not that yes. Don't offer again what was declined, and never commit.
