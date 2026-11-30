"""Synthetic command replay and Vue read-model regressions. Run after npm ci."""
import json
from copy import deepcopy
from pathlib import Path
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


def replay(commands):
    state = service.initial()
    for action, data in commands:
        service.mutate(state, action, deepcopy(data))
    return state


class ReferenceTest(unittest.TestCase):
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
        fixture = {"prefs": preferences(state), "quotes": quotes(state, "CNY", DAY)}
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
  global.history = {pushState(){}};
  const reads = [];
  global.fetch = async (path, options) => {
    reads.push(path);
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
    const app = renderer.createApp(component, {owner:1,value:'CNY',locked:false});
    app.mount(root);
    await new Promise(resolve=>setImmediate(resolve));
    await nextTick();
    const groups = component === Settings ? ['fx-list','choices'] : ['currency-list'];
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
  assert.deepEqual(reads, ['/api/v1/fx-quotes','/api/v1/fx-quotes']);
}
run().catch(error=>{console.error(error);process.exitCode=1});
"""

if __name__ == "__main__":
    unittest.main()
