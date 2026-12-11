---
name: setup-invoicing
description: Configures which invoicing provider the invoice skill uses and checks its credentials. Use once per project or machine, or when the user wants to switch invoicing provider.
disable-model-invocation: true
---

# Setup invoicing

Writes one section to `AGENTS.md` (or `CLAUDE.md` if that is what the project uses; the
user's global memory file for a personal setup) so the `invoice` skill knows where to go.

1. List the folders in the `invoice` skill's `providers/` directory. Ask which one the
   user bills through. If theirs is missing, explain that a provider is a
   `PROVIDER.md` plus optional script (see "Adding a provider" in the `invoice` skill)
   and offer to write one.
2. Read that provider's `PROVIDER.md` and check its environment variables are set,
   without printing their values. Tell the user which are missing and where to export
   them.
3. Run the provider's `whoami` to confirm the login works.
4. Add or replace the section, keeping anything else in the file untouched:

```markdown
## Invoicing

Provider: <name>
Archive: <where saved PDFs go, e.g. a Drive folder, or "current directory">
```

Ask for the archive location; it is the only thing the provider cannot tell you.
