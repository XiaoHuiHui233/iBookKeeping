"""Synthetic API, journal and isolated PostgreSQL row-lock integration tests."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
import os
from pathlib import Path
import sys
from threading import Barrier
from types import ModuleType
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

pg = os.getenv("BENEFIT_TEST_PG") == "1"
database = (dict(ENGINE="django.db.backends.postgresql", HOST="/db", NAME="test_ledger") if pg else
            dict(ENGINE="django.db.backends.sqlite3", NAME=":memory:"))
settings.configure(SECRET_KEY="fixture-only", ROOT_URLCONF="ledger.urls", TIME_ZONE="Asia/Shanghai", USE_TZ=True,
    INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
    DATABASES={"default": database})
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import connections
from django.test import RequestFactory
from ledger.attachments import backup, restore, insert
from ledger.models import Ledger, Command
from ledger.month import posting_rows, month_page
from ledger.asset_preferences import summary
from ledger.reports import report
from ledger.views import api

ACTION = "setTransferBenefit"
DAY = "2026-01-04"


class TransferBenefits(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        # No migration adapters or customer data are needed for a native book.
        hooks = {"historical": dict(ACTION="legacy-fixture", OWNER="fixture", replay=None),
                 "extras.archive": dict(export=lambda ledger: None),
                 "historical_installments": dict(ACTION="fixture-plan", RESUME="fixture-resume"),
                 **{k: dict(ACTION=k, record=None) for k in ("import_note_amendment", "manual_root_amendment", "root_amendment")}}
        modules = {"ledger." + k: ModuleType(k) for k in hooks}
        for k, attrs in hooks.items():
            vars(modules["ledger." + k]).update(attrs)
        scope = patch.dict(sys.modules, modules)
        scope.start()
        self.addCleanup(scope.stop)
        self.user = get_user_model().objects.create(username=self._testMethodName)
        self.addCleanup(self.user.delete)
        self.book = self.post("book", "book", name="合成账本")
        base = dict(book=self.book, currency="CNY", date=DAY)
        self.a = self.post("account", "a", **base, name="付款", kind="钱包")
        self.b = self.post("account", "b", **base, name="储值", kind="话费")
        self.c = self.post("account", "c", **base, name="其他", kind="银行")
        self.tx = dict(**base, account=self.a, to=self.b, amount="495", time="09:22")
        self.parent = self.post("transfer", "tx", **self.tx)
        self.fields = dict(id=self.parent, owner=self.user.pk, book=self.book, version=1,
                           mode="credit", amount="5", account=self.b)

    def post(self, action, key, status=200, **data):
        req = RequestFactory().post("/api/v1/write", json.dumps(dict(action=action, data=data, key=key)),
                                    content_type="application/json")
        req.user = self.user
        response = api(req, "write")
        self.assertEqual(response.status_code, status, response.content)
        return json.loads(response.content).get("id")

    def set_benefit(self, key="add", status=200, **fields):
        return self.post(ACTION, key, status, **(self.fields | fields))

    def state(self, owner=None):
        return Ledger.objects.get(owner=owner or self.user).state

    def check(self, a, b, income, *, instant=0, recipient=None, deleted=False, fee=0, principal=49500):
        s = self.state()
        self.assertEqual([v["balance"] for v in s["accounts"]], [a, b, 0])
        for account in s["accounts"]:
            self.assertEqual(account["balance"], sum(n for e in s["events"] for i, n in e["postings"] if i == account["id"]))
        rows = posting_rows(s, s["events"], self.user)
        page = month_page(s, self.book, dict(month=DAY[:7]), self.user)
        self.assertEqual((page["income"], page["expense"]), (income, fee))
        self.assertEqual(page["days"][DAY]["income"], income)
        self.assertEqual(summary(s, self.book, "CNY")["balances"], {self.a: a, self.b: b, self.c: 0})
        self.assertEqual({r["id"] for r in page["rows"] if r.get("benefitOf")},
                         {r["id"] for r in rows if r.get("benefitOf")})
        parents = [v for v in rows if v["kind"] == "transfer"]
        children = [v for v in rows if v["kind"] == "income"]
        self.assertEqual((len(parents), len(children)), (int(not deleted), int(bool(income))))
        stats = report(s, dict(date=DAY, books=[self.book], currency="CNY"), False)
        self.assertEqual((stats["expense"], stats["income"]), (fee, income))
        self.assertEqual(stats["metricTotals"]["充值"], 0 if deleted else principal)
        for label in ("转账优惠", "优惠"):
            self.assertEqual(stats["metricTotals"][label], income + instant)
            self.assertEqual(stats["metricRows"][label], [dict(eventId=children[0]["id"], amount=income)] if income else
                             [dict(eventId=self.parent, amount=instant)] if instant else [])
        if deleted:
            return
        parent, = parents
        self.assertTrue(parent["canSetTransferBenefit"])
        self.assertEqual(parent["postings"], [[self.a, -principal-fee+instant], [self.b, principal]])
        if not (income or instant):
            self.assertNotIn("transferBenefit", parent)
            return
        recipient = recipient or (self.b if income else self.a)
        self.assertEqual(parent["transferBenefit"], dict(amount=income+instant, currency="CNY", account=recipient,
                         mode="credit" if income else "instant", incomeId=children[0]["id"] if income else None))
        if income:
            child, = children
            self.assertEqual((child["benefitOf"], child["postings"], child["income"], child["category"]),
                             (self.parent, [[recipient, income]], income, "转账优惠"))
            self.assertFalse(child["canDelete"] or child["canEdit"] or child["canRefund"])
            self.assertEqual([parent[k] for k in ("date", "time", "timezone", "book")],
                             [child[k] for k in ("date", "time", "timezone", "book")])
            return child["id"]

    def replay(self):
        payload = json.loads(json.dumps(backup(self.user)))
        target = get_user_model().objects.create(username="restore-" + str(get_user_model().objects.count()))
        self.addCleanup(target.delete)
        restore(target, payload)
        self.assertEqual(self.state(target), self.state())
        self.assertEqual(backup(target), payload)
        with self.assertRaises(ValueError):
            restore(target, payload)
        self.assertEqual(self.state(target), self.state())

    def test_credit_change_move_clear_delete_replay(self):
        self.set_benefit()
        cid = self.check(-49500, 50000, 500)
        self.replay()
        self.set_benefit("raise", version=2, amount="8")
        self.assertEqual(cid, self.check(-49500, 50300, 800))
        self.set_benefit("move", version=3, amount="8", account=self.a)
        self.assertEqual(cid, self.check(-48700, 49500, 800, recipient=self.a))
        self.replay()
        self.set_benefit("clear", version=4, amount="0", account=None)
        self.check(-49500, 49500, 0)
        self.replay()
        self.set_benefit("again", version=5)
        self.assertNotEqual(cid, self.check(-49500, 50000, 500))
        deletion = dict(id=self.parent, owner=self.user.pk, book=self.book, version=6)
        for _ in range(2):
            self.post("deleteEntry", "del", **deletion)
        self.check(0, 0, 0, deleted=True)
        self.replay()

    def test_exact_retry_stale_and_invalid_scope(self):
        self.assertEqual(self.set_benefit(), self.parent)
        original = self.state()
        self.assertEqual(self.set_benefit(), self.parent)
        self.set_benefit(status=400, amount="8")
        self.set_benefit("stale", 400, amount="8")
        for change in (dict(book=99), dict(owner=99), dict(account=self.c), dict(account=True), dict(amount="-1"),
                       dict(amount="0.001"), dict(amount=3), dict(mode="guess"), dict(incomeId=22),
                       dict(account=self.b, mode="instant"), dict(account=self.a, mode="instant", amount="496")):
            self.set_benefit("bad", 400, version=2, **change)
        self.assertEqual(original, self.state())
        self.assertEqual(Command.objects.filter(ledger__owner=self.user, action=ACTION).count(), 1)
        self.check(-49500, 50000, 500)

    def test_child_is_not_independently_writable(self):
        self.set_benefit()
        cid = self.check(-49500, 50000, 500)
        old = self.state()
        for action, extra in (("correct", dict(account=self.a, date=DAY, amount="7", currency="CNY")),
                              ("deleteEntry", {}), ("setBillFlag", dict(flag="excludeStats", value=True))):
            self.post(action, "forbid", 400, owner=self.user.pk, book=self.book, id=cid, version=1, **extra)
        self.set_benefit("nested", 400, id=cid)
        with self.assertRaises(ValueError):
            insert(Ledger.objects.get(owner=self.user), cid, "test.txt", "YQ==")
        self.assertEqual(self.state(), old)

    def test_ordinary_transfer_and_same_key_after_removal(self):
        other = self.post("transfer", "ordinary", **(self.tx | dict(to=self.c)))
        self.set_benefit(id=other, account=self.c)
        state = self.state()
        self.assertEqual([a["balance"] for a in state["accounts"]], [-99000, 49500, 50000])
        stats = report(state, dict(date=DAY, books=[self.book]), False)
        self.assertEqual([stats["metricTotals"][k] for k in ("充值", "转账", "转账优惠", "收入")], [49500, 49500, 500, 500])
        self.post("deleteEntry", "del", owner=self.user.pk, book=self.book, version=2, id=other)
        self.set_benefit(id=other, account=self.c)  # Delayed successful retry must not recreate either event.
        self.check(-49500, 49500, 0)
        self.replay()

    def test_instant_switch_correction_and_restoration(self):
        self.set_benefit()
        self.set_benefit("switch", version=2, mode="instant", account=self.a)
        self.check(-49000, 49500, 0, instant=500)
        self.post("correct", "principal", **(self.tx | dict(id=self.parent, amount="510", fee="1", version=3)))
        self.check(-50600, 51000, 0, instant=500, principal=51000, fee=100)
        self.replay()
        self.set_benefit("switch-back", version=4)
        self.check(-51100, 51500, 500, principal=51000, fee=100)
        self.post("correct", "time", **(self.tx | dict(id=self.parent, version=5, time="12:45")))
        self.check(-49500, 50000, 500)
        self.post("correct", "detach", 400, **(self.tx | dict(id=self.parent, version=6, to=self.c)))
        self.replay()

    def test_rollback_when_journal_fails(self):
        self.set_benefit()
        original = self.state()
        with patch.object(Command.objects, "create", side_effect=RuntimeError("simulated write failure")):
            with self.assertRaises(RuntimeError):
                self.set_benefit("fail", version=2, account=self.a)
        self.assertEqual(original, self.state())
        self.check(-49500, 50000, 500)

    def test_unrelated_equal_income_and_expense_discount(self):
        self.post("income", "unrelated", book=self.book, date=DAY, time="09:22", note="转账优惠", account=self.b,
                  currency="CNY", amount="5", category="其他")
        self.post("expense", "normal", book=self.book, date=DAY, amount="10", discount="2", account=self.c,
                  currency="CNY", category="其他")
        before = self.state()
        self.set_benefit()
        self.set_benefit("clear", version=2, amount="0", account=None)
        after = self.state()
        self.assertEqual(before["events"][-2:], after["events"][-2:])
        self.assertEqual(before["accounts"], after["accounts"])
        totals = report(after, dict(date=DAY, books=[self.book]), False)
        self.assertEqual((totals["expense"], totals["income"], totals["components"]["discount"]), (800, 500, 200))
        self.replay()

    def test_scoped_state_exposes_exact_ids_not_guesses(self):
        self.set_benefit()
        request = RequestFactory().get("/api/v1/state", dict(owner=self.user.pk, book=self.book))
        request.user = self.user
        response = api(request, "state")
        self.assertEqual(response.status_code, 200, response.content)
        view = json.loads(response.content)
        index = {e["id"]: e for e in view["events"]}
        source = index[self.parent]
        self.assertTrue(source["canSetTransferBenefit"])
        self.assertEqual(source["postings"], [[self.a, -49500], [self.b, 49500]])
        income = index[source["transferBenefit"]["incomeId"]]
        self.assertEqual(income["benefitOf"], self.parent)
        self.assertEqual(income["postings"], [[self.b, 500]])
        self.assertEqual(income["income"], 500)
        self.assertFalse(income["canEdit"] or income["canDelete"] or income.get("canSetTransferBenefit"))

    def test_same_clock_two_parents_have_independent_ids_and_balances(self):
        other = self.post("transfer", "tx-2", **self.tx)
        self.set_benefit()
        self.set_benefit("other", id=other)
        rows = self.state()["events"]
        self.assertEqual({r["benefitOf"] for r in rows if "benefitOf" in r}, {other, self.parent})
        self.set_benefit("clear", amount="", account=None, version=2)
        s = self.state()
        self.assertEqual([v["balance"] for v in s["accounts"]], [-99000, 99500, 0])
        remaining, = [v for v in s["events"] if "benefitOf" in v]
        self.assertEqual((remaining["benefitOf"], remaining["id"]), (other, rows[-1]["id"]))
        self.replay()

    def test_synthetic_old_records_and_reserved_fields(self):
        ledger = Ledger.objects.get(owner=self.user)
        parent = ledger.state["events"][-1]
        parent.update(historical={"source_ids": ["fixture-a", "fixture-b"]}, note="转账优惠")
        ledger.save(update_fields=["state"])
        self.set_benefit(status=400)
        self.post("transfer", "bad-create", 400, transferBenefit=dict(account=self.b), **self.tx)
        self.post("income", "bad-child", 400, benefitOf=self.parent, account=self.b, book=self.book,
                  amount="5", currency="CNY", date=DAY, category="其他")
        self.assertEqual(ledger.state, self.state())
        self.assertFalse(posting_rows(ledger.state, [parent], self.user)[0].get("canSetTransferBenefit"))

    def test_archived_and_later_balance_adjustment_are_read_only(self):
        ledger = Ledger.objects.get(owner=self.user)
        row = ledger.state["events"][-1]
        ledger.state["settings"]["assetBooks"] = {str(self.book): {"archivedAccounts": [self.b]}}
        ledger.save(update_fields=["state"])
        self.set_benefit(status=400)
        self.assertFalse(posting_rows(ledger.state, [row], self.user)[0].get("canSetTransferBenefit"))
        del ledger.state["settings"]["assetBooks"]
        ledger.state["events"].append(dict(row, id=self.parent + 1, kind="adjust", postings=[[self.a, 0]]))
        ledger.save(update_fields=["state"])
        self.set_benefit(status=400)
        self.assertFalse(posting_rows(ledger.state, [row], self.user)[0].get("canSetTransferBenefit"))
        self.assertEqual(self.state(), ledger.state)

    def test_restoring_broken_replay_rolls_back_all_commands(self):
        self.set_benefit()
        data = deepcopy(backup(self.user))
        data["entries"][-1]["payload"]["id"] = 9999
        other = get_user_model().objects.create(username="broken")
        self.addCleanup(other.delete)
        with self.assertRaises(ValueError):
            restore(other, data)
        self.assertFalse(Ledger.objects.filter(owner=other).exists())
        self.check(-49500, 50000, 500)

    def test_instant_full_reduction_clear_and_delete(self):
        self.set_benefit(mode="instant", account=self.a, amount="495")
        self.check(0, 49500, 0, instant=49500)
        self.set_benefit("clear", version=2, amount="0", account=None)
        self.check(-49500, 49500, 0)
        self.set_benefit("reduce", version=3, mode="instant", account=self.a)
        self.post("deleteEntry", "del", owner=self.user.pk, book=self.book, version=4, id=self.parent)
        self.check(0, 0, 0, deleted=True)
        self.replay()

    def test_stats_flags_follow_original_and_never_change_cash(self):
        self.set_benefit()
        for version, excluded in ((2, True), (3, False)):
            self.post("setBillFlag", "flag" + str(version), id=self.parent, book=self.book, owner=self.user.pk,
                      version=version, flag="excludeStats", value=excluded)
            state = self.state()
            self.assertEqual([a["balance"] for a in state["accounts"]], [-49500, 50000, 0])
            stats = report(state, dict(date=DAY, books=[self.book]), False)
            self.assertEqual((stats["income"], stats["components"]["discount"]), (0, 0) if excluded else (500, 500))
        self.replay()

    def test_credit_uses_beneficiary_currency_and_filters(self):
        fx = self.post("account", "fx", name="Other currency", date=DAY, book=self.book, currency="USD", kind="银行")
        original = self.post("transfer", "fx-transfer", **(self.tx | dict(to=fx, received="80")))
        self.set_benefit(id=original, account=fx, amount="1.25")
        s = self.state()
        self.assertEqual(s["events"][-1]["postings"], [[fx, 125]])
        self.assertEqual(s["events"][-2]["transferBenefit"]["currency"], "USD")
        for code, ident, expected in (("USD", fx, 125), ("USD", self.a, 0), ("CNY", self.a, 0)):
            result = report(s, dict(date=DAY, currency=code, accounts=[ident], books=[self.book]), False)
            self.assertEqual((result["income"], result["components"]["discount"]), (expected, expected))
        self.set_benefit("to-payer", id=original, version=2, account=self.a)
        self.assertEqual([a["balance"] for a in self.state()["accounts"]], [-98500, 49500, 0, 8000])
        self.replay()

    @unittest.skipUnless(pg, "PostgreSQL row locks required")
    def test_simultaneous_writers(self):
        def race(cases):
            barrier = Barrier(2, timeout=12)
            def run(args):
                try:
                    req = RequestFactory().post("/api/v1/write", json.dumps(dict(action=ACTION, key=args[0],
                            data=self.fields | dict(version=args[1], amount=args[2]))), content_type="application/json")
                    req.user = self.user
                    barrier.wait()
                    return api(req, "write").status_code
                finally:
                    connections.close_all()
            with ThreadPoolExecutor(2) as pool:
                return sorted(pool.map(run, cases))
        self.assertEqual(race([("race", 1, "5")] * 2), [200, 200])
        self.check(-49500, 50000, 500)
        self.assertEqual(race([("x", 2, "8"), ("y", 2, "9")]), [200, 400])
        value = self.state()["events"][-1]["income"]
        self.assertIn(value, (800, 900))
        self.check(-49500, 49500 + value, value)
        self.assertEqual(Command.objects.filter(ledger__owner=self.user, action=ACTION).count(), 2)
        self.replay()


if __name__ == "__main__":
    unittest.main()
