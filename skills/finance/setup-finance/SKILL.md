---
name: setup-finance
description: Configures the finance skills for a project or machine — picks each skill's provider, checks credentials, and records the choice. Use once, or when adding or switching a provider for invoicing or any other finance skill.
disable-model-invocation: true
---

# Setup finance

Writes one section per configurable finance skill to `AGENTS.md` (or `CLAUDE.md` if
that is what the project uses; the user's global memory file for a personal setup), so
each skill knows where to go. Keep everything else in the file untouched.

## Configurable skills

| Skill | Section | Fields |
|---|---|---|
| `get-paid` | `## Invoicing` | `Provider`, `Archive` (where saved PDFs go, e.g. a Drive folder, or "current directory"; the only thing the provider cannot tell you), `Rules` (optional, per customer: project to product, where extra costs are listed, steps after sending, a yearly revenue limit; or the path of a private file that holds them), `Costs script` (optional: path of the user's private script, when extra costs follow rules; see below) |

| `get-paid` (take-home and tax questions) | `## Taxes` | `Regime` (e.g. liniowy 19%, skala, ryczałt <rate>), `VAT` (payer or exempt), `ZUS` (which contributions, and the monthly amounts if fixed), `Health` (how the health contribution is calculated) |

A new finance skill with `providers/` adds a row here; nothing else in this file changes.

## For each skill

Tell the user which skills are listed and let them skip any. Then, for each:

1. List the folders in the skill's `providers/` directory. Ask which one the user uses.
   If theirs is missing, explain that a provider is a `PROVIDER.md` plus optional script
   (see "Adding a provider" in that skill) and offer to write one.
2. Read that provider's `PROVIDER.md` and check its environment variables are set,
   without printing their values. Tell the user which are missing and where to export
   them.
3. Run the provider's `whoami` to confirm the login works.
4. Ask for the remaining fields, then add or replace the section. `## Taxes` has no
   provider: skip steps 1–3 and ask for its fields directly. Record only what the user
   states, with the rates they give; never fill a rate in from memory, because they change
   every year. Skipping it is fine; the `get-paid` skill then asks when a tax question comes up.

## Extra costs with rules

If the user's invoice carries extra costs with limits, purchase documents or a sheet, offer to build
their costs script. Follow [references/costs-script.md](references/costs-script.md): collect the
rules, write the script, prove it on closed months, and seal it after the user accepts it.

## What the sections look like

```markdown
## Invoicing

Provider: <name>
Archive: <location>
```

```markdown
## Taxes

Regime: <e.g. liniowy 19%>
VAT: <payer | exempt>
ZUS: <contributions and amounts>
Health: <how calculated>
```
