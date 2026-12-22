"""The judge's browser: Playwright's Chromium, the app at LAB_URL, numbered screens of what a person sees.

    from lab import Lab
    with Lab() as lab:
        lab.page.goto(lab.url())
        lab.snap("start")

The login survives between scripts (state.json in this folder). Screens go to screens/NN-<name>.txt and .png;
the .txt starts with the address, then the page's visible text.
"""
import os
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SCREENS = HERE / "screens"
STATE = HERE / "state.json"


class Lab:
    def __init__(self, fresh=False):
        self.base = os.environ["LAB_URL"].rstrip("/") + "/"
        self.fresh = fresh

    def __enter__(self):
        SCREENS.mkdir(exist_ok=True)
        self._pw = sync_playwright().start()
        proxy = os.environ.get("LAB_PROXY")  # set by the docker runtime: the judge's only way out
        self._browser = self._pw.chromium.launch(proxy={"server": proxy} if proxy else None)
        state = str(STATE) if STATE.exists() and not self.fresh else None
        self.context = self._browser.new_context(
            storage_state=state, viewport={"width": 1440, "height": 900}, locale="pl-PL",
            ignore_https_errors=True)
        self.page = self.context.new_page()
        self.page.set_default_timeout(15000)
        return self

    def url(self, path=""):
        return self.base + path.lstrip("/")

    def snap(self, name):
        """Save what is on screen now; returns the visible text."""
        try:
            self.page.wait_for_load_state("networkidle", timeout=5000)
        except Exception:
            pass
        n = len(list(SCREENS.glob("*.txt"))) + 1
        stem = f"{n:02d}-{re.sub(r'[^a-z0-9-]+', '-', name.lower()).strip('-')}"
        text = self.page.inner_text("body")
        (SCREENS / f"{stem}.txt").write_text(f"URL: {self.page.url}\n\n{text}\n", encoding="utf-8")
        self.page.screenshot(path=str(SCREENS / f"{stem}.png"), full_page=True)
        print(f"snapped {stem}")
        return text

    def __exit__(self, *exc):
        try:
            self.context.storage_state(path=str(STATE))
        finally:
            self._browser.close()
            self._pw.stop()
