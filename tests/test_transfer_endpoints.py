"""Synthetic native journal, atomic replay and public API boundaries for legacy endpoints."""
import csv
import io
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings

settings.configure(SECRET_KEY="synthetic-transfer-test", ROOT_URLCONF="ledger.urls", INSTALLED_APPS=[
    "django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
    DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}, USE_TZ=True)
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.asset_preferences import summary
from ledger.attachments import backup, restore
from ledger.bill_files import filtered_export
from ledger.extras.models import HistoryArchive, HistoryItem
from ledger.models import Ledger
from ledger.service import apply, initial
from ledger.views import api

ACTION = "legacy-transfer-endpoints-v1"
BASE = "synthetic-history"


def imported(ledger, entry):
    state = initial()
    state.update(seq=41, books=[dict(id=1, name="Fixture"), dict(id=2, name="Other")])
    state["accounts"] = [
        dict(id=10, name="Substitute USD", currency="USD", kind="钱包", included=False, visible=True,
             balance=650, source_id="imported-wallet-usd", importedBadge={"type": "preset", "label": "钱包"}),
        dict(id=11, name="Substitute CNY", currency="CNY", kind="钱包", included=False, visible=True,
             balance=-1200, source_id="imported-wallet-cny", importedBadge={"type": "preset", "label": "钱包"}),
        dict(id=12, name="Real USD", currency="USD", kind="银行", included=True, visible=True, balance=-650),
        dict(id=13, name="Real CNY", currency="CNY", kind="银行", included=True, visible=True, balance=1700),
        dict(id=14, name="Native", currency="CNY", kind="钱包", included=False, visible=True, balance=-500),
    ]
    state["events"] = [
        dict(id=i, book=1, date=f"2026-01-{i - 30:02}", time="11:22:33", timezone="Asia/Shanghai",
             kind=kind, currency=currency, expense=0, income=0, postings=postings,
             note=f"Fixture {i}", tags=["tag"], location=None, **extra)
        for i, kind, currency, postings, extra in [
            (31, "transfer", "CNY", [[11, -1200], [13, 1200]], {"historical": {"source_type": 4, "source_ids": ["in"]}}),
            (32, "transfer", "USD", [[12, -650], [10, 650]], {"historical": {"source_type": 4, "source_ids": ["out"]}}),
            (33, "metadata", "USD", [[12, 0], [10, 0]], {"historical": {"source_type": 4, "source_ids": ["head"], "amount": 96000}, "category": "分期"}),
            (34, "transfer", "CNY", [[14, -500], [13, 500]], {}),
        ]
    ]
    state["settings"]["assetBooks"] = {"1": {"accountOrder": [13, 11, 10, 12], "folders": {"A": [13, 11]},
                                           "rowOrder": {"visible": {"A": [11, 13]}}, "archivedAccounts": [10]},
                                      "2": {"accountOrder": [12, 10], "folders": {"B": [12]}}}
    state["accountPresentationGroups"] = [[10, 11], [12, 13]]
    state["historicalInstallments"] = {"book": 1, "cards": [
        {"id": 41, "account": 12, "links": [{"event": 33}], "remainingPrincipal": 96000}]}
    ledger.state = state
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=BASE, key=BASE, payload=entry["payload"], result={})


def export_archive(ledger):
    archive = HistoryArchive.objects.filter(ledger=ledger).first()
    if archive is not None:
        return {"manifest": archive.manifest, "items": list(archive.historyitem_set.order_by("pk").values(
            "kind", "reference", "data", "event"))}


def attach_archive(ledger, payload):
    archive = HistoryArchive.objects.create(ledger=ledger, manifest=payload["manifest"])
    for item in payload["items"]:
        HistoryItem.objects.create(archive=archive, **item)


class TransferEndpointsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        hooks = {}
        for name, attrs in {
            "ledger.historical": dict(ACTION=BASE, OWNER="not-fixture", replay=imported),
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
        self.user = get_user_model().objects.create(username=self._testMethodName)
        self.ledger = Ledger.objects.create(owner=self.user)
        imported(self.ledger, dict(payload={}))
        attach_archive(self.ledger, {"manifest": {"format": "fixture"}, "items": [
            dict(kind="leg", reference="head", event=33, data={"status": "native", "source_type": 4}),
            dict(kind="ordinal", reference="head", event=33, data={"id": "head", "ordinal": 1, "term": 12}),
        ]})
        state = self.ledger.state
        self.entry = dict(action=ACTION, key=ACTION, payload=dict(version=1, book=1,
            accounts=[dict(id=a["id"], sourceId=a["source_id"], currency=a["currency"]) for a in state["accounts"][:2]],
            events=[dict(id=e["id"], sourceIds=e["historical"]["source_ids"], missing=side, postings=deepcopy(e["postings"]))
                    for e, side in zip(state["events"], ["out", "in", "in"])]))

    def invoke(self, expected=None):
        return apply(self.user, ACTION, self.entry["payload"], ACTION) if expected == "public" else (
            __import__("ledger.transfer_endpoints", fromlist=["record"]).record(self.ledger, self.entry))

    def test_amendment_preserves_native_rows_and_replays_old_and_signed_new_backup(self):
        before = deepcopy(self.ledger.state)
        old = backup(self.user)
        from ledger import transfer_endpoints
        self.assertEqual(transfer_endpoints.preview(self.ledger, self.entry), {"status": "validated", "accounts": 2, "events": 3})
        self.assertEqual(backup(self.user), old)
        result = self.invoke()
        self.assertEqual(self.invoke(), result)
        self.ledger.refresh_from_db()
        state = deepcopy(self.ledger.state)
        self.assertEqual(transfer_endpoints.read(self.ledger), {"status": "valid", "accounts": 2, "events": 3})
        self.assertEqual(state["accounts"], before["accounts"][2:])
        self.assertEqual(state["events"], [
            {**before["events"][0], "postings": [[13, 1200]], "missingTransferSide": "out"},
            {**before["events"][1], "postings": [[12, -650]], "missingTransferSide": "in"},
            {**before["events"][2], "postings": [[12, 0]], "missingTransferSide": "in"}, before["events"][3]])
        self.assertEqual(state["seq"], before["seq"])
        self.assertEqual(state["historicalInstallments"], before["historicalInstallments"])
        self.assertEqual(state["accountPresentationGroups"], [[12, 13]])
        self.assertEqual(state["settings"]["assetBooks"], {
            "1": {"accountOrder": [13, 12], "folders": {"A": [13]}, "rowOrder": {"visible": {"A": [13]}}, "archivedAccounts": []},
            "2": {"accountOrder": [12], "folders": {"B": [12]}},
        })
        for book in (1, 2):
            def totals(ledger_state):
                return {k: v for k, v in summary(ledger_state, book, "CNY").items() if not k.startswith("balances")}
            self.assertEqual(totals(before), totals(state))
        new = backup(self.user)
        self.assertEqual(new["entries"][:-1], old["entries"])
        self.assertEqual(new["supplemental"], old["supplemental"])
        for source, expected in [(old, before), (new, state)]:
            Ledger.objects.filter(owner=self.user).delete()
            restore(self.user, source)
            self.assertEqual(Ledger.objects.get(owner=self.user).state, expected)
            self.assertEqual(backup(self.user), source)

    def test_rejects_changed_inputs_duplicates_unmapped_and_unknown_refs(self):
        original = deepcopy(self.entry)
        edits = [
            lambda p: p.update(version=True), lambda p: p.update(book=2),
            lambda p: p["accounts"][0].update(currency="CNY"),
            lambda p: p["accounts"][0].update(sourceId="not-imported"),
            lambda p: p["accounts"][0].update(id=14),
            lambda p: p["accounts"].append(deepcopy(p["accounts"][0])),
            lambda p: p["events"].append(deepcopy(p["events"][0])),
            lambda p: p["events"].pop(), lambda p: p["events"][0].update(missing="in"),
            lambda p: p["events"][2].update(missing="out"),
            lambda p: p["events"][0].update(sourceIds=["out"]),
            lambda p: p["events"][0]["postings"][1].__setitem__(1, 1300),
            lambda p: p["events"][0]["postings"].reverse(),
        ]
        for index, edit in enumerate(edits):
            with self.subTest(case=index):
                self.entry = deepcopy(original)
                edit(self.entry["payload"])
                with self.assertRaises(ValueError):
                    self.invoke()
        self.entry = original
        original_state = deepcopy(self.ledger.state)
        for fragment in [
            {"rules": [{"params": {"to": 10}}]},
            {"claims": [{"event": 34, "destinationAccounts": [10]}]},
            {"transactionTemplates": [{"fields": {"account": 10}}]},
            {"unknown": {"settlementAccountId": "10"}},
            {"futurePlan": {"ownerOfBalance": 10}},
            {"settings": {**original_state["settings"], "assetBooks": {"2": {"income": 10}}}},
        ]:
            before = {**deepcopy(original_state), **fragment}
            Ledger.objects.filter(pk=self.ledger.pk).update(state=before)
            with self.assertRaises(ValueError):
                self.invoke()
            self.ledger.refresh_from_db()
            self.assertEqual(self.ledger.state, before)
            self.assertEqual(self.ledger.command_set.count(), 1)
        Ledger.objects.filter(pk=self.ledger.pk).update(state=original_state)
        self.invoke()
        self.entry["payload"]["events"].reverse()
        with self.assertRaises(ValueError):
            self.invoke()

    def test_public_write_and_unsigned_or_changed_backup_are_rejected(self):
        with self.assertRaises(ValueError):
            self.invoke("public")
        with self.assertRaises(ValueError):
            apply(self.user, "book", {"name": "bad"}, ACTION)
        request = RequestFactory().post("/api/v1/write", {"action": ACTION, "key": ACTION,
                                        "data": self.entry["payload"]}, content_type="application/json")
        request.user = self.user
        self.assertEqual(api(request, "write").status_code, 400)
        self.invoke()
        good = backup(self.user)
        for unsigned in (True, False):
            Ledger.objects.filter(owner=self.user).delete()
            invalid = deepcopy(good)
            if unsigned:
                invalid["entries"][-1] = self.entry
            else:
                invalid["entries"][-1]["payload"]["amendment"]["events"][0]["sourceIds"] = ["forged"]
            with self.assertRaises(ValueError):
                restore(self.user, invalid)
            self.assertFalse(Ledger.objects.filter(owner=self.user).exists())
        other = get_user_model().objects.create(username="unrelated-owner")
        with self.assertRaises(ValueError):
            restore(other, good)
        self.assertFalse(Ledger.objects.filter(owner=other).exists())

    def test_one_leg_edit_and_csv_use_actual_side(self):
        self.invoke()
        request = RequestFactory().get("/api/v1/state", {"book": 1})
        request.user = self.user
        response = api(request, "state")
        self.assertEqual(response.status_code, 200)
        events = {e["id"]: e for e in json.loads(response.content)["events"]}
        self.assertEqual(events[31]["missingTransferSide"], "out")
        self.assertFalse(events[33]["canEdit"])
        self.assertIn("分期1/12", events[33]["postingLabels"])
        data = dict(id=31, version=1, book=1, account=None, to=13, amount="12", currency="CNY", note="Edited",
                    date="2026-01-01", tags=["tag"], time="11:22:33")
        for changes in ({"account": 13}, {"to": 999}, {"currency": "USD"}):
            with self.assertRaises(ValueError):
                apply(self.user, "correct", {**data, **changes}, "reject-edit")
        apply(self.user, "correct", data, "correct-old")
        self.ledger.refresh_from_db()
        row = self.ledger.state["events"][0]
        self.assertEqual((row["missingTransferSide"], row["postings"], row["note"], row["time"]),
                         ("out", [[13, 1200]], "Edited", "11:22:33"))
        with self.assertRaises(ValueError):
            apply(self.user, "transfer", {**data, "account": 14, "missingTransferSide": "out"}, "reject-field")
        pair = apply(self.user, "transfer", dict(book=1, account=13, to=12, currency="CNY", amount="2",
                                                received="0.29", date="2026-01-07", note="Native cross"), "cross")
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state["events"][-1]["postings"], [[13, -200], [12, 29]])
        filters = {"start": "2026-01-01", "end": "2026-02-01", "book": 1, "kind": "transfer"}
        result = filtered_export(self.user, {**filters, "output": "csv"})
        rows = {r["备注"]: r for r in csv.DictReader(io.StringIO(result["csv"].lstrip("\ufeff")))}
        self.assertEqual((rows["Edited"]["转出账户"], rows["Edited"]["转入账户"]), ("", "Real CNY"))
        self.assertEqual((rows["Fixture 32"]["转出账户"], rows["Fixture 32"]["转入账户"]), ("Real USD", ""))
        self.assertEqual(rows["Fixture 33"]["账户变动（按账户币种）"], "Real USD #12 0.00 USD")
        self.assertNotIn("960", result["csv"])
        self.assertNotIn("Substitute", result["csv"])
        self.assertEqual(rows["Native cross"]["账户变动（按账户币种）"], "Real CNY #13 -2.00 CNY / Real USD #12 0.29 USD")
        self.assertEqual(filtered_export(self.user, {**filters, "account": 12, "output": "csv", "countOnly": True}), {"count": 3})
        exchange = filtered_export(self.user, {**filters, "output": "json"})
        self.assertEqual((exchange["count"], [e["key"] for e in exchange["file"]["entries"]]), (1, ["cross"]))
        self.assertGreater(pair["id"], 41)
        old = backup(self.user)
        Ledger.objects.filter(owner=self.user).delete()
        restore(self.user, old)
        self.assertEqual(Ledger.objects.get(owner=self.user).state, self.ledger.state)

    def test_native_optional_transfer_effects_delete_and_replay(self):
        start = {a["id"]: a["balance"] for a in self.ledger.state["accounts"]}
        data = dict(book=1, currency="CNY", amount="2.50", fee="0.10", date="2026-01-02", owner=self.user.pk)
        for index, (source, target, side, legs) in enumerate([
            (13, None, "in", [[13, -260]]), (None, 14, "out", [[14, 250]]), (None, None, "both", []),
        ]):
            result = apply(self.user, "transfer", {**data, "account": source, "to": target}, f"native-{index}")
            state = Ledger.objects.get(pk=self.ledger.pk).state
            event = state["events"][-1]
            self.assertEqual((event["id"], event["missingTransferSide"], event["postings"],
                              event["gross"], event["expense"], event["income"], event["currency"]),
                             (result["id"], side, legs, 250, 10, 0, "CNY"))
        balances = {**start, 13: start[13] - 260, 14: start[14] + 250}
        self.assertEqual({a["id"]: a["balance"] for a in state["accounts"]}, balances)
        from ledger.month import month_page
        stats = month_page(state, 1, {"month": "2026-01", "currency": "CNY"})
        self.assertEqual((stats["expense"], stats["income"]), (30, 0))
        ident = state["events"][-1]["id"]
        for i, (account, to, expected, side) in enumerate([
            (13, None, [[13, -260]], "in"), (13, 14, [[13, -260], [14, 250]], None),
            (None, 14, [[14, 250]], "out"), (None, None, [], "both"),
        ], start=1):
            apply(self.user, "correct", {**data, "id": ident, "version": i, "account": account, "to": to}, f"edit-{i}")
            state = Ledger.objects.get(pk=self.ledger.pk).state
            revised = state["events"][-1]
            self.assertEqual((revised["id"], revised.get("missingTransferSide"), revised["postings"]), (ident, side, expected))
        apply(self.user, "deleteEntry", {"book": 1, "id": ident, "version": 5, "owner": self.user.pk}, "remove-native")
        snapshot = Ledger.objects.get(pk=self.ledger.pk).state
        self.assertNotIn(ident, [e["id"] for e in snapshot["events"]])
        self.assertEqual({a["id"]: a["balance"] for a in snapshot["accounts"]}, balances)
        file = backup(self.user)
        self.ledger.delete()
        restore(self.user, file)
        self.assertEqual(Ledger.objects.get(owner=self.user).state, snapshot)

    def test_native_rejects_omitted_wrong_archived_or_fake_legs(self):
        data = dict(book=1, currency="CNY", amount="2.50", date="2026-01-02", owner=self.user.pk)
        for case in [dict(account=None), dict(to=None), dict(account=13, to=13), dict(account=None, to=False),
                     dict(account=None, to=0), dict(account=None, to="13"), dict(account=10, to=None, currency="USD"),
                     dict(account=None, to=12), dict(account=None, to=999), dict(account=None, to=None, currency="BAD"),
                     dict(account=None, to=None, confirmedRate="1.2"), dict(account=None, to=13, received="3.0"),
                     dict(account=13, to=None, missingTransferSide="in")]:
            with self.subTest(case=case), self.assertRaises((ValueError, KeyError)):
                apply(self.user, "transfer", {**data, **case}, "rejected")
        with self.assertRaises(ValueError):
            apply(self.user, "repayment", {**data, "account": 13, "to": None}, "reject-repayment")
        state = deepcopy(self.ledger.state)
        state["accounts"][-1]["assetBook"] = 2
        Ledger.objects.filter(pk=self.ledger.pk).update(state=state)
        with self.assertRaises(ValueError):
            apply(self.user, "transfer", {**data, "account": None, "to": 14}, "reject-other-book")
        self.assertEqual(self.ledger.command_set.count(), 1)

    def test_native_template_cycle_and_exchange_preserve_explicit_nulls(self):
        from ledger.bill_files import confirm, simulate
        from ledger.exchange import export_entries, import_entries

        fields = dict(operation="transfer", account=None, to=13, amount="3", currency="CNY")
        scope = dict(book=1, owner=self.user.pk)
        timing = {"date": "2026-01-01", "time": "12:01", "timezone": "Asia/Shanghai"}
        template = apply(self.user, "saveTemplate", {**scope, "name": "Synthetic", "fields": fields}, "new-template")
        apply(self.user, "postTemplate", {**scope, **timing, "id": template["id"], "version": 1, "fields": fields}, "post-template")
        rule = apply(self.user, "rule", {**scope, **fields, **timing, "period": "day", "count": 1}, "new-rule")
        self.ledger.refresh_from_db()
        rule_row = self.ledger.state["rules"][-1]
        self.assertIsNone(rule_row["params"]["account"])
        due = rule_row["next"]
        apply(self.user, "tick", {"group": "rules", "id": rule["id"], "due": due}, "schedule/fixture",
              executed_at="2026-01-03T10:00:00+08:00")
        self.ledger.refresh_from_db()
        for e in self.ledger.state["events"][-2:]:
            self.assertEqual((e["missingTransferSide"], e["postings"]), ("out", [[13, 300]]))

        pre_exchange = backup(self.user)
        apply(self.user, "transfer", {**scope, **timing, "account": None, "to": None, "amount": "9.87",
                                     "currency": "CNY", "note": "No accounts"}, "export-native")
        doc = export_entries(self.user)
        self.assertEqual(doc["refs"]["accounts"], [])
        self.assertEqual([doc["entries"][0]["payload"][k] for k in ("account", "to")], [None, None])
        for mut in (lambda p: p.update(to="Unknown Name"), lambda p: p.update(to=999), lambda p: p.pop("to")):
            bad = deepcopy(doc)
            mut(bad["entries"][0]["payload"])
            self.assertTrue(simulate(self.user, {"source": "json", "text": json.dumps(bad)})[0]["issues"])
        exported = filtered_export(self.user, dict(start="2026-01-01", end="2026-01-31", book=1, output="csv"))
        row, = [i for i in csv.DictReader(io.StringIO(exported["csv"].lstrip("\ufeff"))) if i["备注"] == "No accounts"]
        self.assertEqual((row["转出账户"], row["转入账户"], row["转账本金"], row["账户变动（按账户币种）"]), ("", "", "9.87", ""))
        self.assertEqual(import_entries(self.user, doc), {"count": 1})
        self.ledger.refresh_from_db()
        expected = self.ledger.state
        data = backup(self.user)
        self.ledger.delete()
        restore(self.user, data)
        self.assertEqual(Ledger.objects.get(owner=self.user).state, expected)
        Ledger.objects.get(owner=self.user).delete()
        restore(self.user, pre_exchange)
        request = {"source": "json", "text": json.dumps(doc)}
        preview, _ = simulate(self.user, request)
        self.assertEqual((preview["count"], preview["issues"], preview["flows"]), (1, [], {}))
        self.assertEqual(confirm(self.user, {**request, "token": preview["token"]}), {"count": 1})
        self.assertEqual(Ledger.objects.get(owner=self.user).state, expected)


if __name__ == "__main__":
    unittest.main()
