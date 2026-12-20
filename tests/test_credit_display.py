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
    state["accountPresentationGroups"] = [[4, 3]]
    state["settings"]["rates"] = {"USD/CNY": {"2026-12-01": "7.125"}}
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

    def group_payload(self, **quota) -> dict:
        return {**self.payload, "groupQuota": {"members": [
            dict(account=4, sourceId="card-b", currency="CNY"),
            dict(account=3, sourceId="card-a", currency="USD"),
        ], **quota}}

    def test_shared_credit_uses_one_cny_limit_and_posts_installments_once(self):
        day = "2027-01-04"
        self.operate("--apply")
        self.assertNotIn("groupQuota", self.credit(day)["assetDisplay"], "member limits cannot determine a group limit")
        current = self.operate()
        payload = self.group_payload(mode="shared", limitCny=200000)
        self.assertEqual(self.operate("--dry-run", payload, previous=current["digest"])["status"], "validated")
        self.operate("--apply", payload, previous=current["digest"])
        def quota(as_of):
            return self.credit(as_of)["assetDisplay"]["groupQuota"]
        self.assertEqual(quota(day), dict(members=[3, 4], availableCny="100250"))
        self.assertNotIn("groupQuota", self.credit(day, account=4)["assetDisplay"])
        self.assertNotIn("groupQuota", self.credit(day, book=2)["assetDisplay"])
        self.assertNotIn("groupQuota", self.credit("2027-03-02")["assetDisplay"])
        apply(self.user, "tick", dict(group="installments", id=7, due="2027-01-05"), "group-tick", executed_at="2027-01-05T00:00:00+00:00")
        self.assertEqual(quota("2027-01-05")["availableCny"], "100250")
        apply(self.user, "repayment", dict(book=1, date="2027-01-06", account=5, to=3, amount="40"), "group-payment")
        self.assertEqual(quota("2027-01-06")["availableCny"], "128750")
        apply(self.user, "expense", dict(book=1, date="2027-01-06", account=4, amount="10"), "other-member-charge")
        self.assertEqual(quota("2027-01-06")["availableCny"], "127750")
        data = backup(self.user)
        self.user.delete()
        self.user = get_user_model().objects.create(username=self._testMethodName)
        restore(self.user, data)
        self.assertEqual(quota("2027-01-06")["availableCny"], "127750")

    def test_exact_cny_observation_takes_precedence_but_expires_and_checks_all_balances(self):
        day = "2027-01-04"
        payload = self.group_payload(mode="shared", limitCny=200000, observation=dict(
            date=day, balances={"3": -2000, "4": 0}, availableCny=0))
        self.operate("--apply", payload)
        def quota(as_of):
            return self.credit(as_of)["assetDisplay"]["groupQuota"]
        self.assertEqual(quota(day), dict(members=[3, 4], availableCny="0", observed=True))
        self.assertEqual(quota("2027-01-03")["availableCny"], "100250")
        self.assertNotIn("observed", quota("2027-01-05"))
        apply(self.user, "expense", dict(book=1, date=day, account=4, amount="1"), "group-observation-change")
        self.assertEqual(quota(day), dict(members=[3, 4], availableCny="100150"))

    def test_shared_usage_nets_posting_and_hold_in_same_currency_but_not_across_members(self):
        self.operate("--apply", self.group_payload(mode="shared", limitCny=200000))
        apply(self.user, "repayment", dict(book=1, date="2027-01-04", account=5, to=3, amount="70"), "positive-usd")
        apply(self.user, "expense", dict(book=1, date="2027-01-04", account=4, amount="20"), "negative-cny")
        def quota(day):
            return self.credit(day)["assetDisplay"]["groupQuota"]["availableCny"]
        self.assertEqual(quota("2027-01-04"), "148125")  # 70 USD used after netting positive USD balance
        apply(self.user, "tick", dict(group="installments", id=7, due="2027-01-05"), "positive-tick", executed_at="2027-01-05T00:00:00+00:00")
        self.assertEqual(quota("2027-01-05"), "148125")
        apply(self.user, "repayment", dict(book=1, date="2027-01-06", account=5, to=3, amount="80"), "excess-usd")
        self.assertEqual(quota("2027-01-06"), "198000")  # excess USD does not release CNY usage

    def test_independent_limits_require_every_member_and_round_with_the_project_quote(self):
        day = "2027-01-04"
        self.operate("--apply", {**self.group_payload(mode="independent"), "limit": 14001})
        def quota():
            return self.credit(day)["assetDisplay"]["groupQuota"]
        self.assertIsNone(quota()["availableCny"])
        self.ledger.refresh_from_db()
        self.ledger.state["accounts"][1]["limit"] = 103
        self.ledger.save(update_fields=["state"])
        self.assertEqual(quota()["availableCny"], "110")  # 1 native US cent → 7 CNY cents
        del self.ledger.state["settings"]["rates"]
        self.ledger.save(update_fields=["state"])
        self.assertEqual(quota(), dict(members=[3, 4], availableCny=None, missingRate=True))

    def test_group_evidence_rejects_wrong_scope_and_unknown_holds_stay_unknown(self):
        day = "2027-01-04"
        payload = {**self.group_payload(mode="shared", limitCny=200000), "holds": []}
        for update in [dict(mode="independent"), dict(limitCny=True), dict(members=payload["groupQuota"]["members"][:1]),
                       dict(members=[dict(account=4, sourceId="unrelated", currency="CNY"), payload["groupQuota"]["members"][1]])]:
            with self.subTest(update=update), self.assertRaises(CommandError):
                self.operate("--apply", {**payload, "groupQuota": {**payload["groupQuota"], **update}})
        self.operate("--apply", payload)
        self.assertIsNone(self.credit(day)["assetDisplay"]["groupQuota"]["availableCny"])
        self.ledger.refresh_from_db()
        self.ledger.state["accounts"][1]["name"] = "Different card"
        self.ledger.save(update_fields=["state"])
        self.assertNotIn("groupQuota", self.credit(day)["assetDisplay"])

    def test_renamed_cny_card_is_not_a_member_of_the_remaining_three_foreign_currencies(self):
        self.ledger.refresh_from_db()
        state = self.ledger.state
        usd, cny = state["accounts"][:2]
        cny.update(name="Independent CNY card", limit=999999)
        state["accounts"].extend([{**usd, "id": 8, "source_id": "card-hkd", "currency": "HKD"},
                                  {**usd, "id": 9, "source_id": "card-gbp", "currency": "GBP"}])
        state["accountPresentationGroups"] = [[4, 9, 3, 8]]
        state["events"][0]["postings"].extend([[4, -50000], [8, -1000], [9, -1000]])
        state["settings"]["rates"].update({"HKD/CNY": {"2026-12-01": "0.9"}, "GBP/CNY": {"2026-12-01": "9"}})
        self.ledger.save(update_fields=["state"])
        payload = self.group_payload(mode="shared", limitCny=200000)
        with self.assertRaises(CommandError):
            self.operate("--apply", payload)
        payload["groupQuota"]["members"] = [dict(account=9, sourceId="card-gbp", currency="GBP"),
            payload["groupQuota"]["members"][1], dict(account=8, sourceId="card-hkd", currency="HKD")]
        self.operate("--apply", payload)
        day = "2027-01-04"
        self.assertEqual(self.credit(day)["assetDisplay"]["groupQuota"], dict(members=[3, 8, 9], availableCny="90350"))
        self.assertEqual(self.credit(day, account=4)["assetDisplay"]["available"], 949999)
        self.assertNotIn("groupQuota", self.credit(day, account=4)["assetDisplay"])


if __name__ == "__main__":
    main()
