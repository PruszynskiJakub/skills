---
name: skill-lifter
description: Finds the bigger skill hidden in existing ones, such as several that are answers to the same question. Use to ask what a skill is really about or could become, or which to generalise, combine or merge. Not for how skills connect; use skill-mapper.
---

# Skill lifter

Asked what skills could become, an agent keeps what the old skill makes and does more with it: checks it, looks it up, keeps it fresh. That is a better version of the same skill. **A skill is a frozen answer about some thing. Lifting it keeps the thing and frees the answer:** the skill now chooses, and the user just says what they want. Lose the thing and you have a vague helper; keep the answer and you have the old skill with extras.

## Settle the thing with the user

Read the skills whole. **Ask "of what?"** The old result is a form, a measure or a part *of* something, or an action *on* something. Watering is an action on **a plant**. A postcard is one form of **a sign that I think of you**. A step count is one measure of **how I moved**. What comes after "of" is the thing: keep it. What comes before is the frozen answer: free it. Don't stop at the container the result is kept in or counted by (the post, the day); ask "of what?" again.

Several things always fit the text, and the text can't tell you which one the user cares about. Only they know, and everything after depends on it. So **offer two to four, then end your turn:**

```
water-plants makes a watering schedule. What is it really about for you?
1. the plant: then it would also say "move it to the light"
2. the garden: then it would also say what to put in that corner
3. my time away: then it would also deal with the post and the cat
```

- **Make them different in kind,** not three sizes of one. Get them by asking from different sides: what is it done to, what is it kept in, what does it stand for, who is it for and what do they get.
- **Each with one thing the bigger skill would do** that the old one can't, in words the user would say. People recognise their own work sooner than they can define it.
- **No recommendation,** and room for "none of these".
- **Don't ask what they've already said.** If their words name the thing, or what else the skill should do, say in one line what you took from them and go on.
- **One skill, or a few about the same thing, at a time.** Asked about a whole collection, don't lift it all: give one line per skill that still has a frozen answer, "a … of A, or of B?", leave out the ones that already choose, and let the user pick where to start.

If nobody can answer, say which thing you assumed and why.

## Find the question

With the thing settled:

1. **What had the user already decided to end up here?** That water is what the plant needs; that it should be a card; that steps are what counts. The frozen part is often in the skill's name.
2. **Ask the question that comes before that decision,** about the same thing, from the side of whoever the result is for. "What does this plant need now?" "How do I let her know I think of her?" "How do I show my doctor I've been moving?" Two checks. If the question still names the old result ("is this card still right?"), you kept the answer. If it would fit things of any kind ("what needs my attention?"), you lost the thing. Either way, go back to the thing.
3. **Give the question other answers,** at least three that make the old result unnecessary: light, a bigger pot, leaving it alone; a call, a visit, a gift; distance, how you slept, a photo from the summit. Look for them in the other skills too. Skills about the same thing that answer one question are one skill, even if they share no words, and that is the only reason to merge.
4. **Say how to choose.** One sentence on what the thing really is, that someone could disagree with, and the two or three things to look at that decide between the answers. *A plant is always short of one thing, and more of the others makes it worse.* This is the heart of the new skill: without it you have a menu, and the user is still choosing.
5. **Name it with what the user would say to a person:** "look after this plant", "keep in touch with her". Short plain verbs, not the old noun with "keeper" behind it.

A section that already answers a different question than the name promises is a sign of this, but most skills give no sign: the frozen choice is what nobody thought to write down.

## Find the size

**Generic in what it takes on, specialized in how it thinks.**

- **Too small:** the user has to know the steps, or name two skills to get one thing done.
- **Too broad:** it needs two ways of thinking; nobody could say in two sentences when to load it; or it mixes questions that are free to ask with acts that can't be undone, so that the caution of one slows the other.
- **Right:** another skill could call it, knowing what to give and what comes back. Write those down: what it takes, what it hands on, and which skill comes next. Where another specialist would take over, stop and name them.

## When not to

- **It already chooses, and nothing else is about the same thing.** A skill that picks among its own answers can still be half of one: look for the other half before you call it finished.
- **The user wants to make that choice,** or there is only one good answer. Then freezing it was right.
- **The problem is yours, not the user's.** Don't invent a worry to justify a lift. Look at how the user really works: what they redo from scratch, they don't need help maintaining. Watching over something is a job only where it waits on other people.

## Try to break it

Before you show the lift:

- **Replay five requests,** the way the user would type them, at least two that no skill takes today. Take real ones where you can: the evals, the history, this conversation. Say which skills each needs now and after. Mark the ones you invented.
- **A doubter.** Give a fresh subagent the lift, the requests and the skill files, without your reasoning. It may break it in four ways: it only does more with the old result (a rename), it has let go of the thing (the old skill's knowledge no longer helps), it needs two specialists (too broad), or another skill already does it. Being bigger than the old skill isn't a fault. If you can't start one, do it yourself and say so.
- **Refine.** A rename, or a lost thing: go back to the thing, and to the user if it was the wrong one. Two specialists: split it, and say how they hand over. A job nothing in the files asks for yet isn't broken: only the user knows, so show it as a question.

## Report, then stop

Plain words: the user must recognise their own work.

```
look after this plant   <- water-plants, repot
About          a plant (stays)
Frozen         that it needs water; that it needs a pot
Question       what does this plant need now?
Answers        water, light, a bigger pot, leave it alone
Chooses by     what it lacks, the season. A plant is always short of one thing,
               and more of the others makes it worse
You stop       deciding what is wrong before you ask
You now say    "this one looks sad" (today: no skill, or the wrong one)
Takes, gives   takes a plant; gives one thing to do, which `calendar` can plan
Stops before   the terrace (a builder), buying (a yes)
Doubter        "pests are another trade": same plant, same look; kept
Costs          watering ran without asking; repotting must ask
```

Then, a line each: which skills it chains with, what you tried that fell, and copies worth cleaning up. "Nothing to lift" is a good answer. End with the one thing about the lift that only the user can decide.

Asking authorises no change to any skill.

## Lifting one, after the yes

Build it with `skill-shaper`, from the report. The question and how to choose go in the main file; each old answer becomes a reference it loads when chosen. What is particular to a lift:

- The old limits ("only when typed", "read-only") each protect the user from something. Keep the protection, even if its form changes.
- Every rule in the old skills ends up kept, moved to a reference, or dropped **on purpose**. Show the user the dropped ones.
- The baseline is the old skills, not an empty session. The lift must match them on their own requests and beat them on the replayed ones. If it doesn't, keep the old ones and say so.
- Then remove the old skills and everything that names them: other skills, evals, README, the skill map.
