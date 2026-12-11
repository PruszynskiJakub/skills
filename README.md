# skills

Personal collection of agent skills. Installable with [`npx skills`](https://github.com/vercel-labs/skills) and as a Claude Code plugin marketplace.

## Install

### Any agent (Claude Code, Cursor, Codex, …) via `npx skills`

```bash
# list skills in this repo
npx skills add PruszynskiJakub/skills --list

# install all / one
npx skills add PruszynskiJakub/skills
npx skills add PruszynskiJakub/skills --skill example-skill
```

### Claude Code marketplace

```
/plugin marketplace add PruszynskiJakub/skills
/plugin install pruszynski-skills@pruszynski-skills
```

## Layout

```
.claude-plugin/
  marketplace.json   # marketplace catalog (Claude Code)
  plugin.json        # plugin manifest; skills/ is auto-discovered
skills/
  <category>/        # e.g. productivity
    <skill-name>/
      SKILL.md       # frontmatter: name, description
      ...            # optional scripts / references
```

## Adding a skill

1. Create `skills/<category>/<skill-name>/SKILL.md` with `name` and `description` frontmatter.
2. Commit and push — both `npx skills` and the marketplace pick it up from `skills/`.
   For a **new category**, also add `"./skills/<category>"` to the `skills` array of the plugin in `.claude-plugin/marketplace.json` (Claude Code only scans one level below each listed path).
3. Bump `version` in `.claude-plugin/plugin.json` and `marketplace.json` so Claude Code users receive the update.

## License

MIT
