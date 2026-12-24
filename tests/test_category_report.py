"""Real authenticated report endpoints on synthetic SQLite ledgers only."""
from copy import deepcopy
from datetime import date
import json
import unittest
from unittest.mock import patch

# Reuse the reviewed in-memory SQLite settings, never the operator's settings.
from test_historical_opening import get_user_model, call_command, RequestFactory, Ledger, initial, api
from django.contrib.auth.models import AnonymousUser


class CategoryReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create(username="category-report-owner")
        self.other = User.objects.create(username="category-report-other")
        self.addCleanup(lambda: User.objects.all().delete())
        self.state = initial()
        self.state["books"] = [{"id": 101, "name": "Fixture A"}, {"id": 102, "name": "Fixture B"}]
        self.state["settings"].update(multiBookEnabled=True, timePreferences={"weekStart": 1, "monthStart": 15},
            assetBooks={"101": {"throughToday": False}},
            categoryCatalog={"101": {"expense": {"异路径/甲": {"parent": "合成", "name": "同名"},
                                                   "合成/甲": {"parent": "合成", "name": "同名"}}}})
        self.state["accounts"] = [dict(id=i, name=f"Fixture {i}", currency=c, kind="银行", balance=0,
                                      included=True, visible=i != 205)
                                  for i, c in [(201, "CNY"), (202, "CNY"), (203, "CNY"), (204, "USD"), (205, "CNY")]]

        def event(ident, amount, path="合成", **kwargs):
            return dict(id=ident, **({"expense": amount, "income": 0, "book": 101, "date": "2024-01-09",
                "time": "08:00", "kind": "expense", "currency": "CNY", "category": path,
                "tags": ["fixture"], "postings": [[201, -amount]], "note": "synthetic"} | kwargs))

        self.state["events"] = [
            event(1, 1200, rule=8), event(2, 600, "合成/甲", date="2024-01-10"),
            event(3, -200, "合成/甲", kind="refund"), event(4, 1000, "异路径/甲"),
            event(5, 30000, book=102, postings=[[202, -30000]]),
            event(6, 30000, currency="USD", postings=[[204, -30000]]),
            event(7, 30000, postings=[[203, -30000]]), event(8, 30000, tags=["wrong-tag"]),
            event(9, 30000, excludeStats=True), event(10, 30000, postings=[[201, -15000], [205, -15000]]),
            event(11, 0, kind="transfer", postings=[[201, -10000], [203, 10000]]),
            event(12, 90, kind="repayment", fee=20, interest=70, postings=[[201, -10090], [203, 10000]]),
            event(13, 0, kind="income", income=4000, postings=[[201, 4000]]),
            event(14, 0, kind="refund", income=200, postings=[[201, 200]]),
            event(15, 0, kind="principal", postings=[[201, -10000], [203, 10000]]),
            event(16, 1200, "平均测试"), event(17, 7, date="2024-01-18"),
            event(18, 21, ""), event(19, 30, "其他"),
            event(20, 0, "", kind="income", income=41), event(21, 0, "其他", kind="income", income=52),
        ]
        self.ledger = Ledger.objects.create(owner=self.owner, state=self.state)
        foreign = initial()
        foreign["books"] = [{"id": 999, "name": "Foreign fixture"}]
        foreign["events"] = [event(900, 99999, book=999)]
        Ledger.objects.create(owner=self.other, state=foreign)
        self.query = dict(owner=self.owner.pk, date="2024-01-09", period="week", currency="CNY", convert=True,
                          books=[101, 102], accounts=[201], tags=["fixture"])

    def post(self, endpoint, body, user=None, status=200):
        req = RequestFactory().post(f"/api/v1/{endpoint}", body, content_type="application/json")
        req.user = self.owner if user is None else user
        with patch("ledger.reports.timezone.localdate", return_value=date(2024, 1, 9)):
            res = api(req, endpoint)
        self.assertEqual(res.status_code, status, res.content)
        return json.loads(res.content)

    def category(self, path="合成", *, metric="expense", operation="expense", descendants=False, **changes):
        return {**self.query, "category": dict(book=101, operation=operation, path=path, metric=metric,
                                                descendants=descendants), **changes}

    def rows(self, query, pairs):
        body = self.post("report-category", query)
        self.assertEqual({r["event"]["id"]: r["amount"] for r in body["rows"]}, dict(pairs))
        self.assertEqual(len(body["rows"]), len(pairs))
        self.assertEqual(body["amount"], sum(amount for _, amount in pairs))
        return body

    def test_root_and_exact_detail_share_rank_amount_and_count(self):
        ranks = self.post("report", self.query)["categoryTotals"]
        root = [r for r in ranks if (r["book"], r["metric"], r["root"]) == (101, "expense", "合成")]
        self.assertEqual({r["path"]: (r["amount"], r["count"]) for r in root},
                         {"合成": (1200, 1), "合成/甲": (400, 2), "异路径/甲": (1000, 1)})
        body = self.rows(self.category(descendants=True), [(2, 600), (4, 1000), (3, -200), (1, 1200)])
        self.assertEqual([body["start"], body["end"], body["today"]], ["2024-01-08", "2024-01-14", "2024-01-09"])
        self.assertEqual([r["event"]["id"] for r in body["rows"]], [2, 4, 3, 1])
        self.assertEqual(body["rows"][-1]["event"]["postingLabels"], ["自动"])
        self.rows(self.category(), [(1, 1200)])
        self.rows(self.category("异路径/甲"), [(4, 1000)])
        self.rows(self.category("合成/甲"), [(2, 600), (3, -200)])

    def test_direction_system_charges_currency_and_periods(self):
        self.rows(self.category("手续费", operation=""), [(12, 20)])
        self.rows(self.category("房贷利息", operation=""), [(12, 70)])
        self.rows(self.category(metric="income", operation="expense"), [(14, 200)])
        self.rows(self.category(metric="income", operation="income"), [(13, 4000)])
        self.rows(self.category(currency="USD", accounts=[]), [(6, 30000)])
        body = self.rows(self.category(period="month"), [(1, 1200)])
        self.assertEqual([body["start"], body["end"]], ["2023-12-15", "2024-01-14"])
        self.rows(self.category(period="year"), [(17, 7), (1, 1200)])
        self.rows(self.category(period="custom", start="2024-01-15", end="2024-01-19"), [(17, 7)])
        self.rows(self.category("missing"), [])

    def test_requires_scope_and_owner_without_writing(self):
        before = deepcopy(self.ledger.state)
        self.post("report-category", self.category(owner=self.other.pk), status=400)
        self.post("report-category", self.category(books=[102]), status=400)
        self.post("report-category", self.category(category={**self.category()["category"], "book": 999}), status=400)
        self.post("report-category", self.category(owner=self.other.pk), user=self.other, status=400)
        self.post("report-category", self.category(), user=AnonymousUser(), status=401)
        self.post("report-category", self.category(category={**self.category()["category"], "descendants": "true"}), status=400)
        self.rows(self.category(), [(1, 1200)])
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state, before)
        self.assertEqual(self.ledger.command_set.count(), 0)

    def test_unnamed_paths_do_not_merge_with_literal_other(self):
        ranks = self.post("report", self.query)["categoryTotals"]
        self.assertEqual({(row["metric"], row["path"]): row["amount"] for row in ranks if row["path"] in ("", "其他")},
                         {("expense", ""): 21, ("expense", "其他"): 30, ("income", ""): 41, ("income", "其他"): 52})
        self.rows(self.category("", descendants=True), [(18, 21)])
        self.rows(self.category("其他"), [(19, 30)])
        self.rows(self.category("", metric="income", operation="income"), [(20, 41)])


if __name__ == "__main__":
    unittest.main()
