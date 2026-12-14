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
        return self.post(key, action, data, status)

    def post(self, key, action, data, status=200):
        request = RequestFactory().post("/api/v1/write", dict(action=action, data=data, key=key),
                                        content_type="application/json")
        request.user = self.user
        response = api(request, "write")
        body = json.loads(response.content)
        self.assertEqual(response.status_code, status, body)
        return body

    def test_post_hidden_account_independently_of_selector_preference(self):
        hidden = self.make_account("CNY", "50", visible=False)
        credit = self.make_account("HKD", "0", kind="信贷", visible=False)
        prefs = dict(owner=self.user.pk, book=self.book)
        common = dict(**prefs, date=self.day, amount="2", account=hidden, currency="CNY")
        control = self.post("control", "income", {**common, "account": self.account, "currency": "USD", "category": "工资"})
        hidden_ids = []
        for choose in (False, True, False):
            index = len(hidden_ids)
            self.post(f"pref/{index}", "assetPreferences", {**prefs, "changes": {"chooseHidden": choose}})
            hidden_ids.append(self.post(f"hidden/{index}", "expense", {**common, "category": "餐饮"})["id"])
        transfer = self.post("transfer", "transfer", {**common, "account": self.account, "to": hidden,
                             "currency": "USD", "received": "3"})
        repayment = self.post("repayment", "repayment", {**common, "to": credit, "received": "4"})
        other = apply(self.user, "book", {"name": "独立样本"}, "other")["id"]
        self.post("assignment", "assetPreferences", {**prefs, "changes": {"assignBook": True}})
        self.post("assign", "editAccount", {**prefs, "id": hidden, "assetBook": self.book,
                  "name": "样本账户", "visible": False, "included": True})
        before: dict[str, Any] = snapshot(self.user)
        self.assertIn("不属于", self.post("wrong-book", "income", {**common, "book": other, "category": "工资"}, 400)["error"])
        self.post("wrong-unit", "expense", {**common, "currency": "USD", "category": "餐饮"}, 400)
        self.assertEqual(snapshot(self.user), before)
        rows = {e["id"]: e for e in before["events"]}
        self.assertEqual(rows[control["id"]]["postings"], [[self.account, 200]])
        self.assertEqual([rows[i]["postings"] for i in hidden_ids], [[[hidden, -200]]] * 3)
        self.assertEqual(rows[transfer["id"]]["postings"], [[self.account, -200], [hidden, 300]])
        self.assertEqual(rows[repayment["id"]]["postings"], [[hidden, -200], [credit, 400]])
        self.assertFalse(next(a for a in before["accounts"] if a["id"] == hidden)["visible"])
        self.assertFalse(before["settings"]["assetBooks"][str(self.book)]["chooseHidden"])

    def test_top_up_and_credit_repayment_preserve_both_native_legs_on_replay(self):
        from ledger.month import month_page

        prepaid = self.make_account("HKD", "0", kind="钱包", visible=False)
        funding = self.make_account("CNY", "100", kind="银行")
        scope = dict(owner=self.user.pk, book=self.book)
        credit = self.post("credit-account", "account", dict(**scope, date=self.day, name="合成信用卡",
                           currency="CNY", kind="信贷", amount="0"))["id"]
        self.post("top-up-settings", "assetPreferences", {**scope, "changes": {"chooseHidden": False, "hiddenBills": True}})
        top_up = dict(**scope, account=funding, to=prepaid, currency="CNY", date=self.day,
                      time="08:12", amount="8", received="9.12")
        loaded = self.post("top-up", "transfer", top_up)["id"]
        self.assertEqual(self.post("top-up", "transfer", top_up)["id"], loaded)
        paid = self.post("top-up-repay", "transfer", dict(**scope, account=prepaid, to=credit,
                         currency="HKD", date=self.day, time="08:13", amount="3.21", received="2.69"))["id"]
        state: dict[str, Any] = snapshot(self.user)
        self.assertEqual([(e["id"], e["kind"], e["postings"], e["expense"], e["income"])
                          for e in state["events"] if e["kind"] == "transfer"], [
            (loaded, "transfer", [[funding, -800], [prepaid, 912]], 0, 0),
            (paid, "transfer", [[prepaid, -321], [credit, 269]], 0, 0),
        ])
        for code, ident in (("CNY", loaded), ("HKD", paid)):
            page: dict[str, Any] = month_page(state, self.book, {"month": self.day[:7], "currency": code}, self.user)
            self.assertTrue(any(row["id"] == ident for row in page["rows"]))
            self.assertEqual((page["expense"], page["income"], page["budgetExpense"]), (0, 0, 0))
        restored = get_user_model().objects.create(username="restored-top-up")
        restore(restored, backup(self.user))
        self.assertEqual(snapshot(restored), state)
        self.post("top-up-archive", "assetPreferences", {**scope, "changes": {"organize": {
            "operation": "archive", "account": prepaid}}})
        self.assertIn("已归档", self.post("top-up-denied", "transfer", top_up, 400)["error"])
        self.assertEqual(snapshot(self.user)["events"], state["events"])

    def test_archiving_after_draft_rejects_new_postings_but_keeps_history(self):
        other = self.make_account("CNY", "50")
        scope = dict(owner=self.user.pk, book=self.book)
        fields = dict(operation="expense", account=self.account, currency="USD", amount="2", category="餐饮")
        entry = {**scope, **{k: v for k, v in fields.items() if k != "operation"}, "date": self.day}
        history = self.post("prior", "expense", entry)
        template = self.post("template", "saveTemplate", {**scope, "name": "样本模板", "fields": fields})["id"]
        rule = self.post("rule", "rule", {**scope, **fields, "date": self.day,
                         "period": "day", "interval": 1})["id"]
        self.post("archive", "assetPreferences", {**scope, "changes": {"organize": {
                  "operation": "archive", "account": self.account}}})
        before: dict[str, Any] = snapshot(self.user)
        self.assertEqual(self.post("prior", "expense", entry), history)
        for index, (op, payload) in enumerate((
            ("expense", entry),
            ("income", {**entry, "category": "工资"}),
            ("transfer", {**entry, "to": other, "received": "1"}),
            ("transfer", {**entry, "account": other, "currency": "CNY", "to": self.account, "received": "1"}),
            ("repayment", {**entry, "account": other, "currency": "CNY", "to": self.account, "received": "1"}),
            ("postTemplate", {**scope, "id": template, "version": 1, "fields": {**fields, "account": other, "currency": "CNY"}, "date": self.day}),
            ("correct", {**entry, "id": history["id"], "version": 1, "amount": "3"}),
        )):
            with self.subTest(op=op, account=payload.get("account")):
                self.assertIn("已归档", self.post(f"rejected/{index}", op, payload, 400)["error"])
        self.native("adjust-archived", amount="20", expectedBalance=1425, status=400)
        self.assertFalse(Command.objects.filter(ledger__owner=self.user, key__startswith="rejected/").exists())
        call_command("scheduler", once=True)
        self.assertEqual(snapshot(self.user), before)
        self.assertEqual(before["rules"][0]["id"], rule)
        self.assertEqual(before["rules"][0]["next"], self.day)
        self.assertIn(history["id"], [e["id"] for e in before["events"]])
        self.assertEqual(before["settings"]["assetBooks"][str(self.book)]["archivedAccounts"], [self.account])
        self.post("history-note", "correct", {**entry, "id": history["id"], "version": 1, "note": "保留历史"})
        # Previously accepted journals may contain both manual and scheduled
        # postings after archive. Restoring those commands isn't a new bill.
        apply(self.user, "expense", entry, "old-after-archive", replay=True)
        apply(self.user, "tick", dict(group="rules", id=rule, due=self.day), "old-tick",
              replay=True, calendar_version=2, executed_at="2024-03-03T00:00:00+00:00")
        restored = get_user_model().objects.create(username="restored-archive")
        restore(restored, backup(self.user))
        self.assertEqual(snapshot(restored), snapshot(self.user))

    def test_bill_projection_keeps_automatic_and_statistics_independent(self):
        from django.contrib.auth.models import AnonymousUser
        from ledger.month import month_page, month_view

        hidden = self.make_account("CNY", "0", visible=False, included=False)
        params = dict(owner=self.user.pk, book=self.book, account=hidden, currency="CNY",
                      date=self.day, amount="2", category="餐饮")
        expectations = {}
        for automatic, excludes in ((True, True), (True, False), (False, True), (False, False)):
            key = f"sample/{int(automatic)}/{int(excludes)}"
            fields = {**params, **({"excludeStats": excludes} if automatic or excludes else {})}
            if automatic:
                rule = self.post(key, "rule", {**fields, "operation": "expense", "period": "month",
                                               "interval": 1, "count": 1})["id"]
                apply(self.user, "tick", dict(group="rules", id=rule, due=self.day),
                      f"schedule/rules/{rule}/{self.day}", executed_at="2024-03-03T00:00:00+00:00")
                state: dict[str, Any] = snapshot(self.user)
                ident = state["rules"][-1]["history"][0]
            else:
                ident = self.post(key, "expense", {**fields, "excludeBudget": not excludes})["id"]
            expectations[ident] = (automatic, excludes)

        month = self.day[:7]
        self.assertEqual(month_page(snapshot(self.user), self.book, {"month": month}, self.user)["rows"], [])
        scope = dict(owner=self.user.pk, book=self.book)
        self.post("show-hidden-bills", "assetPreferences", {**scope, "changes": {"hiddenBills": True}})
        self.post("archive-after", "assetPreferences", {**scope, "changes": {"organize": {
                   "operation": "archive", "account": hidden}}})

        request = RequestFactory().get("/api/v1/books/month", dict(month=month, owner=self.user.pk))
        request.user = self.user
        page = month_view(request, self.book)
        self.assertEqual(page.status_code, 200)
        data = json.loads(page.content)
        self.assertEqual((data["expense"], data["days"][self.day]["expense"], data["budgetExpense"]), (400, 400, 600))
        request = RequestFactory().get("/api/v1/state", scope)
        request.user = self.user
        boot = api(request, "state")
        self.assertEqual(boot.status_code, 200)
        for rows in (data["rows"], json.loads(boot.content)["events"]):
            bills = {r["id"]: r for r in rows if r["kind"] == "expense"}
            self.assertEqual(bills.keys(), expectations.keys())
            for ident, (automatic, excludes) in expectations.items():
                row = bills[ident]
                self.assertEqual(row.get("postingLabels", []), ["自动"] if automatic else [])
                self.assertIs(row.get("excludeStats", False), excludes)
                self.assertIs(row["canEdit"], not automatic)
                self.assertIs(row["canDelete"], not automatic)

        # Legacy bills can lack the inline rule marker yet still be linked by exact event ID.
        legacy: dict[str, Any] = snapshot(self.user)
        ident = next(ident for ident, flags in expectations.items() if flags == (True, False))
        old_row = next(e for e in legacy["events"] if e["id"] == ident)
        old_row.pop("rule")
        old_row.pop("occurrenceId")
        legacy_page: dict[str, Any] = month_page(legacy, self.book, {"month": month}, self.user)
        history_row = next(r for r in legacy_page["rows"] if r["id"] == ident)
        self.assertEqual(history_row["postingLabels"], ["自动"])
        self.assertFalse(history_row["canEdit"])

        request = RequestFactory().get("/api/v1/books/month", dict(month=month, owner=self.user.pk))
        request.user = AnonymousUser()
        self.assertEqual(month_view(request, self.book).status_code, 401)
        request.user = get_user_model().objects.create(username="different-owner")
        denied = month_view(request, self.book)
        self.assertEqual(denied.status_code, 400)
        self.assertNotIn("rows", json.loads(denied.content))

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

    def test_currency_category_and_hidden_balance_adjustment(self):
        yen = self.make_account("JPY", "10", visible=False)
        fields = dict(account=yen, expectedBalance=1000, currency="JPY")
        for edits in (dict(amount="1.25"), dict(amount="1000000000000"), dict(currency="USD")):
            self.native("bad", status=400, **(fields | edits))
        self.native("hidden-default", amount="20", asEntry=True, category="工资", **fields)
        fields["expectedBalance"] = 2000
        for cat in (None, "不存在", "工资", "转账"):
            self.native("bad-category", status=400, asEntry=True, amount="5", category=cat, **fields)
        self.native("hidden-expense", amount="5", asEntry=True, category="餐饮", **fields)
        state: dict[str, Any] = snapshot(self.user)
        self.assertEqual(state["events"][-1]["postings"], [[yen, -1500]])
        self.native("wrong-user", status=400, owner=self.user.pk + 1)
        self.native("placeholder", status=400, account=True)

    def edit(self, key, status=200, **overrides):
        data = dict(editVersion=1, owner=self.user.pk, book=self.book, id=self.account,
                    name="修改后的账户", note="新备注", included=False)
        data.update(overrides)
        request = RequestFactory().post("/api/v1/write", dict(action="editAccount", data=data, key=key),
                                        content_type="application/json")
        request.user = self.user
        response = api(request, "write")
        body = json.loads(response.content)
        self.assertEqual(response.status_code, status, body)
        return body

    def test_edit_balance_and_metadata_commit_together(self):
        self.account = self.make_account("CNY", "16.25", kind="银行", subtype="储蓄卡", visible=False,
                                         owner=self.user.pk, accountDisplay={"version": 1, "bank": "中国银行"})
        basis = dict(amount="20.00", expectedBalance=1625, currency="CNY", date=self.day,
                     time="00:00", throughToday=True)
        display = {"version": 1, "bank": "农业银行", "selectable": False}
        before: dict[str, Any] = snapshot(self.user)
        conflict = self.edit("stale-edit", status=409, accountDisplay=display,
                             balanceAdjustment={**basis, "expectedBalance": 0})
        self.assertEqual(conflict["adjustment"], dict(balance=1625, date=self.day, throughToday=True))
        self.assertEqual(snapshot(self.user), before)
        self.assertFalse(Command.objects.filter(ledger__owner=self.user, key="stale-edit").exists())
        self.assertEqual(self.edit("edit", accountDisplay=display, balanceAdjustment=basis), {"id": self.account})
        self.assertEqual(self.edit("edit", accountDisplay=display, balanceAdjustment=basis), {"id": self.account})
        state: dict[str, Any] = snapshot(self.user)
        self.assertEqual(len(state["events"]), len(before["events"]) + 1)
        added = state["events"][-1]
        self.assertEqual((added["kind"], added["postings"], added["income"], added["expense"]),
                         ("adjust", [[self.account, 375]], 0, 0))
        row = next(a for a in state["accounts"] if a["id"] == self.account)
        self.assertEqual((row["name"], row["note"], row["included"], row["visible"], row["accountDisplay"],
                          row["kind"], row["subtype"], row["currency"]),
                         ("修改后的账户", "新备注", False, False, display, "银行", "储蓄卡", "CNY"))
        self.edit("re-enable", accountDisplay={"version": 1, "bank": "农业银行"}, included=True, note="", visible=True)
        state = snapshot(self.user)
        self.assertEqual(len(state["events"]), len(before["events"]) + 1)
        row = next(a for a in state["accounts"] if a["id"] == self.account)
        self.assertEqual((row["visible"], row["included"], row["note"], row["accountDisplay"]),
                         (True, True, "", {"version": 1, "bank": "农业银行"}))
        other = get_user_model().objects.create(username="replayed-edit")
        self.clock.return_value = date(2030, 1, 1)
        restore(other, backup(self.user))
        self.assertEqual(snapshot(other), state)

    def test_edit_rejects_scope_and_accounting_changes(self):
        basis = dict(amount="20", expectedBalance=1625, currency="USD", date=self.day,
                     time="00:00", throughToday=True)
        before = snapshot(self.user)
        for forbidden in (dict(currency="CNY"), dict(kind="信贷"), dict(subtype="储蓄卡"), dict(visible=1),
                          dict(book=True), dict(book=self.book + 100, balanceAdjustment=basis),
                          dict(balanceAdjustment={**basis, "asEntry": True}),
                          dict(balanceAdjustment={**basis, "currency": "CNY"}),
                          dict(owner=self.user.pk + 1)):
            self.edit("rejected-edit", status=400, **forbidden)
        self.assertEqual(snapshot(self.user), before)
        apply(self.user, "assetPreferences", dict(owner=self.user.pk, book=self.book,
              changes={"organize": {"operation": "archive", "account": self.account}}), "archive")
        archived = snapshot(self.user)
        self.edit("archived-edit", status=400, balanceAdjustment=basis)
        self.edit("archived-visible", status=400, visible=True)
        self.assertEqual(snapshot(self.user), archived)


if __name__ == "__main__":
    call_command("migrate", verbosity=0)
    main()
