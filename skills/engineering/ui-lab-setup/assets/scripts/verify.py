#!/usr/bin/env python3
"""Hold the judge to its screens, then write report.md.

    verify.py <judge folder>    # reads expectations.md, results.json, screens/*.txt; exits 1 unless all pass

The lab, not the judge, decides here: a quote not found on the screen it names is rejected and fails its check; See
and Absent lines are checked against their screen directly, whatever the judge said; an Expect or Never that passes
with no quote fails; a line of expectations.md with no check fails. Whitespace is collapsed before matching.
"""
import json
import re
import sys
from pathlib import Path

KINDS = ("Expect", "Never", "See", "Absent")


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


LINE = re.compile(r"^(?:[-*]\s+)?(Expect|Never|See|Absent)\s*(\([^)]*\))?:\s*(.+)")


def expected_lines(md):
    """({title: [(kind, line)]}, [problems]) from expectations.md. A line may be a bullet ("- Expect: ...")."""
    out, problems, title = {}, [], None
    for raw in md.splitlines():
        if raw.startswith("## "):
            title = raw[3:].strip()
            if title != "Before":
                out.setdefault(title, [])
            continue
        m = LINE.match(raw.strip())
        if not m:
            continue
        if title is None or title == "Before":
            problems.append(f"a check outside an expectation is never judged: {raw.strip()!r} (move it under a ## heading)")
        else:
            out[title].append((m.group(1), m.group(3).strip()))
    if not any(out.values()):
        problems.append("expectations.md has no Expect, Never, See or Absent line under a ## heading")
    return out, problems


def main(folder):
    folder = Path(folder)
    screens = {p.stem: norm(p.read_text(encoding="utf-8")) for p in (folder / "screens").glob("*.txt")}
    wanted, problems = expected_lines((folder / "expectations.md").read_text(encoding="utf-8"))
    try:
        results = json.loads((folder / "results.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        results = {"expectations": [], "lost": [f"no readable results.json: {e}"]}
    by_title = {e.get("title", "").strip(): e for e in results.get("expectations", [])}

    report, failed = [], 0
    for title, lines in wanted.items():
        e = by_title.get(title, {})
        checks = list(e.get("checks", []))
        rows = []
        for kind, line in lines:
            # The judge's check for this line: same kind, and its line text matches (or the next unused of that kind).
            c = next((c for c in checks if c.get("kind") == kind and norm(c.get("line", "")) == norm(line)), None) \
                or next((c for c in checks if c.get("kind") == kind), None)
            if c:
                checks.remove(c)
            verdict, notes, quotes, screen = "fail", [], [], ""
            if not c:
                notes.append("no check from the judge")
            else:
                verdict = c.get("verdict", "fail")
                screen = c.get("screen", "")
                quotes = c.get("quotes", []) or []
                shown = screens.get(screen)
                if shown is None:
                    verdict, notes = "fail", notes + [f"no screen named {screen!r}"]
                elif kind in ("See", "Absent"):
                    text = norm(line.strip().strip('"„”'))
                    there = text in shown
                    verdict = "pass" if there == (kind == "See") else "fail"
                    notes.append(f"lab checked: {'on' if there else 'not on'} screen")
                else:
                    missing = [q for q in quotes if norm(q) not in shown]
                    if missing:
                        verdict = "fail"
                        notes += [f"rejected quote, not on {screen}: {q!r}" for q in missing]
                    elif verdict == "pass" and not quotes:
                        verdict, notes = "fail", notes + ["passed with no quote"]
            failed += verdict != "pass"
            mark = {"pass": "✅", "fail": "❌"}.get(verdict, "⚠️")
            rows.append(f"- {mark} **{kind}:** {line}" + (f" — screen `{screen}`" if screen else "")
                        + "".join(f"\n  > {q}" for q in quotes)
                        + "".join(f"\n  - _{n}_" for n in notes))
        report.append(f"## {title}\n\nI tried {e.get('tried', '—')}, expected {e.get('expected', '—')}, "
                      f"got {e.get('got', '—')}.\n\n" + "\n".join(rows))

    total = sum(len(v) for v in wanted.values())
    ok = failed == 0 and not problems
    head = f"# Lab report\n\n**{'PASS' if ok else 'FAIL'}**: {total - failed} of {total} checks pass.\n" \
        + "".join(f"\n- ❌ {p}" for p in problems) + ("\n" if problems else "")
    lost = [l for l in results.get("lost", []) if l]
    tail = "\n## Where the judge got lost\n\n" + "\n".join(f"- {l}" for l in lost) + "\n" if lost else ""
    (folder / "report.md").write_text(head + "\n" + "\n\n".join(report) + "\n" + tail, encoding="utf-8")
    print(head.strip().splitlines()[2])
    for p in problems:
        print(f"  {p}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
