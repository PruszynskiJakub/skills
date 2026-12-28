# A client's project

The user works for the client: the client owns the code, and the hours are billed. Three things can be missing, and each has an owner. This skill checks and writes what is particular to this client; the per-person setup belongs to the user and to the setup skills.

## Ask

Ask only what the plan's answers left open:

1. **Whose repos?** Usually the client's: then the hub rules for members you don't own apply (see [hub.md](hub.md), "Member repos").
2. **Billed how?** Hourly, a fixed fee, or not billed. Not billed: skip hours and invoicing.
3. **Where do the hours go?** The time-tracking provider and, per repo, the service or budget the work is logged under. Read the services with the `report` skill's read-only commands when the provider is configured; otherwise ask.
4. **Does the client's code need a fence?** Tokens that can push to the client, or rules saying agents must not hold them, call for an enclave.

## Hours, as a routine for agents

**In a hub only.** The hub is the user's own repo, so it may say where each member's hours go. In the hub's `AGENTS.md`, under `## Time tracking` in `setup-productivity`'s format, add one `Folders` line per billed member:

```markdown
Folders:
- api -> productive: Acme API maintenance
- web -> productive: Acme frontend
```

and one line under `## Working across repos`: "When a task is done, propose its time entry with the `report` skill, for the folder you worked in." Agents propose; the user files. `report` files nothing without a yes, and this line must not say otherwise.

No `## Time tracking` section yet: the provider, its login and its default are per person. Put "run `/setup-productivity`" in the plan and add the `Folders` lines after it.

**Working directly in the client's repo:** write nothing about hours there. It is tracked in the client's repo and would leak the user's billing into it. Say so in the plan, and leave hours to the user.

## Invoicing

The invoicing provider and taxes are per person (`setup-finance`). Per client, only the customer matters: check with the `get-paid` skill's read-only `customers` command that it exists, matched exactly. Missing: tell the user to add it in the invoicing system. Never create or invoice anything from here.

## The enclave

When the client's code needs a fence, put "set up an enclave with `project-enclave`" in the plan, naming the home repo (the hub, if there is one). That skill reads the repo, asks its own questions and needs its own yes for the sandbox and its secrets. Write the `AGENTS.md` first, so it can read it.
