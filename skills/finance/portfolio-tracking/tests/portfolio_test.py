"""Run: python3 -m unittest discover -s skills/finance/portfolio-tracking/tests -p '*_test.py'   (made-up data)"""
import importlib.util, io, json, subprocess, sys, tempfile, unittest, zipfile
from pathlib import Path
from xml.sax.saxutils import escape

SCRIPT = Path(__file__).parent.parent / "scripts/portfolio.py"
spec = importlib.util.spec_from_file_location("portfolio", SCRIPT)
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)

SETTINGS = {
    "accounts": {"100": "Main", "200": "IKE", "300": "IKZE", "bonds": "Bonds"},
    "tickers": {"VWCE.DE": {"ticker": "FRA:VWCE", "currency": "EUR", "class": "Akcje zagraniczne"},
                "EDO1236": {"ticker": "EDO1236", "currency": "PLN", "class": "Obligacje skarbowe polskie", "nominal": 100}},
    "same_day_deposit": ["Main", "Bonds"], "yearly_limits": {"IKZE": {"2026": 1000}, "Main": {"2026": 900}}}
HEAD = ["Konto", "Data", "Ticker", "Waluta", " ", "Klasa aktywów", "Rodzaj transakcji", "Liczba", "Cena", "Prowizje",
        "Kurs PLN transakcji", "Cena nominalna", "Total PLN", "Klucz", "XIRR", "Komentarz"]


def row(account, date, kind, qty, price=50, total=430, ticker="FRA:VWCE", cur="EUR", comment=""):
    return [account, date, ticker, cur, "", "", kind, qty, price, 0, 4.3, 1, total, "", 0, comment]


def lot(account="100", date="2026-12-01", qty=2, ticker="VWCE.DE", **kw):
    return {"account": account, "date": date, "ticker": ticker, "qty": qty, **({"price": 50, "cost_pln": 430} | kw)}


def run(rows, *lots, complete=(), closed=()):
    return P.compare(SETTINGS, [HEAD] + rows, [{"complete": list(complete), "lots": list(lots), "closed": list(closed)}])


def book(account, positions, stated=None, open_account="100", closed=(), offset=0):
    """An export like XTB's. The summary above the positions has a different length per account."""
    head = ["Product", "Instrument/Position", "Ticker", "Category", "Type", "Volume", "Value", "Current price", "Open price",
            "Open time (UTC)", "Net Profit", "Open Commission"]
    total = sum(p[3] for p in positions) if stated is None else stated
    sheets = {
        "Closed Positions": [["Account number", account], ["Instrument", "Ticker", "Volume", "Close Price", "Close Time (UTC)", "Sale Value",
                             "Close Conversion Rate", "Position ID"], *closed, ["Profit/loss"]],
        "Cash Operations": [["Account number", account]],
        "Open Positions": [["Account number", open_account], *[["x"]] * offset, ["Plan", "Open position value", total], head,
                           ["Plan", "Fund", "VWCE.DE", "ETF", "", 99, 99, "", 50, "", 1, ""],
                           *[["Plan", i, "VWCE.DE", "", "BUY", q, v, 1, 50, d, n, ""] for i, d, q, v, n in positions]]}
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("xl/workbook.xml", f'<workbook xmlns="{P.NS[1:-1]}" xmlns:r="{P.REL[1:-3]}"><sheets>' + "".join(
            f'<sheet name="{n}" r:id="r{i}"/>' for i, n in enumerate(sheets)) + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels", "<R>" + "".join(f'<A Id="r{i}" Target="worksheets/s{i}.xml"/>' for i in range(3)) + "</R>")
        for i, rows in enumerate(sheets.values()):
            z.writestr(f"xl/worksheets/s{i}.xml", f'<worksheet xmlns="{P.NS[1:-1]}"><sheetData>' + "".join(
                "<row>" + "".join(f'<c r="{chr(65 + c)}{r}"' + (f"><v>{v}</v>" if isinstance(v, (int, float)) else f' t="inlineStr"><is><t>{escape(str(v))}</t></is>') + "</c>"
                                  for c, v in enumerate(cells) if v != "") + "</row>" for r, cells in enumerate(rows, 1)) + "</sheetData></worksheet>")
    return b.getvalue()


class Export(unittest.TestCase):
    def read(self, **books):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "e.zip"
            with zipfile.ZipFile(p, "w") as z:
                for n, b in books.items():
                    z.writestr(f"100/{n}.xlsx", b)
            return P.xtb(str(p))

    def test_second_account_keeps_its_own_number(self):
        out = self.read(a=book("100", [("7", 46357.5, 2, 450, 20)]), b=book("200", [("8", 46357.99, 1, 200, -15)], offset=2))
        self.assertEqual([(x["account"], x["date"], x["cost_pln"], x["id"]) for x in out["lots"]],
                         [("100", "2026-12-01", 430, "7"), ("200", "2026-12-01", 215, "8")])
        self.assertEqual(out["complete"], ["100", "200"])

    def test_stops_when_it_does_not_add_up(self):
        with self.assertRaises(SystemExit):
            self.read(a=book("100", [("7", 46357.5, 2, 450, 20)], stated=500))

    def test_reads_a_sale(self):
        out = self.read(a=book("100", [], closed=[["Fund", "VWCE.DE", 3, 55, 46360.2, 700, 4.2, "9"]]))
        self.assertEqual(out["closed"], [{"account": "100", "ticker": "VWCE.DE", "qty": 3, "id": "9", "date": "2026-12-04",
                                          "price": 55, "fx": 4.2, "received_pln": 700}])


class Compare(unittest.TestCase):
    def test_new_purchase_brings_its_deposit(self):
        out = run([], lot(id="7", note="Plan"), complete=["100"])
        dep, buy = out["rows_to_add"]
        self.assertEqual((dep[6], dep[12], dep[14]), ("Wpłata środków", 430, -430))
        self.assertEqual((buy[0], buy[2], buy[3], buy[7], buy[8], buy[10], buy[12], buy[15]), ("Main", "FRA:VWCE", "EUR", 2, 50, 4.3, 430, "Plan pos 7"))
        self.assertEqual((len(dep), len(buy), out["first_free_row"], out["totals"][0]["match"]), (16, 16, 2, True))

    def test_no_assumed_deposit_where_real_ones_are_kept(self):
        self.assertEqual([r[6] for r in run([], lot("300"))["rows_to_add"]], ["Zakup"])

    def test_second_run_adds_nothing(self):
        rows = run([], lot(id="7"), lot(id="8"))["rows_to_add"]
        out = run(rows, lot(id="7"), lot(id="8"), complete=["100"])
        self.assertEqual((out["new"], out["differs"], out["already_recorded"]), ([], [], 2))

    def test_two_equal_lots_need_two_rows(self):
        self.assertEqual(len(run([row("Main", "2026-12-01", "Zakup", 2)], lot(), lot())["new"]), 1)

    def test_a_day_either_way_is_the_same_purchase(self):
        self.assertEqual(run([row("Main", "2026-12-02", "Zakup", 2)], lot())["already_recorded"], 1)

    def test_an_id_inside_a_longer_number_is_not_a_match(self):
        self.assertEqual(run([row("Main", "2026-11-01", "Zakup", 2, comment="pos 77")], lot(id="7"))["already_recorded"], 0)

    def test_placeholder_is_a_difference_not_a_new_row(self):
        out = run([row("Main", "2026-12-01", "Zakup", 5)], lot(), complete=["100"])
        self.assertEqual((out["new"], out["differs"][0]["row"], out["totals"][0]["match"]), ([], 2, False))

    def test_correcting_a_purchase_corrects_its_deposit(self):
        rows = [row("Main", "2026-12-01", "Wpłata środków", 1, 1, 999, "Gotówka", "PLN"), row("Main", "2026-12-01", "Wpłata środków", 1, 1, 1075, "Gotówka", "PLN"),
                row("Main", "2026-12-01", "Zakup", 5, total=1075)]
        self.assertEqual(run(rows, lot(id="7"))["differs"][0]["cells_to_fix"],
                         {"D4": "EUR", "H4": 2, "I4": 50, "K4": 4.3, "M4": 430, "P4": "pos 7", "M3": 430, "O3": -430})

    def test_sold_at_the_broker_shows_in_totals(self):
        out = run([row("Main", "2026-01-01", "Zakup", 3)], complete=["100"])
        self.assertEqual((out["totals"][0]["ledger"], out["totals"][0]["broker"], out["totals"][0]["match"]), (3, 0, False))

    def test_recorded_sale_is_subtracted(self):
        out = run([row("Main", "2026-12-01", "Zakup", 2), row("Main", "2026-06-01", "Zakup", 3), row("Main", "2026-07-01", "Sprzedaż", 3)], lot(), complete=["100"])
        self.assertTrue(out["totals"][0]["match"])

    def test_partial_list_claims_nothing_about_totals(self):
        self.assertEqual(run([row("IKZE", "2026-01-01", "Zakup", 3)], lot("300"))["totals"], [])

    def test_settled_in_pln_gets_the_exchange_price(self):
        buy = run([], {"account": "300", "date": "2026-12-01", "ticker": "VWCE.DE", "qty": 2, "cost_pln": 430, "fx": 4.3})["rows_to_add"][0]
        self.assertEqual((buy[3], buy[8], buy[10], buy[12]), ("EUR", 50, 4.3, 430))

    def test_wrong_currency_is_found(self):
        self.assertEqual(run([row("IKZE", "2026-01-01", "Zakup", 3, cur="PLN")])["wrong_currency"],
                         [{"row": 2, "ticker": "FRA:VWCE", "ledger": "PLN", "should_be": "EUR"}])

    def test_bond(self):
        buy = run([], lot("bonds", ticker="EDO1236", qty=20, price=100, cost_pln=2000))["rows_to_add"][1]
        self.assertEqual((buy[3], buy[7], buy[8], buy[10], buy[11], buy[12]), ("PLN", 20, 100, 1, 100, 2000))

    def test_limits_count_only_that_year_and_say_when_assumed(self):
        dep = lambda a, d, v: row(a, d, "Wpłata środków", 1, 1, v, "Gotówka", "PLN")
        out = run([dep("IKZE", "2026-01-02", 600), dep("IKZE", "2025-01-02", 999)], lot())["yearly_limits"]
        self.assertEqual([(x["paid"], x["room"], x["estimated"]) for x in out], [(600, 400, False), (430, 470, True)])

    def test_stops_on_the_unknown(self):
        for bad in (lot("999"), lot(ticker="ZZZ"), lot(price=None, cost_pln=430)):
            with self.assertRaises(SystemExit):
                run([], bad)
        with self.assertRaises(SystemExit):
            P.compare(SETTINGS, [HEAD[1:]], [{"lots": []}])


class Cli(unittest.TestCase):
    def test_bad_file_is_exit_2(self):
        r = subprocess.run([sys.executable, str(SCRIPT), "xtb", "/nope.zip"], capture_output=True, text=True)
        self.assertEqual((r.returncode, r.stderr[:5]), (2, "STOP:"))


if __name__ == "__main__":
    unittest.main()
