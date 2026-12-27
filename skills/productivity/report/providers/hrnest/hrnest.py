#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<1.0", "playwright==1.62.0"]
# ///
"""hrnest.py - a small CLI over the HRnest web panel (app.hrnest.io).

The official REST API at api.hrnest.io rejects these credentials and has no
endpoint that creates a finished worktime entry anyway, so this talks to the
same endpoints the panel's own JavaScript uses, authenticated with a session
cookie obtained through a real browser.

Credentials come from the environment and nowhere else:
  HRNEST_PANEL_LOGIN     panel login
  HRNEST_PANEL_PASSWORD  panel password
With neither set the login opens a visible window and waits for a human; with
no terminal attached that is exit 3 instead.

State lives in ./.hrnest/ - the directory the script is run from. It holds the
session cookies and the employee id, a few kilobytes, and it ignores itself in
git. The Chromium profile is temporary and removed on the way out.

Writing is a dry run unless --confirm is given, and only ever touches today:
HRnest locks past days, and unlocking one is a conversation with HR.

Playwright is pinned so it asks for the Chromium revision already in the local
cache; the browser is only launched when the session needs renewing.
"""

from __future__ import annotations

import argparse
import calendar
import json
import os
import re
import shutil
import sys
import tempfile
from datetime import date, datetime
from pathlib import Path

import httpx

BASE = "https://app.hrnest.io"
PAGE = f"{BASE}/registertimemonthly"
ITEMS = f"{BASE}/registertimemonthly/executionitems"
SAVE = f"{BASE}/registertimemonthly/executionrealwork"

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36")

TOKEN_RE = re.compile(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', re.I)
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
OPERATOR_RE = re.compile(rf"operatorId:\s*'({UUID})'", re.I)
SWITCH_COOKIE_RE = re.compile(rf"_HRnestNewDashboardSwitch-({UUID})$")
HHMM_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")
LOGIN_MARKERS = ("/account/logon", "/account/signin", "/login")

# Exit codes, so a caller can branch without reading prose. 3 and 4 carry the
# same meaning as in the productive skill: configuration, and a refusal that is
# a question for the user rather than an obstacle to route around.
EXIT_OK = 0
EXIT_ERROR = 1      # panel or network failure
EXIT_INPUT = 2      # bad argument
EXIT_CONFIG = 3     # environment not set up
EXIT_REFUSED = 4    # the day is closed for editing
EXIT_LOGIN = 5      # session dead, renewing it failed

STATE_DIRNAME = ".hrnest"

MONTHS = ("styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec",
          "sierpień", "wrzesień", "październik", "listopad", "grudzień")
WEEKDAYS = ("pon", "wt", "śr", "czw", "pt", "sob", "ndz")


class CliError(Exception):
    def __init__(self, message: str, code: int = EXIT_ERROR):
        super().__init__(message)
        self.code = code


# ----------------------------------------------------------------- state

def state_dir() -> Path:
    """./.hrnest/, created on demand and set to ignore itself in git."""
    path = Path.cwd() / STATE_DIRNAME
    path.mkdir(mode=0o700, exist_ok=True)
    try:
        path.chmod(0o700)
    except OSError:
        pass
    ignore = path / ".gitignore"
    if not ignore.exists():
        ignore.write_text("*\n", encoding="utf-8")
    return path


def _write_private(path: Path, text: str) -> None:
    path.write_text(text, encoding="utf-8")
    path.chmod(0o600)


def load_cookies() -> dict[str, str] | None:
    path = state_dir() / "cookies.json"
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(raw, list) or not raw:
        return None
    return {c["name"]: c["value"] for c in raw if "name" in c and "value" in c}


def save_cookies(cookies: list[dict]) -> None:
    _write_private(state_dir() / "cookies.json", json.dumps(cookies, indent=2))


def cookies_age() -> str | None:
    path = state_dir() / "cookies.json"
    if not path.exists():
        return None
    return datetime.fromtimestamp(path.stat().st_mtime).strftime("%d.%m %H:%M")


def load_state() -> dict:
    path = state_dir() / "state.json"
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return raw if isinstance(raw, dict) else {}


def remember_employee(employee_id: str) -> None:
    state = load_state()
    state["employee_id"] = employee_id
    _write_private(state_dir() / "state.json", json.dumps(state, indent=2))


# ----------------------------------------------------------------- session

def env_credentials() -> tuple[str, str]:
    return (os.environ.get("HRNEST_PANEL_LOGIN", "").strip(),
            os.environ.get("HRNEST_PANEL_PASSWORD", "").strip())


def _looks_logged_out(url: str) -> bool:
    low = url.lower()
    return any(marker in low for marker in LOGIN_MARKERS)


def _is_logout(resp: httpx.Response) -> bool:
    """A dead session answers with a redirect to the logon screen, or - on the
    XHR endpoints, which never redirect - with a bare 401/403."""
    if resp.status_code in (401, 403):
        return True
    if resp.status_code not in (301, 302, 303, 307, 308):
        return False
    return _looks_logged_out(resp.headers.get("location", ""))


def _check(resp: httpx.Response) -> None:
    if resp.status_code in (301, 302, 303, 307, 308):
        raise CliError(
            f"Panel przekierował na {resp.headers.get('location', '?')} "
            "— nie wiem, co z tym zrobić.", EXIT_ERROR)
    if resp.status_code >= 400:
        raise CliError(f"Panel zwrócił HTTP {resp.status_code}.", EXIT_ERROR)


class Session:
    """One live panel session, renewed at most once per run."""

    def __init__(self, timeout: float = 30.0, login_timeout: int = 180,
                 window: bool = False):
        self.timeout = timeout
        self.login_timeout = login_timeout
        self.window = window
        self._client: httpx.Client | None = None
        self._renewed = False
        self.renewed_this_run = False

    def _build(self, cookies: dict[str, str]) -> httpx.Client:
        return httpx.Client(
            cookies=cookies,
            timeout=self.timeout,
            follow_redirects=False,   # a redirect means logout; we want to see it
            headers={
                "user-agent": UA,
                "x-requested-with": "XMLHttpRequest",
                "origin": BASE,
                "referer": PAGE,
            },
        )

    def client(self) -> httpx.Client:
        if self._client is None:
            cookies = load_cookies()
            if cookies is None:
                self.log_in()
                cookies = load_cookies()
                if cookies is None:
                    raise CliError("Logowanie nie zostawiło żadnych ciasteczek.",
                                   EXIT_LOGIN)
            self._client = self._build(cookies)
        return self._client

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        resp = self.client().request(method, url, **kwargs)
        if not _is_logout(resp):
            _check(resp)
            return resp
        if self._renewed:
            raise CliError(
                "Sesja panelu wygasła, a ponowne logowanie jej nie odzyskało.",
                EXIT_LOGIN)
        self._renewed = True
        self.close()
        self.log_in()
        self._client = None
        resp = self.client().request(method, url, **kwargs)
        if _is_logout(resp):
            raise CliError(
                "Panel wyrzuca na ekran logowania mimo świeżej sesji.", EXIT_LOGIN)
        _check(resp)
        return resp

    def log_in(self) -> None:
        """Renew the session in a real browser, on a throwaway profile."""
        login, password = env_credentials()
        headed = self.window or not (login and password)

        if headed and not (login and password) and not sys.stdin.isatty():
            raise CliError(
                "Brak HRNEST_PANEL_LOGIN i HRNEST_PANEL_PASSWORD, a bez terminala "
                "nie mam jak poprosić o ręczne zalogowanie.\n"
                "Ustaw obie zmienne w środowisku — skrypt nie zapisuje haseł na dysk.",
                EXIT_CONFIG)

        try:
            from playwright.sync_api import TimeoutError as PWTimeout
            from playwright.sync_api import sync_playwright
        except ImportError as exc:   # pragma: no cover - uv installs it
            raise CliError(f"Brak Playwrighta: {exc}", EXIT_LOGIN) from exc

        profile = Path(tempfile.mkdtemp(prefix="hrnest-profile-"))
        cookies: list[dict] = []
        employee: str | None = None
        try:
            with sync_playwright() as pw:
                try:
                    ctx = pw.chromium.launch_persistent_context(
                        user_data_dir=str(profile),
                        headless=not headed,
                        viewport={"width": 1280, "height": 900},
                    )
                except Exception as exc:
                    raise CliError(
                        f"Nie mogę uruchomić Chromium: {exc}\n"
                        "Jeśli brakuje przeglądarki: "
                        "uv run --with playwright==1.62.0 playwright install chromium",
                        EXIT_LOGIN) from exc

                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                page.goto(PAGE, wait_until="domcontentloaded")

                if _looks_logged_out(page.url):
                    if login and password:
                        print(f"  loguję jako {login}", file=sys.stderr)
                        page.fill("#UserName", login)
                        page.fill("#Password", password)
                        if page.locator("#RememberMe").count():
                            page.check("#RememberMe")
                        page.click("button[type=submit][name=btn]")
                    else:
                        print("  brak danych w środowisku — zaloguj się w oknie, czekam…",
                              file=sys.stderr)
                    try:
                        for _ in range(self.login_timeout * 5):
                            page.wait_for_timeout(200)
                            if not _looks_logged_out(page.url):
                                break
                            err = _login_error(page)
                            if err:
                                ctx.close()
                                raise CliError(f"Logowanie nie doszło do skutku: {err}", EXIT_LOGIN)
                        if _looks_logged_out(page.url):
                            raise PWTimeout("Timeout waiting for login")
                    except PWTimeout:
                        problem = _login_error(page)
                        ctx.close()
                        raise CliError(
                            f"Logowanie nie doszło do skutku: {problem}" if problem
                            else "Logowanie nie doszło do skutku (upłynął czas).",
                            EXIT_LOGIN)

                cookies = ctx.cookies(BASE)
                employee = _employee_from(cookies, page.content())
                ctx.close()
        finally:
            shutil.rmtree(profile, ignore_errors=True)

        if not cookies:
            raise CliError("Przeglądarka nie oddała żadnych ciasteczek.", EXIT_LOGIN)
        save_cookies(cookies)
        if employee:
            remember_employee(employee)
        self.renewed_this_run = True

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None


def _login_error(page) -> str | None:
    for sel in (".validation-summary-errors", ".field-validation-error", ".alert-danger"):
        loc = page.locator(sel)
        if loc.count():
            text = " ".join(loc.all_inner_texts()).strip()
            if text:
                return re.sub(r"\s+", " ", text)
    return None


def _employee_from(cookies: list[dict], html: str) -> str | None:
    """The employee uuid, from a cookie if present, otherwise from the page."""
    for cookie in cookies:
        match = SWITCH_COOKIE_RE.match(cookie.get("name", ""))
        if match:
            return match.group(1)
    match = OPERATOR_RE.search(html)
    return match.group(1) if match else None


def employee_id(session: Session) -> str:
    known = load_state().get("employee_id")
    if known:
        return str(known)
    resp = session.request("GET", PAGE)
    match = OPERATOR_RE.search(resp.text)
    if not match:
        raise CliError("Nie rozpoznaję identyfikatora pracownika na stronie panelu.",
                       EXIT_ERROR)
    remember_employee(match.group(1))
    return match.group(1)


# ----------------------------------------------------------------- reading

def fetch_month(session: Session, year: int, month: int) -> list[dict]:
    resp = session.request("POST", ITEMS, data={
        "sort": "", "group": "", "filter": "",
        "Filters.Year": str(year),
        "Filters.Month": str(month),
        "Filters.Employee": employee_id(session),
    })
    try:
        return resp.json().get("data", [])
    except ValueError as exc:
        raise CliError(f"Panel oddał coś, co nie jest JSON-em: {exc}", EXIT_ERROR) from exc


def day_row(session: Session, when: date) -> dict:
    wanted = when.strftime("%Y%m%d")
    for row in fetch_month(session, when.year, when.month):
        if row.get("dayIdentifier") == wanted:
            return row
    raise CliError(f"Panel nie zna dnia {when.strftime('%d.%m.%Y')}.", EXIT_ERROR)


# ----------------------------------------------------------------- writing

def _flag(value: object) -> str:
    return "true" if value else "false"


def _blank(value: object) -> str:
    return "" if value is None else str(value)


def build_form(row: dict, start: str, end: str, break_min: int, note: str,
               employee: str, token: str) -> dict[str, str]:
    """The whole state of the day, with only the hours swapped.

    The panel does not accept a bare entry: it PATCHes the day as a unit, and
    fields like dayType, requests or timetable describe that specific day - a
    remote-work request, for instance. Making them up writes nonsense or hangs
    the entry off somebody else's request, so everything but the hours is
    echoed back exactly as it was read. That includes timetable.timeFm arriving
    as a full ISO timestamp: it looks careless, but this is the shape of the
    only request confirmed to work against the live panel.
    """
    day = datetime.strptime(row["day"], "%Y-%m-%dT%H:%M:%S")
    existing = row["realworks"][0] if row["realworks"] else {}

    form: dict[str, str] = {
        "sort": "", "group": "", "filter": "",
        "__RequestVerificationToken": token,
        "day": day.strftime("%d.%m.%Y %H:%M:%S"),
        "dayIdentifier": row["dayIdentifier"],
        # realworkId 0 starts a new entry; an existing id overwrites that entry
        "realworks[0].realworkId": str(existing.get("realworkId", 0) or 0),
        "realworks[0].workFrom": start,
        "realworks[0].workTo": end,
        "realworks[0].breakMinutes": str(break_min),
        "realworks[0].comment": note or "",
        "realworks[0].timeWorkedInMinutes": "0",   # the panel recomputes this
        "realworks[0].placeAddressId": _blank(existing.get("placeAddressId")),
        "realworks[0].employeeId": employee,
        "dayType": str(row["dayType"]),
        "editable": _flag(row["editable"]),
        "addable": _flag(row["addable"]),
        "projectEditable": _flag(row["projectEditable"]),
        "previousDayException": _flag(row["previousDayException"]),
        "isInTimetable": _flag(row["isInTimetable"]),
        "worktimeRegisterMode": str(row["worktimeRegisterMode"]),
    }

    for i, req in enumerate(row.get("requests") or []):
        form[f"requests[{i}].id"] = str(req.get("id", ""))
        form[f"requests[{i}].holidayName"] = _blank(req.get("holidayName"))
        form[f"requests[{i}].workHours"] = _blank(req.get("workHours"))
        form[f"requests[{i}].absencePeriod"] = _blank(req.get("absencePeriod"))
        form[f"requests[{i}].wholeDay"] = _flag(req.get("wholeDay"))

    # the panel repeats the first request under a second name
    first = (row.get("requests") or [{}])[0]
    if first:
        form["worktimeRequest.id"] = str(first.get("id", ""))
        form["worktimeRequest.holidayName"] = _blank(first.get("holidayName"))
        form["worktimeRequest.workHours"] = _blank(first.get("workHours"))
        form["worktimeRequest.absencePeriod"] = _blank(first.get("absencePeriod"))
        form["worktimeRequest.wholeDay"] = _flag(first.get("wholeDay"))

    timetable = row.get("timetable")
    if timetable:
        for key in ("timeFm", "timeTo"):
            form[f"timetable.{key}"] = _blank(timetable.get(key))
        form["timetable.breakMinutes"] = str(timetable.get("breakMinutes", 0) or 0)

    # with no "potential" the panel's own script mirrors the timetable
    potential = row.get("potential") or timetable
    if potential:
        for key in ("timeFm", "timeTo"):
            form[f"potential.{key}"] = _blank(potential.get(key))
        form["potential.breakMinutes"] = str(potential.get("breakMinutes", 0) or 0)

    return form


def antiforgery_token(session: Session) -> str:
    resp = session.request("GET", PAGE)
    match = TOKEN_RE.search(resp.text)
    if not match:
        raise CliError("Nie znalazłem tokenu antyforgery na stronie panelu.", EXIT_ERROR)
    return match.group(1)


# ----------------------------------------------------------------- formatting

def hhmm(value: str | None) -> str | None:
    """08:00:00 -> 08:00; anything unexpected comes back untouched."""
    if not value:
        return None
    return value[:5] if len(value) >= 5 else value


def duration(minutes: int | None) -> str:
    if not minutes:
        return "0h00"
    return f"{minutes // 60}h{minutes % 60:02d}"


def parse_hhmm(value: str, what: str) -> str:
    match = HHMM_RE.match(value.strip())
    if not match:
        raise CliError(
            f"{what} musi mieć postać HH:MM (dostałem {value!r}).", EXIT_INPUT)
    return f"{int(match.group(1)):02d}:{match.group(2)}"


def minutes_of(value: str) -> int:
    hours, mins = value.split(":")
    return int(hours) * 60 + int(mins)


def parse_month(value: str | None) -> tuple[int, int]:
    if not value:
        today = date.today()
        return today.year, today.month
    try:
        when = datetime.strptime(value.strip(), "%Y-%m")
    except ValueError as exc:
        raise CliError(f"Miesiąc podaje się jako RRRR-MM (dostałem {value!r}).",
                       EXIT_INPUT) from exc
    return when.year, when.month


def day_view(row: dict) -> dict:
    """One row boiled down to what a human or a caller actually wants."""
    when = datetime.strptime(row["day"], "%Y-%m-%dT%H:%M:%S").date()
    work = row["realworks"][0] if row.get("realworks") else {}
    requests = row.get("requests") or []
    return {
        "date": when.isoformat(),
        "weekday": WEEKDAYS[when.weekday()],
        "from": hhmm(work.get("workFrom")),
        "to": hhmm(work.get("workTo")),
        "break_minutes": work.get("breakMinutes") or 0,
        "worked_minutes": work.get("timeWorkedInMinutes") or 0,
        "comment": work.get("comment") or "",
        "realwork_id": work.get("realworkId"),
        "editable": bool(row.get("editable")),
        "addable": bool(row.get("addable")),
        "scheduled": bool(row.get("timetable")),
        "request": (requests[0].get("holidayName") or "") if requests else "",
        "today": when == date.today(),
    }


# ----------------------------------------------------------------- commands

def cmd_show(session: Session, args) -> int:
    year, month = parse_month(args.month)
    days = [day_view(row) for row in fetch_month(session, year, month)]

    if args.json:
        total = sum(d["worked_minutes"] for d in days)
        print(json.dumps({"month": f"{year}-{month:02d}", "days": days,
                          "worked_minutes": total}, ensure_ascii=False, indent=2))
        return EXIT_OK

    # one request covering every day of the month is context, not a per-day mark
    names = {d["request"] for d in days if d["request"]}
    blanket = (next(iter(names)) if len(names) == 1 and days
               and all(d["request"] for d in days) else None)

    print(f"{MONTHS[month - 1]} {year}")
    if blanket:
        print(f"  wniosek na cały miesiąc: {blanket}")
    total = 0
    logged = 0
    for day in days:
        stamp = datetime.fromisoformat(day["date"]).strftime("%d.%m")
        if day["from"]:
            hours = f'{day["from"]}-{day["to"]}'
            total += day["worked_minutes"]
            logged += 1
            worked = duration(day["worked_minutes"])
        else:
            hours = "—" if day["scheduled"] else "wolne"
            worked = ""
        marks = []
        if day["today"]:
            marks.append("dziś")
        if day["editable"] or day["addable"]:
            marks.append("otwarty")
        if day["request"] and day["request"] != blanket:
            marks.append(day["request"])
        if day["break_minutes"]:
            marks.append(f'przerwa {day["break_minutes"]} min')
        tail = f'  ({", ".join(marks)})' if marks else ""
        print(f'  {stamp} {day["weekday"]:<4}{hours:<14}{worked:<7}{tail}'.rstrip())
    print(f"razem {duration(total)} w {logged} dniach")
    return EXIT_OK


def cmd_status(session: Session, args) -> int:
    today = date.today()
    row = day_row(session, today)
    day = day_view(row)
    state = {
        "session": "renewed" if session.renewed_this_run else "alive",
        "cookies_saved": cookies_age(),
        "employee_id": load_state().get("employee_id"),
        "state_dir": str(state_dir()),
        "today": day,
    }
    if args.json:
        print(json.dumps(state, ensure_ascii=False, indent=2))
        return EXIT_OK

    print("sesja:     " + ("odnowiona przed chwilą" if session.renewed_this_run
                           else f'żywa (ciasteczka z {state["cookies_saved"]})'))
    print(f'pracownik: {state["employee_id"]}')
    print(f'stan:      {state["state_dir"]}')
    stamp = today.strftime("%d.%m.%Y")
    if day["from"]:
        print(f'dziś {stamp} ({day["weekday"]}): {day["from"]}-{day["to"]}, '
              f'przerwa {day["break_minutes"]} min, {duration(day["worked_minutes"])}')
    else:
        print(f'dziś {stamp} ({day["weekday"]}): brak wpisu')
    print("dzień:     " + ("otwarty do edycji"
                           if day["editable"] or day["addable"] else "zamknięty"))
    if day["request"]:
        print(f'wniosek:   {day["request"]}')
    return EXIT_OK


def cmd_log(session: Session, args) -> int:
    start = parse_hhmm(args.start, "--from")
    end = parse_hhmm(args.end, "--to")
    if minutes_of(end) <= minutes_of(start):
        raise CliError(f"--to ({end}) musi być późniejsze niż --from ({start}).",
                       EXIT_INPUT)
    if args.break_minutes < 0:
        raise CliError("--break nie może być ujemne.", EXIT_INPUT)
    span = minutes_of(end) - minutes_of(start)
    if args.break_minutes >= span:
        raise CliError(
            f"Przerwa {args.break_minutes} min nie mieści się w {duration(span)} pracy.",
            EXIT_INPUT)

    today = date.today()
    row = day_row(session, today)
    day = day_view(row)

    if not (day["editable"] or day["addable"]):
        raise CliError(
            f'{today.strftime("%d.%m.%Y")} jest zamknięty do edycji. HRnest '
            "dopuszcza wpisy tylko w dniu bieżącym, a wpis wsteczny odblokowuje "
            "dział kadr — nie da się tego obejść z tej strony.",
            EXIT_REFUSED)

    plan = {
        "action": "commit" if args.confirm else "plan",
        "date": today.isoformat(),
        "from": start,
        "to": end,
        "break_minutes": args.break_minutes,
        "worked_minutes": span - args.break_minutes,
        "note": args.note or "",
        "overwrites": ({"from": day["from"], "to": day["to"],
                        "break_minutes": day["break_minutes"],
                        "comment": day["comment"],
                        "realwork_id": day["realwork_id"]} if day["from"] else None),
        "request": day["request"],
        "committed": False,
    }

    if not args.confirm:
        if args.json:
            print(json.dumps(plan, ensure_ascii=False, indent=2))
        else:
            _print_plan(plan, day)
        return EXIT_OK

    employee = employee_id(session)
    token = antiforgery_token(session)
    form = build_form(row, start, end, args.break_minutes, args.note or "",
                      employee, token)
    session.request("PATCH", SAVE, data=form)
    plan["committed"] = True

    if args.json:
        print(json.dumps(plan, ensure_ascii=False, indent=2))
    else:
        was = (f' (nadpisano {plan["overwrites"]["from"]}-{plan["overwrites"]["to"]})'
               if plan["overwrites"] else "")
        print(f'zapisano {today.strftime("%d.%m.%Y")} {start}-{end}, '
              f'przerwa {args.break_minutes} min{was}')
    return EXIT_OK


def cmd_note(session: Session, args) -> int:
    """Add to today's comment. The panel saves a day as a unit, so the hours are
    read back and sent again unchanged rather than retyped by the caller."""
    day = day_view(day_row(session, date.today()))
    if not day["from"]:
        raise CliError("Dziś nie ma wpisu, więc nie ma do czego dodać komentarza. "
                       "Najpierw zapisz godziny (log).", EXIT_INPUT)
    text = args.text.strip()
    if not text:
        raise CliError("--text nie może być puste.", EXIT_INPUT)
    if text in day["comment"]:
        raise CliError("Dzisiejszy wpis ma już ten komentarz.", EXIT_INPUT)
    args.start, args.end = day["from"], day["to"]
    args.break_minutes = day["break_minutes"]
    args.note = f'{day["comment"]}; {text}' if day["comment"] else text
    return cmd_log(session, args)


def _print_plan(plan: dict, day: dict) -> None:
    when = datetime.fromisoformat(plan["date"])
    print(f'PLAN  {when.strftime("%d.%m.%Y")} ({day["weekday"]})')
    print(f'  godziny:   {plan["from"]}-{plan["to"]}  '
          f'({duration(plan["worked_minutes"])} pracy)')
    print(f'  przerwa:   {plan["break_minutes"]} min')
    print(f'  komentarz: {plan["note"] or "(brak)"}')
    if plan["overwrites"]:
        was = plan["overwrites"]
        print(f'  NADPISZE:  {was["from"]}-{was["to"]}, przerwa '
              f'{was["break_minutes"]} min (realworkId {was["realwork_id"]})')
        if was["comment"] and not plan["note"].startswith(was["comment"]):
            print(f'  ZNIKNIE KOMENTARZ: {was["comment"]}')
    else:
        print("  dzień pusty, nic nie nadpiszę")
    if plan["request"]:
        print(f'  wniosek:   {plan["request"]}')
    print()
    print("Nic nie zapisano. Dodaj --confirm, żeby wysłać do HRnest.")


REQUEST_TYPES: dict[str, tuple[str, str]] = {
    "pracazdalna": ("PracaZdalna", "Praca z domu"),
    "zdalna": ("PracaZdalna", "Praca z domu"),
    "remote": ("PracaZdalna", "Praca z domu"),
    "homeoffice": ("PracaZdalna", "Praca z domu"),
    "dom": ("PracaZdalna", "Praca z domu"),
    "pracazdalnaokazjonalna": ("PracaZdalnaOkazjonalna", "Praca zdalna okazjonalna"),
    "okazjonalna": ("PracaZdalnaOkazjonalna", "Praca zdalna okazjonalna"),
    "wypoczynkowy": ("Wypoczynkowy", "Urlop wypoczynkowy"),
    "urlop": ("Wypoczynkowy", "Urlop wypoczynkowy"),
    "nazadanie": ("NaZadanie", "Urlop na żądanie"),
    "zadanie": ("NaZadanie", "Urlop na żądanie"),
    "okolicznosciowy": ("Okolicznosciowy", "Urlop okolicznościowy"),
    "opiekanaddzieckiem": ("OpiekaNadDzieckiem", "Opieka nad dzieckiem – art. 188 KP"),
    "opieka": ("OpiekaNadDzieckiem", "Opieka nad dzieckiem – art. 188 KP"),
    "urlopbezplatny": ("UrlopBezplatny", "Urlop bezpłatny"),
    "bezplatny": ("UrlopBezplatny", "Urlop bezpłatny"),
    "poszukiwaniepracy": ("PoszukiwaniePracy", "Urlop na poszukiwanie pracy"),
    "zaswieto": ("ZaSwieto", "Odbiór za święto"),
    "krwiodawstwo": ("Krwiodawstwo", "Krwiodawstwo"),
    "wolnezanadgodziny": ("WolneZaNadgodziny", "Wolne za nadgodziny"),
    "delegation": ("Delegation", "Delegacja"),
    "delegacja": ("Delegation", "Delegacja"),
    "wychowawczy": ("Wychowawczy", "Urlop wychowawczy"),
    "usprawiedliwiona": ("UsprawiedliwionaNieob", "Nieobecność usprawiedliwiona"),
    "sylawyzsza": ("UrlopZTytuluSilyWyzszej", "Zwolnienie z powodu siły wyższej"),
}


def resolve_holiday_type(raw: str) -> tuple[str, str]:
    cleaned = re.sub(r"[^a-zA-Z0-9]", "", raw).lower()
    if cleaned in REQUEST_TYPES:
        return REQUEST_TYPES[cleaned]
    return raw, raw


def parse_date(value: str, flag: str) -> date:
    val = value.strip()
    for fmt in ("%Y-%m-%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(val, fmt).date()
        except ValueError:
            pass
    raise CliError(f"{flag} musi mieć format RRRR-MM-DD lub DD.MM.RRRR (dostałem {value!r}).", EXIT_INPUT)


def resolve_date_range(month_arg: str | None, start_arg: str | None,
                       end_arg: str | None) -> tuple[date, date, str]:
    if start_arg or end_arg:
        if not (start_arg and end_arg):
            raise CliError("Podając zakres dat, musisz podać zarówno --from jak i --to.", EXIT_INPUT)
        start = parse_date(start_arg, "--from")
        end = parse_date(end_arg, "--to")
        if end < start:
            raise CliError(f"--to ({end}) nie może być wcześniejsze niż --from ({start}).", EXIT_INPUT)
        label = f"{start.strftime('%d.%m.%Y')} – {end.strftime('%d.%m.%Y')}"
        return start, end, label
    elif month_arg:
        year, month = parse_month(month_arg)
        _, last_day = calendar.monthrange(year, month)
        start = date(year, month, 1)
        end = date(year, month, last_day)
        label = f"{MONTHS[month - 1]} {year} ({start.strftime('%d.%m.%Y')} – {end.strftime('%d.%m.%Y')})"
        return start, end, label
    else:
        # Default: next month
        today = date.today()
        year, month = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
        _, last_day = calendar.monthrange(year, month)
        start = date(year, month, 1)
        end = date(year, month, last_day)
        label = f"{MONTHS[month - 1]} {year} ({start.strftime('%d.%m.%Y')} – {end.strftime('%d.%m.%Y')})"
        return start, end, label


def fetch_requests(session: Session, date_from: date, date_to: date) -> list[dict]:
    resp_req = session.request("GET", f"{BASE}/requests")
    tok_match = TOKEN_RE.search(resp_req.text)
    token = tok_match.group(1) if tok_match else antiforgery_token(session)
    post_resp = session.request("POST", f"{BASE}/requests", data={
        "sort": "", "group": "", "filter": "",
        "page": "1", "pageSize": "50",
        "Filters.DateFm": f"{date_from.isoformat()}T00:00:00",
        "Filters.DateTo": f"{date_to.isoformat()}T00:00:00",
        "Filters.ContractType": "",
        "Filters.UserId": "",
        "__RequestVerificationToken": token,
    })
    try:
        return post_resp.json().get("Data", [])
    except (ValueError, KeyError):
        return []


def compute_request_days(session: Session, date_from: date, date_to: date,
                         holiday_type: str = "PracaZdalna") -> dict:
    user_id = employee_id(session)
    token = antiforgery_token(session)
    resp = session.request("POST", f"{BASE}/Request/GetComputedHolidayDays/", data={
        "userid": user_id,
        "holidayType": holiday_type,
        "startDate": f"{date_from.isoformat()}T00:00:00",
        "endDate": f"{date_to.isoformat()}T00:00:00",
        "__RequestVerificationToken": token,
    })
    try:
        data = resp.json()
        if data.get("error"):
            raise CliError(f"Panel zgłosił błąd przy wyliczaniu dni wniosku: {data}", EXIT_ERROR)
        return data
    except ValueError as exc:
        raise CliError(f"Panel zwrócił niepoprawny JSON: {exc}", EXIT_ERROR) from exc


def cmd_request(session: Session, args) -> int:
    start_date, end_date, date_label = resolve_date_range(
        getattr(args, "month", None),
        getattr(args, "start_date", None),
        getattr(args, "end_date", None)
    )
    type_code, type_name = resolve_holiday_type(getattr(args, "type", "PracaZdalna") or "PracaZdalna")

    # Check if request already exists
    existing = fetch_requests(session, start_date, end_date)
    for req in existing:
        req_type_text = (req.get("TypeText") or "").lower()
        if type_code.lower() in req_type_text or type_name.lower() in req_type_text:
            num = req.get("RequestNumber")
            status_desc = req.get("StateName") or "zgłoszony/zatwierdzony"
            msg = (f"Wniosek o {type_name} ({date_label}) już istnieje "
                   f"(nr {num}, {req.get('DateFmString')}-{req.get('DateToString')}, {status_desc}).")
            if args.json:
                print(json.dumps({
                    "date_from": start_date.isoformat(),
                    "date_till": end_date.isoformat(),
                    "status": "already_exists",
                    "request_number": num,
                    "message": msg,
                }, ensure_ascii=False, indent=2))
            else:
                print(msg)
            return EXIT_OK

    # Compute days via panel endpoint
    computed = compute_request_days(session, start_date, end_date, type_code)
    days = computed.get("days", 0)
    work_hours = float(computed.get("workHours", 8.0))
    total_hours = float(computed.get("totalWorkHours", days * work_hours))

    plan = {
        "action": "commit" if args.confirm else "plan",
        "holiday_type": type_code,
        "type_text": type_name,
        "date_from": start_date.isoformat(),
        "date_till": end_date.isoformat(),
        "days": days,
        "hours_per_day": work_hours,
        "total_hours": total_hours,
        "comment": args.comment or "",
        "committed": False,
    }

    if not args.confirm:
        if args.json:
            print(json.dumps(plan, ensure_ascii=False, indent=2))
        else:
            print(f"PLAN WNIOSKU (HRnest)")
            print(f"  termin:        {date_label}")
            print(f"  rodzaj:        {type_name} ({type_code})")
            print(f"  dni robocze:   {days} dni")
            print(f"  godziny:       {total_hours:.1f} h ({work_hours:.1f} h / dzień)")
            print(f"  komentarz:     {args.comment or '(brak)'}")
            print()
            print("Nic nie wysłano. Dodaj --confirm, żeby złożyć wniosek w HRnest.")
        return EXIT_OK

    # Submit request
    resp_create = session.request("GET", f"{BASE}/create-request")
    single_use = re.search(r'name="SingleUseToken"[^>]*value="([^"]+)"', resp_create.text)
    if not single_use:
        raise CliError("Nie znaleziono SingleUseToken na stronie formularza wniosku.", EXIT_ERROR)
    token_match = TOKEN_RE.search(resp_create.text)
    page_token = token_match.group(1) if token_match else antiforgery_token(session)

    user_id = employee_id(session)
    form_data = {
        "SingleUseToken": single_use.group(1),
        "u_Requests.RequestId": "0",
        "u_Requests.UserId": user_id,
        "SkipHrsRecalc": "False",
        "u_Requests.HolidayType": type_code,
        "u_Requests.DateFrom": f"{start_date.isoformat()}T00:00:00",
        "u_Requests.DateTill": f"{end_date.isoformat()}T00:00:00",
        "u_Requests.NumberOfDays": str(days),
        "FormData.WholeDayInput": "true",
        "u_Requests.WorkHours": f"{work_hours:.6f}".replace(".", ","),
        "u_Requests.TotalWorkHours": f"{total_hours:.6f}".replace(".", ","),
        "u_Requests.SubstituteId": "",
        "u_Requests.SecondSubstituteId": "",
        "u_Requests.MenagerComments": "",
        "u_Requests.DirectorComments": "",
        "u_Requests.Comment": args.comment or "",
        "skip": "false",
        "sendEmailToUser": "false",
        "__RequestVerificationToken": page_token,
    }

    session.request("POST", f"{BASE}/create-request", data=form_data)
    plan["committed"] = True

    # Verify if request now exists in list
    new_requests = fetch_requests(session, start_date, end_date)
    found_req = None
    for r in new_requests:
        req_type_text = (r.get("TypeText") or "").lower()
        if type_code.lower() in req_type_text or type_name.lower() in req_type_text:
            found_req = r
            break

    req_num = found_req.get("RequestNumber") if found_req else None
    plan["request_number"] = req_num

    if args.json:
        print(json.dumps(plan, ensure_ascii=False, indent=2))
    else:
        req_info = f" (nr {req_num})" if req_num else ""
        print(f"Złożono wniosek: {type_name} na {date_label}{req_info}: "
              f"{days} dni ({total_hours:.1f} h).")
    return EXIT_OK


# ----------------------------------------------------------------- cli

def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="hrnest",
        description="Rejestracja czasu pracy w panelu HRnest (app.hrnest.io).",
        epilog="Dane logowania wyłącznie ze zmiennych HRNEST_PANEL_LOGIN "
               "i HRNEST_PANEL_PASSWORD. Zapis wymaga --confirm.",
    )
    parser.add_argument("--json", action="store_true",
                        help="wynik maszynowo, zamiast dla człowieka")
    parser.add_argument("--timeout", type=float, default=30.0,
                        help="limit na żądanie do panelu w sekundach (domyślnie 30)")
    parser.add_argument("--login-timeout", type=int, default=180,
                        help="ile sekund czekać na zalogowanie (domyślnie 180)")
    parser.add_argument("--window", action="store_true",
                        help="loguj w widocznym oknie, nawet mając dane w środowisku")

    subparsers = parser.add_subparsers(dest="command", required=True)

    show = subparsers.add_parser("show", help="pokaż miesiąc")
    show.add_argument("month", nargs="?", metavar="RRRR-MM",
                      help="miesiąc do pokazania (domyślnie bieżący)")
    show.set_defaults(func=cmd_show)

    status = subparsers.add_parser("status", help="stan sesji i dzisiejszego dnia")
    status.set_defaults(func=cmd_status)

    log = subparsers.add_parser(
        "log", help="zapisz czas pracy na dziś (bez --confirm tylko plan)")
    log.add_argument("--from", dest="start", required=True, metavar="HH:MM",
                     help="początek pracy")
    log.add_argument("--to", dest="end", required=True, metavar="HH:MM",
                     help="koniec pracy")
    log.add_argument("--break", dest="break_minutes", type=int, default=0,
                     metavar="MIN", help="przerwa w minutach (domyślnie 0)")
    log.add_argument("--note", default="", help="komentarz do wpisu")
    log.add_argument("--confirm", action="store_true",
                     help="naprawdę wyślij; bez tego skrypt tylko drukuje plan")
    log.set_defaults(func=cmd_log)

    note = subparsers.add_parser(
        "note", help="dopisz komentarz do dzisiejszego wpisu, bez zmiany godzin "
                     "(bez --confirm tylko plan)")
    note.add_argument("--text", required=True, help="treść do dopisania")
    note.add_argument("--confirm", action="store_true",
                      help="naprawdę wyślij; bez tego skrypt tylko drukuje plan")
    note.set_defaults(func=cmd_note)

    req = subparsers.add_parser(
        "request",
        help="złóż wniosek w HRnest (dowolny termin i rodzaj, bez --confirm tylko plan)")
    req.add_argument("--from", dest="start_date", metavar="RRRR-MM-DD",
                     help="data początkowa (RRRR-MM-DD lub DD.MM.RRRR)")
    req.add_argument("--to", dest="end_date", metavar="RRRR-MM-DD",
                     help="data końcowa (RRRR-MM-DD lub DD.MM.RRRR)")
    req.add_argument("--month", metavar="RRRR-MM",
                     help="cały miesiąc (np. 2026-11)")
    req.add_argument("--type", default="PracaZdalna",
                     help="rodzaj wniosku (np. zdalna, urlop, okolicznosciowy; domyślnie PracaZdalna)")
    req.add_argument("--comment", default="",
                     help="opcjonalny komentarz do wniosku")
    req.add_argument("--confirm", action="store_true",
                     help="naprawdę wyślij; bez tego skrypt tylko drukuje plan")
    req.set_defaults(func=cmd_request)

    remote = subparsers.add_parser(
        "request-remote",
        help="alias dla: request --type PracaZdalna")
    remote.add_argument("month", nargs="?", metavar="RRRR-MM",
                        help="miesiąc wniosku (domyślnie kolejny miesiąc)")
    remote.add_argument("--from", dest="start_date", metavar="RRRR-MM-DD",
                        help="data początkowa")
    remote.add_argument("--to", dest="end_date", metavar="RRRR-MM-DD",
                        help="data końcowa")
    remote.add_argument("--comment", default="",
                        help="opcjonalny komentarz do wniosku")
    remote.add_argument("--confirm", action="store_true",
                        help="naprawdę wyślij")
    remote.set_defaults(func=cmd_request, type="PracaZdalna")

    return parser


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if "--json" in argv:  # accepted after the command too, like every other provider
        argv = ["--json", *(a for a in argv if a != "--json")]
    args = build_parser().parse_args(argv)
    session = Session(timeout=args.timeout, login_timeout=args.login_timeout,
                      window=args.window)
    try:
        return args.func(session, args)
    except CliError as exc:
        print(str(exc), file=sys.stderr)
        return exc.code
    except httpx.HTTPError as exc:
        print(f"Nie udało się dogadać z panelem: {exc}", file=sys.stderr)
        return EXIT_ERROR
    except KeyboardInterrupt:
        print("przerwane", file=sys.stderr)
        return EXIT_ERROR
    finally:
        session.close()


if __name__ == "__main__":
    raise SystemExit(main())
