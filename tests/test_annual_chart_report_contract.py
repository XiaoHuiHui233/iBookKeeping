"""The annual chart's daily input contract, through the authenticated SQLite report API."""
from copy import deepcopy
from datetime import date
import json
import unittest
from unittest.mock import patch

from test_historical_opening import Ledger, RequestFactory, api, call_command, get_user_model, initial


class AnnualChartReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        self.owner = get_user_model().objects.create(username="annual-chart-owner")
        self.addCleanup(self.owner.delete)
        state = initial()
        state["books"] = [{"id": 101, "name": "Fixture"}, {"id": 102, "name": "Other"}]
        state["settings"].update(multiBookEnabled=True, timePreferences={"monthStart": 15})
        state["accounts"] = [dict(id=ident, name=f"Fixture {ident}", currency=code, kind="银行",
                                  balance=0, included=True, visible=True)
                             for ident, code in [(201, "CNY"), (202, "USD"), (203, "CNY")]]

        def event(ident, day, account, amount, *, book=101, tag="fixture", code="CNY", excluded=False, historical=False):
            row = dict(id=ident, book=book, currency=code, date=day, time="08:00", kind="income" if amount > 0 else "expense",
                       category="合成", tags=[tag], postings=[[account, amount]], expense=max(0, -amount),
                       income=max(0, amount), excludeStats=excluded)
            if historical:
                row["historical"] = {"source_ids": ["fixture-legacy"], "source_type": 1}
            return row

        state["events"] = [
            event(1, "2023-12-31", 201, 10000, excluded=True, historical=True),
            event(2, "2024-01-04", 201, 500, historical=True),
            event(3, "2024-01-31", 201, -700),
            event(4, "2024-02-29", 201, -100, tag="unmatched"),
            event(5, "2024-03-15", 201, 300),
            event(6, "2024-03-16", 201, 999),
            event(7, "2024-02-17", 202, 720, code="USD"),
            event(8, "2024-02-20", 203, 8000, book=102),
        ]
        self.ledger = Ledger.objects.create(owner=self.owner, state=state)
        self.before = deepcopy(self.ledger.state)
        self.query = dict(date="2024-03-15", period="year", currency="CNY", books=[101], accounts=[201], tags=["fixture"])

    def report(self, **query):
        req = RequestFactory().post("/api/v1/report", self.query | query, content_type="application/json")
        req.user = self.owner
        with patch("ledger.reports.timezone.localdate", return_value=date(2024, 3, 15)):
            response = api(req, "report")
        self.assertEqual(response.status_code, 200, response.content)
        data = json.loads(response.content)
        return data, {row["date"]: row for row in data["days"]}

    def test_daily_flow_and_actual_month_end_stock_are_separate(self):
        data, days = self.report()
        self.assertEqual((data["start"], data["end"], len(days)), ("2024-01-01", "2024-12-31", 366))
        self.assertEqual([days[day]["surplus"] for day in ["2024-01-04", "2024-01-31", "2024-02-29", "2024-03-15"]],
                         [500, -700, 0, 300])
        self.assertEqual([days[day]["net"] for day in ["2024-01-04", "2024-01-31", "2024-02-29", "2024-03-15"]],
                         [10500, 9800, 9700, 10000])
        self.assertEqual(data["scope"], dict(books=[101], accounts=[201], tags=["fixture"]))
        # The response also carries later calendar days; the chart uses the Shanghai cutoff.
        self.assertIn("2024-03-16", days)
        self.ledger.refresh_from_db()
        self.assertEqual(self.before, self.ledger.state)
        self.assertEqual(self.ledger.command_set.count(), 0)

    def test_missing_dated_rate_cannot_supply_a_stock_number(self):
        data, days = self.report(accounts=[201, 202], convert=True)
        self.assertEqual(days["2024-01-31"]["net"], 9800)
        february_end = days["2024-02-29"]
        self.assertEqual([february_end[k] for k in ("assets", "debt", "net")], [None, None, None])
        self.assertEqual(february_end["missing"], ["USD"])
        _, native = self.report(currency="USD", accounts=[202], convert=False)
        self.assertEqual((native["2024-02-17"]["income"], native["2024-02-29"]["net"]), (720, 720))


if __name__ == "__main__":
    unittest.main()
