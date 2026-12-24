"""Authenticated statistics through real SQLite with invented owners and source IDs."""
from copy import deepcopy
from datetime import date
import json
import unittest
from unittest.mock import patch

from test_historical_opening import (HistoryArchive, HistoryItem, Ledger, RequestFactory, api,
                                     call_command, get_user_model, initial)
from django.contrib.auth.models import AnonymousUser


class ReportProjectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        users = get_user_model().objects
        self.owner = users.create(username="stats-alpha")
        self.other = users.create(username="stats-beta")
        self.addCleanup(lambda: users.all().delete())
        self.state = initial()
        self.state["books"] = [dict(id=1, name="Synthetic A"), dict(id=2, name="Synthetic B")]
        self.state["settings"]["multiBookEnabled"] = True
        self.state["accounts"] = [dict(id=i, name=f"Fixture {i}", kind=k, currency=c, included=True, balance=0,
                                      visible=i != 15)
                                  for i, k, c in [(11, "银行", "CNY"), (12, "信贷", "CNY"), (13, "钱包", "USD"),
                                                  (14, "充值账户", "CNY"), (15, "钱包", "CNY")]]
        self.query = dict(date="2024-02-19", period="year", currency="CNY", books=[1], accounts=[], tags=[])

    def event(self, ident, kind, day, postings, *, income=0, expense=0, sources=(), **extra):
        row = dict(id=ident, kind=kind, date=day, time="08:00", book=1, currency="CNY", category="合成/甲",
                   tags=["synthetic"], note="private fixture text", postings=postings, income=income, expense=expense)
        if sources:
            row["historical"] = dict(source_ids=list(sources))
        row.update(extra)
        self.state["events"].append(row)
        return row

    def save(self):
        self.ledger = Ledger.objects.create(owner=self.owner, state=self.state)
        return self.ledger

    def archive(self, ledger=None, **manifest):
        return HistoryArchive.objects.create(ledger=ledger or self.ledger, manifest=manifest)

    def source(self, archive, ref, status, day, amount, links=(), **extra):
        data = dict(date=day.replace("-", "/") + " 08:00:00", source_status=status, source_amount=amount,
                    currency="CNY", source_ids=[k for k, _ in links], refund="", discount="", fee="",
                    disposition="posted" if links else "history_only")
        data.update(extra)
        HistoryItem.objects.create(archive=archive, kind="row", reference=ref, data=data)
        for key, ident in links:
            HistoryItem.objects.create(archive=archive, kind="leg", reference=key, event=ident,
                                       data=dict(row=ref, status="native"))

    def request(self, path="report", *, user=None, status=200, **changes):
        user = self.owner if user is None else user
        query = {**self.query, "owner": user.pk, **changes}
        request = RequestFactory().post(f"/api/v1/{path}", query, content_type="application/json")
        request.user = user
        with patch("ledger.reports.timezone.localdate", return_value=date(2024, 2, 19)):
            response = api(request, path)
        self.assertEqual(response.status_code, status, response.content)
        return json.loads(response.content)

    def test_migrated_refund_and_summary_income_use_one_scoped_projection(self):
        self.event(21, "expense", "2024-01-20", [[11, -1000]], expense=1000, sources=["original-leg"])
        self.event(22, "refund", "2024-02-03", [[11, 300]], expense=-300, sources=["refund-leg"])
        self.save()
        archive = self.archive(version=1, hashes={}, records_sha256="synthetic")
        self.source(archive, "sheet-1", "退款入账", "2024-02-03", "3.00", [("refund-leg", 22)])
        self.source(archive, "sheet-0", "支出", "2024-01-20", "-10.000", [("original-leg", 21)], refund="3.000")
        self.source(archive, "sheet-2", "退款收入", "2024-02-03", "1.25")
        # The fixture deliberately reuses the same numeric IDs for a different owner.
        other_ledger = Ledger.objects.create(owner=self.other, state=deepcopy(self.state))
        foreign = self.archive(other_ledger, book=1)
        self.source(foreign, "sheet-1", "报销收入", "2024-02-03", "900.00")

        body = self.request()
        self.assertEqual((body["expense"], body["income"]), (700, 125))
        self.assertEqual(body["metricTotals"]["退款入账"], 300)
        self.assertEqual(body["metricTotals"]["退款收入"], 125)
        self.assertEqual(body["metricRows"]["退款入账"], [dict(eventId=22, amount=300)])
        self.assertEqual(body["metricRows"]["退款收入"], [])
        self.assertNotIn("sheet-2", json.dumps(body))
        self.assertNotIn("private fixture text", json.dumps(body))
        monthly = [self.request(period="month", date=f"2024-{m:02d}-15") for m in (1, 2, 3)]
        for k in ("expense", "income"):
            self.assertEqual(sum(m[k] for m in monthly), body[k])
            self.assertEqual(sum(row[k] for row in body["days"]), body[k])
            self.assertEqual(sum(row["amount"] for row in body["categoryTotals"] if row["metric"] == k), body[k])
        self.assertEqual(monthly[1]["previousExpense"], 700)
        self.assertEqual(monthly[2]["previousExpense"], 0)
        self.assertEqual(self.request(accounts=[11])["income"], 0)
        self.assertEqual(self.request(tags=["synthetic"])["income"], 0)
        self.assertEqual(self.request(books=[2])["income"], 0)
        self.assertEqual(self.request(user=self.other)["income"], 90000)
        detail = self.request("report-category", category=dict(book=1, metric="expense", operation="expense",
                                                              path="合成/甲", descendants=False))
        self.assertEqual(detail["amount"], 700)
        self.assertEqual([(r["event"]["id"], r["amount"]) for r in detail["rows"]], [(21, 700)])
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state, self.state)
        self.assertEqual(self.ledger.command_set.count(), 0)

    def test_native_reimbursements_use_actual_offset_and_cash_in_their_own_month(self):
        from ledger.plans import pending_claim
        from ledger.reimbursements import post_settlement

        self.state["seq"] = 100
        source = self.event(30, "expense", "2024-01-20", [[11, -1000]], expense=1000)
        pending = pending_claim(self.state, source)
        post_settlement(self.state, pending, source, dict(currency="CNY", date="2024-02-02", account=11), 1200, True)
        receipt = self.state["events"][-1]
        # A declared reimbursement with no cash account still offsets expense,
        # but must not be counted as cash actually received.
        no_account = self.event(31, "expense", "2024-01-27", [[11, -200]], expense=200)
        post_settlement(self.state, pending_claim(self.state, no_account), no_account,
                        dict(currency="CNY", date="2024-02-04", account=None), 150, True, batch=111)
        skipped = self.event(32, "expense", "2024-01-28", [[11, -700]], expense=700, excludeStats=True)
        post_settlement(self.state, pending_claim(self.state, skipped), skipped,
                        dict(currency="CNY", date="2024-02-04", account=11), 900, True)
        self.save()

        jan = self.request(period="month", date="2024-01-15")
        self.assertEqual((jan["expense"], jan["income"], jan["metricTotals"]["待报销"]), (1200, 0, 1200))
        feb = self.request(period="month", date="2024-02-15")
        self.assertEqual((feb["expense"], feb["income"], feb["receipts"]), (-1150, 200, 1200))
        for label, expected in [("已报销", 1150), ("报销入账", 1200), ("报销收入", 200)]:
            self.assertEqual(feb["metricTotals"][label], expected)
        self.assertEqual(feb["metricRows"]["报销入账"], [dict(eventId=receipt["id"], amount=1200)])
        self.assertEqual(self.request()["metricTotals"]["待报销"], 0)

    def test_principal_fees_cross_currency_and_installment_do_not_double_count(self):
        self.event(30, "repayment", "2024-01-14", [[12, 2000], [11, -2150]], expense=150, interest=100, fee=50)
        self.event(31, "transfer", "2024-01-15", [[13, -1020], [14, 7100]], currency="USD", expense=20,
                   gross=1000, fee=20)
        self.event(32, "principal", "2024-01-16", [[12, -3000]], expense=0, plan=5)
        self.event(33, "installment", "2024-02-16", [[12, -40]], expense=1040, plan=5)
        self.event(34, "transfer", "2024-01-16", [], gross=250, missingTransferSide="both")
        self.event(35, "transfer", "2024-02-22", [[11, -500], [14, 500]])
        self.save()

        through_today = self.request()
        self.assertEqual((through_today["today"], through_today["metricTotals"]["充值"]), ("2024-02-19", 0))
        future = next(d for d in through_today["days"] if d["date"] == "2024-02-22")
        self.assertEqual((future["expense"], future["income"], future["activity"]), (0, 0, 0))
        self.state["settings"]["assetBooks"] = {"1": {"throughToday": False}}
        self.ledger.state = self.state
        self.ledger.save(update_fields=["state"])
        body = self.request()
        self.assertEqual((body["expense"], body["income"]), (1190, 0))
        self.assertEqual(body["metricTotals"]["还款"], 2000)
        self.assertEqual(body["metricTotals"]["充值"], 500)
        self.assertEqual(body["metricRows"]["充值"], [dict(eventId=35, amount=500)])
        self.assertEqual(body["metricTotals"]["转账"], 250)
        self.assertEqual(body["metricTotals"]["转账手续费"], 0)
        self.assertEqual(body["metricTotals"]["手续费"], 50)
        usd = self.request(currency="USD", convert=True)
        self.assertEqual((usd["income"], usd["expense"], usd["metricTotals"]["充值"], usd["metricTotals"]["转账手续费"]),
                         (0, 20, 1000, 20))
        self.assertIsNone(next(d for d in usd["days"] if d["date"] == "2024-01-16")["net"])
        self.assertEqual(self.request(accounts=[14])["metricTotals"]["转账"], 0)

    def test_historical_status_receipts_and_split_repayment_are_not_native_duplicates(self):
        self.event(36, "expense", "2024-01-18", [[11, -1050]], expense=1050, sources=["original"])
        self.state["claims"] = [dict(id=77, event=36, original=1050, expense=1050, actual=None,
                                     displayMinor=1050, remaining=0, receiptEvents=[37])]
        self.event(37, "refund", "2024-02-10", [[11, 850]], expense=-850, sources=["paid"])
        self.event(38, "transfer", "2024-02-10", [[11, -600]], sources=["repay-out"], missingTransferSide="in")
        self.event(39, "transfer", "2024-02-10", [[12, 600]], sources=["repay-in"], missingTransferSide="out")
        self.event(40, "income", "2024-02-11", [[12, 40]], income=40, sources=["bonus"],
                   category="转入")
        self.event(41, "expense", "2024-02-12", [[11, -30]], expense=30, sources=["fee"],
                   category="手续费")
        self.event(42, "metadata", "2024-02-13", [[11, 0], [12, 0]], sources=["plan"])
        self.event(43, "transfer", "2024-02-13", [[11, -800], [15, 800]], sources=["hidden"])
        self.event(44, "refund", "2024-02-15", [[11, 100]], expense=-100, sources=["ordinary-return"])
        self.save()
        archive = self.archive(book=1)
        self.source(archive, "r-a", "已报销", "2024-01-18", "10.50", [("original", 36)])
        self.source(archive, "r-b", "报销入账", "2024-02-10", "8.50", [("paid", 37)])
        self.source(archive, "r-c", "还款", "2024-02-10", "-6.00", [("repay-out", 38), ("repay-in", 39)], discount=".40")
        self.source(archive, "r-d", "还款优惠", "2024-02-11", "0.40", [("bonus", 40)])
        self.source(archive, "r-e", "转账手续费", "2024-02-12", "-0.30", [("fee", 41)])
        self.source(archive, "r-f", "转账", "2024-02-13", "1000.00", [("plan", 42)])
        self.source(archive, "r-g", "转账", "2024-02-13", "8.00", [("hidden", 43)])
        self.source(archive, "r-h", "报销收入", "2024-02-14", "1.50")
        self.source(archive, "r-i", "报销入账", "2024-02-15", "1.00", [("unrelated", 44)])
        self.source(archive, "r-j", "退款收入", "2024-02-14", "0.005")

        body = self.request()
        self.assertEqual((body["expense"], body["income"]), (-70, 190))
        expected = {"报销入账": 850, "已报销": 1050, "报销收入": 150, "还款": 600, "还款优惠": 40,
                    "转账手续费": 30, "转账": 0, "退款入账": 100, "退款收入": None}
        self.assertEqual({key: body["metricTotals"][key] for key in expected}, expected)
        self.assertEqual(body["metricRows"]["还款"], [])
        self.assertEqual(body["metricRows"]["已报销"], [dict(eventId=36, amount=1050)])
        self.assertEqual(body["metricRows"]["报销入账"], [dict(eventId=37, amount=850)])
        jan = self.request(period="month", date="2024-01-14")
        self.assertEqual((jan["expense"], jan["income"]), (0, 0))
        self.assertEqual((jan["metricTotals"]["已报销"], jan["metricTotals"]["待报销"]), (1050, 0))
        feb = self.request(period="month", date="2024-02-14")
        self.assertEqual((feb["expense"], feb["metricTotals"]["已报销"]), (-70, 0))
        filtered = self.request(accounts=[11])
        self.assertEqual((filtered["metricTotals"]["还款"], filtered["metricTotals"]["转账"]), (0, 0))
        self.assertEqual(filtered["metricTotals"]["报销收入"], 0)

    def test_migrated_claim_origins_cash_surplus_and_pending_have_independent_scopes(self):
        self.event(51, "expense", "2024-01-09", [[11, -800]], expense=800, sources=["full-origin"],
                   category="合成/全额", tags=["original"])
        self.event(52, "expense", "2024-01-10", [[11, -1200]], expense=1200, sources=["surplus-origin"],
                   category="合成/溢收", tags=["original"])
        self.event(53, "refund", "2024-02-08", [[14, 800]], expense=-800, sources=["full-cash"], tags=["cash"])
        self.event(54, "refund", "2024-02-08", [[14, 1300]], expense=-1200, income=100,
                   sources=["surplus-cash"], tags=["cash"])
        self.event(55, "expense", "2024-02-10", [[11, -500]], expense=500, sources=["pending-origin"])
        self.event(56, "expense", "2024-01-11", [[11, -333]], expense=333, sources=["excluded-origin"],
                   excludeStats=True)
        self.state["claims"] = [
            dict(id=61, event=51, original=800, expense=800, displayMinor=800, remaining=0, receiptEvents=[53]),
            dict(id=62, event=52, original=1200, expense=1200, displayMinor=1200, actual=None, remaining=0,
                 receiptEvents=[54, 54]),
            dict(id=63, event=55, original=500, expense=500, displayMinor=300, remaining=300),
            dict(id=64, event=56, original=333, expense=333, displayMinor=333, remaining=0),
        ]
        self.save()
        archive = self.archive(version=1, hashes={}, records_sha256="synthetic")
        for ref, status, day, amount, ident in [
            ("full-origin", "已报销", "2024-01-09", "-8.000", 51),
            ("surplus-origin", "已报销", "2024-01-10", "12.000", 52),
            ("full-cash", "报销入账", "2024-02-08", "8.000", 53),
            ("surplus-cash", "报销入账", "2024-02-08", "13.000", 54),
            ("pending-origin", "待报销", "2024-02-10", "5.000", 55),
            ("excluded-origin", "已报销", "2024-01-11", "3.330", 56),
        ]:
            self.source(archive, "row-" + ref, status, day, amount, [(ref, ident)])
        self.source(archive, "surplus-only", "报销收入", "2024-02-08", "1.000")

        def figures(report):
            return tuple(report["metricTotals"][label] for label in ("已报销", "报销入账", "报销收入", "待报销"))

        year = self.request()
        self.assertEqual(figures(year), (2000, 2100, 100, 300))
        self.assertEqual(figures(self.request(period="month", date="2024-01-15")), (2000, 0, 0, 0))
        self.assertEqual(figures(self.request(period="month", date="2024-02-15")), (0, 2100, 100, 300))
        self.assertEqual(figures(self.request(accounts=[11], tags=["original"])), (2000, 0, 0, 0))
        self.assertEqual(figures(self.request(accounts=[14], tags=["cash"])), (0, 2100, 0, 0))
        self.assertEqual(figures(self.request(books=[2])), (0, 0, 0, 0))
        self.assertCountEqual(year["metricRows"]["已报销"], [dict(eventId=51, amount=800), dict(eventId=52, amount=1200)])
        self.assertCountEqual(year["metricRows"]["报销入账"], [dict(eventId=53, amount=800), dict(eventId=54, amount=1300)])
        self.assertEqual(year["metricRows"]["报销收入"], [])
        self.assertEqual(year["metricRows"]["待报销"], [dict(eventId=55, amount=300)])
        self.assertEqual((year["income"], year["expense"]), (100, 0))
        detail = self.request("report-category", category=dict(book=1, metric="income", operation="",
                                                              path="报销收入", descendants=False))
        self.assertEqual((detail["amount"], detail["rows"], detail["unlinkedDays"]),
                         (100, [], [dict(date="2024-02-08", amount=100, count=1)]))
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state, self.state)
        self.assertEqual(self.ledger.command_set.count(), 0)

    def test_cash_without_verified_origin_never_supplies_reimbursed_amount(self):
        self.event(56, "refund", "2024-02-09", [[11, 1700]], expense=-1700, sources=["cash-only"])
        self.event(57, "refund", "2024-02-10", [[11, 400]], expense=-400, refunded=300)
        self.event(58, "expense", "2024-02-09", [[11, -1700]], expense=1700, sources=["no-claim"])
        self.state["reimbursementReceiptInventory"] = [57]
        self.save()
        fallback = self.request()
        self.assertEqual((fallback["metricTotals"]["已报销"], fallback["receipts"]), (0, 400))
        archive = self.archive(book=1)
        self.source(archive, "cash-only-row", "报销入账", "2024-02-09", "17.00", [("cash-only", 56)])
        report = self.request()
        self.assertEqual((report["metricTotals"]["已报销"], report["receipts"]), (0, 2100))
        self.source(archive, "unverified-original-row", "已报销", "2024-02-09", "17.00", [("no-claim", 58)])
        report = self.request()
        self.assertEqual((report["metricTotals"]["已报销"], report["receipts"]), (None, 2100))
        self.assertEqual(report["metricRows"]["已报销"], [])

    def test_archive_only_requires_proven_book_no_fake_category_bills(self):
        self.save()
        archive = self.archive()
        self.source(archive, "ambiguous", "报销收入", "2024-02-08", "90.00")
        self.source(archive, "bound", "报销收入", "2024-02-08", "3.25", book=1)
        self.source(archive, "bound-excluded", "报销收入", "2024-02-08", "600.00", book=1, excludeStats=True)
        self.source(archive, "bound-other-book", "报销收入", "2024-02-08", "33.00", book=2)
        body = self.request()
        self.assertEqual(body["income"], 325)
        detail = self.request("report-category", category=dict(book=1, metric="income", operation="",
                                                              path="报销收入", descendants=False))
        self.assertEqual((detail["amount"], detail["rows"], detail["unlinkedDays"]),
                         (325, [], [dict(date="2024-02-08", amount=325, count=1)]))
        self.request(owner=self.other.pk, status=400)
        self.request(user=AnonymousUser(), status=401)

    def test_multiple_linked_books_cannot_supply_an_implicit_archive_book(self):
        self.event(45, "expense", "2024-02-08", [[11, -100]], expense=100, sources=["book-a"])
        self.event(46, "expense", "2024-02-08", [[11, -100]], expense=100, sources=["book-b"], book=2)
        self.save()
        archive = self.archive(version=1, hashes={}, records_sha256="synthetic")
        self.source(archive, "posted-a", "支出", "2024-02-08", "-1.00", [("book-a", 45)])
        self.source(archive, "posted-b", "支出", "2024-02-08", "-1.00", [("book-b", 46)])
        self.source(archive, "summary", "退款收入", "2024-02-08", "90.00")
        self.assertEqual((self.request(books=[1])["income"], self.request(books=[2])["income"]), (0, 0))
        self.state["settings"]["multiBookEnabled"] = False
        self.ledger.state = self.state
        self.ledger.save(update_fields=["state"])
        self.assertEqual((self.request(books=[])["expense"], self.request(books=[2])["expense"]), (100, 0))

    def test_legacy_payment_row_combines_principal_and_linked_interest_once(self):
        self.event(51, "transfer", "2024-02-07", [[11, -1600]], sources=["mortgage-out"], missingTransferSide="in")
        self.event(52, "transfer", "2024-02-07", [[12, 1600]], sources=["mortgage-in"], missingTransferSide="out")
        self.event(53, "expense", "2024-02-07", [[11, -175]], expense=175, sources=["mortgage-interest"])
        # Same day/amount and pay account, but no stable relationship.
        self.event(54, "expense", "2024-02-07", [[11, -175]], expense=175, sources=["other-interest"])
        self.event(55, "transfer", "2024-02-08", [[11, -900], [12, 900]], sources=["early-principal"])
        self.save()
        archive = self.archive(book=1)
        self.source(archive, "legacy-payment", "还款", "2024-02-07", "-17.75",
                    [("mortgage-out", 51), ("mortgage-in", 52), ("mortgage-interest", 53)])
        self.source(archive, "legacy-early", "还款", "2024-02-08", "-9.00", [("early-principal", 55)])
        archive.historyitem_set.filter(reference__in=["mortgage-out", "mortgage-in"]).update(
            data=dict(row="legacy-payment", status="native", origin="import", part=1))
        archive.historyitem_set.filter(reference="mortgage-interest").update(
            data=dict(row="legacy-payment", status="native", origin="loan_interest_split", part=1))
        proof = dict(date="2024-02-07", principal_ids=["mortgage-out", "mortgage-in"], interest_id="mortgage-interest",
                     principal_minor=1600, interest_minor=175,
                     source_ids=["mortgage-out", "mortgage-in", "mortgage-interest"])
        payment = HistoryItem.objects.create(archive=archive, kind="payment", reference="plan-3", data=proof)
        body = self.request()
        self.assertEqual((body["expense"], body["metricTotals"]["还款"]), (175, 2675))
        self.assertEqual(body["metricRows"]["还款"], [dict(eventId=55, amount=900)])
        self.assertEqual(body["metricRows"]["支出"], [dict(eventId=54, amount=175)])
        self.assertEqual(self.request(accounts=[12])["metricTotals"]["还款"], 900)
        payment.data = {**proof, "interest_minor": 174}
        payment.save(update_fields=["data"])
        bad = self.request()
        self.assertEqual(bad["expense"], 350)
        self.assertIsNone(bad["metricTotals"]["还款"])

    def test_cross_currency_spending_requires_recorded_transaction_rate(self):
        self.state["settings"]["rates"] = {"USD/CNY": {"2024-01-01": "100", "2024-02-18": "200"}}
        self.event(61, "expense", "2024-02-05", [[13, -110]], expense=110, currency="USD",
                   confirmedRate="7.25", rateTarget="CNY")
        self.event(62, "expense", "2024-02-05", [[13, -111]], expense=111, currency="USD")
        self.event(63, "transfer", "2024-02-06", [[11, -800], [13, 110]])
        self.save()
        self.assertEqual(self.request()["expense"], 0)
        computed = self.request(convert=True)
        self.assertEqual(computed["expense"], 798)
        self.assertIsNone(computed["metricTotals"]["支出"])
        self.assertEqual(computed["metricRows"]["支出"], [dict(eventId=61, amount=798)])
        self.assertEqual(computed["flowMissing"], ["USD"])
        self.assertEqual(self.request(currency="USD")["expense"], 221)
        detail = self.request("report-category", convert=True, category=dict(book=1, metric="expense", operation="expense",
                                                                              path="合成/甲", descendants=False))
        self.assertEqual((detail["amount"], detail["rows"], detail["unlinkedDays"]),
                         (798, [], [dict(date="2024-02-05", amount=798, count=1)]))

    def test_migrated_reimbursed_amount_uses_its_own_rate_never_the_cash_rate(self):
        self.state["settings"]["rates"] = {"USD/CNY": {"2024-01-01": "10", "2024-02-18": "20"}}
        self.event(61, "expense", "2024-02-05", [[13, -110]], expense=110, currency="USD",
                   confirmedRate="7.25", rateTarget="CNY", sources=["valid"])
        self.event(62, "expense", "2024-02-05", [[13, -111]], expense=111, currency="USD", sources=["no-rate"])
        self.event(63, "refund", "2024-02-06", [[13, 221]], expense=-221, currency="USD",
                   confirmedRate="7.05", rateTarget="CNY", sources=["combined-cash"])
        self.state["claims"] = [dict(id=ident + 100, event=ident, original=amount, expense=amount,
                                     remaining=0, receiptEvents=[63]) for ident, amount in [(61, 110), (62, 111)]]
        self.save()
        archive = self.archive(book=1)
        self.source(archive, "r-61", "已报销", "2024-02-05", "1.10", [("valid", 61)], currency="USD")
        self.source(archive, "r-62", "已报销", "2024-02-05", "1.11", [("no-rate", 62)], currency="USD")
        self.source(archive, "r-63", "报销入账", "2024-02-06", "2.21", [("combined-cash", 63)], currency="USD")
        usd = self.request(currency="USD")
        self.assertEqual((usd["metricTotals"]["已报销"], usd["receipts"]), (221, 221))
        converted = self.request(convert=True)
        self.assertEqual(converted["metricTotals"]["报销入账"], 1558)
        self.assertIsNone(converted["metricTotals"]["已报销"])
        self.assertEqual(converted["metricRows"]["已报销"], [dict(eventId=61, amount=798)])
        self.assertEqual(converted["flowMissing"], ["USD"])


    def test_refund_cash_includes_overage_but_original_month_offset_is_capped_once(self):
        self.state["accounts"][3].update(kind="钱包", importedBadge={"type": "preset", "label": "公交卡"})
        self.event(71, "expense", "2024-01-25", [[11, -100]], expense=100, sources=["archived-purchase"])
        self.event(72, "refund", "2024-02-05", [[11, 150]], expense=-150, sources=["archived-cash"])
        self.event(73, "transfer", "2024-02-09", [[11, -600], [14, 600]], sources=["recharge"])
        self.event(74, "repayment", "2024-02-10", [[13, -100], [12, 730]], currency="USD", sources=["foreign-repay"])
        self.event(75, "expense", "2024-01-26", [[11, -140]], expense=110, sources=["already-net"])
        self.save()
        archive = self.archive(book=1)
        self.source(archive, "purchase", "支出", "2024-01-25", "-1.000", [("archived-purchase", 71)], refund="1.500")
        self.source(archive, "cash", "退款入账", "2024-02-05", "1.500", [("archived-cash", 72)])
        self.source(archive, "extra", "退款收入", "2024-02-05", "0.500")
        self.source(archive, "top-up", "转账", "2024-02-09", "-6.000", [("recharge", 73)])
        self.source(archive, "converted-payment", "还款", "2024-02-10", "-1.000", [("foreign-repay", 74)], currency="USD")
        self.source(archive, "net", "支出", "2024-01-26", "-1.400", [("already-net", 75)], refund="0.300")
        annual = self.request()
        jan = self.request(period="month", date="2024-01-12")
        feb = self.request(period="month", date="2024-02-12")
        self.assertEqual((annual["expense"], jan["expense"], feb["expense"], annual["income"]), (110, 110, 0, 50))
        self.assertEqual((annual["metricTotals"]["退款"], annual["metricTotals"]["退款入账"],
                          annual["components"]["refund"], annual["metricTotals"]["退款收入"]), (150, 150, 130, 50))
        self.assertEqual(annual["metricRows"]["退款"], [dict(eventId=72, amount=150)])
        self.assertEqual((annual["metricTotals"]["充值"], annual["metricTotals"]["转账"], annual["metricTotals"]["还款"]),
                         (600, 0, 0))
        self.assertEqual(self.request(currency="USD")["metricTotals"]["还款"], 100)


if __name__ == "__main__":
    unittest.main()
