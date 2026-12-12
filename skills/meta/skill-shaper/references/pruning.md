# Pruning

Load this when reshaping an existing skill. It names how skills decay, so you can say which one you see and pick its cure. Shorter skills stay relevant longer, because each line is cheaper to check.

## The goal

- **Single source of truth.** Each meaning lives in exactly one place, so a change in behaviour is a change in one place.
- **Relevance.** A line earns its place only while it bears on what the skill does. It loses relevance by never bearing on the task (exposition, or a branch that should sit in a reference file) or by going stale as the behaviour or the world it describes changes.

## Failure modes

- **No-op.** A line the model already obeys by default, so it costs tokens and says nothing. The test: does it change behaviour against the baseline? A relevant line can still be a no-op. A leading word too weak to beat the default (_be thorough_ when the agent is already thorough-ish) is a no-op too; the fix is a stronger word (_relentless_), not more words. Whether a line is a no-op depends on the model, so settle disagreements by running the skill, not by debate.
- **Case list.** Rules that enumerate situations ("decline a UI tweak, a library pick, a shipped PR…") instead of naming the principle that produces them. Each new failure adds a case and the list never closes. Name the principle, move the cases into evals, and keep a hard rule only for a failure the principle doesn't fix.
- **Duplication.** One meaning in more than one place. Costs maintenance and tokens, and makes the meaning look more important than it is.
- **Sediment.** Stale layers that settle because adding feels safe and removing feels risky. The default fate of any skill nobody prunes.
- **Sprawl.** A skill too long even when every line is live and unique. Move reference material behind a pointer, and split by branch or by sequence so each path carries only what it needs.
- **Premature completion.** The agent ends a step before it is done, its attention slipping to _being done_. First sharpen the completion criterion. Only if it is irreducibly fuzzy and you see the rush, split the skill so the later steps are out of sight until this one is finished.
