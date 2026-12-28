---
name: visual-language
description: Holds the user's own visual languages and draws in them. Use when the user asks for their style or look, or wants to add or change one. Not for how an explanation or page should look otherwise; use explain.
---

# Visual language

Left alone, an agent invents a new look for every page, so nothing the user makes looks like it came from one place.

A language is a folder in `languages/`: a `LANGUAGE.md` with what each mark means, and the files that draw it. **Meaning first, looks second:** a colour or stroke that means "written" in one page means it in all of them.

| Language | For |
|---|---|
| [sketch](languages/sketch/LANGUAGE.md) (default) | maps of how things connect, with no set order: who reads and writes what |
| [pencil](languages/pencil/LANGUAGE.md) | illustrations from an image model: post graphics, portraits |

## Use one

1. A project's own design system wins inside that project's product. Otherwise use the language the user names, else the one whose job fits, else the default. One page speaks one language.
2. Read its `LANGUAGE.md` and inline its files as they are. Don't retype the colours or redraw the marks from memory: copies drift.
3. Need a mark it doesn't have? Build it from the existing ones, and tell the user what you added. It joins the language only on their yes.

## Change one

The user's taste is the only authority here, so record it in their words. When they say what they like or dislike, propose the smallest edit to `LANGUAGE.md` or its files, show it on a real page, and write it after a yes. Add it to **Precedents** with the date, including what was rejected.

A new language needs a job the existing ones do badly, not just a different mood.
