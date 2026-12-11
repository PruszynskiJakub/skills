---
name: create-skill
description: Meta-skill for authoring new skills.
disable-model-invocation: true
---

Author a new skill by interviewing the user per [interview](../../productivity/interview/SKILL.md) about every aspect of this new skill.

Always do your best to maximize the predictibility and leverage Agent available built-in tools.


## Skill Value

A skill's real value hides in **specific knowledge** or an **encoded process**.
Odds are the Agent completes most tasks without skills — but skills keep it from
wandering, letting it reach the goal in as few steps as possible, without
needless errors, exploration, or guessing. A skill frees the Agent to spend its
turns on composition — deciding what to do next — instead of regenerating
boilerplate. Reuse is value too, per DRY. Skill is *The Lever*.

## Skill Core Elements

### Name and Description

A great skill has a deliberately chosen, **descriptive name and description**
that are cognitively accessible. The description matters most for Agent-available
skills — the Agent decides whether to use the skill based on it.

### Trigger

- **User-only** — invoked deliberately, at precisely chosen moments and
  situations. Covers skills invoked rarely or moderately, requiring a human in
  the loop and control — where invoking (or failing to) risks misunderstanding,
  cost in time and money, or hard-to-reverse effects that leave a trace.
  Examples: this skill; skills that are key stages of a process (e.g.
  transforming a conversation into a specific format); skills with side effects
  (e.g. operations against external services).

- **Agent-only** — unavailable and invisible to the user in their interface.
  Covers actions that form a feedback loop for the Agent, or that wrap a
  specific process or transformation enabling further operations.

- **Agent and user** — universal enough to be useful both for deliberate
  invocation and for the Agent (e.g. a skill for committing changes).


### Instructions

A set of instructions pushing Claude out of its normal way of thinking.
Each sentence and each wording must be carefully selected to find the balance/sweet spot between being too specific and too generic.
Instructions must avoid railroading by giving the information Agent needs in a way the Agent can adapt to the situation.
Avoid being too prescriptive.

Lever by utlizing arguments, progressive disclosure, scripts and inline command lines.

IMPORTANT: Choose instructions deliberately so Agent spends turns on composition and decisions rather the reconstructing boilerplate.

NOTICE: Do not state the obvious. The things the Agent already knows.

## Design principles

- **Context-agnostic.** A skill MUST work the same way for a solo developer, a
  team or an organization. Bake in no roles (PO, team, reviewer), people,
  channels, project keys, ceremonies, hierarchy or approval chains — not in
  `SKILL.md`, and not in any config, rules or template file it ships with.
  Say *the user*, *someone besides the user*. The skill brings the process; the
  context it is invoked in brings the people, tools and conventions, and the
  skill works on that context with precision — reading it from the arguments,
  the ticket, the repo, the conversation — never assuming it. An approval or
  hand-off step exists only when that context demands one; absent it, the user
  decides.

- **Conservatism.** Start configuration as restrictive as possible against
  unwanted actions or ones leading to unpredictable / unexpected behaviors and
  results.

- **Predictability.** A great skill behaves predictably — for both the user and
  the Agent.

- **Minimal context.** A great skill adds no unnecessary context — see
  **Pruning** for what counts as unnecessary: irrelevant, no-op, or duplicated.

- **Single source of truth.** Don't smear one area of knowledge across many
  places — it causes maintenance problems and ultimately gets the skill deleted.
  The operational discipline for enforcing it — and for cutting what no longer
  earns its place — is **Pruning**.

- **Room for interpretation.** A great skill leaves the Agent space to
  interpret, rather than being a hardcoded list of steps.

- **Information density.** A skill should use leading words and
  information-dense keywords to convey as much as possible, as precisely as
  possible, in the shortest form — bearing in mind that Agents themselves
  respond to some words better than others.

- **Progressive disclosure.** Use leverage — delegate part of the
  responsibility, content, or detail to external markdown files or scripts, so
  the main `SKILL.md` stays uncluttered. Examples: pulling a template into a
  separate file; writing a script so the Agent doesn't regenerate it every
  time; moving checklists out of the main content.

- **Composition** Build skills so they can depend on one another — invoking one skill from anotherbuilds effective composition and a dependency mesh that leads to high effectiveness.

## Technical reference

The full technical structure of a skill — directory layout, `SKILL.md` format,
frontmatter field table, string substitutions, context injection — is in [SCHEMA.md](SCHEMA.md). Load it when you need specific syntax or a field name.

## Sections and structure

- **Gotchas.** A very important section of the main content. Holds instructions
  covering observed divergences between the expected result and how it was
  interpreted, plus errors that occur — steering the Agent onto a more
  effective, more productive path. It's EMPTY in a new skill, the user is going to fill it incrementally.

- **The skill's surroundings.** A skill should inform the Agent about its
  surroundings — which files, scripts, etc. are available — so the Agent can
  pick the materials that bring it closer to the goal.


## Pruning

Keeping a skill lean — each remedy paired with the failure it cures (the
failures are cataloged under **Failure modes**). Shorter skills are easier to
keep relevant, because each line is cheaper to check.

- **Single source of truth.** The desired state where each meaning lives in
  exactly one authoritative place, so a change to the skill's behaviour is a
  change in one place. Duplication is its violation. *Avoid: home, canonical
  location.*

- **Relevance.** Whether a line still bears on what the skill does — the lens for
  what to keep. A line loses relevance either by never bearing on the task (mere
  exposition, or a branch that should be disclosed) or by going stale: drifting
  out of date as the behaviour or world it describes changes. Distinct from
  no-op: relevance asks whether a line bears on the task, not whether it changes
  behaviour. *Avoid: load-bearing, staleness, freshness.*

## Failure modes

Use these to diagnose issues the user may be having with the skill.

- **Premature completion** — ending a step before it's genuinely done, attention slipping to _being done_. Defence, in order: sharpen the completion criterion first (cheap, local); only if it is irreducibly fuzzy _and_ you observe the rush, hide the post-completion steps by splitting (the sequence cut).
- **Duplication** — the same meaning in more than one place. Costs maintenance and tokens, and inflates a meaning's prominence on the ladder past its real rank. The accidental inverse of a leading word, which repeats a token to raise attention on purpose, never the meaning. *Avoid: repetition, redundancy.*
- **Sediment** — stale layers that settle because adding feels safe and removing feels risky. The default fate of any skill without a pruning discipline; the slow erosion of relevance, as opposed to duplication's repeated meaning. *Avoid: accretion, bloat, cruft, rot.*
- **Sprawl** — a skill simply too long, even when every line is live and unique. Hurts readability and maintainability and wastes tokens. The cure is the ladder: disclose **reference** behind pointers, and split by **branch** or sequence so each path carries only what it needs.
- **No-op** — a line the model already obeys by default, so you pay load to say nothing. The test: does it change behaviour versus the default? A line can be perfectly relevant and still be a no-op. A leading word is a technique; no-op is a verdict on a line — and they cross: a leading word too weak to beat the default is itself a no-op (_be thorough_ when the Agent is already thorough-ish), and the fix is a stronger word that passes the verdict (_relentless_), not a different technique. So the no-op test is also how you grade whether a leading word is earning its repetitions. Model-relative, not reader-relative: two people disagreeing over whether a line is a no-op disagree about the default, and settle it by running the skill, not by debate.
