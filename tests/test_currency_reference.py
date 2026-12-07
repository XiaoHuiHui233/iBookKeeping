"""Synthetic command replay and Vue read-model regressions. Run after npm ci."""
import json
from copy import deepcopy
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

# Exercise the real journal reducer without installing Django or opening a ledger.
# Only the ORM imports and transaction decorator are needed at module load time.
db = Mock()
db.transaction.atomic = lambda func: func
def setUpModule():
    global service, CODES, preferences, quotes, resolve, value_accounts
    modules = patch.dict(sys.modules, {"django.db": db, "django.utils": Mock(), "ledger.models": Mock()})
    modules.start()
    unittest.addModuleCleanup(modules.stop)
    from ledger import service
    from ledger.currency_catalog import CODES, preferences, quotes, resolve
    from ledger.valuation import value_accounts

DAY = "2001-02-03"
BEFORE = "2001-02-02"
AFTER = "2001-02-04"


def payload():
    return {"owner": 1, "referenceSnapshot": {"date": DAY, "rows": [
        {"code": "USD", "rate": "1.23456789", "name": "样本甲", "symbol": "A$", "custom": True},
        {"code": "GBP", "rate": "2.50000000", "name": "样本乙", "symbol": "B$", "custom": False},
        {"code": "CAD", "rate": "0.50000000", "name": "样本丙", "symbol": "C$", "custom": False},
    ]}}


def market(day):
    return "marketRates", {"date": day, "rates": {"EUR": "1", "USD": "5", "CNY": "10", "GBP": "2"}}


def replay(commands) -> dict[str, Any]:
    state = service.initial()
    for action, data in commands:
        service.mutate(state, action, deepcopy(data))
    return state


class ReferenceTest(unittest.TestCase):
    def test_asset_rows_reuse_dated_recorded_rates_for_scoped_balances(self):
        from ledger.asset_preferences import summary

        state: dict[str, Any] = service.initial()
        state.update(
            books=[{"id": 1}, {"id": 2}],
            accounts=[dict(id=i, currency=code, included=i != 2, visible=i != 3,
                           assetBook=2 if i == 9 else None, balance=99999)
                      for i, code in enumerate(("CNY", "USD", "JPY", "EUR", "KRW", "HKD", "CAD", "USD", "USD"), 1)],
            events=[
                dict(book=1, date=DAY, postings=[(1, 12345), (2, -101), (3, 10000), (4, 200), (6, 1), (7, -1), (8, 10), (9, 9000)]),
                dict(book=1, date=AFTER, postings=[(2, -100)]),
                dict(book=2, date=DAY, postings=[(1, 900), (9, 100)]),
            ],
        )
        state["events"][0].update(confirmedRate="99", rateTarget="CNY")
        state["settings"].update(
            rates={"USD/CNY": {DAY: "7.005", AFTER: "9"}, "CNY/JPY": {DAY: "20"},
                   "HKD/CNY": {DAY: "0.5"}, "CAD/CNY": {DAY: "0.5"}},
            referenceRates={"USD": {DAY: {"rate": "7", "source": "reference", "overridePair": "USD/CNY"}}},
        )
        expected = {1: "12345", 2: "-708", 3: "500", 4: None, 5: "0", 6: "1", 7: "-1", 8: "70"}
        original = deepcopy(state)
        with patch.object(sys.modules["django.utils"].timezone, "localdate", return_value=date.fromisoformat(DAY)):
            cny = summary(state, 1, "CNY")
            usd = summary(state, 1, "USD")
            self.assertEqual(cny.get("balancesCny"), expected)
            self.assertEqual(usd["balancesCny"], expected)
            self.assertEqual(cny["balances"], {1: 12345, 2: -101, 3: 10000, 4: 200, 5: 0, 6: 1, 7: -1, 8: 10})
            self.assertEqual((cny["missing"], cny["net"], usd["currency"]), (["EUR"], None, "USD"))
            self.assertEqual(summary(state, 2, "CNY")["balancesCny"], {
                1: "900", 2: "0", 3: "0", 4: "0", 5: "0", 6: "0", 7: "0", 8: "0", 9: "701"})
            self.assertEqual(state, original)
            state["settings"]["assetBooks"] = {"1": {"throughToday": False}}
            self.assertEqual(summary(state, 1, "CNY")["balancesCny"], expected | {2: "-1408"})
            state["settings"]["rates"]["USD/CNY"][DAY] = "8"
            self.assertEqual(summary(state, 1, "CNY")["balancesCny"], expected | {2: "-1608", 8: "80"})

    def setUp(self):
        self.commands = [
            ("currencyPrefs", {"base": "JPY", "enabled": ["JPY", "EUR"],
                               "order": list(reversed(CODES)), "precision": 6}),
            market(BEFORE),
            ("exchangeRate", {"currency": "CNY", "target": "GBP", "rate": "0.8", "date": BEFORE}),
            ("currencyPrefs", payload()),
        ]

    def test_saving_currency_and_transfer_on_checkin(self):
        from ledger.plans import advance, saving
        from ledger import plans

        state = service.initial()
        book = service.add(state, "books", name="Fixture")
        ids = [service.add(state, "accounts", name=code, currency=code, balance=0)["id"]
               for code in ("EUR", "EUR", "CAD")]
        params = dict(kind="fixed", name="Fixture", date="2024-02-29", count=2,
                      amount="7.13", currency="EUR", period="year", book=book["id"],
                      recordTransfer=True, account=ids[0], to=ids[1])
        for destination in [ids[0], ids[2]]:
            with self.assertRaises(ValueError):
                saving(state, {**params, "to": destination})
        plan = saving(state, params)
        self.assertEqual(plan["end"], "2025-02-28")
        self.assertEqual(advance(plan["start"], "year", 4), "2028-02-29")
        self.assertEqual(state["events"], [])
        check = dict(id=plan["id"], date=plan["start"], amount="7.13")
        plans.workflow(state, "checkin", check)
        self.assertEqual(state["events"][0]["postings"], [[ids[0], -713], [ids[1], 713]])
        self.assertEqual(plan["checks"][0]["event"], state["events"][0]["id"])
        manual = saving(state, {**params, "recordTransfer": False})
        plans.workflow(state, "checkin", {**check, "id": manual["id"]})
        self.assertEqual(len(state["events"]), 1)

    def test_credit_display_replay(self):
        fields = {"version": 1, "statementDay": 4, "repaymentDay": 18}
        book = ("book", {"name": "Fixture book"})
        create = ("account", {"book": 1, "date": DAY, "name": "Fixture card", "kind": "信贷",
                              "amount": "-10", "currency": "USD", "subtype": "信用卡",
                              "accountDisplay": fields})
        state = replay([book, create])
        account = state["accounts"][-1]
        self.assertEqual(account["accountDisplay"], fields)
        edit = ("editAccount", {"book": 1, "id": account["id"], "name": "Fixture edited",
                                "note": "Fixture note", "visible": True, "included": True,
                                "accountDisplay": {"version": 1, "repaymentDay": 21}})
        updated = replay(json.loads(json.dumps([book, create, edit])))
        self.assertEqual(updated["events"], state["events"])
        self.assertEqual(updated["accounts"][-1]["accountDisplay"], edit[1]["accountDisplay"])
        for value in (0, 32, True, "4"):
            with self.assertRaises(ValueError):
                replay([book, (create[0], {**create[1], "accountDisplay": {**fields, "statementDay": value}})])

    def test_legacy_credit_configuration_replays_without_new_postings(self):
        base = [("book", {"name": "Fixture book"}),
                ("account", {"book": 1, "date": DAY, "kind": "借入", "name": "Fixture", "amount": "-20"})]
        state = replay(base)
        account = state["accounts"][0]
        account["legacyCredit"] = True
        fields = {"version": 1, "statementMode": "monthEnd", "repaymentMode": "afterStatement",
                  "repaymentOffsetDays": 13, "statementIncludesDay": False, "repaymentReminder": False,
                  "reminderTime": "06:40", "selectable": False}
        command = json.loads(json.dumps(dict(editVersion=1, owner=7, book=1, id=account["id"],
                                               name=account["name"], note="", included=True,
                                               limit="45.27", accountDisplay=fields)))
        state["accounts"][0]["visible"] = False
        before = deepcopy(state)
        for candidate in (state, deepcopy(state)):
            saved = service.mutate(candidate, "editAccount", deepcopy(command))
            self.assertEqual(saved, {**before["accounts"][0], "limit": 4527, "accountDisplay": fields})
            self.assertEqual(candidate["events"], before["events"])
        for bad in ({"repaymentOffsetDays": True}, {"statementDay": 7}, {"repaymentDay": 27},
                    {"statementIncludesDay": 0}, {"reminderTime": "24:00"}):
            data = {**command, "accountDisplay": {**fields, **bad}}
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                service.mutate(deepcopy(before), "editAccount", data)
        unmarked = deepcopy(before)
        del unmarked["accounts"][0]["legacyCredit"]
        with self.assertRaises(ValueError):
            service.mutate(unmarked, "editAccount", command)
        from ledger.asset_preferences import validate_selection
        with self.assertRaisesRegex(ValueError, "不可用于记账"):
            validate_selection(state, "expense", {"book": 1, "account": account["id"]})

    def test_loan_settings_are_metadata_not_repayments(self):
        loan = {"kind": "信贷", "subtype": "贷款", "book": 1, "date": DAY, "name": "Fixture plan",
                "currency": "CNY", "amount": "-10"}
        base = [("book", {"name": "Fixture book"}), ("account", loan)]
        state = replay(base)
        ident = state["accounts"][0]["id"]
        config = {"version": 1, "loanPrincipal": "527.30", "loanRate": "2.74", "repaymentMethod": "等额本金",
                  "loanTotalPeriods": 15, "loanPaidPeriods": 4, "firstRepaymentDate": "2024-01-31"}
        command = ("editAccount", {"editVersion": 1, "owner": 7, "book": 1, "id": ident,
                    "name": loan["name"], "note": "", "included": True, "accountDisplay": config})
        reloaded = replay(json.loads(json.dumps([*base, command])))
        self.assertEqual(reloaded["accounts"][0]["accountDisplay"], config)
        self.assertEqual(reloaded["events"], state["events"])
        for key, invalid in (("loanPaidPeriods", 16), ("loanTotalPeriods", True),
                             ("firstRepaymentDate", "2025-02-29"), ("loanPrincipal", "-1"),
                             ("statementMode", "monthEnd")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                replay([*base, (command[0], {**command[1], "accountDisplay": {**config, key: invalid}})])

    def test_configured_billing_period_keeps_calendar_history(self):
        from ledger.credit import summary
        config = {"version": 1, "statementMode": "monthEnd", "repaymentMode": "afterStatement",
                  "repaymentOffsetDays": 2, "statementIncludesDay": False}
        state = {"accounts": [{"id": 2, "kind": "信贷", "subtype": "信用卡", "balance": -83,
                             "accountDisplay": config}], "events": [], "installments": []}
        for day, value in (("2024-02-28", -28), ("2024-02-29", -29), ("2024-03-01", -26)):
            state["events"].append({"id": len(state["events"]) + 10, "date": day, "kind": "expense", "postings": [[2, value]]})
        before = deepcopy(state)
        feb = summary(state, 2, "2024-02", as_of="2024-02-28")
        self.assertEqual(feb["statement"], 57)  # original calendar-month history
        self.assertEqual(feb["billingCycle"], {"start": "2024-01-31", "end": "2024-02-28",
                                               "statementDate": "2024-02-29", "repaymentDate": "2024-03-02", "total": 28})
        mar = summary(state, 2, "2024-02", as_of="2024-02-29")["billingCycle"]
        self.assertEqual((mar["start"], mar["end"], mar["total"]), ("2024-02-29", "2024-03-30", 29))
        self.assertEqual(before, state)
        config["statementIncludesDay"] = True
        feb = summary(state, 2, "2024-02", as_of="2024-02-29")["billingCycle"]
        self.assertEqual((feb["start"], feb["end"], feb["total"]), ("2024-02-01", "2024-02-29", 57))

    def test_account_display_logical_backup_and_owner(self):
        source, target = Mock(pk=7), Mock(pk=9)
        ledgers = {user.pk: Mock(state=service.initial()) for user in (source, target)}
        for ledger in ledgers.values():
            ledger.command_set.all.return_value.exists.return_value = False
        journal = {}
        history = SimpleNamespace(ACTION="fixture-history", OWNER="fixture", replay=None)
        private = SimpleNamespace(RESUME="fixture-resume", ACTION="fixture-installments")
        modules = {"django.http": Mock(), "django.db.models": Mock(), "django.db.models.functions": Mock(),
                   "ledger.historical": history, "ledger.historical_installments": private,
                   "ledger.extras.archive": SimpleNamespace(export=lambda ledger: None)}

        def stored(ledger, key=None):
            if key is not None:
                return Mock(first=lambda: journal.get((ledger, key)))
            return Mock(order_by=lambda *args: [r for (owner, _), r in journal.items() if owner == ledger])

        def record(ledger, key, **row):
            journal[ledger, key] = SimpleNamespace(key=key, **deepcopy(row))

        with patch.dict(sys.modules, modules), patch.object(service, "locked_ledger", lambda user: ledgers[user.pk]), \
                patch.object(service, "amendment_handlers", return_value={}), patch.object(service, "Command") as commands:
            from ledger import attachments
            commands.objects.create.side_effect = record
            commands.objects.filter.side_effect = stored
            with patch.object(attachments, "Command", commands), patch.object(attachments, "Receipt") as receipts, \
                    patch.object(attachments, "locked_ledger", service.locked_ledger), \
                    patch.object(attachments, "has_ledger_files", return_value=False):
                receipts.objects.filter.return_value.order_by.return_value = []
                service.apply(source, "book", {"name":"Fixture"}, "book")
                service.apply(source, "currencyPrefs", {"owner":7, "enabled":["CNY","CAD"]}, "currency")
                card = {"book":1, "owner":7, "date":DAY, "name":"Fixture credit", "amount":"-1",
                        "kind":"信贷", "subtype":"信用卡", "currency":"CAD",
                        "accountDisplay":{"version":1, "repaymentDay":12}}
                first = service.apply(source, "account", card, "card")
                self.assertEqual(first, service.apply(source, "account", card, "card"))
                with self.assertRaises(ValueError):
                    service.apply(target, "account", card, "card")
                edited = {"book":1, "owner":7, "id":first["id"], "visible":True, "included":True,
                          "name":"Fixture edited", "note":"Fixture note",
                          "accountDisplay":{"version":1, "repaymentDay":14}}
                service.apply(source, "editAccount", edited, "edit")
                self.assertEqual(len(ledgers[7].state["events"]), 1)
                backup = json.loads(json.dumps(attachments.backup(source)))
                self.assertEqual(attachments.restore(target, backup), {"count":4})
                self.assertEqual(attachments.backup(target), backup)
                self.assertEqual(ledgers[9].state, ledgers[7].state)

    def test_account_organization_is_scoped_to_book(self):
        state = replay([("book", {"name": "A"}), ("book", {"name": "B"}),
                        ("assetPreferences", {"book": 1, "changes": {"assignBook": True}}),
                        ("account", {"name": "Fixture", "assetBook": 1, "book": 1, "date": DAY})])
        ident = state["accounts"][0]["id"]
        original_events = deepcopy(state["events"])

        def organize(book, operation, **args):
            service.mutate(state, "assetPreferences", {"book": book, "changes": {
                "organize": {"operation": operation, **args}}})

        organize(1, "create", name="Fixture")
        organize(1, "move", account=ident, name="Fixture")
        organize(1, "archive", account=ident)
        prefs = state["settings"]["assetBooks"]["1"]
        self.assertEqual(prefs["folders"], {"Fixture": [ident]})
        self.assertEqual(prefs["archivedAccounts"], [ident])
        with self.assertRaises(ValueError):
            organize(2, "archive", account=ident)
        organize(1, "restore", account=ident)
        self.assertEqual(prefs["archivedAccounts"], [])
        self.assertEqual(state["events"], original_events)

    def test_loan_home_scope_preserves_book_identity_balances_and_values(self):
        from ledger.asset_preferences import settings_for, summary

        state = replay([("book", {"name": "A"}), ("book", {"name": "B"}),
                        ("assetPreferences", {"book": 1, "changes": {"assignBook": True}}),
                        ("account", {"kind": "借入", "name": "Borrow", "amount": "-250.00", "currency": "CNY",
                                     "book": 1, "assetBook": 1, "date": DAY}),
                        ("account", {"kind": "借出", "name": "Lend", "amount": "120.00", "currency": "CNY",
                                     "book": 1, "date": DAY})])
        with patch.object(sys.modules["django.utils"].timezone, "localdate", return_value=date.fromisoformat(DAY)):
            original = deepcopy(state)
            before = summary(state, 1, "CNY")
            self.assertEqual(before["net"], -13000)
            self.assertIs(settings_for(state, 1).get("loansOnAssetHome"), True)
            service.mutate(state, "assetPreferences", {"book": 1, "changes": {"loansOnAssetHome": False}})
            self.assertIs(settings_for(state, 1)["loansOnAssetHome"], False)
            self.assertIs(settings_for(state, 2)["loansOnAssetHome"], True)
            self.assertIs(settings_for(state, 1)["loans"], True)
            self.assertEqual(summary(state, 1, "CNY"), before)
            self.assertEqual(state["accounts"], original["accounts"])
            self.assertEqual(state["events"], original["events"])
            with self.assertRaises(ValueError):
                service.mutate(state, "assetPreferences", {"book": 1, "changes": {"loansOnAssetHome": "false"}})

    def test_bill_images_settings_replay(self):
        self.assertEqual(service.BILL_IMAGE_DEFAULTS, {"billImagesEnabled": True, "showBillImages": False})
        commands = [("settings", {"billImagesEnabled": False, "showBillImages": True}),
                    ("settings", {"showBillImages": False})]
        result = replay(commands)["settings"]
        self.assertIs(result["billImagesEnabled"], False)
        self.assertIs(result["showBillImages"], False)
        with self.assertRaises(ValueError):
            service.mutate(service.initial(), "settings", {"showBillImages": "true"})

    def test_history_and_replay(self):
        other = replay(self.commands[:-1])
        state = json.loads(json.dumps(replay(self.commands)))
        prefs = preferences(state)
        observed = ["USD", "GBP", "CAD"]
        self.assertEqual(prefs["order"], observed + [c for c in reversed(CODES) if c not in observed])
        self.assertEqual(set(prefs["enabled"]), {"CNY", "USD", "GBP", "CAD", "EUR", "JPY"})
        self.assertEqual((prefs["base"], prefs["precision"], prefs["mode"]), ("CNY", 8, "优先账户货币"))
        self.assertEqual(preferences(other)["base"], "JPY")
        self.assertNotIn("labels", preferences(other))
        prior = quotes(other, "CNY", DAY)
        self.assertEqual(quotes(state, "CNY", BEFORE), prior)
        self.assertNotIn("CAD", prior)
        evidence = {"date": DAY, "confirmedRate": "11.125", "rateTarget": "CNY", "postings": [[1, 200]]}
        state["accounts"] = [{"id": 1, "currency": "GBP", "included": True}]
        state["events"] = [deepcopy(evidence)]
        saved = deepcopy(state)
        imported = quotes(state, "CNY", DAY)
        for row in payload()["referenceSnapshot"]["rows"]:
            self.assertEqual(imported[row["code"]], {"rate": row["rate"], "date": DAY,
                             "source": "custom" if row["custom"] else "reference"})
        self.assertEqual(resolve(state, "CAD", "GBP", DAY)["rate"], "0.2000000000")
        self.assertEqual(resolve(state, "CNY", "GBP", DAY)["rate"], "0.4000000000")
        self.assertEqual(value_accounts(state, "CNY", DAY)["net"], 500)
        self.assertEqual(state, saved)
        changes = [market(AFTER), ("exchangeRate", {"date": "2001-02-05", "currency": "GBP",
                                                    "target": "CNY", "rate": "3.25"})]
        for action, data in changes:
            service.mutate(state, action, data)
        self.assertEqual(resolve(state, "GBP", "CNY", AFTER),
                         {"source": "ECB", "date": AFTER, "rate": "5.0000000000"})
        self.assertEqual(resolve(state, "GBP", "CNY", "2001-02-05")["rate"], "3.25")
        self.assertEqual(quotes(state, "CNY", DAY), imported)
        self.assertEqual(state["events"], [evidence])
        self.assertEqual(replay(self.commands + changes)["settings"], state["settings"])
        self.assertEqual(quotes(other, "CNY", AFTER), prior)

    def test_same_day_editor(self):
        state = replay(self.commands)
        service.mutate(state, "exchangeRate", {"currency": "GBP", "target": "CNY",
                                               "date": DAY, "rate": "3.75"})
        self.assertEqual(resolve(state, "GBP", "CNY", DAY)["rate"], "3.75")
        self.assertEqual(state["settings"]["referenceRates"]["GBP"][DAY]["rate"], "2.50000000")

    def test_market_after_import_and_same_day_edits(self):
        edit = ("exchangeRate", {"currency": "GBP", "target": "CNY", "date": DAY, "rate": "3.75"})
        for actions in ([edit, self.commands[-1]], [self.commands[-1], edit]):
            state = replay(self.commands[:-1] + actions + [market(AFTER)])
            for day in (DAY, AFTER):
                self.assertEqual(resolve(state, "GBP", "CNY", day),
                                 {"rate": "3.75", "source": "custom", "date": DAY})
        state = replay(self.commands + [market(AFTER)])
        self.assertEqual(resolve(state, "USD", "CNY", AFTER),
                         {"rate": "1.23456789", "source": "custom", "date": DAY})
        self.assertEqual(resolve(state, "GBP", "CNY", AFTER),
                         {"rate": "5.0000000000", "source": "ECB", "date": AFTER})
        self.assertEqual(resolve(state, "USD", "GBP", AFTER)["rate"], "0.2469135780")

    def test_invalid_import_is_atomic(self):
        for change in ({"code": "CNY"}, {"code": "USD"}, {"code": "ZZZ"}, {"custom": 1},
                       {"rate": "0.00000000"}, {"rate": "1.234"}, {"rate": "1e-8"},
                       {"name": "abc\u202e"}, {"symbol": "<x>"}, {"name": ""}):
            with self.subTest(change=change):
                state = replay(self.commands)
                before = deepcopy(state)
                data = payload()
                data["referenceSnapshot"]["rows"][-1].update(change)
                with self.assertRaises(ValueError):
                    service.mutate(state, "currencyPrefs", data)
                self.assertEqual(state, before)
        for day in ("20010203", "2001-02-30"):
            data = payload()
            data["referenceSnapshot"]["date"] = day
            with self.assertRaises(ValueError):
                replay([("currencyPrefs", data)])

    def test_vue_lists(self):
        state = replay(self.commands)
        fixture = {"date": DAY, "prefs": preferences(state), "quotes": quotes(state, "CNY", DAY)}
        subprocess.run(["node", "-e", VUE_TEST, json.dumps(fixture)], cwd=ROOT, check=True)


# Compile the tracked Vue components in memory and mount with a local renderer.
# The only permitted request is the canonical, mocked quote read.
VUE_TEST = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {build} = require('esbuild');
const {parse, compileScript} = require('@vue/compiler-sfc');
const {createRenderer, nextTick} = require('vue');
const fixture = JSON.parse(process.argv[1]);
async function run() {
  const result = await build({
    stdin: {contents: `export {s} from './ui/store';
      export {default as Settings} from './ui/CurrencySettings.vue';
      export {default as Picker} from './ui/RuleCurrencySheet.vue';`, resolveDir: process.cwd()},
    bundle: true, write: false, format: 'cjs', external: ['vue'],
    plugins: [{name: 'vue', setup(build) {
      build.onLoad({filter: /\.vue$/}, ({path}) => {
        const {descriptor} = parse(fs.readFileSync(path, 'utf8'), {filename:path});
        return {contents:compileScript(descriptor, {id:'test', inlineTemplate:true}).content, loader:'ts'};
      });
    }}],
  });
  global.window = {location:{pathname:'/'}, addEventListener(){}, removeEventListener(){}};
  global.document = {cookie:'', documentElement:{lang:'zh-CN',dataset:{},style:{setProperty(){}}}};
  global.matchMedia = () => ({matches:false,addEventListener(){}});
  global.HTMLElement = class {};
  Object.assign(window, {innerWidth:393,innerHeight:852});
  global.location = window.location;
  global.history = {state:null, replaceState(state){this.state=state}, pushState(state){this.state=state}};
  const reads = [];
  global.fetch = async (path, options) => {
    reads.push({path, body:JSON.parse(options.body)});
    return {ok:true, json:async () => fixture.quotes};
  };
  const mod = {exports:{}};
  new Function('require','module','exports',result.outputFiles[0].text)(require,mod,mod.exports);
  const {s, Settings, Picker} = mod.exports;
  s.currencyPrefs = fixture.prefs;
  const node = (type, text='') => ({type,text,props:{},children:[],addEventListener(){},showModal(){this.open=true},querySelector(){return null}});
  const renderer = createRenderer({
    createElement:type=>node(type), createText:text=>node('text',text), createComment:()=>node('comment'),
    setText:(el,text)=>el.text=text, setElementText:(el,text)=>el.text=text,
    patchProp:(el,k,old,v)=>el.props[k]=v, parentNode:el=>el.parent,
    nextSibling:()=>null, remove(){},
    insert(el,parent){el.parent=parent; parent.children.push(el)},
    insertStaticContent(text,parent){const el=node('static',text);parent.children.push(el);return [el,el]},
  });
  const all = el => [el,...el.children.flatMap(all)];
  const content = el => all(el).map(x=>x.text || '').join('');
  for (const component of [Settings, Picker]) {
    const root = node('root');
    const app = renderer.createApp(component, component === Picker
      ? {owner:1,value:'CNY',locked:false,date:fixture.date} : {owner:1});
    app.mount(root);
    await new Promise(resolve=>setImmediate(resolve));
    await nextTick();
    if (component === Settings) {
      all(root).find(el=>el.props['aria-label']==='本位币').props.onClick({currentTarget:new HTMLElement()});
      await nextTick();
    }
    const groups = component === Settings ? ['fx-list','currency-list'] : ['currency-list'];
    for (const group of groups) {
      const items = all(root).find(el=>el.props.class===group).children.filter(el=>['div','button'].includes(el.type));
      assert.match(content(items[0]), /样本甲.*USD.*A\$.*1\.23456789/);
      assert.match(content(items[0]), /自定义/);
      assert.match(content(items[1]), /样本乙.*GBP.*B\$.*2\.50000000/);
      assert.doesNotMatch(content(items[1]), /自定义|导入参考/);
      const button = all(items[1]).find(el=>el.type==='button');
      assert.match(button.props.title, /导入参考 · 2001-02-03/);
      assert.match(button.props['aria-description'], /导入参考 · 2001-02-03/);
      assert.equal(items.some(el=>content(el).includes('CNY')), component===Picker);
    }
    if (component === Settings) {
      const trigger = all(root).find(el=>el.props['aria-label']==='记账时货币选择' && el.type==='button');
      const target = new HTMLElement();
      for (const [rowTop,expectedTop] of [[134,36.5], [0,8], [792,596]]) {
        target.getBoundingClientRect = ()=>({top:rowTop,right:377,height:53});
        trigger.props.onClick({currentTarget:target});
        await nextTick();
        const dialog = all(root).find(el=>el.props.class==='fx-dialog mode');
        assert.equal(dialog.props.style.left,'98px');
        assert.equal(dialog.props.style.width,'239px');
        assert.equal(dialog.props.style.top,expectedTop+'px');
        const options = all(dialog).filter(el=>el.type==='button' && 'aria-pressed' in el.props);
        assert.deepEqual([...new Set(options.map(content))], ['优先账户货币','跟随账本货币','跟随本位币','设置默认货币']);
      }
    }
    app.unmount();
  }
  assert.deepEqual(reads.map(read => read.path), ['/api/v1/fx-quotes','/api/v1/fx-quotes']);
  assert.deepEqual(reads[1].body, {owner:1, target:'CNY', date:fixture.date});
}
run().catch(error=>{console.error(error);process.exitCode=1});
"""

if __name__ == "__main__":
    if "--asset-home-fixture" in sys.argv:
        setUpModule()
        from ledger.asset_preferences import summary

        day, scenarios = json.load(sys.stdin)
        with patch.object(sys.modules["django.utils"].timezone, "localdate", return_value=date.fromisoformat(day)):
            json.dump({name: {book["id"]: {code: summary(state, book["id"], code)
                                         for code in ("CNY", "USD")} for book in state["books"]}
                       for name, state in scenarios.items()}, sys.stdout)
    else:
        unittest.main()
