"""Synthetic native API/replay for billing-period and repayment projections."""
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import sys
from unittest import TestCase, main
from unittest.mock import patch
from types import ModuleType

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

settings.configure(SECRET_KEY="synthetic", INSTALLED_APPS=["django.contrib.auth",
                   "django.contrib.contenttypes", "ledger", "ledger.extras"],
                   DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}, USE_TZ=True)
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.models import Command
from ledger.service import apply, snapshot
from ledger.views import api
from ledger.attachments import backup, restore


def setUpModule():
    call_command("migrate", run_syncdb=True, verbosity=0)


class BillingPeriods(TestCase):
    def setUp(self):
        hooks = {}
        for name, attrs in {
            "ledger.historical": dict(ACTION="history", OWNER="fixture", replay=None),
            "ledger.historical_installments": dict(ACTION="history-installment", RESUME="resume-fixture"),
            "ledger.extras.archive": dict(export=lambda ledger: None),
        }.items():
            hooks[name] = ModuleType(name)
            vars(hooks[name]).update(attrs)
        self.enterContext(patch.dict(sys.modules, hooks))
        self.enterContext(patch("ledger.service.amendment_handlers", return_value={}))
        self.user = get_user_model().objects.create(username=self._testMethodName)
        self.book = apply(self.user, "book", {"name": "Fixture"}, "book")["id"]
        self.serial = 0

    def write(self, action, **data):
        self.serial += 1
        return apply(self.user, action, dict(book=self.book, owner=self.user.pk, **data), f"fixture-{self.serial}")

    def accounts(self, *, date="2023-07-30", kind="借入", amount="0", **schedule):
        card = self.write("account", date=date, kind=kind, subtype="其他信用", visible=False,
                          name="Synthetic card", currency="USD", limit="300", amount=amount,
                          accountDisplay={"version": 1, **schedule})["id"]
        wallet = self.write("account", date=date, kind="钱包", name="Synthetic wallet", currency="USD")["id"]
        return card, wallet

    def read(self, day, user=None):
        user = user or self.user
        request = RequestFactory().post("/api/v1/credit", dict(owner=user.pk, book=self.book,
                                           month=day[:7], asOf=day), content_type="application/json")
        request.user = user
        response = api(request, "credit")
        self.assertEqual(response.status_code, 200)
        return json.loads(response.content)

    def test_statement_repayment_rechecks_original_currency_under_the_write_lock(self):
        card, _ = self.accounts(statementDay=12, repaymentDay=21)
        payer = self.write('account', date='2023-07-30', kind='钱包', name='Synthetic CNY wallet', currency='CNY')['id']
        self.write('expense', account=card, date='2026-12-12', amount='7.40')
        self.write('expense', account=card, date='2026-12-22', amount='3.80')
        args = dict(account=payer, to=card, date='2026-12-22', amount='50.00',
                    assetBillRepayment=dict(month='2027-01', current=True))
        before = snapshot(self.user)
        with patch('ledger.service.timezone.now', return_value=datetime(2026, 12, 22, 4, tzinfo=timezone.utc)):
            with self.assertRaisesRegex(ValueError, '还款不能超过该账单剩余应还'):
                self.write('transfer', **args, received='7.41')
            self.assertEqual(snapshot(self.user), before)
            self.write('transfer', **args, received='7.40')
            with self.assertRaisesRegex(ValueError, '还款不能超过该账单剩余应还'):
                self.write('transfer', **args, received='0.01')
        last = snapshot(self.user)['events'][-1]
        self.assertEqual(last['postings'], [[payer, -5000], [card, 740]])
        target = get_user_model().objects.create(username='synthetic-statement-payment-restore')
        restore(target, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(snapshot(target), snapshot(self.user))

    def test_native_account_configurations_round_trip_without_changing_postings(self):
        configurations = [
            ("贷记卡", 28, False, {"repaymentDay": 15}, "sevenAndDue", "2026-09-28", "2026-10-15"),
            ("贷记卡", 28, False, {"repaymentDay": 15}, "sevenAndDue", "2026-09-28", "2026-10-15"),
            ("信用卡", 2, True, {"repaymentMode": "afterStatement", "repaymentOffsetDays": 20}, "sevenAndDue", "2026-09-02", "2026-09-22"),
            ("信用卡", 20, True, {"repaymentDay": 14}, "sevenAndDue", "2026-09-20", "2026-10-14"),
            ("其他信用", 12, False, {"repaymentDay": 21}, "sevenAndDue", "2026-09-12", "2026-09-21"),
            ("蚂蚁花呗", 10, False, {"repaymentMode": "afterStatement", "repaymentOffsetDays": 5}, "threeAndDue", "2026-09-10", "2026-09-15"),
        ]
        records: list[dict] = []
        for index, (kind, day, includes, repayment, mode, posting, due) in enumerate(configurations):
            bank = {"bank": "合成机构"} if kind in ("贷记卡", "信用卡") else {}
            account = self.write("account", date="2026-08-01", kind="信贷", subtype=kind,
                                 name=f"合成账户 {index}", currency="CNY", visible=True, included=True,
                                 limit="100.01", accountDisplay=dict(version=1, repaymentReminder=True, **bank))
            ident = account["id"]
            self.write("expense", account=ident, date=posting, amount="9.22")
            before = snapshot(self.user)["events"]
            fields = dict(version=1, selectable=False, statementDay=day, statementIncludesDay=includes,
                          repaymentReminderMode=mode, reminderTime="08:00", **repayment, **bank)
            edit = dict(editVersion=1, id=ident, name=f"合成账户 {index}", note="合成备注", included=True,
                        limit=f"{120 + index}.55", accountDisplay=fields)
            with self.subTest(account=index):
                self.write("editAccount", **edit)
                self.assertEqual(snapshot(self.user)["events"], before)
                actual = self.read(posting)[str(ident)]
                cutoff = posting if includes else (date.fromisoformat(posting) - timedelta(days=1)).isoformat()
                issued = self.read(cutoff)[str(ident)]["statements"][posting]
                self.assertEqual((issued["repaymentDate"], issued["end"], issued["total"]), (due, cutoff, 922 if includes else 0))
                if not includes:
                    self.assertEqual(actual["statements"][f"2026-10-{day:02d}"]["total"], 922)
                self.assertEqual(actual["assetDisplay"]["limit"], (120 + index) * 100 + 55)
                records.append(edit)
        first = records[0]
        fields = {**first["accountDisplay"], "repaymentReminderMode": "off"}
        self.write("editAccount", **(first | {"accountDisplay": fields}))
        state = snapshot(self.user)
        self.assertEqual(next(a for a in state["accounts"] if a["id"] == first["id"])["accountDisplay"], fields)
        second = records[1]
        self.assertEqual(next(a for a in state["accounts"] if a["id"] == second["id"])["accountDisplay"], second["accountDisplay"])
        target = get_user_model().objects.create(username="synthetic-credit-config-restore")
        restore(target, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(snapshot(target), state)

    def test_payment_settles_prior_cycle_without_erasing_new_charges(self):
        card, wallet = self.accounts(statementMode="monthEnd", statementIncludesDay=False,
                                     repaymentMode="afterStatement", repaymentOffsetDays=10)
        self.write("expense", account=card, date="2023-07-31", amount="10.25")
        self.write("expense", account=card, date="2023-08-30", amount="18.75")
        # Real account-detail repayment entry creates an ordinary transfer.
        self.write("transfer", account=wallet, to=card, date="2023-09-01", amount="29")
        self.write("expense", account=card, date="2023-09-12", amount="7.20")
        self.write("expense", account=card, date="2023-09-30", amount="9")
        state = snapshot(self.user)
        n = Command.objects.filter(ledger__owner=self.user).count()
        before = self.read("2023-08-30")[str(card)]
        self.assertEqual(before["statements"]["2023-08-31"]["remaining"], 2900)
        response = self.read("2023-09-12")
        self.assertNotIn(str(wallet), response)
        credit = response[str(card)]
        old, current, future = (credit["statements"][key] for key in ("2023-08-31", "2023-09-30", "2023-10-31"))
        self.assertEqual((old["start"], old["end"], old["total"], old["remaining"]), ("2023-07-31", "2023-08-30", 2900, 0))
        self.assertEqual((current["start"], current["end"], current["total"], current["remaining"]),
                         ("2023-08-31", "2023-09-29", 720, 720))
        self.assertEqual((future["start"], future["total"]), ("2023-09-30", 0))
        self.assertEqual(credit["billingCycle"]["total"], 0, "legacy calendar summary contract remains unchanged")
        self.assertEqual(snapshot(self.user), state)
        self.assertEqual(Command.objects.filter(ledger__owner=self.user).count(), n)
        target = get_user_model().objects.create(username="synthetic-restore")
        restore(target, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(self.read("2023-09-12", target), response)

    def test_excess_repayment_reduces_the_later_statement_and_carries_across_empty_cycles(self):
        card, wallet = self.accounts(date="2026-08-01", statementDay=20, repaymentDay=14)
        self.write("expense", account=card, date="2026-09-15", amount="900")
        self.write("repayment", account=wallet, to=card, date="2026-10-18", amount="1000")
        self.write("expense", account=card, date="2026-10-21", amount="230")
        # This recorded future payment cannot settle a December read.
        self.write("repayment", account=wallet, to=card, date="2027-01-02", amount="130")
        view = self.read("2026-12-22")[str(card)]["assetDisplay"]
        history = view["statements"]
        self.assertEqual((history["2026-09-20"]["total"], history["2026-09-20"]["remaining"]), (90000, 0))
        self.assertEqual((history["2026-11-20"]["total"], history["2026-11-20"]["remaining"]), (13000, 13000))
        self.assertEqual(view["debt"], 13000)
        self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining=13000))

    def test_refund_and_balance_adjustment_clear_issued_debt_without_erasing_new_spend(self):
        card, _ = self.accounts(date="2026-10-01", statementDay=2,
                                repaymentMode="afterStatement", repaymentOffsetDays=20)
        purchase = self.write("expense", account=card, date="2026-11-29", amount="100")["id"]
        self.write("expense", account=card, date="2026-12-03", amount="35")
        self.write("refund", account=card, event=purchase, date="2026-12-04", amount="99")
        self.write("adjust", account=card, date="2026-12-05", amount="-35", assetScope=True)
        view = self.read("2026-12-22")[str(card)]["assetDisplay"]
        past = view["statements"]["2026-12-02"]
        self.assertEqual((past["total"], past["remaining"]), (10000, 0))
        self.assertEqual(view["statements"]["2027-01-02"]["total"], 3500)
        self.assertEqual(view["debt"], 3500)
        self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining=0))

    def test_recorded_opening_debt_consumes_only_excess_after_actual_prior_bills(self):
        card, wallet = self.accounts(date="2026-10-01", statementDay=20, repaymentDay=14, amount="-900")
        before = self.read("2026-10-22")[str(card)]["assetDisplay"]
        self.assertEqual(before["statements"]["2026-10-20"]["total"], 0, "opening is not an original bill")
        self.assertEqual(before.get("currentBill"), dict(month="2026-10", remaining=90000))
        self.write("expense", account=card, date="2026-11-04", amount="230")
        self.write("repayment", account=wallet, to=card, date="2026-11-14", amount="1000")
        after = self.read("2026-12-22")[str(card)]["assetDisplay"]
        self.assertEqual(after["statements"]["2026-11-20"]["total"], 13000)
        self.assertEqual(after.get("currentBill"), dict(month="2026-12", remaining=13000))

    def test_refund_of_unbilled_purchase_nets_against_its_own_cycle(self):
        card, _ = self.accounts(date="2026-10-01", statementDay=20, repaymentDay=14)
        self.write("expense", account=card, date="2026-11-18", amount="400")
        purchase = self.write("expense", account=card, date="2026-12-17", amount="100")["id"]
        self.write("refund", account=card, event=purchase, date="2026-12-18", amount="99")
        view = self.read("2026-12-22")[str(card)]["assetDisplay"]
        self.assertEqual(view["statements"]["2026-11-20"]["remaining"], 40000)
        self.assertEqual(view["statements"]["2026-12-20"]["total"], 100)
        self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining=40100))

    def test_summary_window_changes_month_without_a_historical_transaction(self):
        expected = [
            (dict(statementDay=28, repaymentDay=15), "2026-12"),
            (dict(statementDay=2, repaymentMode="afterStatement", repaymentOffsetDays=20), "2026-12"),
            (dict(statementDay=20, repaymentDay=14), "2026-12"),
            (dict(statementDay=12, repaymentDay=21), "2027-01"),
            (dict(statementDay=10, repaymentMode="afterStatement", repaymentOffsetDays=5), "2027-01"),
        ]
        for schedule, month in expected:
            for include in (True, False):
                with self.subTest(schedule=schedule, includes=include):
                    card, _ = self.accounts(date="2026-10-01", statementIncludesDay=include, **schedule)
                    view = self.read("2026-12-22")[str(card)]["assetDisplay"]
                    self.assertEqual(view["currency"], "USD")
                    self.assertEqual(view.get("currentBill"), dict(month=month, remaining=0))

    def test_issued_due_excludes_a_booked_installment_in_the_next_statement(self):
        card, _ = self.accounts(date="2026-10-01", statementDay=2,
                                repaymentMode="afterStatement", repaymentOffsetDays=20)
        self.write("expense", account=card, date="2026-11-26", amount="400")
        plan = self.write("createInstallment", account=card, name="Synthetic installment", mode="purchase",
                          currency="USD", count=2, digits=2, startOrdinal=1, amount="100", interest="0",
                          date="2026-12-04", upfront=False, interestFirst=False, interestQuotaFirst=False,
                          releaseAmount="0", roundFirst=False, rounding="half")["id"]
        self.write("tick", group="installments", id=plan, due="2026-12-04")
        view = self.read("2026-12-22")[str(card)]["assetDisplay"]
        self.assertEqual(view["debt"], 45000)
        self.assertEqual(view["pendingInstallments"], dict(total=5000, interest=0))
        self.assertEqual(view["statements"]["2027-01-02"]["total"], 5000)
        self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining=40000))

    def test_short_month_year_boundary_and_statement_day_toggle(self):
        for include in (True, False):
            with self.subTest(include=include):
                date = "2023-11-01"
                card, _ = self.accounts(date=date, statementDay=31, statementIncludesDay=include)
                self.write("expense", account=card, date="2023-12-31", amount="2")
                self.write("expense", account=card, date="2024-02-29", amount="3")
                credit = self.read("2024-02-29")[str(card)]
                statements = credit["statements"]
                winter = statements["2023-12-31" if include else "2024-01-31"]
                spring = statements["2024-02-29" if include else "2024-03-31"]
                self.assertEqual((winter["start"], winter["end"], winter["total"]),
                                 ("2023-12-01", "2023-12-31", 200) if include else ("2023-12-31", "2024-01-30", 200))
                self.assertEqual((spring["start"], spring["end"], spring["total"]),
                                 ("2024-02-01", "2024-02-29", 300) if include else ("2024-02-29", "2024-03-30", 300))

    def test_installment_replaces_origin_and_payment_is_counted_once(self):
        card, wallet = self.accounts(date="2020-01-01", kind="信贷", statementDay=15)
        origin = self.write("expense", account=card, date="2020-01-01", amount="120")["id"]
        plan = self.write("createInstallment", account=card, event=origin, name="Synthetic installment", mode="bill",
                          currency="USD", count=3, digits=2, startOrdinal=1, amount="120", interest="0",
                          date="2020-01-10", upfront=False, interestFirst=False, interestQuotaFirst=False,
                          releaseAmount="40", roundFirst=False, rounding="half")["id"]
        self.write("tick", group="installments", id=plan, due="2020-01-10")
        self.write("repayment", account=wallet, to=card, date="2020-02-01", amount="47")
        self.write("tick", group="installments", id=plan, due="2020-02-10")
        credit = self.read("2020-02-15")[str(card)]
        paid = credit["statements"]["2020-01-15"]
        current = credit["statements"]["2020-02-15"]
        self.assertEqual((paid["total"], paid["remaining"]), (4000, 0))
        self.assertEqual((current["total"], current["remaining"]), (3300, 3300))
        self.write("transfer", account=wallet, to=card, date="2020-02-16", amount="100")
        statements = self.read("2020-02-16")[str(card)]["statements"]
        self.assertEqual(statements["2020-02-15"]["remaining"], 0)
        self.assertEqual((statements["2020-03-15"]["total"], statements["2020-03-15"]["remaining"]), (0, 0))


if __name__ == "__main__":
    main()
