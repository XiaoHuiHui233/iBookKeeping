"""SQLite regression for signed amendments, using only synthetic import adapters."""
import json
import sys
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

# Shares the reviewed synthetic Django/SQLite setup, not the opening fixture state.
from test_historical_opening import BASE, OWNER, attach_archive, export_archive
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.asset_preferences import summary
from ledger.attachments import backup, restore
from ledger.models import Ledger
from ledger.month import month_page
from ledger.reports import report
from ledger.service import apply, initial
from ledger.views import api

ACTION = "legacy-recurring-stats-v1"
RULE = 51


def entry(event=21, source="fixture-income-a", expected: bool | None = False):
    return dict(action=ACTION, key=f"{ACTION}:{event}", payload=dict(
        version=1, book=1, account=10, event=event, sourceIds=[source], rule=RULE,
        expectedExcludeStats=expected,
    ))


def income(ident, source, day, amount, **flags):
    return dict(id=ident, book=1, kind="income", currency="CNY", date=day,
                time="08:00", timezone="Asia/Shanghai", postings=[[10, amount]],
                income=amount, expense=0, category="其他", note="Synthetic", tags=[],
                location=None, historical={"source_ids": [source], "source_type": 1}, **flags)


def baseline(ledger, _entry):
    s = initial()
    s.update(seq=50, books=[dict(id=1, name="Fixture"), dict(id=2, name="Other")])
    s["accounts"] = [
        dict(id=10, name="Fixture Reserve", kind="银行", currency="CNY", balance=583, note="",
             visible=True, included=True, source_id="fixture-reserve"),
        dict(id=11, name="Fixture Cash", kind="钱包", currency="HKD", balance=123, note="",
             visible=True, included=True, source_id="fixture-cash"),
        dict(id=12, name="Fixture Kept", kind="银行", currency="CNY", balance=1000, note="",
             visible=True, included=True),
    ]
    s["events"] = [
        income(21, "fixture-income-a", "2024-01-10", 201, excludeStats=False),
        income(22, "fixture-income-b", "2024-02-10", 200, excludeBudget=True),
        income(23, "fixture-manual", "2024-01-11", 182),
        dict(id=24, book=1, kind="income", date="2024-01-11", time="08:00", currency="HKD",
             postings=[[11, 123]], income=123, expense=0, category="其他", tags=[]),
        dict(id=25, book=1, kind="adjust", date="2024-01-11", time="08:00", currency="CNY",
             postings=[[12, 1000]], income=0, expense=0, category="其他", tags=[]),
        dict(id=26, book=1, kind="expense", date="2024-01-11", time="08:00", currency="CNY",
             postings=[], income=0, expense=42, category="其他", tags=[]),
    ]

    ledger.state = s
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=BASE, key=BASE, payload={}, result={})


class HistoricalRecurringStatsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        modules = {
            "ledger.historical": SimpleNamespace(ACTION=BASE, OWNER=OWNER, replay=baseline),
            "ledger.historical_installments": SimpleNamespace(ACTION="fixture-installments", RESUME="fixture-resume"),
            "ledger.extras.archive": SimpleNamespace(export=export_archive, attach=attach_archive),
            **{f"ledger.{name}": SimpleNamespace(ACTION=name, record=None) for name in
               ("import_note_amendment", "manual_root_amendment", "root_amendment")},
        }
        self.enterContext(patch.dict(sys.modules, modules))
        self.user = get_user_model().objects.create(username=OWNER)
        self.addCleanup(lambda: get_user_model().objects.all().delete())
        self.ledger = Ledger.objects.create(owner=self.user)
        baseline(self.ledger, None)
        created = apply(self.user, "rule", dict(operation="income", book=1, account=10, currency="CNY", amount="2.00",
                                               period="month", date="2024-03-10", excludeStats=True), "fixture-rule")
        self.assertEqual(created["id"], RULE)
        self.ledger.refresh_from_db()
        self.ledger.state["rules"][0]["history"] = [21, 22]
        self.ledger.save(update_fields=["state"])

    def state(self):
        self.ledger.refresh_from_db()
        return self.ledger.state

    def test_record_changes_only_selected_flag(self):
        from ledger.historical_recurring_stats import preview, read, record
        before = deepcopy(self.state())
        old = backup(self.user)
        self.assertEqual(read(self.ledger, entry())["status"], "missing")
        self.assertEqual(preview(self.ledger, entry())["status"], "validated")
        self.assertEqual(self.state(), before)
        self.assertEqual(backup(self.user), old)
        self.assertEqual(month_page(before, 1, {"month": "2024-01"}, self.user)["income"], 383)
        self.assertEqual(record(self.ledger, entry())["status"], "applied")
        before["events"][0]["excludeStats"] = True
        self.assertEqual(self.state(), before)
        month = month_page(self.state(), 1, {"month": "2024-01"}, self.user)
        self.assertEqual(month["income"], 182)
        patched = next(r for r in month["rows"] if r["id"] == 21)
        self.assertEqual((patched["postingLabels"], patched["excludeStats"], patched["postings"], patched["canEdit"]),
                         (["自动"], True, [[10, 201]], False))
        self.assertEqual(read(self.ledger, entry())["status"], "valid")
        self.assertEqual(preview(self.ledger, entry())["status"], "unchanged")
        self.assertEqual(record(self.ledger, entry())["status"], "unchanged")
        self.assertEqual(backup(self.user)["entries"][:-1], old["entries"])

    def test_invalid_targets_cannot_add_or_override_an_association(self):
        from ledger.historical_recurring_stats import preview, record
        for command in (entry(23, "fixture-manual", None), entry(source="otro"), entry(expected=None)):
            before = backup(self.user)
            with self.assertRaises(ValueError):
                record(self.ledger, command)
            self.assertEqual(backup(self.user), before)
        for mutate in (
            lambda s: s["rules"].append({**s["rules"][0], "id": RULE + 1, "history": [21]}),
            lambda s: s["rules"][0]["history"].append(21),
            lambda s: s["events"][0].update(rule=RULE + 1),
            lambda s: s["events"][2]["historical"].update(source_ids=["fixture-income-a"]),
            lambda s: s["events"][0].update(book=2),
            lambda s: s["rules"][0]["params"].update(account=11),
            lambda s: s["rules"][0]["params"].update(excludeStats=False),
        ):
            prior = deepcopy(self.state())
            mutate(self.ledger.state)
            self.ledger.save(update_fields=["state"])
            with self.assertRaises(ValueError):
                preview(self.ledger, entry())
            mutated = deepcopy(self.state())
            with self.assertRaises(ValueError):
                record(self.ledger, entry())
            self.assertEqual(self.state(), mutated)
            self.ledger.state = prior
            self.ledger.save(update_fields=["state"])

    def test_native_edits_statistics_and_next_tick_are_independent(self):
        from ledger.historical_recurring_stats import record
        before = deepcopy(self.state())
        rule = before["rules"][0]
        for account in before["accounts"][:2]:
            fields = {k: account[k] for k in ("id", "name", "note", "visible")}
            apply(self.user, "editAccount", dict(**fields, book=1, included=False), f"edit-{account['id']}")
        current = self.state()
        self.assertEqual(current["events"], before["events"], "account included never changes event flags")
        self.assertEqual(current["rules"][0], rule)
        assets = summary(current, 1, "CNY")
        self.assertEqual((assets["assets"], assets["missing"], assets["balances"]),
                         (1000, [], {10: 583, 11: 123, 12: 1000}))
        record(self.ledger, entry())
        current = self.state()
        self.assertEqual(current["rules"][0], rule)
        controls = {"month": "2024-01"}
        self.assertEqual(month_page(current, 1, dict(**controls, currency="HKD"), self.user)["income"], 123)
        same_month = month_page(current, 1, controls, self.user)
        self.assertEqual(same_month["budgetExpense"], 42)
        self.assertEqual(report(current, dict(period="month", date="2024-01-10", books=[1]), False)["income"], 182)
        apply(self.user, "tick", dict(group="rules", id=RULE, due="2024-03-10"), "fixture-tick",
              executed_at="2024-03-10T02:00:00+00:00")
        current = self.state()
        self.assertEqual(summary(current, 1, "CNY")["balances"][10], 783)
        future = month_page(current, 1, {"month": "2024-03"}, self.user)
        self.assertEqual(future["income"], 0)
        self.assertEqual([(row["postingLabels"], row["postings"], row["excludeStats"]) for row in future["rows"]],
                         [(["自动"], [[10, 200]], True)])

    def test_amendment_is_not_a_public_write_or_preview_action(self):
        command = entry()
        before = backup(self.user)
        for path, action, key, data in (
            ("preview", ACTION, command["key"], command["payload"]),
            ("write", ACTION, command["key"], command["payload"]),
            ("write", "book", command["key"], {"name": "not written"}),
            ("write", "correct", "protected-edit", {"id": 21, "book": 1, "version": 1, "excludeStats": True}),
            ("write", "deleteEntry", "protected-delete", {"id": 21, "book": 1, "version": 1, "owner": self.user.pk}),
        ):
            request = RequestFactory().post(f"/api/{path}", json.dumps(dict(action=action, key=key, data=data)),
                                            content_type="application/json")
            request.user = self.user
            response = api(request, path)
            self.assertEqual(response.status_code, 400, response.content)
            if action in ("correct", "deleteEntry"):
                self.assertEqual(json.loads(response.content)["error"], "流水关联周期规则")
        self.assertEqual(backup(self.user), before)

    def test_restore_recovers_only_signed_rule_history(self):
        from ledger.historical_recurring_stats import read, record
        attach_archive(self.ledger, {"manifest": {"format": "synthetic"}, "items": [
            {"kind": "leg", "reference": "fixture-income-a", "event": 21, "data": {"status": "native"}},
        ]})
        old = backup(self.user)
        self.assertEqual(old["format"], "ibook-3")
        second = entry(22, "fixture-income-b", None)
        # Restoring in journal order must not require the operator to write by date.
        record(self.ledger, second)
        record(self.ledger, entry())
        signed = backup(self.user)
        Ledger.objects.filter(owner=self.user).delete()
        restore(self.user, old)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.state()["rules"][0]["history"], [])
        self.assertEqual(read(self.ledger, entry())["status"], "missing")
        Ledger.objects.filter(owner=self.user).delete()
        restore(self.user, signed)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.state()["rules"][0]["history"], [21, 22])
        self.assertEqual(backup(self.user), signed)
        for command in (entry(), second):
            self.assertEqual(read(self.ledger, command)["status"], "valid")
        self.assertNotIn("excludeStats", self.state()["events"][2])
        self.assertIs(self.state()["events"][1]["excludeBudget"], True)

    def test_stale_readback_does_not_overwrite_later_state(self):
        from ledger.historical_recurring_stats import read, record
        record(self.ledger, entry())
        self.state()["events"][0]["excludeStats"] = False
        self.ledger.save(update_fields=["state"])
        self.assertEqual(read(self.ledger, entry())["status"], "stale")
        signed = backup(self.user)
        with self.assertRaises(ValueError):
            record(self.ledger, entry())
        self.assertEqual(backup(self.user), signed)
        self.assertIs(self.state()["events"][0]["excludeStats"], False)

    def test_restore_keeps_native_tick_and_restores_event_only_association(self):
        from ledger.historical_recurring_stats import read, record
        self.state()["rules"][0]["history"].remove(22)
        self.ledger.state["events"][1]["rule"] = RULE
        self.ledger.save(update_fields=["state"])
        apply(self.user, "tick", dict(group="rules", id=RULE, due="2024-03-10"), "fixture-tick",
              executed_at="2024-03-10T02:00:00+00:00")
        second = entry(22, "fixture-income-b", None)
        record(self.ledger, second)
        record(self.ledger, entry())
        expected = deepcopy(self.state())
        signed = backup(self.user)
        Ledger.objects.filter(owner=self.user).delete()
        restore(self.user, signed)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.state(), expected)
        self.assertEqual(read(self.ledger, second)["status"], "valid")

    def test_restore_rejects_tampering_wrong_owner_and_duplicate_journal(self):
        from ledger.historical_recurring_stats import record
        record(self.ledger, entry())
        signed = backup(self.user)
        unsigned = deepcopy(signed)
        unsigned["entries"][-1]["payload"] = entry()["payload"]
        tampered = deepcopy(signed)
        tampered["entries"][-1]["payload"]["relation"]["inHistory"] = False
        duplicated = deepcopy(signed)
        duplicated["entries"].append(duplicated["entries"][-1])
        foreign = get_user_model().objects.create(username="fixture-foreign")
        Ledger.objects.filter(owner=self.user).delete()
        for owner, payload in [(self.user, b) for b in (unsigned, tampered, duplicated)] + [(foreign, signed)]:
            with self.assertRaises(ValueError):
                restore(owner, payload)
            self.assertFalse(Ledger.objects.filter(owner=owner).exists(), "the entire failed restore rolls back")


if __name__ == "__main__":
    unittest.main()
