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
from ledger.service import apply, initial, snapshot

ACTION = "legacy-credit-display-v1"


def fixture(ledger, entry):
    from ledger.installments import build
    state = initial()
    state.update(seq=8, books=[dict(id=1, name="Fixture"), dict(id=2, name="Other")], accounts=[
        dict(id=3, name="Imported", kind="借入", subtype="贷记卡", balance=-2000, source_id="card-a", currency="USD", included=True),
        dict(id=4, name="Imported", kind="借入", subtype="贷记卡", balance=0, source_id="card-b", currency="CNY", included=True),
        dict(id=5, name="Funding", kind="钱包", balance=0, currency="USD", included=True),
    ], events=[dict(id=6, book=1, kind="opening", date="2026-12-01", time="00:00", currency="USD",
                   expense=0, income=0, postings=[[3, -2000]], tags=[], note="", rateTarget="CNY", confirmedRate="7.125")])
    params = dict(book=1, account=3, currency="USD", mode="purchase", date="2027-01-05", count=3,
                  startOrdinal=1, name="Fixture plan", amount="120", interest="0", releaseAmount="0",
                  rounding="half", digits=2, upfront=False, roundFirst=False, interestFirst=False, interestQuotaFirst=False)
    state["installments"] = [dict(id=7, params=params, rows=build(state, params), next=params["date"],
                                   format=2, continuationVersion=1, sourceKey="source-plan", archived=False, version=1)]
    state["historicalInstallments"] = dict(book=1, cards=[dict(key="source-plan", links=[])])
    state["accountPresentationGroups"] = [[4, 3]]
    state["settings"]["rates"] = {"USD/CNY": {"2026-12-01": "7.125"}}
    if entry["payload"].get("configFixture"):
        state["installments"] = []
        state["accounts"][0].update(visible=True, limit=12345)
        state["accounts"][1].update(visible=True, name="Standalone", limit=65432)
        state["accounts"].append(dict(id=8, name="Imported", kind="借入", subtype="贷记卡", visible=True,
                                      currency="HKD", balance=0, included=False, note="distinct legacy note"))
        state["accountPresentationGroups"][0].append(8)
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

    def test_empty_statement_and_cutoff_on_issue_day(self):
        state = self.ledger.state
        state["events"].clear()
        state["installments"].clear()
        for a in state["accounts"][:2]:
            a.update(balance=0, visible=True, accountDisplay=dict(statementDay=24, statementIncludesDay=False,
                     repaymentMode="afterStatement", repaymentOffsetDays=18))
        self.ledger.save(update_fields=["state"])
        day = "2026-12-24"
        status, group = self.api("creditGroup", dict(book=1, members=[3, 4], surface="visible", asOf=day))
        self.assertEqual(status, 200)
        solo = self.credit(day)["assetDisplay"]
        for projection, zero in ((group, "0"), (solo, 0)):
            self.assertEqual(projection["nextIssue"], day)
            self.assertEqual(projection["billingCycle"]["statementDate"], "2027-01-24")
            issued = projection["statements"][day]
            self.assertEqual((issued["start"], issued["end"], issued["repaymentDate"], issued["remaining"]),
                             ("2026-11-24", "2026-12-23", "2027-01-11", zero))
            self.assertEqual(projection["debt"], zero)
        apply(self.user, "expense", dict(book=1, date=day, account=3, amount="1"), "issue-date-charge")
        result = self.credit(day)["assetDisplay"]
        self.assertEqual((result["statements"][day]["remaining"], result["statements"]["2027-01-24"]["total"]), (0, 100))
        state = Ledger.objects.get(pk=self.ledger.pk).state
        for a in state["accounts"][:2]:
            a["accountDisplay"]["statementIncludesDay"] = True
        self.ledger.state = state
        self.ledger.save(update_fields=["state"])
        self.assertEqual(self.credit(day)["assetDisplay"]["statements"][day]["remaining"], 100)

    def test_group_configuration_is_one_replayable_cny_record(self):
        baseline = self.ledger.command_set.get(key="fixture-baseline")
        baseline.delete()
        fixture(self.ledger, dict(action="fixture-baseline", key="fixture-baseline", payload={"configFixture": True}))
        state = self.ledger.state
        params = dict(owner=self.user.pk, book=1, members=[3, 8], surface="visible")
        data = dict(**params, editVersion=1, revision=0, name="Unified card", note="Whole card note",
                    limitCny="451.23", schedule=dict(statementDay=24, statementIncludesDay=False,
                    repaymentMode="afterStatement", repaymentOffsetDays=18), repaymentReminderMode="sevenAndDue", reminderTime="08:00")

        def save(payload, key):
            return self.api("write", dict(action="editCreditGroup", data=payload, key=key))

        for invalid in (dict(owner=self.user.pk + 1), dict(members=[3, 4, 8]), dict(surface="hidden"),
                        dict(balanceAdjustment={}), dict(limitCny="1.234"), dict(repaymentReminderMode="nope"),
                        dict(name=" "), dict(schedule=dict(repaymentMode="afterStatement", repaymentOffsetDays=5))):
            self.assertEqual(save(data | invalid, "bad")[0], 400, invalid)
        status, saved = save(data, "configured")
        self.assertEqual(status, 200, saved)
        self.assertEqual(save(data, "configured"), (200, saved))
        self.assertEqual(save(data, "stale")[0], 400)
        self.assertEqual(saved["revision"], 1)
        read = dict(**params, asOf="2027-01-24")
        status, detail = self.api("creditGroup", read)
        self.assertEqual(status, 200, detail)
        self.assertEqual(detail["configuration"], {k: v for k, v in data.items()
                         if k not in {"owner", "surface", "editVersion"}} |
                         dict(currency="CNY", revision=1, limitCny="45123", included=None))
        self.assertEqual(detail["billingCycle"], dict(statementDate="2027-02-24", repaymentDate="2027-03-14",
                                                       start="2027-01-24", end="2027-02-23"))
        self.assertEqual(self.credit("2027-01-24")["assetDisplay"]["groupQuota"]["availableCny"], "30873")
        changed = snapshot(self.user)
        self.assertEqual(changed["events"], state["events"])
        self.assertEqual(changed["accounts"][1], state["accounts"][1])
        self.assertEqual([(a["currency"], a.get("limit"), a["included"], a.get("note")) for a in changed["accounts"]],
                         [("USD", 12345, True, None), ("CNY", 65432, True, None), ("USD", None, True, None),
                          ("HKD", None, False, "distinct legacy note")])
        for revision, mode in ((1, "threeAndDue"), (2, "off")):
            status, saved = save(dict(**params, editVersion=1, revision=revision, repaymentReminderMode=mode), f"mode-{mode}")
            self.assertEqual(status, 200, saved)
            self.assertEqual(saved["revision"], revision + 1)
            config = self.api("creditGroup", read)[1]["configuration"]
            self.assertEqual((config["repaymentReminderMode"], config["reminderTime"], config["limitCny"]), (mode, "08:00", "45123"))
        target = get_user_model().objects.create(username="credit-config-restore")
        restore(target, json.loads(json.dumps(backup(self.user))))
        self.assertEqual(snapshot(target), snapshot(self.user))
        self.assertEqual(self.api("creditGroup", read | {"owner": target.pk}, owner=target)[1]["configuration"], config)

    def test_group_current_bill_keeps_credit_carry_and_does_not_guess_missing_fx(self):
        state = self.ledger.state
        state["events"] = []
        state["installments"] = []
        state["settings"]["rates"] = {"USD/CNY": {"2026-09-01": "5"}}
        for account in state["accounts"][:2]:
            account.update(balance=0, visible=True, accountDisplay=dict(statementDay=20, repaymentDay=14))
        self.ledger.save(update_fields=["state"])
        apply(self.user, "expense", dict(book=1, date="2026-09-17", account=3, amount="180"), "old-debt")
        apply(self.user, "transfer", dict(book=1, date="2026-10-10", account=5, to=3, amount="200"), "first-payment")
        apply(self.user, "expense", dict(book=1, date="2026-10-28", account=4, amount="230"), "recent-expense")
        apply(self.user, "transfer", dict(book=1, date="2027-01-01", account=5, to=3, amount="26"), "future-payment")
        params = dict(book=1, members=[3, 4], surface="visible", asOf="2026-12-22")
        status, view = self.api("creditGroup", params)
        self.assertEqual(status, 200)
        self.assertEqual(view["flowsCny"][str(snapshot(self.user)["events"][2]["id"])], "-23000")
        self.assertEqual(view["statements"]["2026-11-20"]["total"], "13000")
        self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining="13000"))
        self.ledger.refresh_from_db()
        self.ledger.state["settings"]["rates"].clear()
        self.ledger.save(update_fields=["state"])
        status, missing = self.api("creditGroup", params)
        self.assertEqual(status, 200)
        self.assertEqual(missing["statements"]["2026-11-20"]["total"], "13000")
        self.assertEqual(missing.get("currentBill"), dict(month="2026-12", remaining="13000"))

    def test_group_uses_one_calendar_and_dated_rates_or_actual_settlement(self):
        state = self.ledger.state
        state["installments"] = []
        schedule = dict(statementDay=24, statementIncludesDay=False, repaymentMode="afterStatement", repaymentOffsetDays=18)
        state["accounts"][0].update(visible=True, accountDisplay=schedule)
        state["accounts"][1].update(visible=True, name="Standalone")
        state["accounts"].append(dict(id=8, name="Imported", kind="借入", subtype="贷记卡",
                                       visible=True, currency="HKD", balance=0, included=True))
        state["accountPresentationGroups"][0].append(8)
        state["accounts"][-1]["accountDisplay"] = schedule
        state["settings"]["rates"]["USD/CNY"]["2027-01-10"] = "9"
        state["settings"]["rates"]["HKD/CNY"] = {"2027-01-02": "0.9"}
        def row(ident, day, currency, kind, postings, **values):
            return dict(id=ident, book=1, kind=kind, date=day, time="12:00", currency=currency,
                        expense=0, income=0, postings=postings, tags=[], note="", **values)
        state["events"] += [
            row(20, "2026-12-23", "USD", "expense", [[3, -1000]], rateTarget="CNY", confirmedRate="7.125"),
            row(21, "2026-12-24", "USD", "expense", [[3, -500]], confirmedRate="8.2", rateTarget="CNY"),
            row(22, "2026-12-25", "USD", "transfer", [[3, -500], [8, 3700]]),
            row(23, "2027-01-02", "CNY", "repayment", [[4, -7400], [3, 1000]], gross=7100, fee=300),
            row(24, "2027-01-03", "HKD", "expense", [[8, -200]], rateTarget="CNY", confirmedRate="0.9"),
            {**row(25, "2027-01-03", "USD", "expense", [[3, -1000]]), "book": 2},
            row(26, "2027-01-15", "USD", "expense", [[3, -300]], rateTarget="CNY", confirmedRate="9"),
        ]
        self.ledger.save(update_fields=["state"])
        params = dict(book=1, members=[3, 8], asOf="2027-01-05", surface="visible")
        status, result = self.api("creditGroup", params)
        self.assertEqual(status, 200, result)
        self.assertEqual(result["members"], [3, 8])
        self.assertEqual(result["billingCycle"]["statementDate"], "2027-01-24")
        self.assertEqual(result["flowsCny"], {"6": "-14250", "20": "-7125", "21": "-4100", "22": "0", "23": "7100", "24": "-180", "26": "-2700"})
        # Exact internal exchanges do not revalue the previous USD balance.
        self.assertEqual(result["balancesCny"], {"6": "-14250", "20": "-21375", "21": "-25475", "22": "-25475",
                                               "23": "-18375", "24": "-18555", "26": "-21255"})
        dec, jan = (result["statements"][issue] for issue in ["2026-12-24", "2027-01-24"])
        self.assertEqual((dec["total"], dec["remaining"], dec["repaymentDate"]), ("7125", "25", "2027-01-11"))
        self.assertEqual((jan["start"], jan["total"], jan["remaining"]), ("2026-12-24", "4280", "4280"))
        for change in [dict(members=[3, 4, 8]), dict(members=[3]), dict(surface="archive"), dict(book=999), dict(owner=-1)]:
            self.assertEqual(self.api("creditGroup", {**params, **change})[0], 400, change)
        state["settings"]["rates"].pop("HKD/CNY")
        state["events"][5].pop("confirmedRate")  # deliberately unpriced legacy entry
        self.ledger.save(update_fields=["state"])
        _, missing = self.api("creditGroup", params)
        self.assertIsNone(missing["flowsCny"]["24"])
        self.assertIsNone(missing["balancesCny"]["24"])
        self.assertIsNone(missing["statements"]["2027-01-24"]["total"])
        self.assertEqual(missing["statements"]["2026-12-24"]["remaining"], "25")
        state["settings"]["assetBooks"] = {"1": {"archivedAccounts": [3, 8]}}
        self.ledger.save(update_fields=["state"])
        self.assertEqual(self.api("creditGroup", params)[0], 400, "archived identity cannot be read from an ordinary row")
        status, archived = self.api("creditGroup", {**params, "surface":"archive"})
        self.assertEqual(status, 200)
        self.assertEqual(archived["statements"], missing["statements"])
        state["settings"]["assetBooks"] = {}
        state["accounts"][0]["visible"] = state["accounts"][-1]["visible"] = False
        state["accounts"][-1]["accountDisplay"] = {**schedule, "statementIncludesDay":True}
        self.ledger.save(update_fields=["state"])
        status, hidden = self.api("creditGroup", {**params, "surface":"hidden"})
        self.assertEqual(status, 200)
        self.assertIsNone(hidden["billingCycle"], "conflicting calendars never pick the first member")
        self.assertEqual(hidden["statements"], {})
        self.assertIn("21", hidden["flowsCny"])

    def test_group_payment_pins_the_receiving_end_and_rejects_drift(self):
        state = self.ledger.state
        for account in state["accounts"]:
            account["visible"] = True
        self.ledger.save(update_fields=["state"])
        funding = apply(self.user, "account", dict(book=1, name="Funding CNY", kind="钱包", currency="CNY",
                        included=True, visible=True, date="2026-12-01", amount="500"), "group-funding")["id"]
        scope = dict(members=[3, 4], surface="visible", currency="USD", side="to")
        data = dict(owner=self.user.pk, book=1, account=funding, to=3, currency="CNY", amount="71.00", received="10.62",
                    date="2026-12-24", time="12:00", timezone="Asia/Shanghai", tags=[], note="fixture",
                    assetGroupEntry=scope)
        for i, changes in enumerate((dict(to=5), dict(account=4), dict(assetGroupEntry={**scope, "surface":"archive"}))):
            with self.assertRaisesRegex(ValueError, "整卡|合并信用"):
                apply(self.user, "transfer", {**data, **changes}, f"group-refuse-{i}")
        result = apply(self.user, "transfer", data, "group-success")
        self.ledger.refresh_from_db()
        self.assertEqual([(r["id"], r["postings"]) for r in self.ledger.state["events"] if r["kind"] == "transfer"],
                         [(result["id"], [[funding, -7100], [3, 1062]])])
        self.assertEqual(apply(self.user, "transfer", data, "group-success")["id"], result["id"])
        changed = self.ledger.state
        changed["accounts"][0]["visible"] = False
        self.ledger.save(update_fields=["state"])
        with self.assertRaisesRegex(ValueError, "合并信用"):
            apply(self.user, "transfer", data, "group-drift")
        native = backup(self.user)
        self.user.delete()
        self.user = get_user_model().objects.create(username=self._testMethodName)
        restore(self.user, native)
        restored = Ledger.objects.get(owner=self.user).state
        self.assertEqual([(r["id"], r["postings"]) for r in restored["events"] if r["kind"] == "transfer"],
                         [(result["id"], [[funding, -7100], [3, 1062]])])

    def test_verified_repayment_benefit_replays_and_credits_only_real_postings(self):
        def benefit_fixture(ledger, entry):
            fixture(ledger, entry)
            state = ledger.state
            state["installments"] = []
            for a in state["accounts"][:2]:
                a.update(visible=True, accountDisplay=dict(statementDay=24, repaymentDay=12))
            def row(i, day, kind, postings, source, income=0):
                return dict(id=i, book=1, kind=kind, date=day, time="12:00", currency="USD", expense=0,
                            income=income, postings=postings, tags=[], note="not a matching key", rateTarget="CNY", confirmedRate="7.125",
                            historical=dict(source_ids=[source]))
            state["events"] += [row(20, "2026-12-20", "expense", [[3, -1500]], "sample-charge"),
                                row(21, "2027-01-02", "transfer", [[5, -1000], [3, 1000]], "sample-payment"),
                                row(22, "2027-01-02", "income", [[3, 200]], "sample-benefit", 200),
                                row(23, "2027-01-02", "income", [[3, 200]], "unlinked-source", 200)]
            state["seq"] = 23
            ledger.save(update_fields=["state"])

        sys.modules["ledger.historical"].replay = benefit_fixture
        self.ledger.command_set.all().delete()
        benefit_fixture(self.ledger, dict(action="fixture-baseline", key="fixture-baseline", payload={}))
        link = dict(payment=dict(event=21, sourceIds=["sample-payment"]), bonus=dict(event=22, sourceIds=["sample-benefit"]), amount=200)
        payload = {k: v for k, v in self.payload.items() if k not in ("holds", "schedule")}
        payload["repaymentBenefits"] = [link]
        before = deepcopy(self.ledger.state)
        for invalid in ({**link, "amount":201}, {**link, "bonus":dict(event=23, sourceIds=["sample-benefit"])}, {**link, "payment":link["bonus"]}):
            with self.assertRaises(CommandError):
                self.operate("--dry-run", {**payload, "repaymentBenefits":[invalid]})
        with self.assertRaises(CommandError):
            self.operate("--dry-run", {**payload, "repaymentBenefits":[link, link]})
        self.assertEqual(self.operate("--dry-run", payload)["status"], "validated")
        self.assertEqual(self.operate("--apply", payload)["status"], "applied")
        self.ledger.refresh_from_db()
        self.assertEqual({k: v for k, v in self.ledger.state.items() if k != "creditDisplayEvidence"}, before)
        group_params = dict(book=1, members=[3, 4], surface="visible", asOf="2027-01-04")
        def readback():
            solo = self.credit(group_params["asOf"])["assetDisplay"]
            _, group = self.api("creditGroup", group_params)
            for row in (solo, group):
                self.assertEqual(row["repaymentBenefits"], {"21":dict(bonus=22, amount=200, currency="USD")})
                self.assertNotIn("sample-benefit", json.dumps(row))
            self.assertEqual(solo["statements"]["2026-12-24"]["remaining"], 300)
            self.assertEqual(group["statements"]["2026-12-24"]["remaining"], "2138")
        readback()
        native = backup(self.user)
        self.user.delete()
        self.user = get_user_model().objects.create(username=self._testMethodName)
        restore(self.user, native)
        readback()
        expired = self.credit("2027-03-02")["assetDisplay"]
        self.assertEqual(expired["repaymentBenefits"]["21"]["bonus"], 22, "the historical pair does not expire with a quota quote")
        live = Ledger.objects.get(owner=self.user)
        next(e for e in live.state["events"] if e["id"] == 22)["revisions"] = [dict(kind="income")]
        live.save(update_fields=["state"])
        self.assertEqual(self.credit(group_params["asOf"])["assetDisplay"]["repaymentBenefits"], {})

    def test_real_payment_and_separate_verified_bonus_settle_without_using_future_payment(self):
        state = self.ledger.state
        state["events"] = []
        state["installments"] = []
        for a in state["accounts"][:2]:
            a.update(visible=True, accountDisplay=dict(statementDay=2, repaymentDay=22))
        state["settings"]["rates"] = {"USD/CNY": {"2026-11-01": "5"}}

        def event(i, day, kind, legs, sid, **details):
            return dict(id=i, book=1, kind=kind, date=day, time="12:00", currency="USD",
                        postings=legs, tags=[], note="", historical=dict(source_ids=[sid]), rateTarget="CNY", confirmedRate="5",
                        **(dict(expense=0, income=0) | details))

        state["events"] = [event(20, "2026-12-01", "expense", [[3, -10000]], "sample-bill", expense=10000),
                           event(21, "2026-12-10", "repayment", [[5, -9900], [3, 9900]], "sample-repayment"),
                           event(22, "2026-12-10", "income", [[3, 100]], "sample-credit", income=100),
                           event(23, "2027-01-21", "repayment", [[5, -10000], [3, 10000]], "sample-future")]
        self.ledger.save(update_fields=["state"])
        payload: dict = {k: v for k, v in self.payload.items() if k not in ("holds", "schedule")}
        payload["repaymentBenefits"] = [dict(payment=dict(event=21, sourceIds=["sample-repayment"]),
                                             bonus=dict(event=22, sourceIds=["sample-credit"]), amount=100)]
        self.operate("--apply", payload)
        for day, before in (("2026-12-09", True), ("2026-12-22", False)):
            solo = self.credit(day)["assetDisplay"]
            status, group = self.api("creditGroup", dict(book=1, members=[3, 4], surface="visible", asOf=day))
            self.assertEqual(status, 200)
            for view, original, zero in ((solo, 10000, 0), (group, "50000", "0")):
                self.assertEqual(view.get("currentBill"), dict(month="2026-12", remaining=original if before else zero))
                self.assertEqual(view["statements"]["2026-12-02"]["total"], original)
                self.assertEqual(view["statements"]["2026-12-02"]["remaining"], original if before else zero)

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
        self.assertEqual(self.credit("2027-01-04")["assetDisplay"]["pendingInstallments"], dict(total=12000, interest=0))
        apply(self.user, "tick", dict(group="installments", id=7, due="2027-01-05"), "tick", executed_at="2027-01-05T00:00:00+00:00")
        self.assertEqual(figures("2027-01-05"), (6000, 8000, 16000))
        display = self.credit("2027-01-05")["assetDisplay"]
        self.assertEqual(display["pendingInstallments"], dict(total=8000, interest=0))
        self.assertEqual(list(display["installmentProgress"].values()), [dict(ordinal=1, count=3)])
        apply(self.user, "repayment", dict(book=1, date="2027-01-06", account=5, to=3, amount="40"), "pay")
        self.assertEqual(figures("2027-01-06"), (2000, 8000, 20000))
        self.assertEqual(self.credit("2027-01-04")["assetDisplay"]["available"], 16000, "future posts must not change historical availability")
        self.assertTrue(self.credit("2027-02-01")["assetDisplay"]["settledCycle"])
        apply(self.user, "expense", dict(book=1, date="2027-01-21", account=3, amount="7"), "new-charge")
        self.assertEqual(self.credit("2027-02-01")["assetDisplay"]["due"], "2027-02-06")
        self.assertIsNone(self.credit("2027-03-02")["assetDisplay"]["available"])

    def test_mixed_card_pending_interest_and_statement_debt_are_not_double_charged(self):
        from ledger.installments import build

        state = self.ledger.state
        plan = state["installments"][0]
        plan["params"]["interest"] = "3"
        plan["rows"] = build(state, plan["params"])
        state["accounts"][0]["visible"] = state["accounts"][1]["visible"] = True
        self.ledger.save(update_fields=["state"])
        quota = dict(mode="shared", limitCny=200000, members=[dict(account=3, sourceId="card-a", currency="USD"),
                     dict(account=4, sourceId="card-b", currency="CNY")])
        self.operate("--apply", {**self.payload, "groupQuota":quota})
        def read(day):
            _, group = self.api("creditGroup", dict(book=1, members=[3, 4], surface="visible", asOf=day))
            return group["debt"], group["pendingInstallments"], self.credit(day)["assetDisplay"]["groupQuota"]["availableCny"]
        self.assertEqual(read("2027-01-04"), ("14250", dict(total="87638", interest="2138"), "100250"))
        apply(self.user, "tick", dict(group="installments", id=7, due="2027-01-05"), "credit-group-tick", executed_at="2027-01-05T00:00:00+00:00")
        self.assertEqual(read("2027-01-05"), ("43463", dict(total="58425", interest="1425"), "99537"))
        apply(self.user, "repayment", dict(book=1, date="2027-01-06", account=5, to=3, amount="41"), "credit-group-repay")
        self.assertEqual(read("2027-01-06"), ("14250", dict(total="58425", interest="1425"), "128750"))
        state = Ledger.objects.get(owner=self.user).state
        state["settings"]["rates"].clear()
        self.ledger.state = state
        self.ledger.save(update_fields=["state"])
        self.assertEqual(read("2027-01-06"), ("14250", dict(total=None, interest=None), None))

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
        for i, amount, code, rate in [(4,-50000,"CNY",None), (8,-1000,"HKD","0.9"), (9,-1000,"GBP","9")]:
            state["events"].append(dict(state["events"][0], id=30+i, currency=code, postings=[[i,amount]], confirmedRate=rate))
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
