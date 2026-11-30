"""Synthetic recurring-rule regressions, runnable directly with Python."""
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
import sys
import unittest
from pathlib import Path

import django
from django.conf import settings

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
if not settings.configured:
    settings.configure(INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger"],
                       DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
                       USE_TZ=True, SECRET_KEY="synthetic")
    django.setup()

from ledger.recurrence import next_date


class MonthDates(unittest.TestCase):
    def test_short_month(self):
        for n in [29, 30, 31]:
            with self.subTest(n=n):
                p = dict(date="2023-01-01", period="month", monthDays=[n])
                self.assertEqual(next_date(p, "2023-02-01"), f"2023-03-{n}")


    def test_anchor_leap_and_cutoff(self):
        p = dict(date="2023-12-01", period="month", monthDays=[31], interval=2)
        self.assertEqual(next_date(p, "2024-01-01"), "2024-08-31")
        p.update(date="2096-02-29", monthDays=[29], interval=12)
        self.assertEqual(next_date(p, "2097-01-01"), "2104-02-29")
        p.update(monthDays=[-1, 29])
        self.assertEqual(next_date(p, "2100-01-01"), "2100-02-28")
        p.update(endDate="2100-02-28", endTime="10:00", time="10:01")
        self.assertIsNone(next_date(p, "2100-01-01"))


class Journal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from django.core.management import call_command
        if settings.DATABASES["default"]["NAME"] != ":memory:":
            raise unittest.SkipTest("Requires the synthetic in-memory database")
        call_command("migrate", verbosity=0)

    def setUp(self):
        from django.contrib.auth import get_user_model
        from ledger.service import apply
        from ledger.models import Ledger
        Ledger.objects.all().delete()
        self.user = get_user_model().objects.create(username=self._testMethodName)
        # These deployment-only adapters are absent from the reviewed clone.
        modules = {
            "ledger.historical_installments": SimpleNamespace(RESUME="privateResume", ACTION="privateImport"),
            "ledger.historical": SimpleNamespace(ACTION="privateBaseline", OWNER="private", replay=None),
            "ledger.extras.archive": SimpleNamespace(export=lambda ledger: None),
        }
        self.enterContext(patch.dict(sys.modules, modules))
        self.enterContext(patch("ledger.service.amendment_handlers", return_value={}))
        self.now = self.enterContext(patch("django.utils.timezone.now"))
        self.now.return_value = datetime(2024, 6, 1, tzinfo=timezone.utc)
        apply(self.user, "book", {"name": "样本"}, "book")
        self.params = dict(operation="expense", book=1, account=None, currency="CNY", amount="2.30",
                           period="month", date="2024-01-31", interval=1, monthDays=[31])

    def state(self):
        from ledger.models import Ledger
        return Ledger.objects.get(owner=self.user).state

    def run_once(self):
        from django.core.management import call_command
        call_command("scheduler", once=True)

    def test_archived_saving_metadata_edit(self):
        from ledger.service import apply
        source = dict(name="归档样本", kind="fixed", start="2024-01-31", end="2024-05-01",
                      time="08:10", endClock="21:30", currency="CNY", initial=100, target=1100,
                      saved=510, period="month", count=3, unit=250, icon="coins", iconColor="#123456",
                      checks=[dict(date="2024-02-29", amount=250)], sourceRecordTransfer=True)
        result = apply(self.user, "importArchivedSavings", dict(book=1, version=1, plans=[source]),
                       "synthetic-import", internal_archived_savings=True)
        edit = dict(owner=self.user.pk, book=1, id=result["id"], changes={"name": "归档样本乙",
                    "icon": "linear:7842-1-1", "iconColor": "#123456"})
        before = self.state()
        for invalid in (dict(owner=self.user.pk + 1), dict(book=2), dict(changes={"saved": 0}),
                        dict(changes={"recordTransfer": True})):
            with self.assertRaises(ValueError):
                apply(self.user, "editArchivedSaving", {**edit, **invalid}, "invalid")
        self.assertEqual(before, self.state())
        apply(self.user, "editArchivedSaving", edit, "metadata")
        apply(self.user, "editArchivedSaving", edit, "metadata")
        before["savings"][0]["name"] = edit["changes"]["name"]
        before["savings"][0]["parameters"].update(edit["changes"])
        self.assertEqual(before, self.state())

    def test_claim_reactivation(self):
        from ledger.service import apply
        p = {**self.params, "date": "2023-02-01", "interval": 12, "reimbursable": True}
        rule = apply(self.user, "rule", p, "legacy", replay=True)
        self.run_once()
        apply(self.user, "settings", {"claims": False}, "disable")
        row = self.state()["rules"][0]
        self.assertTrue(row["noMatchingDate"])
        edit = dict(id=rule["id"], version=row["version"], monthDays=[28])
        with self.assertRaisesRegex(ValueError, "报销"):
            apply(self.user, "editRule", edit, "restart")
        apply(self.user, "editRule", {**edit, "reimbursable": False}, "restart")
        self.now.return_value = datetime(2025, 3, 1, tzinfo=timezone.utc)
        self.run_once()
        self.assertEqual([e["date"] for e in self.state()["events"]], ["2025-02-28"])

    def test_preview(self):
        from ledger.transfers import display_rule
        for paused in (False, True):
            for interval, expected, unmatched in ((1, "2024-03-31", False), (12, None, True)):
                row = dict(next="2024-02-29", paused=paused,
                           params={**self.params, "date": "2024-02-01", "interval": interval})
                saved = deepcopy(row)
                view = display_rule({}, row)
                self.assertEqual(view["effectiveNext"], expected)
                self.assertEqual(view["next"], saved["next"])
                self.assertEqual(bool(view.get("noMatchingDate")), unmatched)
                self.assertEqual(row, saved)
        row.update(next=None)
        self.assertFalse(display_rule({}, row).get("noMatchingDate"))
        row.update(next="2024-02-29", params={**self.params, "endDate": "2024-02-29"})
        self.assertIsNone(display_rule({}, row)["effectiveNext"])
        self.assertFalse(display_rule({}, row).get("noMatchingDate"))

    def test_preview_write_token(self):
        from ledger.service import apply
        from ledger.transfers import display_rule
        apply(self.user, "rule", {**self.params, "date": "2024-02-01"}, "legacy", replay=True)
        view = display_rule({}, self.state()["rules"][0])
        control = dict(id=view["id"], version=view["version"], expectedPaused=False)
        with self.assertRaisesRegex(ValueError, "规则已更改"):
            apply(self.user, "pause", {**control, "expectedNext": view["effectiveNext"]}, "pause")
        apply(self.user, "pause", {**control, "expectedNext": view["next"]}, "pause")
        view = display_rule({}, self.state()["rules"][0])
        self.assertTrue(view["paused"])
        apply(self.user, "editRule", dict(id=view["id"], version=view["version"], expectedPaused=True,
              expectedNext=view["next"], monthDays=[30]), "edit")
        self.assertEqual(self.state()["rules"][0]["next"], "2024-06-30")

    def test_reserved_align_key(self):
        from django.test import RequestFactory
        from ledger.views import api
        for action, key, message in (("settings", "schedule/align/1/1/2024-02-29", "无效的请求编号"),
                                     ("alignRuleDate", "client-key", "仅服务器执行排期")):
            request = RequestFactory().post("/api/write", {"action": action, "key": key, "data": {}},
                                            content_type="application/json")
            request.user = self.user
            response = api(request, "write")
            import json
            self.assertEqual(response.status_code, 400)
            self.assertEqual(json.loads(response.content)["error"], message)

    def test_align_guard(self):
        from ledger.service import apply
        p = {**self.params, "date": "2024-02-01"}
        r = apply(self.user, "rule", p, "legacy", replay=True)["id"]
        due = "2024-02-29"
        cmd = dict(group="rules", id=r, due=due, version=2)
        with self.assertRaisesRegex(ValueError, "版本|改变"):
            apply(self.user, "alignRuleDate", cmd, f"schedule/align/{r}/2/{due}")
        with self.assertRaisesRegex(ValueError, "改变"):
            apply(self.user, "alignRuleDate", {**cmd, "version": 1, "due": "2024-02-28"},
                  f"schedule/align/{r}/1/2024-02-28")
        self.run_once()
        from ledger.models import Command
        self.assertTrue(Command.objects.filter(key=f"schedule/align/{r}/1/{due}",
                                               payload__version=1).exists())

    def test_mixed_backup(self):
        from django.contrib.auth import get_user_model
        from ledger.attachments import backup, restore
        from ledger.service import apply
        from ledger.models import Ledger
        r = apply(self.user, "rule", {**self.params, "count": 5}, "old", replay=True)["id"]
        for day in ("2024-01-31", "2024-02-29", "2024-03-31"):
            apply(self.user, "tick", dict(id=r, group="rules", due=day), f"schedule/rules/{r}/{day}",
                  executed_at=day+"T01:00:00+00:00", replay=True)
        old = deepcopy(self.state()["events"])
        self.assertEqual(self.state()["rules"][0]["next"], "2024-04-30")
        apply(self.user, "settings", {"recurring": False}, "off")
        self.run_once()
        self.assertEqual(self.state()["events"], old)
        apply(self.user, "settings", {"recurring": True}, "on")
        self.run_once()
        self.run_once()
        state = self.state()
        self.assertEqual(state["events"][:-1], old)
        self.assertEqual(state["events"][-1]["date"], "2024-05-31")
        self.assertEqual(state["rules"][0]["remaining"], 1)
        self.assertEqual(state["rules"][0]["next"], "2024-07-31")
        restored = get_user_model().objects.create(username="restored")
        restore(restored, backup(self.user))
        self.assertEqual(Ledger.objects.get(owner=restored).state, state)
        self.assertEqual(backup(restored), backup(self.user))

    def test_resume_count_and_collision(self):
        from ledger.service import apply
        r = apply(self.user, "rule", {**self.params, "monthDays": [-1, 31], "count": 2}, "new")["id"]
        apply(self.user, "pause", {"id": r}, "pause")
        self.run_once()
        self.assertEqual(self.state()["events"], [])
        apply(self.user, "resume", {"id": r}, "resume")
        self.assertEqual(self.state()["rules"][0]["next"], "2024-06-30")
        self.now.return_value = datetime(2024, 9, 1, tzinfo=timezone.utc)
        self.run_once()
        self.assertEqual([e["date"] for e in self.state()["events"]], ["2024-06-30", "2024-07-31"])
        self.assertIsNone(self.state()["rules"][0]["next"])

    def test_unreachable_and_ended(self):
        from ledger.service import apply
        p = {**self.params, "date": "2023-02-01", "interval": 12}
        with self.assertRaisesRegex(ValueError, "没有可执行"):
            apply(self.user, "rule", p, "impossible")
        apply(self.user, "rule", p, "legacy", replay=True)
        apply(self.user, "rule", {**self.params, "endDate": "2024-01-31"}, "ended")
        self.run_once()
        state = self.state()
        self.assertTrue(state["rules"][0]["noMatchingDate"])
        self.assertNotIn("noMatchingDate", state["rules"][1])
        self.assertEqual([r["next"] for r in state["rules"]], [None, None])
        self.assertEqual([e["date"] for e in state["events"]], ["2024-01-31"])
        for row in state["rules"]:
            apply(self.user, "editRule", {"id": row["id"], "version": row["version"], "monthDays": [28]},
                  f"change/{row['id']}")
        corrected, ended = self.state()["rules"]
        self.assertEqual(corrected["next"], "2025-02-28")
        self.assertNotIn("noMatchingDate", corrected)
        self.assertIsNone(ended["next"])


if __name__ == "__main__":
    unittest.main()
