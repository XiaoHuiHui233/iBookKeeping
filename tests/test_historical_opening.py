"""Real SQLite journal/signatures and backup/restore; synthetic private adapters."""
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

settings.configure(SECRET_KEY="fixture-only", ROOT_URLCONF="ledger.urls", TIME_ZONE="Asia/Shanghai", USE_TZ=True,
    INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
    DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}})
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.asset_preferences import summary
from ledger.attachments import backup, restore
from ledger.extras.models import HistoryArchive, HistoryItem
from ledger.models import Ledger
from ledger.month import month_page
from ledger.service import apply, initial
from ledger.views import api

BASE = "synthetic-history"
ACTION = "legacy-account-opening-v1"
KEY = ACTION + ":" + "c" * 32
OWNER = "fixture-owner"


def export_archive(ledger):
    archive = HistoryArchive.objects.filter(ledger=ledger).first()
    if archive is not None:
        return {"manifest": archive.manifest, "items": list(archive.historyitem_set.order_by("pk").values(
            "kind", "reference", "data", "event"))}


def attach_archive(ledger, payload):
    archive = HistoryArchive.objects.create(ledger=ledger, manifest=payload["manifest"])
    for item in payload["items"]:
        HistoryItem.objects.create(archive=archive, **item)


def baseline(ledger, entry):
    s = initial()
    s.update(seq=60, books=[{"id": 1, "name": "Fixture"}, {"id": 2, "name": "Other"}])
    s["accounts"] = [
        dict(id=10, name="Fixture Top Up", kind="钱包", currency="CNY", balance=10700, note="",
             visible=False, included=True, source_id="synthetic-top-up"),
        dict(id=11, name="Fixture Debit", kind="银行", currency="CNY", balance=-10900, visible=True, included=True),
        dict(id=12, name="Fixture External", kind="钱包", currency="CNY", balance=-200, visible=True,
             included=False, source_id="synthetic-external", importedBadge={"type": "preset", "label": "钱包"}),
        dict(id=13, name="Fixture Loan", kind="信贷", subtype="贷款", currency="CNY", balance=0,
             visible=True, included=True, source_id="synthetic-loan"),
    ]
    s["events"] = [dict(id=i, book=1, date=day, time="12:14:18", timezone="Asia/Shanghai", kind=kind,
                       postings=legs, currency="CNY", expense=600 if kind == "expense" else 0,
                       income=100 if kind == "income" else 0,
                       category={"expense": "通讯", "income": "转入"}.get(kind, "转账"),
                       note={21:"Fixture 21\n转账；原优惠：2（元数据）", 22:"Fixture 22\n转账；缺失对方账户，待核对",
                             23:"转账优惠", 25:"转账；原优惠：2（元数据）", 27:"Fixture 27\n原优惠：1.25（元数据）"}.get(i, f"Fixture {i}"),
                       tags=["fixture"], location=None,
                       historical={"source_ids": [f"fixture-{i}"], "source_type": {"transfer":4, "expense":3, "income":1}[kind]})
                   for i, day, kind, legs in [
        (21, "2022-02-01", "transfer", [[11, -4000], [10, 4000]]),
        (22, "2022-02-01", "transfer", [[12, -200], [10, 200]]),
        (23, "2022-03-01", "income", [[10, 100]]),
        (24, "2022-03-01", "transfer", [[11, -5000], [10, 5000]]),
        (25, "2022-03-15", "transfer", [[11, -2000], [10, 2000]]),
        (26, "2022-03-15", "transfer", [[13, -200], [11, 200]]),
        (27, "2022-04-07", "expense", [[10, -600]]),
    ]]
    s["accounts"][1]["balance"] += 100
    s["accounts"][-1]["balance"] = -200
    ledger.state = s
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=BASE, key=BASE, payload={}, result={})


def entry():
    return dict(action=ACTION, key=KEY, payload=dict(version=1, book=1, account=10, sourceId="synthetic-top-up",
        currency="CNY", date="2022-01-08", time="09:10:11", opening=1234, expectedBalance=10700,
        expectedEventIds=[21, 22, 23, 24, 25, 27], preset="话费", discounts=[
            dict(event=21, discount=200, bonusEvent=22, bonusFirst=False),
            dict(event=24, discount=100, bonusEvent=23, bonusFirst=True),
            dict(event=25, discount=200, bonusEvent=None, bonusFirst=False),
            dict(event=27, discount=125, bonusEvent=None, bonusFirst=False),
        ]))


class HistoricalOpeningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        hooks = {}
        for name, attrs in {
            "ledger.historical": dict(ACTION=BASE, OWNER=OWNER, replay=baseline),
            "ledger.historical_installments": dict(ACTION="fixture-installments", RESUME="fixture-resume"),
            "ledger.extras.archive": dict(export=export_archive, attach=attach_archive),
            **{f"ledger.{name}": dict(ACTION=name, record=None) for name in
               ("import_note_amendment", "manual_root_amendment", "root_amendment")},
        }.items():
            hooks[name] = ModuleType(name)
            vars(hooks[name]).update(attrs)
        scoped = patch.dict(sys.modules, hooks)
        scoped.start()
        self.addCleanup(scoped.stop)
        self.user = get_user_model().objects.create(username=OWNER)
        self.addCleanup(lambda: get_user_model().objects.all().delete())
        self.ledger = Ledger.objects.create(owner=self.user)
        baseline(self.ledger, None)
        self.e = entry()
        self.apply_transfer_repair()
        from ledger.historical_loan_plan import operate
        plan = dict(version=1, book=1, account=13, sourceId="synthetic-loan", currency="CNY", principal=200,
            totalPeriods=1, paidPeriods=0, settledOn=None, installments=[], payments=[], adjustments=[])
        operate(self.ledger, 1, 13, plan, commit=True)
        apply(self.user, "assetPreferences", {"book": 1, "owner": self.user.pk,
            "changes": {"organize": {"operation": "archive", "account": 10}}}, "fixture-archive")
        self.ledger.refresh_from_db()

    def apply_transfer_repair(self):
        from ledger.transfer_endpoints import ACTION as TRANSFER, record
        record(self.ledger, {"action": TRANSFER, "key": TRANSFER, "payload": {"version": 1, "book": 1,
            "accounts": [{"id": 12, "sourceId": "synthetic-external", "currency": "CNY"}],
            "events": [{"id": 22, "sourceIds": ["fixture-22"], "missing": "out", "postings": [[12, -200], [10, 200]]}]}})

    def test_opening_posts_exactly_once_and_survives_native_backup(self):
        from ledger.historical_opening import preview, record, read
        before = deepcopy(self.ledger.state)
        old = backup(self.user)
        self.assertEqual(read(self.ledger), {"status": "missing"})
        self.assertEqual(preview(self.ledger, self.e)["status"], "validated")
        self.assertEqual(backup(self.user), old)
        record(self.ledger, self.e)
        after = backup(self.user)
        self.assertEqual(after["entries"][:-1], old["entries"])
        self.assertEqual(preview(self.ledger, self.e)["status"], "unchanged")
        self.assertEqual(record(self.ledger, self.e)["status"], "unchanged")
        self.assertEqual(backup(self.user), after)
        self.assertEqual(read(self.ledger)["status"], "valid")
        self.ledger.refresh_from_db()
        s = self.ledger.state
        self.assertEqual(s["events"][:-1], before["events"])
        self.assertEqual(s["accounts"][1:], before["accounts"][1:])
        self.assertEqual(s["accounts"][0]["balance"], 11934)
        self.assertEqual(s["accounts"][0]["importedBadge"], {"type": "preset", "label": "话费"})
        opening = s["events"][-1]
        self.assertEqual((opening["kind"], opening["date"], opening["time"], opening["postings"], opening["expense"],
                          opening["income"]), ("opening", "2022-01-08", "09:10:11", [[10, 1234]], 0, 0))
        self.assertEqual(s["settings"], before["settings"])
        for state, amount in ((before, 10700), (s, 11934)):
            self.assertEqual(summary(state, 1, "CNY")["balances"][10], amount)
        self.assertEqual(summary(s, 1, "CNY")["net"] - summary(before, 1, "CNY")["net"], 1234)
        january = month_page(s, 1, {"month": "2022-01", "currency": "CNY"})
        self.assertEqual((january["income"], january["expense"]), (0, 0))
        self.ledger.delete()
        restore(self.user, old)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.ledger.state, before)
        self.ledger.delete()
        restore(self.user, after)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.ledger.state, s)
        self.assertEqual(read(self.ledger)["status"], "valid")

    def test_signed_opening_replays_without_optional_badge_and_preserves_archive(self):
        from ledger.account_presentation import ACTION as BADGE, record as record_badge
        from ledger.historical_opening import record, read
        target = self.ledger.state["accounts"][0]
        before = {key: target[key] for key in ("name", "note")}
        record_badge(self.ledger, dict(action=BADGE,key=BADGE,payload=dict(version=1, groups=[], changes=[
            dict(id=10, before=before, after={**before, "badge":{"type":"preset", "label":"话费"}})])))
        attach_archive(self.ledger, {"manifest": {"format":"synthetic"}, "items": [
            {"kind":"row", "reference":"fixture-27", "data":{"fixture": True}, "event":27}]})
        record(self.ledger, self.e)
        signed = backup(self.user)
        self.assertEqual(signed["format"], "ibook-3")
        signed["entries"] = [row for row in signed["entries"] if row["action"] != BADGE]
        self.ledger.delete()
        restore(self.user, signed)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(backup(self.user), signed)
        self.assertEqual(read(self.ledger)["status"], "valid")
        self.assertEqual(self.ledger.state["accounts"][0]["importedBadge"], {"type":"preset", "label":"话费"})
        self.assertTrue(HistoryItem.objects.filter(archive__ledger=self.ledger, event=27).exists())

    def test_unverified_state_and_invalid_mappings_are_rejected(self):
        from ledger.historical_opening import preview, record
        before = backup(self.user)
        payloads = [dict(sourceId="else"), dict(currency="USD"), dict(book=2), dict(account=13), dict(preset="公交卡"),
                    dict(opening=True), dict(expectedBalance=11934), dict(expectedEventIds=[21, 22, 23, 24, 25]),
                    dict(time="24:55"), dict(date="2022-02-02")]
        for fields in [dict(event=26), dict(discount=201), dict(bonusEvent=23), dict(bonusFirst=1),
                       dict(bonusEvent=None, bonusFirst=True), dict(bonusEvent=21)]:
            p = deepcopy(self.e["payload"])
            p["discounts"][0].update(fields)
            payloads.append(p)
        for overrides in payloads:
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                preview(self.ledger, {**self.e, "payload": {**self.e["payload"], **overrides}})
        source = deepcopy(self.ledger.state)
        for mutate in (lambda s: s["accounts"][1].update(source_id="synthetic-top-up"),
                       lambda s: s["settings"]["assetBooks"]["1"].update(archivedAccounts=[]),
                       lambda s: s["events"][0].update(kind="opening"),
                       lambda s: s["accounts"][0].update(importedBadge={"type":"preset", "label":"贷款"})):
            bad = deepcopy(source)
            mutate(bad)
            Ledger.objects.filter(pk=self.ledger.pk).update(state=bad)
            with self.assertRaises(ValueError):
                record(self.ledger, self.e)
        Ledger.objects.filter(pk=self.ledger.pk).update(state=source)
        self.assertEqual(backup(self.user), before)
        record(self.ledger, self.e)
        with self.assertRaises(ValueError):
            record(self.ledger, {**self.e, "key": ACTION + ":" + "d" * 32})

    def test_public_commands_and_tampered_or_foreign_restore_are_rejected(self):
        from ledger.historical_opening import record
        factory = RequestFactory()
        for action, key, data in [(ACTION, KEY, self.e["payload"]), ("settings", KEY, {"recurring": False}),
            ("expense", "new-expense", {"book": 1, "account": 10, "date": "2022-05-01", "amount": "4"}),
            ("transfer", "new-transfer", {"book": 1, "account": None, "to": 10, "date": "2022-05-01", "amount": "4"})]:
            request = factory.post("/api/v1/write", {"action": action, "key": key, "data": data}, content_type="application/json")
            request.user = self.user
            self.assertEqual(api(request, "write").status_code, 400)
        record(self.ledger, self.e)
        signed = backup(self.user)
        self.ledger.delete()
        bad = deepcopy(signed)
        bad["entries"][-1]["key"] = ACTION + ":" + "a" * 32
        forged = deepcopy(signed)
        forged["entries"][-1]["payload"]["amendment"]["opening"] += 1
        bad_sequence = deepcopy(signed)
        bad_sequence["entries"].insert(-1, {"action":"book", "key":"extra-fixture", "payload":{"name":"Extra"}})
        for user, payload in [(self.user, bad), (self.user, forged), (self.user, bad_sequence),
            (self.user, {**signed, "entries": signed["entries"][:-1] + [self.e]}),
            (self.user, {**signed, "entries": signed["entries"] + signed["entries"][-1:]}),
            (get_user_model().objects.create(username="foreign-fixture"), signed)]:
            with self.assertRaises(ValueError):
                restore(user, payload)
            self.assertFalse(Ledger.objects.filter(owner=user).exists())
        self.assertEqual(restore(self.user, signed)["count"], len(signed["entries"]))
        req = factory.get("/api/v1/state", {"book": 1})
        req.user = self.user
        view = json.loads(api(req, "state").content)
        self.assertEqual(len(view["historicalAccountOpenings"]), 1)
        self.assertNotIn("expectedEventIds", view["historicalAccountOpenings"][0])
        projected = view["historicalAccountOpenings"][0]
        self.assertEqual(projected["notes"], {"21": "Fixture 21", "22": "Fixture 22", "25": "", "27": "Fixture 27"})
        self.assertEqual([e["note"] for e in view["events"] if e["id"] == 27], ["Fixture 27\n原优惠：1.25（元数据）"])
        self.assertEqual([e["postings"] for e in view["events"] if e["id"] == 22], [[[10, 200]]])
        self.assertEqual(len(view["historicalLoanPlans"]), 1)
        req = factory.get("/api/v1/state", {"book": 2})
        req.user = self.user
        self.assertEqual(json.loads(api(req, "state").content)["historicalAccountOpenings"], [])


if __name__ == "__main__":
    unittest.main()
