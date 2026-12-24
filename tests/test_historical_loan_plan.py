"""Internal loan bindings: real Django command, ledger journal and isolated SQLite."""
import io
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from typing import Any
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from django.conf import settings

settings.configure(SECRET_KEY="synthetic-only", ROOT_URLCONF="ledger.urls", INSTALLED_APPS=[
    "django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
    DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}, USE_TZ=True)
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command, CommandError
from django.test import RequestFactory
from ledger.attachments import backup, restore
from ledger.models import Ledger
from ledger.service import apply, initial
from ledger.views import api


def baseline(ledger, entry):
    state = initial()
    state.update(seq=6, books=[dict(id=1, name="Synthetic"), dict(id=5, name="Other")], accounts=[
        dict(id=2, name="Loan", kind="房贷", currency="CNY", balance=-10000, source_id="synthetic-loan", visible=False, included=True),
        dict(id=3, name="Wallet", kind="现金", currency="CNY", balance=30000, included=True),
        dict(id=4, name="Another loan", kind="房贷", currency="CNY", balance=0, source_id="synthetic-other", included=True),
    ], events=[dict(id=6, book=1, kind="opening", date="2024-01-01", time="00:00", timezone="Asia/Shanghai",
                   currency="CNY", expense=0, income=0, postings=[[2, -10000], [3, 30000]], note="", tags=[])])
    ledger.state = state
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=entry["action"], key=entry["key"], payload=entry["payload"], result={})


class Fixture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        call_command("migrate", verbosity=0, run_syncdb=True)

    def setUp(self):
        hooks = {}
        for name, attrs in {
            "ledger.historical": dict(ACTION="fixture-history", OWNER="not-fixture", replay=baseline),
            "ledger.historical_installments": dict(ACTION="fixture-installments", RESUME="fixture-resume"),
            "ledger.extras.archive": dict(export=lambda ledger: None),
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
        baseline(self.ledger, dict(action="fixture-history", key="fixture-history", payload={}))
        self.factory = RequestFactory()
        payments = []
        for date, principal, interest in [("2024-01-10", 3000, 500), ("2024-01-20", 7000, 100)]:
            apply(self.user, "repayment", dict(book=1, account=3, to=2, date=date, amount=str(principal // 100)), f"principal/{date}")
            apply(self.user, "expense", dict(book=1, account=3, date=date, amount=str(interest // 100)), f"interest/{date}")
            self.ledger.refresh_from_db()
            events = self.ledger.state["events"]
            payments.append(dict(date=date, principal=principal, interest=interest,
                                 principalEvent=events[-2]["id"], interestEvent=events[-1]["id"]))
        self.payload: dict[str, Any] = dict(version=1, book=1, account=2, sourceId="synthetic-loan", currency="CNY",
                            principal=10000, totalPeriods=3, paidPeriods=1, settledOn="2024-01-20", payments=payments,
                            installments=[dict(period=1, date="2024-01-10", status="paid", principal=3000, interest=500, rate="3.5"),
                                          dict(period=3, date="2024-03-10", status="waived", principal=4000, interest=400, rate="3.2")],
                            adjustments=[dict(id="rate-1", kind="rate", date="2024-01-15", rateBefore="3.5", rateAfter="3.2"),
                                         dict(id="close-1", kind="settlement", date="2024-01-20", balanceBefore=7000, balanceAfter=0)])

    def call(self, path, payload=None, book=1):
        uri = "/api/v1/" + path
        req = self.factory.get(uri, {"book": book}) if payload is None else self.factory.post(uri, payload, content_type="application/json")
        req.user = self.user
        reply = api(req, path)
        return reply.status_code, json.loads(reply.content)

    def operate(self, action=None, payload=None, *, previous=None):
        values = ["--ledger", str(self.ledger.pk), "--book", "1", "--account", "2"]
        if action:
            values.append(action)
        if previous:
            values += ["--previous", previous]
        dest = io.StringIO()
        with patch("sys.stdin", io.StringIO(json.dumps(self.payload if payload is None else payload))):
            call_command("historical_loan_plan", *values, stdout=dest)
        return json.loads(dest.getvalue())

    def test_readonly_metadata_keeps_events_and_original_commands(self):
        before = deepcopy(self.ledger.state)
        journal = list(self.ledger.command_set.order_by("pk").values_list("pk", "action", "key", "payload", "result"))
        self.assertEqual(self.operate("--dry-run")["status"], "validated")
        self.assertEqual(self.operate()["status"], "missing")
        self.assertEqual(self.operate("--apply")["status"], "applied")
        self.assertEqual(self.operate("--apply")["status"], "unchanged")
        self.assertEqual(self.operate()["status"], "valid")
        self.ledger.refresh_from_db()
        self.assertEqual({k: v for k, v in self.ledger.state.items() if k != "historicalLoanPlans"}, before)
        self.assertEqual(list(self.ledger.command_set.order_by("pk").values_list("pk", "action", "key", "payload", "result"))[:-1], journal)
        status, state = self.call("state")
        self.assertEqual(status, 200)
        plan, = state["historicalLoanPlans"]
        self.assertEqual((plan["paidPeriods"], len(plan["payments"]), plan["totals"]["total"]), (1, 2, 10600))
        self.assertEqual([(p["balanceBefore"], p["balanceAfter"]) for p in plan["payments"]], [(10000, 7000), (7000, 0)])
        self.assertNotIn("sourceId", plan)
        self.assertEqual(self.call("state", book=5)[1]["historicalLoanPlans"], [])

    def test_invalid_sources_have_no_side_effects(self):
        for key, value in [("interest", 501), ("interestEvent", self.payload["payments"][1]["interestEvent"]),
                           ("principal", 2999), ("principalEvent", self.payload["payments"][0]["interestEvent"]),
                           ("date", "2024-01-11")]:
            with self.subTest(key=key):
                bad = deepcopy(self.payload)
                bad["payments"][0][key] = value
                with self.assertRaises(CommandError):
                    self.operate("--apply", bad)
        for key, value in [("sourceId", "other"), ("currency", "USD"), ("paidPeriods", 0), ("settledOn", "2024-01-19")]:
            with self.subTest(key=key):
                with self.assertRaises(CommandError):
                    self.operate("--apply", {**self.payload, key: value})
        self.assertEqual(self.operate()["status"], "missing")

    def test_signed_backup_replay_rejects_tampering_and_public_write(self):
        from ledger.tags import catalog
        apply(self.user, "tag", {"owner": self.user.pk, "op": "addTag", "name": "Before signature", "book": 1,
                                 "version": catalog(self.ledger.state, 1)["version"]}, "tag-before")
        receipt = self.operate("--apply")
        replacement = {**self.payload, "totalPeriods": 4}
        with self.assertRaises(CommandError):
            self.operate("--apply", replacement)
        self.operate("--apply", replacement, previous=receipt["digest"])
        self.ledger.refresh_from_db()
        apply(self.user, "tag", {"owner": self.user.pk, "op": "addTag", "name": "After signature", "book": 1,
                                 "version": catalog(self.ledger.state, 1)["version"]}, "tag-after")
        data = backup(self.user)
        self.assertEqual(data["entries"][-1].get("tagColorVersion"), 1)
        amendment = data["entries"][-2]
        for action, key in [(amendment["action"], "ordinary"), ("book", amendment["key"])]:
            self.assertEqual(self.call("write", dict(action=action, key=key, data=amendment["payload"]))[0], 400)
        self.ledger.refresh_from_db()
        expected = deepcopy(self.ledger.state)
        self.ledger.delete()
        invalid = deepcopy(data)
        invalid["entries"][-2]["payload"]["plan"]["totalPeriods"] = 5
        with self.assertRaises(ValueError):
            restore(self.user, invalid)
        self.assertEqual(restore(self.user, data)["count"], len(data["entries"]))
        self.assertEqual(Ledger.objects.get(owner=self.user).state, expected)

    def test_edited_source_is_not_displayed_as_confirmed(self):
        self.operate("--apply")
        # Native edits remain allowed; no stale amount or alias is projected afterward.
        apply(self.user, "deleteEntry", {"id": self.payload["payments"][0]["interestEvent"], "owner": self.user.pk, "version": 1, "book": 1}, "delete-fixture")
        self.assertEqual(self.operate()["status"], "stale")
        self.assertEqual(self.call("state")[1]["historicalLoanPlans"], [])

    def test_active_plan_values_remaining_interest_without_replaying_payments(self):
        from ledger.asset_preferences import summary
        from ledger.credit_accounts import iso_date
        # Remove the fixture payoff before binding a still-running schedule.
        for key in ("principalEvent", "interestEvent"):
            apply(self.user, "deleteEntry", {"id": self.payload["payments"][1][key], "owner": self.user.pk,
                                             "version": 1, "book": 1}, "remove-" + key)
        self.ledger.refresh_from_db()
        state = self.ledger.state
        today = iso_date("2024-01-25")
        report_params = dict(period="month", date=str(today), books=[1])
        with patch("django.utils.timezone.localdate", return_value=today):
            before = summary(state, 1, "CNY")
            _, before_report = self.call("report", report_params)
        active = {**self.payload, "settledOn":None, "payments":self.payload["payments"][:1], "adjustments":[], "installments":[
            self.payload["installments"][0],
            dict(period=2, date="2024-02-10", status="remaining", principal=3000, interest=500, rate=None),
            dict(period=3, date="2024-03-10", status="remaining", principal=4000, interest=400, rate=None)]}
        self.operate("--apply", active)
        self.ledger.refresh_from_db()
        after = self.ledger.state
        with patch("django.utils.timezone.localdate", return_value=today):
            asset = summary(after, 1, "CNY")
            self.assertEqual(asset["loanDisplay"], {2:{"balance":-7900, "cny":"-7900"}})
            self.assertEqual(summary(after, 5, "CNY").get("loanDisplay"), None)
            self.assertEqual(asset["assets"], before["assets"])
            self.assertEqual(asset["debt"], before["debt"] + 900)
            self.assertEqual(asset["net"], before["net"] - 900)
            self.assertEqual(asset["balances"], before["balances"])
            self.assertEqual(asset["native"]["net"], asset["net"])
            _, valued = self.call("valuation", dict(currency="CNY", date=str(today)))
            self.assertEqual((valued["debt"], valued["net"]), (asset["debt"], asset["net"]))
            for convert in (False, True):
                _, report = self.call("report", dict(report_params, convert=convert))
                dates = {row["date"]: row for row in report["days"]}
                self.assertEqual(dates["2024-01-09"]["debt"], 10000, "cannot backdate January 10's interest evidence")
                self.assertEqual(dates[str(today)]["debt"], 7900)
                self.assertEqual(dates[str(today)]["net"], asset["net"])
                for field in ("matched", "expense", "income", "ranks", "rootRanks", "components", "categoryTotals", "receipts"):
                    self.assertEqual(report[field], before_report[field])
                for row, original in zip(report["days"], before_report["days"], strict=True):
                    for field in ("date", "expense", "income", "surplus", "activity"):
                        self.assertEqual(row[field], original[field])
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state, after)
        self.assertEqual(after["accounts"], state["accounts"])
        self.assertEqual(after["events"], state["events"])
        projected = self.call("state")[1]["historicalLoanPlans"][0]["totals"]
        self.assertEqual((projected["remainingPrincipal"], projected["remainingInterest"], projected["total"]), (7000,900,11400))

    def short_stage(self):
        for key in ("principalEvent", "interestEvent"):
            apply(self.user, "deleteEntry", {"id": self.payload["payments"][1][key], "owner": self.user.pk,
                                             "version": 1, "book": 1}, "stage-remove-" + key)
        apply(self.user, "repayment", dict(book=1, account=3, to=2, date="2024-02-10", amount="30"), "stage-principal")
        apply(self.user, "expense", dict(book=1, account=3, date="2024-02-10", amount="2"), "stage-interest")
        self.ledger.refresh_from_db()
        p, i = self.ledger.state["events"][-2:]
        return {**self.payload, "version":2, "principal":7000, "settledOn":None, "adjustments":[],
                "stage":dict(openingEvent=self.payload["payments"][0]["principalEvent"], balanceEvent=p["id"],
                             firstRepaymentDate="2024-02-10", rate="2.65", method="等额本息",
                             remainingPrincipal=4000, remainingInterest=800),
                "payments":[dict(date=p["date"], principal=3000, interest=200, principalEvent=p["id"], interestEvent=i["id"],
                                 periods=[1], remainingInterestAfter=800)],
                "installments":[dict(period=1,date="2024-02-10",status="paid",principal=3000,interest=200,rate="2.65"),
                                dict(period=3,date="2024-04-10",status="remaining",principal=1900,interest=300,rate="2.65")]}

    def test_short_stage_replays_a_sparse_snapshot_without_moving_money(self):
        from ledger.valuation import value_accounts
        active = self.short_stage()
        before = deepcopy(self.ledger.state)
        self.assertEqual(self.operate("--dry-run", active)["status"], "validated")
        receipt = self.operate("--apply", active)
        self.assertEqual(self.operate()["digest"], receipt["digest"])
        self.assertEqual(self.operate("--apply", active)["status"], "unchanged")
        status, result = self.call("state")
        self.assertEqual(status, 200)
        plan, = result["historicalLoanPlans"]
        self.assertEqual((plan["principal"], plan["paidPeriods"], plan["nextPeriod"]), (7000, 1, 2))
        self.assertRegex(plan["stage"]["stageKey"], r"^[0-9a-f]{64}$")
        self.assertEqual({k:v for k,v in plan["stage"].items() if k != "stageKey"},
                         dict(firstRepaymentDate="2024-02-10", rate="2.65", method="等额本息"))
        self.assertEqual(plan["totals"], dict(paidPrincipal=3000, paidInterest=200, paidComplete=True,
                                             remainingPrincipal=4000, remainingInterest=800, total=8000))
        payment, = plan["payments"]
        self.assertEqual((payment["balanceBefore"], payment["balanceAfter"], payment["remainingInterestAfter"]), (7000,4000,800))
        self.assertEqual([p["status"] for p in plan["installments"]], ["paid", "remaining"])
        self.assertEqual(self.call("state", book=5)[1]["historicalLoanPlans"], [])
        self.ledger.refresh_from_db()
        self.assertEqual(value_accounts(self.ledger.state, "CNY", "2024-02-09")["debt"], 7000)
        self.assertEqual(value_accounts(self.ledger.state, "CNY", "2024-02-10")["debt"], 4800)
        self.assertEqual({k: v for k, v in self.ledger.state.items() if k != "historicalLoanPlans"}, before)
        native = backup(self.user)
        self.ledger.delete()
        restore(self.user, native)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(self.call("state")[1]["historicalLoanPlans"], [plan])
        self.assertEqual({k: v for k, v in self.ledger.state.items() if k != "historicalLoanPlans"}, before)

    def test_short_stage_rejects_mismatched_anchors_and_does_not_infer_payment(self):
        active = self.short_stage()
        for key, value in [("openingEvent", 6), ("balanceEvent", 6), ("firstRepaymentDate", "2024-02-11"),
                           ("remainingPrincipal", 3999), ("remainingInterest", 10)]:
            with self.subTest(key=key), self.assertRaises(CommandError):
                self.operate("--apply", {**active, "stage":{**active["stage"], key:value}})
        with self.assertRaises(CommandError):
            self.operate("--dry-run", {**active, "payments":[{**active["payments"][0], "periods":[3]}]})
        with self.assertRaises(CommandError):
            self.operate("--dry-run", {**active, "paidPeriods":0, "installments":active["installments"][1:]})
        self.assertEqual(self.operate()["status"], "missing")
        self.operate("--apply", active)
        apply(self.user, "repayment", dict(book=1, account=3, to=2, date="2024-03-10", amount="5"), "new-unbound-principal")
        self.ledger.refresh_from_db()
        self.assertEqual(self.operate()["status"], "stale")
        self.assertEqual(self.call("state")[1]["historicalLoanPlans"], [])
        self.assertEqual(self.ledger.state["accounts"][0]["balance"], -3500)

    def test_stage_settings_save_and_replay_without_editing_verified_plan(self):
        self.operate("--apply", self.short_stage())
        plan, = self.call("state")[1]["historicalLoanPlans"]
        terms = dict(stageKey=plan["stage"].get("stageKey", "a" * 64), loanPrincipal="70.00", loanTotalPeriods=3,
                     loanRate="2.55", repaymentMethod="等额本息", firstRepaymentDate="2024-02-10")
        prefs = dict(version=1, loanStageTerms=terms, repaymentReminder=True, reminderTime="08:15")
        data = dict(owner=self.user.pk, book=1, id=2, editVersion=1, name="Loan", included=True, note="", accountDisplay=prefs)
        for invalid in ({**terms, "loanPaidPeriods":2}, {**terms, "stageKey":"arbitrary"}, {**terms, "loanRate":"2.5e1"},
                        {**terms, "loanPrincipal":"0"}):
            option = dict(data, accountDisplay=dict(prefs, loanStageTerms=invalid))
            self.assertEqual(self.call("write", dict(action="editAccount", key="invalid-stage-terms", data=option))[0], 400)
        self.ledger.refresh_from_db()
        events = deepcopy(self.ledger.state["events"])
        self.assertEqual(self.call("write", dict(action="editAccount", key="stage-terms", data=data))[0], 200)
        observed = self.call("state")[1]
        self.assertEqual(observed["historicalLoanPlans"], [plan])
        self.assertEqual(next(a for a in observed["accounts"] if a["id"] == 2)["accountDisplay"], prefs)
        saved = backup(self.user)
        self.ledger.delete()
        restore(self.user, saved)
        state = Ledger.objects.get(owner=self.user).state
        self.assertEqual(state["events"], events)
        self.assertEqual(next(a for a in state["accounts"] if a["id"] == 2)["accountDisplay"], prefs)

    def test_backdated_payment_invalidates_remaining_interest_even_with_same_latest_id(self):
        from ledger.valuation import value_accounts
        active = self.short_stage()
        self.operate("--apply", active)
        apply(self.user, "repayment", dict(book=1, account=3, to=2, date="2024-02-09", amount="1"), "earlier-principal")
        self.ledger.refresh_from_db()
        self.assertEqual(self.operate()["status"], "stale")
        self.assertEqual(self.call("state")[1]["historicalLoanPlans"], [])
        self.assertEqual(value_accounts(self.ledger.state, "CNY", "2024-02-10")["debt"], 3900)


class NativeValuation(unittest.TestCase):
    def fixture(self, currency="CNY"):
        from ledger.mortgage import workflow
        state = initial()
        state.update(seq=9, books=[dict(id=1), dict(id=5)], accounts=[
            dict(id=2, name="North", kind="借入", currency=currency, balance=0, included=True, visible=False),
            dict(id=3, name="Wallet", kind="现金", currency=currency, balance=200000, included=True),
            dict(id=4, name="Card", kind="信贷", currency="CNY", balance=-11000, included=True),
        ], events=[dict(id=9, book=1, kind="opening", date="2024-01-01", currency="CNY", tags=[], income=0, expense=0,
                       postings=[[3, 200000], [4, -11000]])])
        plan = workflow(state, "mortgageCreate", dict(book=1, liability=2, amount="700", count=3, opening="new", name="North",
                        date="2024-01-15", firstDue="2024-02-15", rate="77.142857", method="equalPrincipal"))
        return state, plan

    def test_native_projection_expires_and_uses_no_interest_before_reprice(self):
        from datetime import date
        from ledger.asset_preferences import summary
        from ledger.mortgage import workflow
        from ledger.reports import report
        from ledger.valuation import value_accounts

        state, plan = self.fixture()
        original = deepcopy(state)
        with patch("django.utils.timezone.localdate", return_value=date(2024, 1, 20)):
            valued = summary(state, 1, "CNY")
            self.assertEqual(valued["balances"][2], -70000)
            self.assertEqual(valued["loanDisplay"][2]["balance"], -79000)
            self.assertEqual((valued["assets"], valued["debt"], valued["net"]), (200000, 90000, 110000))
            self.assertEqual(report(state, {"date":"2024-01-20","books":[1]}, False)["days"][19]["net"], 110000)
        self.assertEqual(state, original)
        self.assertEqual(value_accounts(state, "CNY", "2024-01-14")["debt"], 11000)
        self.assertEqual(value_accounts(state, "CNY", "2024-04-16")["debt"], 81000)

        workflow(state, "mortgageReprice", dict(id=plan["id"], version=1, due="2024-02-15", date="2024-02-10", rate="30"))
        self.assertEqual(value_accounts(state, "CNY", "2024-01-20")["debt"], 81000, "do not backdate the new rate even if principal matches")
        self.assertEqual(value_accounts(state, "CNY", "2024-02-10")["debt"], 84500)
        workflow(state, "mortgageReprice", dict(id=plan["id"], version=2, due="2024-02-15", date="2024-02-11", rate="0"))
        with patch("django.utils.timezone.localdate", return_value=date(2024, 2, 11)):
            self.assertEqual(summary(state, 1, "CNY")["loanDisplay"][2]["balance"], -70000)
        workflow(state, "mortgagePrepay", dict(id=plan["id"], version=3, account=3, amount="700", date="2024-02-12", strategy="shorten"))
        with patch("django.utils.timezone.localdate", return_value=date(2024, 2, 12)):
            paid = summary(state, 1, "CNY")
            self.assertEqual(paid["balances"][2], 0)
            self.assertEqual(paid["debt"], 11000)
            self.assertNotIn(2, paid.get("loanDisplay", {}))

    def test_foreign_loan_exclusion_missing_fx_and_wrong_book_do_not_leak_value(self):
        from datetime import date
        from ledger.asset_preferences import summary
        from ledger.reports import report
        from ledger.valuation import value_accounts

        state, plan = self.fixture("USD")
        with patch("django.utils.timezone.localdate", return_value=date(2024, 1, 20)):
            unknown = summary(state, 1, "CNY")
            self.assertEqual(unknown["loanDisplay"][2], dict(balance=-79000, cny=None))
            self.assertEqual(unknown["missing"], ["USD"])
            self.assertEqual([unknown[k] for k in ("assets", "debt", "net")], [None] * 3)
            state["settings"]["rates"] = {"USD/CNY":{"2024-01-01":"7"}}
            valued = summary(state, 1, "CNY")
            self.assertEqual((valued["balancesCny"][2], valued["debt"], valued["native"]["debt"]), ("-553000", 564000, 11000))
            self.assertEqual(value_accounts(state, "CNY", "2024-01-20")["debt"], 564000)
            self.assertEqual(summary(state, 1, "USD")["native"]["debt"], 79000)
            self.assertNotIn("loanDisplay", summary(state, 5, "CNY"))
            state["accounts"][0]["included"] = False
            self.assertEqual(summary(state, 1, "CNY")["debt"], 11000)
            self.assertEqual(summary(state, 1, "CNY")["loanDisplay"][2]["cny"], "-553000")
            state["accounts"][0]["included"] = True
            state["events"].append(dict(id=100, book=5, date="2024-01-20", kind="adjust", currency="USD", tags=[],
                                        income=0, expense=0, postings=[[2, -1000]]))
            self.assertEqual(value_accounts(state, "CNY", "2024-01-20")["debt"], 508000)
            state["settings"]["multiBookEnabled"] = True
            self.assertEqual(report(state, {"date":"2024-01-20","books":[5],"convert":True}, False)["days"][19]["debt"], 7000)
            plan["rows"] = []
            self.assertNotIn("loanDisplay", summary(state, 1, "CNY"))
            self.assertEqual(summary(state, 1, "CNY")["debt"], 501000)


if __name__ == "__main__":
    unittest.main()
