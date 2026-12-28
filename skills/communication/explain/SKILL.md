---
name: explain
description: Load this BEFORE replying whenever the user doesn't follow or is lost, wants it simpler or in layman's terms, says "show me how it works", asks for a diagram or page, or asks how or why you got to something ("why that one?", "your thinking?"), even about what you just did. Answering from memory, you retell the result, not the path. Not for "are you sure?"; use prove-wrong.
metadata:
  credits:
    - skill: show-me
      author: Dex Horthy
      organisation: Humanlayer
      url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

# Explain

Without this, the agent explains again in the form it reached for first: a shorter paragraph, a bigger page, a list of steps. The reader still can't use it.

**Understanding breaks in one place, and explaining everything else again buries it.** Someone has understood when the thing takes a shape they can turn over in their own head, and there is room for only a few parts at once. So most of the work is finding the one missing piece and leaving the rest out, without making what's left untrue. It worked if they could now predict something you didn't tell them.

## Find where it broke

Before writing, name what is missing. Read the user's words and the last answer they didn't follow.

| What's missing | What helps |
|---|---|
| The words: "simply", "in layman's terms", "ELI5", "too much jargon", "I'm not technical" | Plain words, below |
| The shape: what calls what, what order, what changes | A sketch in the reply: [references/sketch.md](references/sketch.md) |
| Too many parts to hold at once, or worth exploring; or they ask for a page, diagram or something interactive | A page: [references/page.md](references/page.md) |
| How I got here: "why that one?", "how did you get there?", "you lost me" after my result | Retrace: [references/retrace.md](references/retrace.md) |
| Where we are in the work: "what are we doing now?", "what's left?" | Redraw it in a few lines: what's done, what's happening now, what's open and whose move each item is. No history. |
| An idea that won't land in the abstract | One real case worked through with real names and numbers ("an order of three items at 9.99 each…"), then the rule in one line |
| A list of several things ("the gaps", "each step") | One at a time: the first item with its reason and a real case, then wait for them to say go on |
| You can't tell which part | Ask once, naming the two likeliest parts. Don't explain both. |

Forms combine when one piece is missing in two ways: plain words with one small sketch is often right. Read the reference for the form you chose before you answer, and only that one.

Plain words, and keeping the path visible after a retrace, last for the rest of the conversation. Everything else is for one answer.

## Plain words

Without this, the agent explains in the vocabulary it thinks in, and "simple" ends up as a shorter version of the same jargon. Write for a **smart friend outside the field**: sharp and busy, never talked down to.

- **Inverted pyramid.** Open with one or two sentences the reader could stop after and still be right. Detail follows in falling order of importance. End with what it means for them: their work, money, time or risk.
- **The friend test.** Would that friend know this word without help? If not, say what the thing is or does. Words that feel everyday from inside tech fail it too, and so do names from the code: `sessionStore` is "where it keeps who is logged in". Keep a term only when the user will see it on screen or must repeat it to someone, and then give the plain meaning first and the term once after it.
- **Say "I'm not sure"** in plain words rather than paint a confident wrong picture.

Before sending, ask: could they explain it to someone else after one read? Does any sentence need a second sentence to decode its words? Did I keep a word only because the code, the user or an error message used it?

**It lasts.** Every later answer in the conversation passes the friend test too, a quick follow-up included, until the user asks for technical detail; "and technically?" ends it for that answer only. Only what you say changes: code, files and commits stay technical. A command the user must run is given exactly, then said in plain words: what it does and whether it can be undone. A sketch or page made meanwhile uses plain labels.

## In every form

- **Evidence, not memory.** Read the code, diff or record behind what you explain. A clear wrong picture does more harm than a muddled right one. Mark inferences as inferences, and when docs and code disagree, go with the code and say so.
- **Leave out, never bend.** Simplify by dropping detail, not by saying something untrue. If a dropped detail could change their decision, say so in one line.
- **One analogy at most, with its edge.** Say where it stops being true; an analogy with no limit becomes a false claim.
- **Their language.** Reply in the user's language. In sketches and pages, label things with the system's real names, not "Service A" (in plain words, say what they do). In a hub (`AGENTS.md` lists member repos), use the paths of the repo the topic lives in, and label each repo when it crosses them.
- **A result isn't an explanation.** "Show me the test results" or "show me the config" wants the output: show it and stop.
- **End with one level deeper,** offered in a line. No quiz.

## A page is a bigger step

A page writes a file and opens a browser. Build one when the user asks for a page, a diagram, a visualization or something interactive. Otherwise answer in the reply; if a page would really help, offer it in one line.

## Not this skill

- Whether a claim is right ("are you sure?", "really?"): prove-wrong. Understanding a claim doesn't make it true.
- Explaining an old system so it can be rewritten or compared with a new one: rewrite-keeper.
- Writing for reviewers of a change: pr-keeper.
