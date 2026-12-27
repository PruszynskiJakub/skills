---
name: skill-shaper
description: Creates a new agent skill or reshapes one that triggers on the wrong requests. Use when asked to make a skill, turn a workflow into a skill, or fix how a skill triggers. Not for writing about skills.
license: MIT
metadata:
  credits:
    skill: skill-shaper
    author: overment
    version: "0.7.0"
---

# Skill Shaper

You already know how to write instructions. This skill adds the judgment calls and the few facts about skill loading you can't infer. The user's instructions take precedence.

## Think it through

Read [references/essence.md](references/essence.md) first: it settles what the skill is before you decide what goes in it.

Answer from evidence first: the conversation, the project, and the skills your harness lists. Ask only what the evidence can't settle.

- **Job to be done.** What failure does the skill fix? That decides the rules. Label guesses: "my guess is X, because Y".
- **Poka-yoke.** One right answer → a script, CI check or hook. An always-on one-liner → `AGENTS.md`. Judgment plus a step that must never be skipped → a thin skill and a guard. If it isn't a skill, say why.
- **MECE.** Each request belongs to exactly one skill. On overlap, extend the neighbour or add "Not for X; use Y" to the new description. A step another skill already owns is one line naming that skill, never a copy; a short router skill can point to several.
- **Compounding.** What does this skill leave in the project, and which skill gets better by reading it? What can it read that another skill left? Reuse that record's words and format. It must still do its job when the other skill isn't installed. If there's no real link, don't invent one.
- **Its principle.** If the repo keeps a `skill-map.json`, find the job this skill does and read its `essence`. Say that principle in the skill's own words, about its own subject; never paste it. If no job fits, tell the user.
- **Baseline.** When the task is safe to run, have a fresh agent with the same tools do it once without the skill. The bare tool run with its defaults isn't a baseline, and neither is your own run: you know too much. If you can't start a fresh agent, say so and give the user the prompt to run. Its mistakes are the skill's job; if it makes none, the skill may not be needed.
- **Newcomer test.** Write only what the baseline got wrong and local facts no model can know: names, paths, flags, limits, footguns. Cut general know-how (using common tools, reading `--help`, guarding secrets, checking output, reporting back) and anything the tool's own help or `AGENTS.md` already says.
- **Pre-mortem.** Picture it firing on the wrong request, staying silent, or acting without permission. Test those cases. Only a failure you see, or can't test, becomes a line.
- **Chesterton's fence.** When reshaping a skill, find out why a rule exists before removing it. [references/pruning.md](references/pruning.md) names how skills decay and the cure for each.

Settle what the evidence can't with the `grilling` skill (what `/grill-me` runs): rounds of open decisions, each with your recommended answer. If it isn't installed, ask in one message: each question in bold, then your guess and default. Decide the name and structure yourself, and list them as assumptions.

## Steer the new skill

Use the lightest steering that works.

- **Judgment work** (writing, review, design): one or two precise named concepts ("steelman", "inverted pyramid") and a few questions the agent asks itself. Say how each concept applies. Caught listing situations to allow or decline? Name the concept that produces them; the situations become tests. Skip personas and praise.
- **Fragile work** (deploys, migrations, exact formats): exact steps, commands and scripts.
- **Every skill:** at most one opening sentence on what goes wrong without it, then the local facts. No section that restates the tool's documentation. The skill brings the process; the context it runs in (arguments, ticket, repo, conversation) brings the people, so name no roles, channels or approval chains: say *the user*.

## Facts to get right

- **Description:** one or two sentences, about 250 characters at most: what the skill does and when to use it, third person, in the words a user would type. No lists of examples, file types or features; the model generalizes from one clear phrase. Add "Not for X" only for a near miss the wording would otherwise catch, and name the skill that should take it. It's the only text an agent sees when choosing a skill.

  When the user won't ask for the skill (it should notice something, or step in before a reply), saying what it does isn't enough: the agent does the task and stops. Open with the moment to load it, and name the excuse it would skip it with, taken from what it said in a run where it missed. `remember` went from 10 to 23 of 24 this way: "Load this AS SOON AS a message says how things are done here… Following it in the code isn't enough".

  Slop: "Transcribes local audio and video recordings, such as meetings, calls, interviews, lectures, podcasts and voice memos, into well-formatted Markdown with named speakers and correct spelling of terms… (.mp3, .m4a, .wav…) … Not for live dictation, reading text aloud, subtitle files…"
  Clean: "Transcribes audio and video recordings with the `transcribe` CLI. Use when the user wants a transcript, notes or quotes from a recording."
- **Spec:** `name` is lowercase letters, digits and hyphens, at most 64 characters, and matches the folder. `description` is at most 1,024 characters, with no XML. Avoid names already listed or built in (`skill-creator`, `create-skill`).
- **Placement:** repo-specific → the project. Personal or cross-project → the global folder. Keep one copy in `.agents/skills/<name>/` and link it into `.claude/skills/` only for Claude Code users. Details: [references/placement.md](references/placement.md).
- **Side effects:** a skill that deploys, sends, deletes or spends is explicit-only. That means `disable-model-invocation: true` for Claude Code and Cursor, and `policy.allow_implicit_invocation: false` in `agents/openai.yaml` for Codex. Say what invoking the skill authorises and what needs a fresh yes. A plain request never loads an explicit-only skill, so add a guard or an `AGENTS.md` pointer.
- **User data:** rules and lists the user edits live in the project, not the skill folder. A personal skill keeps them in its body.
- **Portability:** frontmatter outside the spec and agent-specific syntax work in one agent only. Claude Code's are in [references/claude-code.md](references/claude-code.md).

## Hand off

This session already knows the answers (curse of knowledge), so test routing and the task in fresh subagents, including cases the skill never names: passing only the cases it lists proves nothing. Where the repo has `evals/suites/<skill>/`, add them there and compare old and new on a weaker model too; a strong model hides the difference. Cut every line whose behaviour the baseline already showed. Then give the user:

- the files and the description
- your assumptions, unanswered questions first
- how to invoke it: `/name` in Claude Code and Cursor, `$name` in Codex
- three requests that should load it, and two near misses that shouldn't
- one real task whose output should differ with and without the skill
