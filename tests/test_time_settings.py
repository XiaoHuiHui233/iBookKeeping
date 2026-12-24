"""Run the real command and replay paths against a synthetic journal."""
from datetime import date
from copy import deepcopy
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


class TimeSettingsTest(TestCase):
    def test_report_counts_only_contributing_postings_at_their_exact_category(self):
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        django_utils = Mock()
        django_utils.timezone.localdate.return_value = date(2024, 3, 10)
        with patch.dict(sys.modules, {"django.db": db, "django.utils": django_utils, "ledger.models": Mock()}):
            from ledger.service import initial
            from ledger.reports import report
            state = initial()
            state["books"] = [{"id": i} for i in (1, 2)]
            state["settings"]["multiBookEnabled"] = True
            def event(book, category, expense, **changes):
                return dict(book=book, category=category, date="2024-03-05", currency="CNY",
                            kind="expense", expense=expense, income=0, postings=[[1, -expense]],
                            tags=["样例"]) | changes

            state["events"] = [
                event(1, "餐", 800), event(1, "餐/面", 900), event(1, "餐/面", 300),
                event(2, "餐/面", 400), event(1, "书", 200),
                event(1, "", 70, kind="repayment", fee=20, interest=50),
                event(1, "工/薪", 0, kind="income", income=600),
                event(1, "餐/面", 500, excludeStats=True),
                event(1, "餐/面", 500, currency="USD"),
                event(1, "餐/面", 500, postings=[[2, -500]]),
                event(1, "餐/面", 500, tags=[]),
                event(1, "餐/面", 100, date="2024-02-05"),
            ]
            for ident, row in enumerate(state["events"], 10):
                row["id"] = ident
            before = deepcopy(state)
            result = report(state, dict(date="2024-03-10", accounts=[1], tags=["样例"]))
            self.assertEqual((result["expense"], result["income"], result["previousExpense"]), (2670, 600, 100))
            self.assertEqual(result["rootRanks"], {"餐": 2400, "书": 200, "手续费": 20, "房贷利息": 50})
            self.assertEqual({(r["book"], r["operation"], r["path"], r["metric"]): (r["amount"], r.get("count"))
                              for r in result["categoryTotals"]}, {
                (1, "expense", "餐", "expense"): (800, 1),
                (1, "expense", "餐/面", "expense"): (1200, 2),
                (2, "expense", "餐/面", "expense"): (400, 1),
                (1, "expense", "书", "expense"): (200, 1),
                (1, "", "手续费", "expense"): (20, 1),
                (1, "", "房贷利息", "expense"): (50, 1),
                (1, "income", "工/薪", "income"): (600, 1),
            })
            self.assertEqual(state, before)

    def test_calendar_and_report_read_models(self):
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        imports = {"django.db": db, "django.utils": Mock(), "ledger.models": Mock(),
                   "django.http": Mock(), "django.views.decorators.cache": Mock(),
                   "ledger.extras.models": Mock(), "django.db.models": Mock(), "django.db.models.functions": Mock(), "django.core": Mock(), "django.utils.crypto": Mock()}
        imports["django.utils"].timezone.localdate.return_value = date(2024, 4, 1)
        with patch.dict(sys.modules, imports):
            from ledger.service import initial
            from ledger.budgets import overview
            from ledger.valuation import value_accounts
            from ledger import bill_files
            from ledger.month import month_page
            from ledger.reports import report
            state = initial()
            state["books"] = [{"id": 1, "name": "样本"}]
            state["accounts"] = [dict(id=1, currency="CNY", included=True, name="样本")]
            state["settings"]["timePreferences"] = {"monthStart": 31}
            dates = ["2024-02-01", "2024-02-29", "2024-03-30", "2024-03-31"]
            state["events"] = [dict(id=i, book=1, date=d, currency="CNY", kind="expense",
                                    expense=i, income=0, postings=[[1, -i]], tags=[], category="样本", time="12:30", note="")
                               for i, d in enumerate(dates, 1)]
            listing = month_page(state, 1, {"month": "2024-02"})
            self.assertEqual([r["date"] for r in listing["rows"]], dates[1:3][::-1])
            self.assertEqual(listing["expense"], 5)
            self.assertEqual(listing["budgetExpense"], 3)
            grid = month_page(state, 1, {"month": "2024-02", "day": dates[0]})
            self.assertEqual(list(grid["days"]), dates[:2])
            self.assertEqual([r["date"] for r in grid["rows"]], dates[:1])
            self.assertEqual(grid["expense"], listing["expense"])
            self.assertEqual(month_page(state, 1, {"month": "2024-02", "day": dates[2]})["rows"], [])
            budget = overview(state, dict(book=1, currency="CNY", period="month", date=dates[1]))
            self.assertEqual((budget["start"], budget["end"], budget["used"]), (*dates[:2], 3))
            valuation = value_accounts(state, "CNY", dates[1])
            self.assertEqual((valuation["date"], valuation["net"]), (dates[1], -3))
            with patch.object(bill_files, "snapshot", return_value=state):
                bill_files.Command.objects.filter.return_value.values_list.return_value = range(1, 5)
                export = bill_files.filtered_export(Mock(), dict(start=dates[1], end=dates[1], output="csv"))
                self.assertEqual(export["count"], 1)
                self.assertIn(dates[1] + ",12:30", export["csv"])
            monthly = report(state, {"date": dates[1]})
            self.assertEqual((monthly["expense"], monthly["previousExpense"]), (5, 1))
            custom = report(state, {"period": "custom", "start": dates[2], "end": dates[3]})
            self.assertEqual((custom["expense"], custom["start"], custom["end"]), (7, *dates[2:]))

    def test_period_boundaries(self):
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        with patch.dict(sys.modules, {"django.utils": Mock(), "django.db": db, "ledger.models": Mock()}):
            from ledger.reports import bounds
            for day, start, end in [
                ("2024-02-28", "2024-01-31", "2024-02-28"),
                ("2024-02-29", "2024-02-29", "2024-03-30"),
                ("2023-02-28", "2023-02-28", "2023-03-30"),
                ("2025-01-01", "2024-12-31", "2025-01-30"),
            ]:
                actual = bounds(date.fromisoformat(day), "month", {"monthStart": 31})
                self.assertEqual(tuple(map(str, actual)), (start, end))
            week = bounds(date(2024,1,1), "week", {"weekStart": 0})
            self.assertEqual(tuple(map(str, week)), ("2023-12-31", "2024-01-06"))

    def test_owner_validation_and_replay(self):
        # Only replace the persistence boundary and unavailable private imports.
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        private = SimpleNamespace(RESUME="private-resume", ACTION="private-import")
        imports = {"django.db": db, "django.utils": Mock(), "ledger.models": Mock(),
                   "ledger.historical_installments": private}
        with patch.dict(sys.modules, imports):
            from ledger import service
            alice, bob = SimpleNamespace(pk=3), SimpleNamespace(pk=4)
            ledgers = {owner.pk: Mock(state=service.initial()) for owner in (alice, bob)}
            state = ledgers[3].state
            state["events"] = [{"date": "2001-02-03"}, {"date": "2001-02-04", "time": "00:00"}]
            original = deepcopy(state)
            journal = {}

            def record(ledger, key, **command):
                journal[ledger, key] = SimpleNamespace(**deepcopy(command))

            def lookup(ledger, key):
                return Mock(first=lambda: journal.get((ledger, key)))

            with (patch.object(service, "locked_ledger", lambda user: ledgers[user.pk]),
                  patch.object(service, "amendment_handlers", return_value={}),
                  patch.object(service, "Command") as commands):
                commands.objects.create.side_effect = record
                commands.objects.filter.side_effect = lookup
                for key, prefs in [("hour24", {"hour24": True}), ("master", {"billTime": False}),
                                   ("monthStart", {"monthStart": 31})]:
                    data = {"owner": 3, "timePreferences": prefs}
                    service.apply(alice, "settings", data, key)
                    service.apply(alice, "settings", data, key)
                self.assertEqual(len(journal), 3)
                self.assertEqual(state, original | {"settings": original["settings"] | {
                    "timePreferences": dict(hour24=True, billTime=False, monthStart=31)}})
                saved = deepcopy(state)
                for bad in [{}, {"hour24": 1}, {"monthStart": True}, {"monthStart": 32}, {"weekStart": 2}, {"hour24": True, "other": False}, None]:
                    with self.assertRaises(ValueError):
                        service.apply(alice, "settings", {"owner": 3, "timePreferences": bad}, "hour24")
                with self.assertRaises(ValueError):
                    service.apply(alice, "settings", {"owner": 3, "timePreferences": {"hour24": 1}}, "hour24", replay=True)
                with self.assertRaises(ValueError):
                    service.apply(alice, "settings", {"owner": 3, "timePreferences": {"hour24": True}, "unknown": 1}, "extra")
                for owner in [None, True, 4]:
                    with self.assertRaises(ValueError):
                        service.apply(alice, "settings", {"owner": owner, "timePreferences": {"hour24": True}}, "hour24")
                with self.assertRaises(ValueError):
                    service.apply(bob, "settings", {"owner": 3, "timePreferences": {"hour24": True}}, "hour24")
                self.assertEqual(ledgers[4].state, service.initial())
                self.assertEqual(state, saved)
                self.assertEqual(len(journal), 3)
                history = list(journal.items())
                journal.clear()
                ledgers[3].state = deepcopy(original)
                for (_, key), command in history:
                    service.apply(alice, command.action, command.payload, key, replay=True)
                self.assertEqual(ledgers[3].state, saved)
                service.apply(bob, "settings", {"showReceipts": False}, "older", replay=True)
                self.assertFalse(ledgers[4].state["settings"]["showReceipts"])
                self.assertNotIn("timePreferences", ledgers[4].state["settings"])


if __name__ == "__main__":
    main()
