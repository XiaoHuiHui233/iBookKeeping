"""Synthetic journal commands and real read models, with only Django imports stubbed."""
from copy import deepcopy
from datetime import date
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
JAN = "2026-01-28"
FEB = "2026-02-05"


class SettlementTest(unittest.TestCase):
    def setUp(self):
        modules = {name: Mock() for name in (
            "django.db", "django.utils", "ledger.models", "django.http",
            "django.views.decorators.cache", "ledger.extras.models", "django.db.models",
            "django.db.models.functions", "django.core", "django.utils.crypto")}
        modules["django.db"].transaction.atomic = lambda fn: fn
        modules["django.utils"].timezone.localdate.return_value = date(2026, 2, 5)
        stub = patch.dict(sys.modules, modules)
        stub.start()
        self.addCleanup(stub.stop)
        from ledger import service
        self.s = service.initial()
        self.book = service.add(self.s, "books", name="测试")["id"]
        self.wallet = service.add(self.s, "accounts", name="测试钱包", currency="CNY", balance=0, included=True)
        self.source = self.expense()

    def expense(self):
        from ledger.service import event
        return event(self.s, dict(book=self.book, date=JAN, category="交通"), "expense",
                     [[self.wallet["id"], -10000]], expense=10000)

    def claim(self, source):
        from ledger.plans import pending_claim
        return pending_claim(self.s, source)

    def batch(self, items, **params):
        from ledger.reimbursements import validate_batch, settle_batch
        p = dict(book=self.book, currency="CNY", date=FEB, time="13:27", owner=1,
                 account=self.wallet["id"], items=[dict(id=c["id"], remaining=c["remaining"],
                 amount=str(amount), close=close) for c, amount, close in items])
        p.update(params)
        validate_batch(p)
        settle_batch(self.s, p)
        return self.s["events"][-1]

    def check(self, expense, income, delta, remaining):
        from ledger.reports import report
        from ledger.month import month_page
        from ledger.reimbursements import reimbursement_list
        for day, out, inc in [(JAN, 10000, 0), (FEB, expense, income)]:
            page = month_page(self.s, self.book, dict(month=day[:7]))
            stats = report(self.s, dict(date=day))
            self.assertEqual((page["expense"], page["income"], stats["expense"], stats["income"]),
                             (out, inc, out, inc))
        self.assertEqual(self.wallet["balance"], -10000 + delta)
        self.assertEqual(self.source["expense"], 10000)
        rows = reimbursement_list(self.s, self.book, dict(status="all"))["rows"]
        self.assertEqual([(r["remaining"], r["date"]) for r in rows],
                         [] if remaining is None else [(remaining, JAN)])

    def test_partial_then_rest_and_independent_undo(self):
        from ledger.entries import delete_entry
        c = self.claim(self.source)
        a = self.batch([(c, 80, False)])
        self.assertEqual((a["claim"], a["postings"], a["time"]), (c["id"], [[self.wallet["id"], 8000]], "13:27"))
        self.check(-8000, 0, 8000, 2000)
        b = self.batch([(c, 20, False)])
        self.check(-10000, 0, 10000, 0)
        delete_entry(self.s, dict(id=a["id"], version=1))
        self.assertEqual(c["settlements"], [b["id"]])
        self.check(-2000, 0, 2000, 8000)

    def test_full(self):
        self.batch([(self.claim(self.source), 100, False)])
        self.check(-10000, 0, 10000, 0)

    def test_excess(self):
        self.batch([(self.claim(self.source), 120, False)])
        self.check(-10000, 2000, 12000, 0)

    def test_close_to_wallet(self):
        c = self.claim(self.source)
        receipt = self.batch([(c, 80, True)])
        self.assertEqual([e["kind"] for e in self.s["events"]], ["expense", "receipt"])
        self.assertEqual((receipt["claim"], receipt["expense"]), (c["id"], -8000))
        self.check(-8000, 0, 8000, 0)

    def test_ambiguous_receipt_blocks_entire_batch(self):
        from ledger.entries import delete_entry
        c, d = self.claim(self.source), self.claim(self.expense())
        receipt = self.batch([(c, 80, True), (d, 100, True)])
        self.s["reimbursementReceiptInventory"] = [c["settlements"][0]]
        before = deepcopy(self.s)
        with self.assertRaises(ValueError):
            delete_entry(self.s, dict(id=receipt["id"], version=1))
        self.assertEqual(self.s, before)

    def test_close_without_account(self):
        r = self.batch([(self.claim(self.source), 80, True)], account=None)
        self.assertEqual(r["postings"], [])
        self.check(-8000, 0, 0, 0)

    def test_partial_without_account(self):
        from ledger.month import month_page
        from ledger.reports import report
        from ledger.reimbursements import reimbursement_list
        self.batch([(self.claim(self.source), 80, False)], account=None)
        self.check(-8000, 0, 0, 2000)
        page = month_page(self.s, self.book, dict(month=FEB[:7]))
        self.assertEqual((page["received"], page["allocated"]), (0, 8000))
        self.assertEqual(report(self.s, dict(date=FEB))["receipts"], 0)
        row, = reimbursement_list(self.s, self.book, {})["rows"]
        self.assertEqual((row["receivedMinor"], row["actual"]), (0, 8000))

    def test_same_day_time(self):
        self.source["time"] = "13:27"
        claim = self.claim(self.source)
        before = deepcopy(self.s)
        with self.assertRaises(ValueError):
            self.batch([(claim, 80, False)], date=JAN, time="13:26")
        self.assertEqual(self.s, before)
        self.batch([(claim, 80, False)], date=JAN, time="13:27")
        self.assertEqual(claim["remaining"], 2000)

    def test_legacy_same_day_replay(self):
        from ledger.reimbursements import settle_batch, validate_batch
        self.source["time"] = "13:27"
        claim = self.claim(self.source)
        command = dict(date=JAN, owner=1, book=self.book, currency="CNY", account=self.wallet["id"],
                       items=[dict(id=claim["id"], remaining=10000, amount="80", close=False)])
        validate_batch(command)
        settle_batch(self.s, command)
        self.assertEqual(claim["remaining"], 2000)

    def test_batch_failure_then_reverse_all(self):
        from ledger.entries import delete_entry
        c, d = self.claim(self.source), self.claim(self.expense())
        before = deepcopy(self.s)
        with self.assertRaises(ValueError):
            self.batch([(c, 80, True), ({**d, "remaining": 1}, 100, True)])
        self.assertEqual(self.s, before)
        a = self.batch([(c, 80, True), (d, 100, True)])
        args = dict(id=a["id"], version=1)
        after = deepcopy(self.s)
        with self.assertRaises(ValueError):
            delete_entry(self.s, args, protected={c["settlements"][0]})
        self.assertEqual(self.s, after)
        delete_entry(self.s, args)
        with self.assertRaises(ValueError):
            delete_entry(self.s, args)
        self.assertEqual(self.s, {**before, "seq": after["seq"]})

    def refund(self, amount, account=None):
        from ledger.entries import refund
        return refund(self.s, dict(date=FEB, event=self.source["id"], amount=str(amount),
                                   account=account or self.wallet["id"]))

    def test_refund_80(self):
        self.refund(80)
        self.check(-8000, 0, 8000, None)

    def test_refund_120(self):
        self.refund(120)
        self.check(-10000, 2000, 12000, None)

    def test_refund_then_claim(self):
        self.refund(20)
        c = self.claim(self.source)
        self.assertEqual(c["remaining"], 8000)
        self.batch([(c, 80, True)])
        self.check(-10000, 0, 10000, 0)

    def test_cross_currency(self):
        from ledger.service import add
        usd = add(self.s, "accounts", name="美元", currency="USD", balance=0)
        with self.assertRaises(ValueError):
            self.refund(80, usd["id"])
        c = self.claim(self.source)
        with self.assertRaises(ValueError):
            self.batch([(c, 80, True)], account=usd["id"])
        self.assertEqual((c["remaining"], usd["balance"], len(self.s["events"])), (10000, 0, 1))


if __name__ == "__main__":
    unittest.main()
