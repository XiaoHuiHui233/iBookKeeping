"""Credit display bindings against the real owner API, journal and SQLite restore."""
import io
import json
import sys
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from unittest import TestCase, main
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from django.conf import settings
settings.configure(SECRET_KEY="synthetic", INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
                   DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}, USE_TZ=True, TIME_ZONE="Asia/Shanghai")
import django
django.setup()
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import RequestFactory
from ledger.attachments import backup, restore
from ledger.models import Ledger
from ledger.service import apply, initial

ACTION = "legacy-credit-display-v1"


def fixture(ledger, entry):
    from ledger.installments import build
    state = initial()
    state.update(seq=8, books=[dict(id=1, name="Fixture"), dict(id=2, name="Other")], accounts=[
        dict(id=3, name="Imported", kind="借入", subtype="贷记卡", balance=-2000, source_id="card-a", currency="USD", included=True),
        dict(id=4, name="Imported", kind="借入", subtype="贷记卡", balance=0, source_id="card-b", currency="CNY", included=True),
        dict(id=5, name="Funding", kind="钱包", balance=0, currency="USD", included=True),
    ], events=[dict(id=6, book=1, kind="opening", date="2026-12-01", time="00:00", currency="USD",
                   expense=0, income=0, postings=[[3, -2000]], tags=[], note="")])
    params = dict(book=1, account=3, currency="USD", mode="purchase", date="2027-01-05", count=3,
                  startOrdinal=1, name="Fixture plan", amount="120", interest="0", releaseAmount="0",
                  rounding="half", digits=2, upfront=False, roundFirst=False, interestFirst=False, interestQuotaFirst=False)
    state["installments"] = [dict(id=7, params=params, rows=build(state, params), next=params["date"],
                                   format=2, continuationVersion=1, sourceKey="source-plan", archived=False, version=1)]
    state["historicalInstallments"] = dict(book=1, cards=[dict(key="source-plan", links=[])])
    ledger.state = state
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=entry["action"], key=entry["key"], payload=entry["payload"], result={})


def setUpModule():
    call_command("migrate", run_syncdb=True, verbosity=0)


class CreditDisplay(TestCase):
    def setUp(self):
        hooks = {}
        for name, attrs in {
            "ledger.historical": dict(ACTION="fixture-baseline", OWNER="fixture", replay=fixture),
            "ledger.historical_installments": dict(ACTION="fixture-installments", RESUME="fixture-resume"),
            "ledger.extras.archive": dict(export=lambda ledger: None),
            **{f"ledger.{name}": dict(ACTION=name, record=None) for name in
               ("import_note_amendment", "manual_root_amendment", "root_amendment")},
        }.items():
            hooks[name] = ModuleType(name)
            vars(hooks[name]).update(attrs)
        mock = patch.dict(sys.modules, hooks)
        mock.start()
        self.addCleanup(mock.stop)
        self.user = get_user_model().objects.create(username=self._testMethodName)
        self.ledger = Ledger.objects.create(owner=self.user)
        fixture(self.ledger, dict(action="fixture-baseline", key="fixture-baseline", payload={}))
        self.payload = dict(version=1, book=1, account=3, sourceId="card-a", currency="USD", validFrom="2026-12-01", validThrough="2027-03-01",
                            limit=30000, schedule=dict(statementMode="monthEnd", repaymentMode="afterStatement", repaymentOffsetDays=6),
                            holds=[dict(plan=7, sourceKey="source-plan", occupies=True)])

    def api(self, path, payload, owner=None):
        from ledger.views import api
        user = owner or self.user
        req = RequestFactory().post("/api/v1/" + path, {"owner": user.pk, **payload}, content_type="application/json")
        req.user = user
        response = api(req, path)
        return response.status_code, json.loads(response.content)

    def credit(self, day, book=1, account=3):
        status, response = self.api("credit", dict(book=book, asOf=day, month=day[:7]))
        self.assertEqual(status, 200)
        return response[str(account)]

    def operate(self, mode=None, payload=None, previous=None):
        dest = io.StringIO()
        args = ["--ledger", str(self.ledger.pk), "--book", "1", "--account", "3"]
        if mode:
            args += [mode]
        if previous:
            args += ["--previous", previous]
        with patch("sys.stdin", io.StringIO(json.dumps(self.payload if payload is None else payload))):
            call_command("historical_credit_display", *args, stdout=dest)
        return json.loads(dest.getvalue())

    def test_imported_installment_moves_from_reserved_to_debt_then_repayment_releases(self):
        first = self.credit("2026-12-28")
        self.assertIsNone(first["available"])
        self.assertEqual(self.operate("--dry-run")["status"], "validated")
        self.assertEqual(self.operate()["status"], "missing")
        before = deepcopy(self.ledger.state)
        self.assertEqual(self.operate("--apply")["status"], "applied")
        self.assertEqual(self.operate("--apply")["status"], "unchanged")
        self.ledger.refresh_from_db()
        self.assertEqual({key: value for key, value in self.ledger.state.items() if key != "creditDisplayEvidence"}, before)
        def figures(day):
            row = self.credit(day)
            return row["debt"], row["assetDisplay"]["reserved"], row["assetDisplay"]["available"]
        self.assertEqual(figures("2027-01-04"), (2000, 12000, 16000))
        apply(self.user, "tick", dict(group="installments", id=7, due="2027-01-05"), "tick", executed_at="2027-01-05T00:00:00+00:00")
        self.assertEqual(figures("2027-01-05"), (6000, 8000, 16000))
        apply(self.user, "repayment", dict(book=1, date="2027-01-06", account=5, to=3, amount="40"), "pay")
        self.assertEqual(figures("2027-01-06"), (2000, 8000, 20000))
        self.assertEqual(self.credit("2027-01-04")["assetDisplay"]["available"], 16000, "future posts must not change historical availability")
        self.assertTrue(self.credit("2027-02-01")["assetDisplay"]["settledCycle"])
        apply(self.user, "expense", dict(book=1, date="2027-01-21", account=3, amount="7"), "new-charge")
        self.assertEqual(self.credit("2027-02-01")["assetDisplay"]["due"], "2027-02-06")
        self.assertIsNone(self.credit("2027-03-02")["assetDisplay"]["available"])

    def test_observation_stays_an_observation_and_unknown_holds_never_imply_zero(self):
        payload = {**self.payload, "holds":[], "observation":dict(date="2026-12-29", balance=-2000, available=999)}
        self.operate("--apply", payload)
        observed = self.credit("2026-12-29")["assetDisplay"]
        self.assertEqual((observed["available"], observed["observed"]), (999, True))
        self.assertIsNone(self.credit("2026-12-30")["assetDisplay"]["available"])
        apply(self.user, "expense", dict(book=1, date="2026-12-29", account=3, amount="1"), "purchase")
        self.assertIsNone(self.credit("2026-12-29")["assetDisplay"]["available"])

    def test_scope_replay_and_conflicts(self):
        for update in [dict(currency="CNY"), dict(sourceId="card-b"), dict(book=2), dict(account=4),
                       dict(validThrough="2026-11-01"), dict(limit=True), dict(holds=[dict(plan=7, sourceKey="wrong", occupies=True)])]:
            with self.subTest(update=update), self.assertRaises(CommandError):
                self.operate("--apply", {**self.payload, **update})
        applied = self.operate("--apply")
        self.assertIsNone(self.credit("2027-01-04", book=2)["assetDisplay"]["available"])
        self.assertIsNone(self.credit("2027-01-04", account=4)["assetDisplay"]["available"])
        status, _ = self.api("write", dict(action=ACTION, key="user-entry", data=self.payload))
        self.assertEqual(status, 400)
        with self.assertRaises(CommandError):
            self.operate("--apply", {**self.payload, "limit":50000})
        self.operate("--apply", {**self.payload, "limit":50000}, previous=applied["digest"])
        data = backup(self.user)
        live = self.credit("2027-01-04")
        self.assertEqual(live["assetDisplay"]["available"], 36000)
        self.assertNotIn("source-plan", json.dumps(live))
        self.assertNotIn("card-a", json.dumps(live))
        old_owner = self.user.pk
        self.user.delete()
        other = get_user_model().objects.create(username="other")
        with self.assertRaises(ValueError):
            restore(other, data)
        self.user = get_user_model().objects.create(username=self._testMethodName)
        self.assertNotEqual(self.user.pk, old_owner)
        tampered = deepcopy(data)
        next(e for e in tampered["entries"] if e["action"] == ACTION)["payload"]["profile"]["limit"] += 1
        with self.assertRaises(ValueError):
            restore(self.user, tampered)
        restore(self.user, data)
        self.assertEqual(self.credit("2027-01-04"), live)


if __name__ == "__main__":
    main()
