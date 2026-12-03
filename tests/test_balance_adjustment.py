"""Real write API, command journal and reports on an in-memory synthetic ledger."""
import json
from datetime import date
from pathlib import Path
import sys
from types import SimpleNamespace
from typing import Any
from unittest import TestCase, main
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

settings.configure(SECRET_KEY="fixture", TIME_ZONE="Asia/Shanghai", USE_TZ=True,
                   INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
                   DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}})
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from django.utils import timezone
from ledger.asset_preferences import summary
from ledger.attachments import backup, restore
from ledger.models import Command
from ledger.reports import report
from ledger.service import apply, snapshot
from ledger.views import api


class Adjustment(TestCase):
    day = "2024-03-02"

    def setUp(self):
        # Source-only fixtures do not contain private historical import adapters.
        def unexpected(*_args):
            raise AssertionError("unexpected historical operation")
        adapters = patch.dict(sys.modules, {
            "ledger.historical": SimpleNamespace(ACTION="fixture-history", OWNER="fixture-historical-owner", replay=unexpected),
            "ledger.historical_installments": SimpleNamespace(ACTION="fixture-import", RESUME="fixture-resume", record=unexpected),
            "ledger.extras.archive": SimpleNamespace(export=lambda _ledger: None),
        })
        adapters.start()
        self.addCleanup(adapters.stop)
        handlers = patch("ledger.service.amendment_handlers", return_value={})
        handlers.start()
        self.addCleanup(handlers.stop)
        self.user = get_user_model().objects.create(username=self._testMethodName)
        clock = patch.object(timezone, "localdate", return_value=date.fromisoformat(self.day))
        self.clock = clock.start()
        self.addCleanup(clock.stop)
        self.book = apply(self.user, "book", {"name": "样本账本"}, "book")["id"]
        self.account = self.make_account("USD", "16.25")
        self.legacy = dict(book=self.book, account=self.account, date=self.day, amount="16.25", assetScope=True)

    def make_account(self, currency, amount, **fields):
        return apply(self.user, "account", dict(book=self.book, date="2024-03-01", name="样本账户",
                     currency=currency, amount=amount, **fields), "open/" + currency)["id"]

    def native(self, key, *, action="adjust", status=200, **overrides):
        data = {**self.legacy, "owner": self.user.pk, "adjustVersion": 1, "expectedBalance": 1625,
                "currency": "USD", "throughToday": True, "asEntry": False, "time": "12:31", **overrides}
        request = RequestFactory().post("/api/v1/write", dict(action=action, data=data, key=key),
                                        content_type="application/json")
        request.user = self.user
        response = api(request, "write")
        body = json.loads(response.content)
        self.assertEqual(response.status_code, status, body)
        return body

    def test_default_cutoff_and_legacy_replay(self):
        apply(self.user, "income", dict(book=self.book, account=self.account, date="2024-03-03",
              amount="20", category="工资"), "future")
        result = self.native("default", amount="-3.25")
        state: dict[str, Any] = snapshot(self.user)
        row = state["events"][-1]
        self.assertEqual((row["id"], row["kind"], row["postings"], row["income"], row["expense"]),
                         (result["id"], "adjust", [[self.account, -1950]], 0, 0))
        self.assertEqual(summary(state, self.book, "USD")["balances"][self.account], -325)
        stats = report(state, dict(period="custom", start=self.day, end=self.day, currency="USD"))
        self.assertEqual((stats["income"], stats["expense"]), (0, 0))
        # The unversioned action still includes future postings on an asset-scoped command.
        apply(self.user, "adjust", {**self.legacy, "amount": "10.00"}, "legacy")
        saved: dict[str, Any] = snapshot(self.user)
        self.assertEqual(saved["events"][-1]["postings"], [[self.account, -675]])
        self.assertEqual(saved["accounts"][0]["balance"], 1000)
        other = get_user_model().objects.create(username="replayed")
        self.clock.return_value = date(2030, 1, 1)
        restore(other, backup(self.user))
        self.assertEqual(snapshot(other), saved)

    def test_explicit_difference_and_identical_retry(self):
        up = dict(amount="20.00", asEntry=True, category="工资")
        increased = self.native("up", **up)
        self.assertEqual(self.native("up", **up), increased)
        self.native("up", status=400, **(up | {"amount": "21.00"}))
        self.native("up", status=400, **(up | {"asEntry": 1}))
        self.native("down", amount="0.00", expectedBalance=2000, asEntry=True, category="餐饮")
        self.assertEqual(self.native("zero", amount="0.00", expectedBalance=0, asEntry=True), {"id": 0})
        self.assertEqual(self.native("zero", amount="0.00", expectedBalance=0, asEntry=True), {"id": 0})
        state: dict[str, Any] = snapshot(self.user)
        self.assertEqual([(e["kind"], e["currency"], e["postings"], e["income"], e["expense"])
                          for e in state["events"][1:]],
                         [("income", "USD", [[self.account, 375]], 375, 0),
                          ("expense", "USD", [[self.account, -2000]], 0, 2000)])
        self.assertEqual(state["accounts"][0]["balance"], 0)
        stats = report(state, dict(date=self.day, currency="USD"))
        self.assertEqual((stats["income"], stats["expense"]), (375, 2000))
        self.assertEqual({e["path"]: e["amount"] for e in stats["categoryTotals"]}, {"工资": 375, "餐饮": 2000})
        self.assertEqual(Command.objects.filter(ledger__owner=self.user, action="adjust").count(), 3)
        other = get_user_model().objects.create(username="replayed-entries")
        restore(other, backup(self.user))
        self.assertEqual(snapshot(other), state)

    def test_stale_balance_and_scope_require_new_confirmation(self):
        apply(self.user, "income", dict(book=self.book, account=self.account, date=self.day,
              amount="1.00", category="工资"), "outside")
        stale = self.native("stale", amount="0", status=409)
        self.assertEqual(stale["adjustment"], dict(balance=1725, date=self.day, throughToday=True))
        self.assertFalse(Command.objects.filter(ledger__owner=self.user, key="stale").exists())
        other = apply(self.user, "book", {"name": "其他账本"}, "other")["id"]
        apply(self.user, "income", dict(book=other, account=self.account, date=self.day, amount="8"), "other-book")
        self.native("confirmed", amount="0", expectedBalance=1725)
        self.assertEqual(summary(snapshot(self.user), other, "USD")["balances"][self.account], 800)
        self.clock.return_value = date(2024, 3, 3)
        self.assertEqual(self.native("new-day", expectedBalance=0, status=409)["adjustment"]["date"], "2024-03-03")

    def test_cutoff_preference_change_and_native_amount_boundary(self):
        apply(self.user, "income", dict(book=self.book, account=self.account, date="2024-03-03",
              amount="20", category="工资"), "future")
        apply(self.user, "assetPreferences", dict(owner=self.user.pk, book=self.book,
              changes={"throughToday": False}), "include-future")
        conflict = self.native("old-cutoff", amount="100", status=409)
        self.assertEqual(conflict["adjustment"], dict(balance=3625, date=self.day, throughToday=False))
        upper = "999999999999.99"
        self.native("upper", amount=upper, throughToday=False, expectedBalance=3625)
        before = snapshot(self.user)
        self.assertEqual(summary(before, self.book, "USD")["balances"][self.account], 99999999999999)
        self.native("oversized-entry", amount="-0.01", throughToday=False, expectedBalance=99999999999999,
                    asEntry=True, category="餐饮", status=400)
        self.assertEqual(snapshot(self.user), before)

    def test_currency_category_and_hidden_entry_guards(self):
        yen = self.make_account("JPY", "10", visible=False)
        fields = dict(account=yen, expectedBalance=1000, currency="JPY")
        for edits in (dict(amount="1.25"), dict(amount="1000000000000"), dict(currency="USD"),
                      dict(amount="20", asEntry=True, category="工资")):
            self.native("bad", status=400, **(fields | edits))
        self.native("hidden-default", amount="20", **fields)
        apply(self.user, "assetPreferences", dict(owner=self.user.pk, book=self.book,
              changes={"chooseHidden": True}), "allow-hidden")
        fields["expectedBalance"] = 2000
        for cat in (None, "不存在", "工资", "转账"):
            self.native("bad-category", status=400, asEntry=True, amount="5", category=cat, **fields)
        self.native("hidden-expense", amount="5", asEntry=True, category="餐饮", **fields)
        state: dict[str, Any] = snapshot(self.user)
        self.assertEqual(state["events"][-1]["postings"], [[yen, -1500]])
        self.native("wrong-user", status=400, owner=self.user.pk + 1)
        self.native("placeholder", status=400, account=True)


if __name__ == "__main__":
    call_command("migrate", verbosity=0)
    main()
