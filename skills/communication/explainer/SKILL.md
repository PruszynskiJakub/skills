---
name: explainer
description: Draws a system, flow, code change, plan or concept as one self-contained, designed, interactive HTML page, then opens it. Use when the user asks to diagram, draw, visualize or "show me how X works". Not for plain-language text; use layman-terms.
---

# Explainer

Prose flattens structure, and a generic box-and-arrow chart is prose with borders: correct, forgettable, and the reader still rebuilds the model alone. The goal is a page someone would want to send to a colleague, where the picture itself teaches. Accuracy is the floor; craft is the job.

## Think first

1. **The one question.** Write the single question the page answers ("how does a request reach the queue?", "what does this PR change?"). If you can't, ask; don't draw a tour of everything.
2. **Evidence, not memory.** Read the code, diff or docs behind every part you draw. A wrong diagram looks more authoritative than wrong prose. Mark inferences as inferences, and when docs and code disagree, show the code and say so on the page.
3. **Pick the mental model, then the analogy.** The mental model is the structure the page teaches (a state machine, a pipeline with a failure path, a bottleneck, a feedback loop, layers, a contract, a before/after). Choose it by the question the reader is asking, and by behaviour: it must fail the way the system fails, and its own elements must be what you draw. Then, only if it speeds recognition, add one familiar analogy (a conveyor belt, lives in a game) and say in one line where it stops fitting, since an analogy with no edge becomes a false claim. Options and where each analogy breaks: [references/models.md](references/models.md). Boxes and arrows with no model behind them are the fallback.
4. **Reader.** A newcomer gets fewer parts, business words and a story; a maintainer gets file paths and edge cases. Open with a two-sentence answer to the question above all diagrams.

## The five-second test

Before building, write the one sentence a reader should walk away with, then check the design delivers it without reading anything else: a glance at the headline and the main picture must be enough. Everything else is optional depth, revealed on demand. If the point needs a legend, a paragraph or a second diagram to land, the mental model or the layout is wrong. Few things, large, with the answer visibly *happening* (an item travels, a counter drains, a branch lights up) beats many things, small, labelled.

## Make it worth opening

- **Choose a direction and commit.** Pick a distinct look that suits the subject (editorial and typographic, blueprint, terminal, paper-and-ink, playful, dense dashboard) and carry it through type, color, spacing and shape. Use the project's own palette and fonts when it has them; otherwise pick a deliberate pairing, not system defaults and not a grey-and-blue template. Two reports on different subjects should not look alike.
- **Let the reader play.** The best explanations are explorable: step through a flow with next/previous, click a node to reveal its code and `path:line`, toggle before/after, scrub a request along its path, hover to trace dependencies, flip a failure switch and watch the path change. Animate along the flow so direction and order are felt, not read. Use motion for meaning (order, cause, change), never as decoration, and respect `prefers-reduced-motion`.
- **Guide the eye.** One focal diagram, large, with a clear reading order; supporting detail progressively disclosed (`<details>`, side panels, hover). Big confident type for the answer, small precise type for evidence. Break the grid when it helps. White space is a tool.
- **Name things for real.** Labels are the system's own names, not "Service A". Color encodes meaning and is explained once; never color alone.
- **Ground it.** Non-obvious claims link to `path:line` or say where they came from. A short "not covered / unsure" note beats false completeness.

## Hard requirements

- **One file**, `explainer-<topic>.html`: inline CSS, JS for interaction, and SVG or HTML/CSS for the drawing, no CDN, no build step, no network, so it opens from disk and can be attached. Hand-built markup gives more control than any library.
- Works in light and dark (`prefers-color-scheme`), at phone width, and without JS showing at least the static diagram and the summary.
- Text inside diagrams stays legible (14px or more), and nothing clips or overlaps.

## Deliver

Write the file to the scratchpad or the user's stated location, not into the repo unless asked, and open it (`open` on macOS, `xdg-open` on Linux). If a browser tool is available, look at it at desktop and phone width, click through the interactions, and fix what looks off before reporting; judge it as a designer would, not just for errors. Reply with the path, the question it answers, the mental model it uses (and the analogy, if any), and anything inferred rather than verified, in a few lines.
