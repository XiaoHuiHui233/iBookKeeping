"""Synthetic cards, including an all-foreign group and one CNY funding account."""
import json
import os
from pathlib import Path
import sys
from types import ModuleType
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

pg = os.getenv("CARD_TEST_PG") == "1"
database = (dict(ENGINE="django.db.backends.postgresql", HOST="/db", NAME="test_ledger") if pg else
            dict(ENGINE="django.db.backends.sqlite3", NAME=":memory:"))
settings.configure(SECRET_KEY="fixture-only", ROOT_URLCONF="ledger.urls", TIME_ZONE="Asia/Shanghai", USE_TZ=True,
    INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
    DATABASES={"default": database})
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from ledger.service import initial, snapshot
from ledger.credit_groups import group_detail
from django.test import RequestFactory
from ledger.attachments import backup, restore
from ledger.models import Ledger, Command
from ledger.month import posting_rows
from ledger.asset_preferences import summary
from ledger.reports import report
from ledger.views import api

DAY = "2025-02-14"


def fixture(ledger, entry):
    s = initial()
    s.update(books=[dict(id=1, name="Fixture")], seq=10, accountPresentationGroups=[[2, 3, 4]],
             accounts=[dict(id=i, currency=currency, name="Synthetic" if i != 5 else "Funding",
                            visible=True, kind="信贷" if i != 5 else "银行", subtype="贷记卡" if i != 5 else "储蓄卡",
                            accountDisplay=dict(statementDay=16, repaymentDay=3), balance=0, included=True)
                       for i, currency in enumerate(["USD", "GBP", "HKD", "CNY"], 2)])
    if entry["payload"].get("yuan"):
        s["accounts"][2]["currency"] = "CNY"
        if entry["payload"].get("opening"):
            s["events"] = [dict(id=7, book=1, kind="opening", date="2025-02-01", time="00:00", currency="CNY",
                                tags=[], note="", expense=0, income=0, postings=[[4,-10000]])]
            s["accounts"][2]["balance"] = -10000
    ledger.state = s
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=entry["action"], key=entry["key"], payload=entry["payload"], result={})


class CardCny(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        # No migration adapters or customer data are needed for a native book.
        hooks = {"historical": dict(ACTION="legacy-fixture", OWNER="fixture", replay=fixture),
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
        self.ledger = Ledger.objects.create(owner=self.user)
        fixture(self.ledger, dict(action="legacy-fixture", key="base", payload={}))
        self.scope = dict(book=1, members=[2, 3, 4], surface="visible")
        self.rate("USD", "6.7132")
        self.rate("GBP", "10")
        self.rate("HKD", "0.95")

    def post(self, action, key, status=200, **data):
        req = RequestFactory().post("/api/v1/write", json.dumps(dict(action=action, data=data, key=key)),
                                    content_type="application/json")
        req.user = self.user
        response = api(req, "write")
        self.assertEqual(response.status_code, status, response.content)
        return json.loads(response.content).get("id")

    def rate(self, code, value, day="2025-02-01"):
        self.post("exchangeRate", f"{code}/{day}/{value}", book=1, currency=code, target="CNY", date=day, rate=value)

    def spend(self, account, amount, key, clock="11:15", day=DAY, **data):
        return self.post("expense", key, book=1, account=account, date=day, time=clock, amount=amount, **data)

    def repay(self, key="payment", amount="200", **kwargs):
        return self.post("repayCreditGroup", key, **(dict(self.scope, owner=self.user.pk, account=5,
                         amount=amount, date=DAY, time="11:15", note="settled") | kwargs))

    def view(self, day="2025-02-20", owner=None):
        req = RequestFactory().post("/api/v1/creditGroup", dict(self.scope, owner=(owner or self.user).pk, asOf=day),
                                    content_type="application/json")
        req.user = owner or self.user
        response = api(req, "creditGroup")
        self.assertEqual(response.status_code, 200, response.content)
        return json.loads(response.content)

    def test_original_currency_frozen_and_cny_paid_once(self):
        first = self.spend(3, "10", "prior", "09:00")
        usd = self.spend(2, "65.42", "board-game")
        self.assertEqual(self.view()["balancesCny"][str(usd)], "-53918")
        self.rate("USD", "8", DAY)
        self.assertEqual(self.view()["balancesCny"][str(usd)], "-53918")
        payment = self.repay()
        self.assertEqual(self.repay(), payment)
        self.rate("GBP", "12", DAY)
        s = snapshot(self.user)
        self.assertEqual([e["postings"] for e in s["events"]], [[[3,-1000]], [[2,-6542]], [[5,-20000]]])
        self.assertEqual([a["balance"] for a in s["accounts"]], [-6542,-1000,0,-20000])
        v = self.view()
        self.assertEqual(v["flowsCny"], {str(first):"-10000",str(usd):"-43918",str(payment):"20000"})
        self.assertEqual(v["balancesCny"], {str(first):"-10000",str(usd):"-53918",str(payment):"-33918"})
        self.assertEqual(v["repaymentsCny"], {str(payment):"20000"})
        self.assertEqual(v["debt"], "33918")
        self.assertEqual(v["statements"]["2025-02-16"]["total"], "33918")
        self.assertEqual(v["currentBill"]["remaining"], "33918")
        before = json.loads(json.dumps(backup(self.user)))
        other = get_user_model().objects.create(username="replayed")
        self.addCleanup(other.delete)
        restore(other, before)
        self.assertEqual(snapshot(other), s)
        self.assertEqual(self.view(owner=other), v)
        self.assertEqual(backup(other), before)

    def test_stock_report_and_quota_match_the_same_booked_debt(self):
        self.post("editCreditGroup", "config", **self.scope, owner=self.user.pk, editVersion=1, revision=0, limitCny="1000")
        self.spend(3, "10", "prior")
        self.spend(2, "65.42", "charge")
        paid = self.repay()
        self.rate("USD", "12", DAY)
        self.rate("GBP", "15", DAY)
        s = snapshot(self.user)
        result = summary(s, 1, "CNY")
        self.assertEqual(sum(int(result["balancesCny"][i]) for i in (2,3,4)), -33918)
        self.assertEqual(result["net"], -53918)
        totals = report(s, dict(date=DAY, books=[1], currency="CNY", convert=True), False)
        self.assertEqual((totals["expense"], totals["income"], totals["days"][-1]["net"]), (53918, 0, -53918))
        self.assertEqual(totals["metricRows"]["还款"], [dict(eventId=paid, amount=20000)])
        req = RequestFactory().post("/api/v1/credit", dict(owner=self.user.pk, book=1, month="2025-02", asOf=DAY), content_type="application/json")
        req.user = self.user
        self.assertEqual(json.loads(api(req, "credit").content)["2"]["assetDisplay"]["groupQuota"]["availableCny"], "66082")

    def test_missing_legacy_basis_is_not_the_current_rate_or_zero(self):
        self.spend(2,"65.42","legacy")
        self.ledger.refresh_from_db()
        legacy = self.ledger.state["events"][0]
        legacy.pop("cardCny")
        self.ledger.save(update_fields=["state"])
        paid = self.repay()
        s = snapshot(self.user)
        self.assertIsNone(self.view()["balancesCny"][str(paid)])
        self.assertEqual(self.view()["flowsCny"][str(paid)], "20000")
        self.assertIsNone(self.view()["debt"])
        self.assertIsNone(self.view()["currentBill"]["remaining"])
        self.assertIsNone(summary(s,1,"CNY")["net"])
        from ledger.card_cny import audit_missing
        self.assertEqual(audit_missing(s, 1), [{"members":[2,3,4], "events":[legacy["id"]]}])
        self.assertNotIn("待核对", json.dumps(self.view(), ensure_ascii=False))
        self.assertEqual(snapshot(self.user), s)

    def test_no_quote_rejects_new_foreign_bill_and_future_quote(self):
        original = snapshot(self.user)
        self.post("expense", "missing", 400, book=1, account=2, date="2024-12-31", amount="5")
        self.assertEqual(original, snapshot(self.user))
        self.spend(2,"5","explicit",day="2024-12-31", confirmedRate="7.2",rateTarget="CNY")
        self.assertEqual(self.view()["debt"], "3600")

    def test_replay_same_date_quote_changes_and_corrections(self):
        a = self.spend(2,"65.42","a",clock="11:22")
        self.rate("USD", "7.125", DAY)
        b = self.spend(2,"0.04","b",clock="11:20")
        c = self.spend(2,"0.04","c",clock="11:20")
        self.rate("USD", "6", DAY)
        self.post("correct", "edit-note", book=1, id=a, account=2, date=DAY, time="11:22", amount="65.42", version=1, note="note")
        self.assertEqual(self.view()["balancesCny"], {str(a):"-43976",str(b):"-29",str(c):"-58"})
        self.post("correct", "edit-value", book=1, id=c, account=2, date=DAY, time="11:20", amount="1", version=1)
        self.assertEqual(self.view()["balancesCny"], {str(a):"-44547",str(b):"-29",str(c):"-629"})
        self.assertEqual(self.view(day="2025-02-13")["debt"], "0")
        other = get_user_model().objects.create(username="rounding")
        self.addCleanup(other.delete)
        restore(other, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(self.view(owner=other), self.view())

    def test_yuan_opening_overpayment_and_delete(self):
        self.ledger.command_set.all().delete()
        fixture(self.ledger, dict(action="legacy-fixture", key="base", payload={"yuan":True}))
        self.rate("USD", "6.7132")
        prior = self.spend(4, "100", "old")
        self.spend(2, "65.42", "foreign")
        payment = self.repay(amount="550")
        self.assertEqual(self.view()["balancesCny"], {str(prior):"-10000",str(prior+1):"-53918",str(payment):"1082"})
        self.assertEqual(self.view()["debt"], "0")
        state = snapshot(self.user)
        rows = posting_rows(state, state["events"], self.user)
        self.assertEqual(rows[-1]["operationLabel"], "还款")
        self.assertFalse(rows[-1]["canEdit"])
        self.assertTrue(rows[-1]["canDelete"])
        self.post("deleteEntry", "del", id=payment, owner=self.user.pk, book=1, version=1)
        self.assertEqual(self.view()["debt"], "53918")
        self.assertEqual(snapshot(self.user)["accounts"][-1]["balance"], 0)

    def test_guard_payment_identity_and_money(self):
        before = snapshot(self.user)
        for bad in (dict(owner=self.user.pk+1), dict(account=3), dict(members=[2,3]), dict(book=2),
                    dict(amount="0"), dict(amount="-1"), dict(surface="hidden"), dict(surface="archive"),
                    dict(members=[2,3,4,4]), dict(received="30"), dict(account=True)):
            self.repay(status=400, **bad)
        self.assertEqual(before, snapshot(self.user))
        self.repay()
        self.repay(status=400, amount="1")
        self.assertEqual(len(self.view()["repaymentsCny"]), 1)

    def test_old_yuan_settlement_and_internal_conversion(self):
        self.spend(2, "65.42", "charge")
        move = self.post("transfer", "internal", book=1, account=2, to=3, amount="5", received="3", date=DAY, time="12:00")
        settle = self.post("transfer", "bank", book=1, account=5, to=3, amount="200", received="21", date=DAY, time="12:01")
        self.assertEqual(self.view()["repaymentsCny"], {str(settle):"20000"})
        self.assertEqual(self.view()["flowsCny"][str(move)], "0")
        self.assertEqual(self.view()["debt"], "23918")
        self.rate("USD", "8", DAY)
        self.assertEqual(self.view()["balancesCny"][str(settle)], "-23918")

    def test_restore_uses_saved_price_without_a_live_quote_lookup(self):
        ident = self.spend(2, "65.42", "purchase")
        self.repay(amount="1")
        raw = json.loads(json.dumps(backup(self.user)))
        record = next(x for x in raw["entries"] if x["key"] == "purchase")
        proof = record["cardLocks"][str(ident)]["2"]
        self.assertEqual((proof["rate"], proof["rateDate"], proof["cny"]), ("6.7132", "2025-02-01", "-43918"))
        other = get_user_model().objects.create(username="frozen")
        self.addCleanup(other.delete)
        with patch("ledger.card_cny.resolve", side_effect=AssertionError("re-priced during replay")):
            restore(other, raw)
            self.assertEqual(self.view(owner=other), self.view())
        broken = get_user_model().objects.create(username="invalid")
        self.addCleanup(broken.delete)
        proof["cny"] = "0"
        with self.assertRaises(ValueError):
            restore(broken, raw)
        self.assertFalse(Ledger.objects.filter(owner=broken).exists())

    def test_foreign_only_payment_matches_oldest_statement_not_twice(self):
        self.spend(3,"10","prior", day="2025-02-02")
        self.spend(2,"65.42","later", day="2025-02-19")
        self.repay(date="2025-02-20")
        v = self.view("2025-03-20")
        self.assertEqual((v["statements"]["2025-02-16"]["total"],v["statements"]["2025-02-16"]["remaining"]), ("10000","0"))
        self.assertEqual((v["statements"]["2025-03-16"]["total"],v["statements"]["2025-03-16"]["remaining"]), ("33918","33918"))
        self.assertEqual(v["debt"], "33918")

    def test_prevent_orphan_payment_on_group_split(self):
        self.spend(2, "65.42", "tx")
        self.repay()
        old = snapshot(self.user)
        self.post("assetPreferences", "hide", 400, book=1, owner=self.user.pk, changes=dict(organize=dict(operation="hide",account=2)))
        self.assertEqual(old, snapshot(self.user))

    def test_repayment_idempotency_race(self):
        if not pg:
            self.skipTest("requires PostgreSQL row locks")
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from django.db import connections
        barrier = Barrier(2, timeout=10)
        self.spend(2, "65.42", "charge")
        def submit(_):
            try:
                barrier.wait()
                return self.repay()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(len(set(pool.map(submit, range(2)))), 1)
        self.assertEqual(self.view()["debt"], "23918")
        self.assertEqual(len(self.view()["repaymentsCny"]), 1)
        self.assertEqual(snapshot(self.user)["accounts"][-1]["balance"], -20000)

    def test_foreign_only_yuan_repayment_idempotent_after_restore(self):
        self.spend(2, "65.42", "dollars")
        self.spend(4, "100", "hk")
        self.spend(3, "0.50", "pounds")
        self.rate("USD", "8.1", DAY)
        self.rate("HKD", "1.51", DAY)
        self.rate("GBP", "12", DAY)
        p = self.repay()
        v = self.view()
        self.assertEqual(v["debt"], "33918")
        self.assertEqual(list(v["balancesCny"].values()), ["-43918", "-53418", "-53918", "-33918"])
        self.assertEqual(len(v["repaymentsCny"]), 1)
        backup_data = backup(self.user)
        other = get_user_model().objects.create(username="same-key")
        self.addCleanup(other.delete)
        restore(other, backup_data)
        self.assertEqual(self.view(owner=other), v)
        original = self.user
        self.user = other
        try:
            self.assertEqual(self.repay(), p)
        finally:
            self.user = original
        self.assertEqual(len(snapshot(other)["events"]), 4)

    def test_storage_failure_atomic_and_actual_cny_payment_scope(self):
        self.spend(2, "65.42", "purchase")
        before = snapshot(self.user)
        with patch.object(Command.objects, "create", side_effect=RuntimeError("rollback")):
            with self.assertRaises(RuntimeError):
                self.repay()
        self.assertEqual(snapshot(self.user), before)
        payment = self.repay()
        for accounts in ([2], [3,4], [2,3,4,5]):
            result = report(snapshot(self.user), dict(date=DAY, books=[1], accounts=accounts, currency="CNY", convert=True), False)
            self.assertEqual(result["metricRows"]["还款"], [dict(eventId=payment, amount=20000)])
        self.post("correct", "wrong", 400, id=payment, account=5, to=3, book=1, version=1, date=DAY, amount="25", received="5")
        self.assertEqual(self.view()["debt"], "23918")

    def test_transfer_with_actual_cny_fee_and_missing_older_entry(self):
        first = self.spend(2,"65.42","first")
        payment = self.post("transfer", "p", book=1, account=5, to=2, amount="200", fee="1.99", received="30", date=DAY, time="11:15")
        self.assertEqual(self.view()["balancesCny"][str(payment)], "-23918")
        self.assertEqual(self.view()["repaymentsCny"], {str(payment):"20000"})
        old = backup(self.user)
        for row in old["entries"]:
            row.pop("cardLocks",None)  # a pre-lock journal: no evidence for the purchase
        other = get_user_model().objects.create(username="old-unpriced")
        self.addCleanup(other.delete)
        restore(other,old)
        view = self.view(owner=other)
        self.assertEqual(view["flowsCny"],{str(first):None,str(payment):"20000"})
        self.assertEqual(view["balancesCny"],{str(first):None,str(payment):None})
        self.assertEqual(backup(other),old)

    def test_read_only_audit_and_hidden_card(self):
        import io
        usd = self.spend(2, "10", "prior")
        self.ledger.refresh_from_db()
        state = self.ledger.state
        for a in state["accounts"][:3]:
            a["visible"] = False
        state["events"][0].pop("cardCny")
        self.ledger.save(update_fields=["state"])
        self.repay(status=400)
        self.repay(surface="hidden")
        s = snapshot(self.user)
        self.assertEqual(len(group_detail(s, dict(self.scope, surface="hidden", asOf=DAY))["repaymentsCny"]), 1)
        from ledger.asset_preferences import visible_events
        self.assertEqual(list(visible_events(s)), [])
        output = io.StringIO()
        call_command("audit_credit_cny", ledger=self.ledger.pk, book=1, stdout=output)
        self.assertEqual(json.loads(output.getvalue()), {"book":1, "missing":[{"members":[2,3,4], "events":[usd]}]})
        self.assertEqual(s, snapshot(self.user))

    def test_rate_table_never_consulted_for_already_booked_balance(self):
        self.spend(2,"65.42","fx")
        state = snapshot(self.user)
        with patch("ledger.valuation.resolve", side_effect=AssertionError("revaluation")):
            self.assertEqual(summary(state,1,"CNY")["net"], -43918)
            self.assertEqual(report(state,dict(books=[1],date=DAY,convert=True),False)["days"][-1]["net"], -43918)

    def test_acceptance_from_yuan_opening_and_actual_bank_debit(self):
        self.ledger.command_set.all().delete()
        fixture(self.ledger, dict(action="legacy-fixture", key="base", payload={"yuan":True, "opening":True}))
        self.rate("USD", "6.7132")
        self.assertEqual(self.view()["debt"], "10000")
        purchase = self.spend(2, "65.42", "board-game", note="桌游")
        self.assertEqual(self.view()["debt"], "53918")
        payment = self.repay()
        self.assertEqual(payment, self.repay())
        expected = self.view()
        self.assertEqual(expected["balancesCny"], {"7":"-10000", str(purchase):"-53918", str(payment):"-33918"})
        self.assertEqual(expected["currentBill"]["remaining"], "33918")
        self.assertEqual(expected["debt"], "33918")
        self.rate("USD", "9.9", DAY)
        self.assertEqual(self.view(), expected)
        target = get_user_model().objects.create(username="acceptance-restore")
        self.addCleanup(target.delete)
        restore(target, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(self.view(owner=target), expected)
        restored = snapshot(target)
        self.assertEqual(restored, snapshot(self.user))
        shown = posting_rows(restored, restored["events"], target)
        self.assertEqual([e["postings"] for e in shown], [[[4,-10000]],[[2,-6542]],[[5,-20000]]])
        self.assertEqual([(r["kind"],r["currency"]) for r in shown], [("opening","CNY"),("expense","USD"),("repayment","CNY")])
        if os.getenv("EXPORT_CARD_FIXTURE") == "1":
            print("ACCEPTANCE", json.dumps(dict(rows=shown, members=restored["accounts"][:3],
                                               payer=restored["accounts"][-1], projection=expected)))

    def test_freeze_incoming_refund_and_exclude_same_name_outsider(self):
        usd = self.spend(2, "65.42", "expense")
        refund = self.post("refund", "refund", event=usd, date=DAY, time="12:00", account=2, amount="5", book=1)
        self.rate("USD", "9.5", DAY)
        self.assertEqual(self.view()["flowsCny"][str(refund)], "3357")
        self.assertEqual(self.view()["debt"], "40561")
        outsider = self.post("account", "new", name="Synthetic", book=1, currency="USD", date=DAY, kind="信贷", subtype="贷记卡")
        self.spend(outsider, "3.5", "separate")
        self.assertNotIn("cardCny", snapshot(self.user)["events"][-1])
        self.assertEqual(self.view()["debt"], "40561")

    def test_old_unproved_price_and_evidence_cannot_be_supplied_as_cash(self):
        self.post("expense", "bad", 400, account=2, amount="5", book=1, date=DAY, cardCny={"2":{"cny":"100"}})
        self.post("income", "bad2", 400, account=3, amount="5", book=1, date=DAY, cardRepayment=dict(members=[2,3,4],amount=500))
        self.assertFalse(snapshot(self.user)["events"])


if __name__ == "__main__":
    unittest.main()
