# Sketch

Obsidian's graph drawn by an Excalidraw hand: a dark or white canvas, things you can grab, notes that open beside them.

## Draw a map or a flow

Write the content as JSON and build the page. Don't write a canvas, panel or key of your own.

```sh
node <this folder>/build.mjs data.json page.html
```

```json
{ "title": "How the job queue works", "sub": "One line under the title.",
  "words": { "thing": "table", "things": "Tables", "actor": "service", "actors": "Services" },
  "nodes": [
    { "id": "worker", "kind": "actor", "name": "worker", "note": "Runs one job at a time." },
    { "id": "results", "kind": "thing", "name": "results", "unknown": "The docs don't say who reads it." },
    { "id": "alerts", "kind": "actor", "name": "alerting", "absent": true } ],
  "links": [ { "from": "worker", "to": "results", "kind": "writes", "label": "success", "what": "saves the output", "source": "src/worker.js:12" } ],
  "missing": [ { "from": "results", "to": "alerts", "title": "Nobody hears about it", "why": "…", "by": "source" } ] }
```

- `from` is always the actor and `to` the thing, for `reads` too; the build turns the arrow round. `calls` joins any two.
- `label` is a condition or a few words along the arrow. `what` and `source` show in the side panel.
- `fleeting: true` on a thing that disappears; `given: true` on one that comes from outside, so having no writer is normal.
- `groups` at the top (`{ "id", "name", "note", "details": [{ "title", "text" }] }`) and on nodes (`{ "id", "about", "quote", "source" }`) add a view that lists every node in full under each of its groups; clicking a group opens its note. The list shows the first sentence of the first detail; leave its `title` empty to open the note with it. `words.groups` names it.
- `"singles": true` at the top also curls an actor with only one tie. For maps where a single tie is worth noticing; in a plain flow it reads as a fault.
- `x` and `y` on every node fix the layout, for a flow with an obvious order. Then nothing moves by itself. Otherwise the build finds one and the page is alive: links pull, the rest pushes apart, and a Forces panel tunes it; `--layout file.json` keeps it between builds.
- The build works out what hangs loose and prints it. Read that list: it is either a finding or a link you forgot.

## Draw anything else

Any other page (an explainer, a before/after, a step-through) takes at least the colours: put `<!-- palette -->` in its `<head>`, run `node <this folder>/palette.mjs --into page.html`, and colour everything with the `var(--…)` names it adds, never hex codes of your own, keeping each colour's meaning from the table below. For the handwriting and shapes too, inline `sketch.css` and `sketch.js` and copy the font lines from `build.mjs`. `sketch.line`, `ellipse`, `rect`, `hatch`, `arrow`, `head` and `curl` return SVG path data. Pass a stable `seed` per element, or shapes twitch on every redraw. The handwriting (Excalifont, with Polish letters) is under the OFL 1.1: `excalifont-OFL.txt`.

## What each mark means

| Mark | Means |
|---|---|
| Hatched ellipse, violet | a **thing that lasts**: a file, a record, an artifact |
| Handwritten label with no box, orange | something that **acts**: a skill, a person, a process |
| Orange arrow, thick | **writes** |
| Grey arrow, thin | **reads** |
| Dotted grey | **calls** directly |
| Red dashes | **missing**, and should exist. Set `by` to `source` only when the source says so; otherwise the page marks it as a suggestion |
| Small grey handwriting on an arrow | **when** or **on what condition** |
| Dashed outline, faded | **named but not there**: violet for a thing, orange for an actor |
| Loose curl | **tied to nothing** at that end |
| Loose curl with a ? | **nobody has said** what is at that end. Not the same as nothing |

Arrows follow the information: a write points at the thing, a read points at the reader.

## Layout

- The canvas is the page. Title, controls and details float over it as islands; nothing is stacked in a long scroll.
- Drag, pan and zoom. Pointing at one item fades what isn't connected to it. Clicking opens its note in the side panel, with links both ways.
- **Show the orphans.** Whatever connects to nothing stays on the canvas and is easy to find; it is often the finding.
- Handwriting for what is on the canvas and for titles. The system font for reading text, monospace for paths.
- Roughness is for shapes, never for text or position: labels stay level and don't overlap.

## Precedents

- 2026-12-25. Liked: artifacts kept apart from skills, artifacts as knots and skills as strings, showing what reads and writes, hunting for missing threads.
- 2026-12-25. Rejected: an indigo cloth page with stitched lines, solid circles and boxed labels; a map that left out orphans. Asked for instead: "sth of mixed obsidian and excalidraw".
- 2026-12-25. The redrawn skill map, on a dotted canvas with handwriting, violet things and orange actors: "It feels awesome".
- 2026-12-25. A group that named some members in small grey text after "also": rejected, "list everything instead".
- 2026-12-25. A frozen map with lines under the names: "Let's support gravitational force like in obsidian so we can make it a bit more readable".
