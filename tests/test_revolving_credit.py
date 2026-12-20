"""Synthetic native API/replay for billing-period and repayment projections."""
import json
from datetime import date, timedelta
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

    def accounts(self, *, date="2023-07-30", kind="借入", **schedule):
        card = self.write("account", date=date, kind=kind, subtype="其他信用", visible=False,
                          name="Synthetic card", currency="USD", limit="300", accountDisplay={"version": 1, **schedule})["id"]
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
