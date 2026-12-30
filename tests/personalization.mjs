// Exercise the compiled Vue consumers with an in-memory DOM and synthetic API.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { parse, compileScript, compileStyle } from "@vue/compiler-sfc";
import { createRenderer, nextTick, ref, h, markRaw } from "vue";
import { assertOpeningView, openingFixture } from "./historical-opening.mjs";
import { assertCategoryReport } from "./category-report.mjs";
import { assertAnnualCategoryRanking } from "./category-report-ranking.mjs";
import { assertReportMetricTiles } from "./report-metric-tiles.mjs";
import { assertTransferBenefitDetail, assertTransferBenefitSheet, assertTransferBenefitAccount, assertTransferBenefitBoundaries,
  assertTransferBenefitMask, income as benefitIncome, payable as benefitPayable,
  prepaid as benefitPrepaid, principal as benefitPrincipal } from "./transfer-benefit-detail.mjs";
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, v),
};
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location = { pathname: "/", hash: "#books" };
const windowEvents = new EventTarget();
const documentEvents = new EventTarget();
globalThis.PopStateEvent = class extends Event {
  constructor(state) { super("popstate"); this.state = state; }
};
const historyStack = [];
globalThis.history = {
  state: null,
  pushState(state, _, hash = location.hash) {
    historyStack.push({state: this.state, hash: location.hash});
    this.replaceState(state, "", hash);
  },
  replaceState(state, _, hash = location.hash) { this.state = state; location.hash = hash; },
  back() { this.go(-1); },
  go(delta) {
    assert.ok(delta < 0 && historyStack.length >= -delta);
    const [from] = historyStack.splice(delta);
    assert.ok(from, "back has an underlying history entry");
    this.replaceState(from.state, "", from.hash);
    windowEvents.dispatchEvent(new PopStateEvent(this.state));
  },
};
globalThis.window = {
  clearTimeout,
  setTimeout,
  setInterval() {},
  scrollY: 0,
  innerWidth: 400,
  innerHeight: 800,
  scrollTo(_x, y) { this.scrollY = y; },
  location,
  addEventListener: windowEvents.addEventListener.bind(windowEvents),
  removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  isSecureContext: true,
};
globalThis.requestAnimationFrame = (cb) => setImmediate(cb);
globalThis.cancelAnimationFrame = clearImmediate;
window.getComputedStyle = () => ({});
globalThis.Document = class {};
globalThis.ShadowRoot = class {};
globalThis.document = {
  body: { offsetHeight: 1 },
  cookie: "",
  addEventListener: documentEvents.addEventListener.bind(documentEvents),
  removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  documentElement: {
    style: { setProperty() {} },
    dataset: {},
    lang: "zh-CN",
    classList: {
      toggle(name, on) {
        this[name] = on;
      },
      remove(name) {
        delete this[name];
      },
    },
  },
};
globalThis.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});
const writes = [],
  adjustResponses = [],
  vibrations = [],
  locations = [];
let archiveRestoreResponse, archiveDeleteResponse, archiveEditResponse, groupProjectionDelay;
let savedCreditGroup, detailWrite;
Object.defineProperties(navigator, {
  languages: { value: ["zh-CN"] },
  vibrate: { value: (p) => vibrations.push(p) },
  geolocation: { value: { getCurrentPosition: (cb) => locations.push(cb) } },
});
const source = {
  id: 123,
  kind: "expense",
  date: "2020-01-02",
  time: "12:31",
  timezone: "UTC",
  book: 8,
  canEdit: true,
  currency: "CNY",
  gross: 120050,
  discount: 120050,
  fee: 0,
  postings: [[3, 0]],
  expense: 0,
  income: 0,
  tags: ["test"],
  category: "示例",
  excludeBudget: true,
  excludeStats: true,
  note: "样例备注",
  location: { lat: 3, lng: 4, system: "WGS84" },
};
const account = {
  id: 3,
  visible: true,
  included: false,
  name: "测试账户",
  kind: "钱包",
  currency: "CNY",
  balance: 100,
  presentationLogo: "bank-icbc",
};
const fixtureRevolving = {kind:"借入", subtype:"其他信用", currency:"USD",
  accountDisplay:{statementMode:"monthEnd", statementIncludesDay:false}};
const septemberCredit = {
  debt:720, available:29280, statementAsOf:"2023-09-12", billingCycle:{statementDate:"2023-09-30"},
  statements:{
    "2023-08-31":{statementDate:"2023-08-31", start:"2023-07-31", end:"2023-08-30", total:2900, remaining:0, hasCharges:true},
    "2023-09-30":{statementDate:"2023-09-30", start:"2023-08-31", end:"2023-09-29", total:720, remaining:720, hasCharges:true},
  },
};
const state = {
  settings: { locationEnabled: true },
  books: [{ id: 8 }],
  events: [source],
  accounts: [account, { ...account, id: 5, currency: "USD" }],
  catalogs: {
    8: {
      expense: { 示例: { name: "示例", parent: "", icon: "", order: 0 } },
      income: {},
    },
  },
};
let loanValuationFixture, categoryReportFixture;
globalThis.fetch = async (url, opts) => {
  let result;
  switch (url.split("?")[0]) {
    case "/api/v1/session":
      result = { user: "fixture", profileId: 7 };
      break;
    case "/api/v1/books/8/month":
    case "/api/v1/books/9/month":
      result = { rows: state.events, days: {}, after: null };
      break;
    case "/api/v1/report": {
      const params = JSON.parse(opts.body);
      if (categoryReportFixture) { result = categoryReportFixture(params); break; }
      const { currency, books, tags, accounts } = params;
      result = { start: "2020-01-01", end: "2099-01-01", days: [], expense: 0, income: 0,
        currency, components: {}, scope: { books, tags, accounts } };
      break;
    }
    case "/api/v1/category-preview":
      result = { count: 1, bills: [source] };
      break;
    case "/api/v1/history/row":
      result = { references: ["42"], count: 1 };
      break;
    case "/api/v1/history/row/42":
      result = { data: { date: source.date }, links: [{ source_id: 42, event_id: source.id }] };
      break;
    case "/api/v1/books/8/reimbursements":
      result = {rows:[{id:1, event:123, receiptEvents:[128,9999], date:"2023-01-01", category:"样例报销",
        sourceAccounts:[], destinationAccounts:[], original:100, expense:100, remaining:100}]};
      break;
    case "/api/v1/assetSummary":
      result = { balances: {27:-80000, 28:-25000, 30:-30000, 31:400000, 32:-42300, 73:-5000,74:-10000,75:-1500,76:-890000,94:-123456}, net: 0, missing: [],
        balancesCny:{3:"-120050",5:"0",6:"-6000",27:"-80000",28:"-175000",30:"-30000",31:"400000",32:null,73:"-35000",74:"-9000",75:"-13500",76:"-890000",94:"-110000"} };
      result = loanValuationFixture ?? { ...result, native:{assets:0, debt:0, net:0} };
      break;
    case "/api/v1/credit": {
      const {asOf, book} = JSON.parse(opts.body);
      const display = (currency, available, extra = {}) => ({currency, available, asOf, book, schedule:{repaymentDay:15}, ...extra});
      result = {27: {available:9876543, assetDisplay:display('CNY', 9876543, {groupQuota:{members:[27,28], availableCny:'123456'}})},
        28: {available:8765432, assetDisplay:display('USD', 8765432)}, 29:septemberCredit,
        39:{...septemberCredit, debt:1120, statementAsOf:'2026-12-22', currentBill:{month:'2027-01', remaining:740},
          statements:{'2026-12-12':{statementDate:'2026-12-12', repaymentDate:'2026-12-21', start:'2026-11-13', end:'2026-12-12', total:900, remaining:740, hasCharges:true}}},
        73: {assetDisplay:display('USD', null, {groupQuota:{members:[73,74,75], availableCny:'42000'}})},
        74: {assetDisplay:display('HKD', null)}, 75: {assetDisplay:display('GBP', null)},
        76: {assetDisplay:display('CNY', 810200, {schedule:{statementDay:24}})},
        94: {available: 8234, debt: 0, statement: 0},
        77: {available: 15000, debt: 0, statementAsOf:'2024-12-10', assetDisplay:{currency:'CNY', available:15000,
          debt:0, asOf:'2024-12-10', book, nextIssue:'2024-12-10', schedule:{statementDay:10}, statements:{
            '2024-12-10':{statementDate:'2024-12-10', start:'2024-11-10', end:'2024-12-09', repaymentDate:'2024-12-15', total:0, remaining:0, hasCharges:false},
            '2025-01-10':{statementDate:'2025-01-10', start:'2024-12-10', end:'2025-01-09', repaymentDate:'2025-01-15', total:0, remaining:0, hasCharges:false},
          }}}};
      break;
    }
    case "/api/v1/creditGroup": {
      const {book, members, asOf, surface} = JSON.parse(opts.body);
      const cycle = {statementDate:'2024-03-24', start:'2024-02-24', end:'2024-03-23', repaymentDate:'2024-04-15'};
      const older = {statementDate:'2024-02-24', start:'2024-01-24', end:'2024-02-23', repaymentDate:'2024-03-15'};
      const march = members.includes(73);
      result = {book, members, asOf, surface, currency:'CNY', schedule:{}, billingCycle:march ? cycle : null,
        configuration:{book, members, currency:'CNY', revision:0, name:members.includes(27) ? '样例卡 4321' :
          (s.accounts.find(a => a.id === members[0])?.name ?? '合成账户'), note:'', included:null, limitCny:'432100',
          schedule:{}, repaymentReminderMode:'off', reminderTime:null, ...(march ? savedCreditGroup : undefined)},
        statements:march ? {'2024-02-24':{...older, total:'3900', remaining:'0', hasCharges:true},
          '2024-03-24':{...cycle, total:'2130', remaining:'1230', hasCharges:true}} : {},
        currentBill:march ? {month:'2024-03', remaining:'1230'} : undefined,
        debt:march ? '57500' : undefined,
        pendingInstallments:march ? {total:'2345', interest:'120'} : null,
        repaymentBenefits:march ? {7815:{bonus:7816, amount:120, currency:'HKD'}} : {},
        installmentProgress:march ? {7810:{ordinal:2, count:5}} : {},
        flowsCny:{7810:'-3600', 7811:'0', 7812:null, 7815:'840', 7816:'109'}, repaymentsCny:{7815:'990'},
        balancesCny:{7810:'-7200', 7811:'-3600', 7812:null, 7815:'0', 7816:'-840'}};
      if (groupProjectionDelay) await groupProjectionDelay;
      break;
    }
    case "/api/v1/fx-quotes":
      result = {};
      break;
    case "/api/v1/receipts/123":
    case "/api/v1/receipts/124":
    case "/api/v1/receipts/125":
    case "/api/v1/receipts/126":
    case "/api/v1/receipts/127":
    case "/api/v1/receipts/128":
    case "/api/v1/receipts/851":
    case "/api/v1/receipts/852":
    case "/api/v1/receipts/853":
    case "/api/v1/receipts/7016":
      assert.equal(opts.method, "GET");
      result = {items: [{name:"合成凭证", sha256:"fixture"}]};
      break;
    case "/api/v1/receipts/7018":
    case "/api/v1/receipts/854":
    case "/api/v1/receipts/9125":
    case "/api/v1/receipts/9124":
    case "/api/v1/receipts/927":
      assert.equal(opts.method, "GET");
      result = {items: []};
      break;
    case "/api/v1/write":
      writes.push(JSON.parse(opts.body));
      const detailResult = detailWrite?.(writes.at(-1));
      if (detailResult) return detailResult;
      if (writes.at(-1).action === 'editCreditGroup') {
        const {revision, schedule, repaymentReminderMode, limitCny} = writes.at(-1).data;
        savedCreditGroup = {revision:revision + 1, schedule, repaymentReminderMode,
          limitCny:limitCny.replace('.', '')};
        return {ok:true, json:async () => ({id:0, revision:revision + 1})};
      }
      if (archiveRestoreResponse && writes.at(-1).data.changes?.organize?.operation === "restore")
        return archiveRestoreResponse(writes.at(-1));
      if (archiveDeleteResponse && writes.at(-1).data.changes?.organize?.operation === "deleteArchived")
        return archiveDeleteResponse(writes.at(-1));
      if (archiveEditResponse && writes.at(-1).action === "editAccount") return archiveEditResponse(writes.at(-1));
      if ((writes.at(-1).data.adjustVersion === 1 || writes.at(-1).data.balanceAdjustment) && adjustResponses.length)
        return adjustResponses.shift()();
      if (["delete", "deleteVisible"].includes(writes.at(-1).data.changes?.organize?.operation))
        return {ok: false, status: 400, json: async () => ({error: "已有流水，不能删除账户"})};
      result = { id: 42 };
      break;
    case "/api/v1/state-version":
      result = { version: "test" };
      break;
    case "/api/v1/state":
      result = state;
      break;
    default:
      throw Error("Unexpected request " + url);
  }
  return { ok: true, json: async () => result };
};
const sharedAssetRowScope = "data-v-asset-row-fixture";
const creditPeriodScope = "data-v-credit-period-fixture", creditPostingScope = "data-v-credit-posting-fixture";
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './ui/store';export * from './ui/personalLedger';export * from './ui/personalization';
 export {metricEventRows} from './ui/reportMetrics';
 export {recommended} from './ui/assetPreferences';
 export {phone, tablet} from './ui/appearance';
 export {appearance as systemAppearance} from './ui/systemAppearance';
 export {default as AccountDetail} from './ui/AssetAccountDetail.vue';
 export {default as AccountEditor} from './ui/Editor.vue';
 export {popNumericSheet} from './ui/useRulePicker';
 export {useFormSurface} from './ui/surfaces/useFormSurface';
 export {default as FieldSheet} from './ui/surfaces/FieldSheet.vue';
 export {default as App} from './ui/App.vue';
 export {default as BillSort} from './ui/RuleBillSortMenu.vue';
 export {default as RuleBills} from './ui/RuleBills.vue';
 export {default as RuleEditor} from './ui/RuleEditor.vue';
 export {default as Tags} from './ui/TagManagement.vue';
 export {default as ChildSort} from './ui/ChildCategorySort.vue';
 export {default as ChildActions} from './ui/ChildCategoryActions.vue';
 export {default as BillMap} from './ui/BillMap.vue';
 export {default as SupplementalHistory} from './ui/SupplementalHistory.vue';
 export {default as Reports} from './ui/Reports.vue';
 export {choose as chooseDeviceAppearance, prefs as deviceAppearance} from './ui/deviceAppearance';
 export {default as Page} from './ui/PersonalizationPage.vue';
 export {default as Entry} from './ui/EntrySheet.vue';
 export {default as LedgerRow} from './ui/LedgerRow.vue';
 export {default as EntryTagPicker} from './ui/EntryPicker.vue';
 export {default as RecurringTagPicker} from './ui/RuleTagSheet.vue';
 export {default as InstallmentTagPicker} from './ui/InstallmentPicker.vue';
`,
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  external: ["vue"],
  loader: { ".css": "empty", ".svg": "text" },
  plugins: [
    {
      name: "components",
      setup(b) {
        // No map worker, browser or tile requests: exercise the real fallback list.
        b.onResolve({filter: /^maplibre-gl\/dist\/maplibre-gl-csp\.js$/}, () => ({path: "map", namespace: "fixture-map"}));
        b.onResolve({filter: /^maplibre-gl\/dist\/maplibre-gl-csp-worker\.js\?url$/}, () => ({path: "worker", namespace: "fixture-map"}));
        b.onLoad({filter: /^worker$/, namespace: "fixture-map"}, () => ({contents: `export default '/fixture-worker-not-loaded';`}));
        b.onLoad({filter: /^map$/, namespace: "fixture-map"}, () => ({
          contents: `export default {setWorkerUrl(){},addProtocol(){},removeProtocol(){},Map: class {constructor(){throw new Error('No WebGL in memory')}}};`,
        }));
        b.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const {descriptor} = parse(readFileSync(path, "utf8"));
          const creditScope = path.endsWith("/CreditActivityPeriod.vue") ? creditPeriodScope
            : path.endsWith("/AccountPostingRow.vue") ? creditPostingScope : undefined;
          if (creditScope) {
            const style = descriptor.styles.find(s => s.scoped);
            assert.ok(style, "credit layout styles stay scoped");
            const {code, errors} = compileStyle({source: style.content, filename: path, id: creditScope, scoped: true});
            assert.equal(errors.length, 0);
            if (creditScope === creditPeriodScope) {
              assert.match(code, /\.credit-activity-period\[data-v-credit-period-fixture\][^}]*border-radius:\s*17px/);
              assert.match(code, /\.credit-period-heading[^}]*min-block-size:\s*80px;[^}]*padding:\s*8px 15px/);
              assert.match(code, /\[data-loan\][^}]*min-block-size:\s*64px/);
              assert.match(code, /\.credit-period-chevron\[data-v-credit-period-fixture\][^}]*rotate\(90deg\)/);
              assert.match(code, /prefers-reduced-motion: reduce[\s\S]*animation: none/);
            } else {
              assert.match(code, /\.credit-posting\[data-v-credit-posting-fixture\][^}]*--symbol-size:\s*35px/);
              assert.match(code, /\.credit-posting\s*\+\s*\.credit-posting[^}]*inset: 0 0 auto 43px/);
              assert.match(code, /\.credit-posting-time[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis/);
            }
            assert.doesNotMatch(code, /scaleX\(/);
            const script = compileScript(descriptor, {id: creditScope, inlineTemplate: true, genDefaultAs: "creditLayout"});
            return {loader: "ts", contents: `${script.content}\nObject.assign(creditLayout, {__scopeId: ${JSON.stringify(creditScope)}});\nexport default creditLayout;`};
          }
          const component = path.split('/').at(-1);
          const creditGeometry = {
            'CreditDetailNav.vue':[/grid-template-columns:\s*44px minmax\(0, 1fr\) 44px/, /font-size:\s*17px/, /border-radius:\s*50%/],
            'CreditDetailIdentity.vue':[/width:\s*34px/, /min-height:\s*23px/, /border-radius:\s*99px/],
            'RevolvingCreditCards.vue':[/min-height:\s*175px/, /min-height:\s*200px/, /min-height:\s*65px/, /border-radius:\s*17px/, /prefers-reduced-motion: reduce/],
            'LoanAccountDetail.vue':[/min-height:\s*200px/, /font:\s*550 34px/],
          }[component];
          if (creditGeometry) {
            const scope = `data-v-${component.replace('.vue', '').toLowerCase()}-fixture`;
            const style = descriptor.styles.find(s => s.scoped);
            assert.ok(style);
            const {code, errors} = compileStyle({source:style.content, filename:path, id:scope, scoped:true});
            assert.equal(errors.length, 0);
            assert.ok(code.includes(`[${scope}]`));
            for (const geometry of creditGeometry) assert.match(code, geometry);
            assert.doesNotMatch(code, /scaleX\(/);
            const script = compileScript(descriptor, {id:scope, inlineTemplate:true, genDefaultAs:'creditComponent'});
            return {loader:'ts', contents:`${script.content}\nObject.assign(creditComponent, {__scopeId:${JSON.stringify(scope)}});\nexport default creditComponent;`};
          }
          if (!path.endsWith("/AssetRowContent.vue")) {
            return {loader: "ts", contents: compileScript(descriptor, {id: path, inlineTemplate: true}).content};
          }
          const style = descriptor.styles.find(s => s.scoped);
          assert.ok(style, "shared asset row carries its own scoped layout");
          const {code, errors} = compileStyle({source: style.content, filename: path, id: sharedAssetRowScope, scoped: true});
          assert.equal(errors.length, 0);
          assert.match(code, /\.asset-list-name\[data-v-asset-row-fixture\]\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/);
          assert.match(code, /\.asset-list-title[^{}]*:has\(> \.asset-row-excluded\)[^{}]*\{[^}]*minmax\(0, max-content\) max-content/);
          const script = compileScript(descriptor, {id: sharedAssetRowScope, inlineTemplate: true, genDefaultAs: "sharedAssetRow"});
          return {loader: "ts", contents: `${script.content}\nObject.assign(sharedAssetRow, {__scopeId: ${JSON.stringify(sharedAssetRowScope)}});\nexport default sharedAssetRow;`};
        });
      },
    },
  ],
});
const mod = { exports: {} };
new Function("module", "exports", "require", bundle.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
const {
  usePersonalization,
  Page,
  Entry,
  LedgerRow,
  s,
  book,
  profileId,
  copyDraft,
  amountMatches,
  ledgerFmt,
} = mod.exports;
Object.assign(s, state);
book.value = 8;
profileId.value = 7;
class TestElement {}
globalThis.HTMLElement = TestElement;
const topLayer = [];
const descendants = el => [el, ...el.children.flatMap(descendants)];
document.querySelector = selector => {
  if (selector === "dialog:modal") return topLayer.at(-1) ?? null;
  if (selector === "dialog.amount-sheet[open]") return topLayer.find(el => el.open && String(el.props.class).includes("amount-sheet")) ?? null;
  return null;
};
function element(type, text = "") {
  return markRaw(Object.setPrototypeOf({
    type,
    text,
    props: {},
    style: {},
    children: [],
    ownerDocument: document,
    classList: { add() {}, remove() {} },
    get options() {
      return this.children.filter((c) => c.type === "option");
    },
    getRootNode() {
      return document;
    },
    closest(selector) {
      for (let el = this; el; el = el.parent) {
        if (selector.startsWith("#") ? el.props.id === selector.slice(1) : el.type === selector) return el;
      }
      return null;
    },
    scrollTo() {},
    focus() { document.activeElement = this; },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    getBoundingClientRect() { return this.rect ?? {bottom: 0}; },
    get offsetHeight() { return 218; },
    get isConnected() {
      for (let n = this; n; n = n.parent) if (n.type === "root" || n.type === "body") return true;
      return false;
    },
    fixtureHandlers: new Map(),
    addEventListener(name, handler) {
      if (!this.fixtureHandlers.has(name)) this.fixtureHandlers.set(name, new Set());
      this.fixtureHandlers.get(name).add(handler);
    },
    removeEventListener(name, handler) { this.fixtureHandlers.get(name)?.delete(handler); },
    showModal() {
      this.open = true;
      topLayer.push(this);
      descendants(this).find(el => "autofocus" in el.props)?.focus();
    },
    close() {
      this.open = false;
      const index = topLayer.lastIndexOf(this);
      if (index !== -1) topLayer.splice(index, 1);
    },
    querySelector() {
      return null;
    },
  }, TestElement.prototype));
}
function remove(el) {
  if (el.parent) {
    el.parent.children.splice(el.parent.children.indexOf(el), 1);
    el.parent = null;
  }
}
function insert(el, parent, anchor) {
  remove(el);
  parent.children.splice(
    anchor ? parent.children.indexOf(anchor) : parent.children.length,
    0,
    el,
  );
  el.parent = parent;
}
const portal = element("body");
const renderer = createRenderer({
  querySelector: () => portal,
  createElement: element,
  createText: (t) => element("text", t),
  createComment: (t) => element("comment", t),
  setText: (el, t) => (el.text = t),
  setElementText: (el, t) => {
    el.children = [];
    el.text = t;
  },
  patchProp: (el, k, _, v) => (el.props[k] = v),
  setScopeId: (el, scope) => (el.props[scope] = true),
  parentNode: (el) => el.parent,
  nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1],
  remove,
  insert,
  insertStaticContent(t, parent, anchor) {
    const el = element("static", t);
    insert(el, parent, anchor);
    return [el, el];
  },
});
function mount(component, props) {
  const root = element("root"),
    app = renderer.createApp(component, props);
  app.mount(root);
  const flatten = (el) => [el, ...el.children.flatMap(flatten)];
  return {
    all: () => [...flatten(root), ...flatten(portal)],
    unmount: () => app.unmount(),
  };
}
const owner = ref(7),
  personal = usePersonalization(() => owner.value);
const { prefs, set } = personal;
const page = mount(Page, { owner: 7 });
assert.equal(
  page.all().filter((e) => e.props.class === "personalization-group").length,
  12,
);
for (const toggle of page.all().filter((e) => e.props.role === "switch")) {
  const before = toggle.props["aria-checked"];
  toggle.props.onClick();
  await nextTick();
  assert.equal(toggle.props["aria-checked"], !before);
  toggle.props.onClick();
  await nextTick();
}
const groupRows = page
  .all()
  .filter((e) => e.props.class === "personalization-group")
  .flatMap((g) => g.children.filter((e) => e.type === "button"));
const dialog = page.all().find((e) => e.type === "dialog");
const pickers = groupRows.filter((b) => b.props.role !== "switch");
for (const [i, key] of [
  "minimumDecimals",
  "entryTimeStyle",
  "categoryStyle",
  "homeButtonStyle",
  "tabOrder",
  "entryOptionsStyle",
].entries()) {
  if (key === "tabOrder") continue; // Real-page drag is covered by the browser suite.
  const initial = prefs.value[key];
  pickers[i].props.onClick();
  await nextTick();
  assert.equal(dialog.open, true);
  if (key === "minimumDecimals") assert.equal(dialog.props["aria-label"], "小数点位数");
  const expectedRows = {
    minimumDecimals: ["不显示", "1位", "2位", "3位", "4位", "5位", "取消"],
    entryTimeStyle: ["时间轴样式", "日历样式", "取消"],
    categoryStyle: ["弹窗样式", "原地展开", "取消"],
    homeButtonStyle: ["浮动按钮", "放置底栏", "取消"],
    entryOptionsStyle: ["简洁样式", "标准样式", "取消"],
  }[key];
  if (expectedRows) assert.deepEqual(
    dialog.children.filter((e) => e.type === "button").map((e) => e.text.trim()),
    expectedRows,
  );
  dialog.children
    .filter((e) => e.type === "button")
    .at(-1)
    .props.onClick();
  assert.deepEqual(prefs.value[key], initial);
  for (const v of mod.exports.choices[key]) {
    pickers[i].props.onClick();
    await nextTick();
    const options = dialog.children.filter(
      (e) => e.type === "button" && e.props["aria-pressed"] !== undefined,
    );
    options[mod.exports.choices[key].indexOf(v)].props.onClick();
    await nextTick();
    assert.equal(prefs.value[key], v);
  }
  set(key, initial);
}
set("minimumDecimals", 0);
set("groupThousands", false);
assert.equal(ledgerFmt(120050, "CNY"), "1201");
assert.equal(ledgerFmt(123, "CNY"), "1");
assert.equal(ledgerFmt(-49, "CNY"), "0");
assert.equal(ledgerFmt(-50, "CNY"), "-1");
for (const digits of [1, 2, 3, 4, 5]) {
  set("minimumDecimals", digits);
  assert.equal(ledgerFmt(120050), "1200." + "5".padEnd(digits, "0"));
}
assert.equal(ledgerFmt(123.4567), "1.23457");
assert.equal(mod.exports.fmt(120050, "CNY"), "1,200.50");
assert.equal(mod.exports.fmt(120050, "JPY"), "1,201");
owner.value = 8;
assert.equal(prefs.value.minimumDecimals, 2);
owner.value = 7;
set("minimumDecimals", 2);
set("groupThousands", true);
assert.equal(ledgerFmt(120050, "CNY"), "1,200.50");
assert.equal(ledgerFmt(-120000, "JPY"), "-1,200.00");
const row = mount(LedgerRow, {
  event: { ...source, postings: [[3, -120050]] },
  active: false,
});
assert.ok(row.all().some((e) => String(e.text).includes("-1,200.50")));
set("showSigns", false);
set("notesFirst", true);
await nextTick();
assert.ok(row.all().some((e) => String(e.text).trim() === "1,200.50"));
row.unmount();

const postingBadges = nodes => nodes.filter(el => el.props.class === "posting-label").map(el => el.text);
const categorySymbol = nodes => nodes.find(el => el.props.class === "category-symbol");
const maskFor = (nodes, path) => nodes.some(el => el.props.style?.maskImage?.endsWith(
  "/category-masks/" + path.split("/").map(encodeURIComponent).join("/") + ".png)",
));
function assertSubwayCircle(row, entry) {
  const symbols = descendants(row).filter(el => el.props.class === "category-symbol" && el.props["data-category-path"] === "交通/地铁");
  assert.equal(symbols.length, 1, entry);
  const [symbol] = symbols;
  assert.equal(symbol?.props.style?.backgroundColor, "#EF6454", entry);
  assert.ok(maskFor(descendants(symbol), "交通/地铁"), entry);
}
{
  const previous = {catalogs: s.catalogs, installments: s.installments};
  const previousOverrides = s.settings.categoryCatalog;
  const previousAppearance = mod.exports.systemAppearance.value;
  const category = (name, parent, icon, color) => ({ name, parent, icon, color, hidden: false });
  const metro = category("地铁", "交通", "mask:交通/地铁", "#f16554");
  const electronics = category("大件", "数码", "mask:数码/大件", "#f16554");
  const housing = category("公积金", "", "公积金", "#47b891");
  const other = category("工资", "", "工资", "#47b891");
  const custom = category("样例", "", "emoji:🧪", "#7654ab");
  s.catalogs = { 8: {
    expense: { "交通/地铁": metro, "数码/大件": electronics, 样例: custom },
    income: { 公积金: housing, 工资: other },
  } };
  s.settings.categoryCatalog = { 8: { expense: { 样例: custom } } };
  s.installments = [
    { id: 41, params: { mode: "purchase" }, rows: [{ posted: 203, interest: 0 }, { posted: 208, interest: 0 }] },
    { id: 42, params: { mode: "bill" }, rows: [{ posted: 209, interest: 50 }] },
  ];
  const activeMetro = { ...source, id: 201, category: "地铁", categoryPath: "交通/地铁", rule: 88 };
  const historicalHousing = { ...source, id: 202, kind: "income", category: "公积金", postingLabels: ["自动"], excludeStats: true };
  const installment = { ...source, id: 203, kind: "installment", category: "数码/大件", plan: 41, postingLabels: ["自动", "分期1/3"] };
  const historicMetro = { ...source, id: 204, category: "交通/地铁", postingLabels: ["自动"] };
  const namedTagOnly = { ...source, id: 205, category: "交通/地铁", tags: ["自动"] };
  const customBill = { ...source, id: 206, category: "样例", rule: 88 };
  const salary = { ...source, id: 207, kind: "income", category: "工资", rule: 88 };
  const uncategorized = { ...installment, id: 208, category: "" };
  const interest = { ...installment, id: 209, plan: 42 };
  const creation = { ...installment, id: 210, kind: "principal" };
  const manualHousing = { ...historicalHousing, id: 211, postingLabels: [] };
  const transfer = { ...source, id: 212, kind: "transfer", postingLabels: ["自动"], postings: [[3, -12], [5, 12]] };
  const systemFor = (nodes, name) => nodes.some(el => el.props.src?.endsWith("/system-masks/" + encodeURIComponent(name) + ".png"));
  const housingShape = "M3 10 12 3l9 7v11H3Z M9 9l3 4 3-4 M9 13h6m-6 3h6m-3-3v6";
  const otherShape = "M3 5h18v14H3Z M7 8l5 5 5-5 M8 12h8m-8 3h8m-4-3v5";
  const looksLike = (nodes, color, path) => {
    const symbol = categorySymbol(nodes);
    if (symbol?.props.style?.backgroundColor !== color) return symbol?.props.style?.backgroundColor || "no category circle";
    if (path.includes("/")) return maskFor(descendants(symbol), path) || "wrong mask";
    if (path === "housing") return descendants(symbol).some(el => el.props.d === housingShape) || "wrong housing glyph";
    if (path === "salary") return descendants(symbol).some(el => el.props.d === otherShape) || "wrong salary glyph";
    if (path === "emoji") return descendants(symbol).some(el => el.text === "🧪") || "wrong custom glyph";
    return true;
  };
  const results = [];
  const expect = (label, result) => { if (result !== true) results.push(`${label}: ${result}`); };
  try {
    for (const [label, event, check] of [
      ["rule-linked subway", activeMetro, n => looksLike(n, "#EF6454", "交通/地铁")],
      ["historical housing income excluded from stats", historicalHousing, n => {
        assert.ok(postingBadges(n).includes("不计收支"));
        return looksLike(n, "#41C46F", "housing");
      }],
      ["posted zero-interest electronics", installment, n => {
        assert.deepEqual(postingBadges(n), ["自动", "分期1/3", "不计收支"]);
        return looksLike(n, "#EF6454", "数码/大件");
      }],
      ["historical subway without rule field", historicMetro, n => looksLike(n, "#EF6454", "交通/地铁")],
      ["manual subway with ordinary tag named 自动", namedTagOnly, n => looksLike(n, "#f16554", "交通/地铁")],
      ["explicit category color and icon", customBill, n => looksLike(n, "#7654ab", "emoji")],
      ["another income category", salary, n => looksLike(n, "#41C46F", "salary")],
      ["uncategorized purchase installment", uncategorized, n => systemFor(n, "分期本金")],
      ["bill installment interest", interest, n => systemFor(n, "分期利息")],
      ["installment creation", creation, n => systemFor(n, "分期创建")],
      ["manual housing keeps original appearance", manualHousing, n => looksLike(n, "#47b891", "manual") && !n.some(el => el.props.d === housingShape)],
      ["automatic transfer keeps system icon", transfer, n => systemFor(n, "转账")],
    ]) {
      const row = mount(mod.exports.LedgerRow, { event, active: false });
      try { expect(label, check(row.all())); } finally { row.unmount(); }
    }
    // Keep genuinely saved preferences even if they equal the old default.
    s.settings.categoryCatalog[8].income = { 公积金: housing };
    const saved = mount(mod.exports.LedgerRow, { event: historicalHousing, active: false });
    expect("saved old default green", looksLike(saved.all(), "#47b891", "manual"));
    expect("saved old bank glyph", !saved.all().some(el => el.props.d === housingShape));
    saved.unmount();
    mod.exports.systemAppearance.value = { style: "Emoji:透明", icons: { 分期利息: { color: "#135790" } } };
    const preferred = mount(mod.exports.LedgerRow, { event: interest, active: false });
    const system = preferred.all().find(el => el.props.class === "system-symbol");
    assert.equal(system?.props.style?.backgroundColor, "#135790");
    assert.ok(descendants(system).some(el => el.props.class === "emoji" && el.text));
    preferred.unmount();
    assert.equal(s.catalogs[8].expense["交通/地铁"].color, "#f16554", "display never mutates catalog");
    const file = "ui/CategorySymbol.vue";
    const style = parse(readFileSync(file, "utf8")).descriptor.styles.find(style => style.scoped);
    const { code, errors } = compileStyle({ source: style.content, filename: file, id: "data-v-icon-test", scoped: true });
    assert.equal(errors.length, 0);
    assert.match(code, /\.category-symbol\[data-v-icon-test\]\s*\{[^}]*width: var\(--symbol-size, 36px\);[^}]*height: var\(--symbol-size, 36px\);[^}]*border-radius: 50%;[^}]*color: white;/);
    assert.match(code, /\.reference-mask\[data-v-icon-test\]\s*\{[^}]*background: currentColor;/);
    assert.match(code, /svg\[data-v-icon-test\]\s*\{[^}]*fill: none;[^}]*stroke: currentColor;/);
  } finally {
    Object.assign(s, previous);
    mod.exports.systemAppearance.value = previousAppearance;
    if (previousOverrides) s.settings.categoryCatalog = previousOverrides;
    else delete s.settings.categoryCatalog;
  }
  assert.deepEqual(results, [], "automatic transaction icon regressions (actual Vue rows)");
  console.log("Automatic transaction icons: 14 synthetic rows, saved category and system preferences, original catalog and white 36px symbol geometry passed.");
}
const tagChips = nodes => nodes.filter(el => el.props.class === "transaction-tag").map(el => el.text);
const expenseTags = { ...source, tags: ["演示菜系"], postings: [[3, -1234]] };
for (const mobile of [true, false]) {
  const opened = [];
  const asset = mount(mod.exports.AccountDetail, {
    account, flows: { "2020-01": [{ event: expenseTags, delta: -1234, balance: 4567 }] },
    display: ledgerFmt, showSigns: true, mobile, onTransaction: id => opened.push(id),
  });
  assert.deepEqual(tagChips(asset.all()), ["#演示菜系"], "saved expense tag in account detail");
  const tagList = asset.all().find(el => el.props.class === "transaction-tags");
  assert.equal(tagList.parent.children[tagList.parent.children.indexOf(tagList) - 1].text, `${mobile ? "01-02 " : ""}12:31 · 样例备注`);
  const amounts = asset.all().find(el => el.props.class === "account-posting-amount");
  assert.deepEqual(descendants(amounts).filter(el => el.type !== "comment").map(el => el.text).filter(Boolean), mobile ? ["-¥12.34", "余额 ¥45.67"] : ["-12.34", "余额 45.67 CNY"]);
  const button = asset.all().find(el => el.props["data-event-id"] === expenseTags.id);
  button.props.onClick({currentTarget: button});
  assert.deepEqual(opened, [expenseTags.id]);
  asset.unmount();
}
const taggedBill = mount(LedgerRow, { event: expenseTags, active: false });
assert.deepEqual(tagChips(taggedBill.all()), ["#演示菜系"], "saved expense tag in a default ledger row");
taggedBill.unmount();
{
  const previousCatalogs = s.tagCatalogs;
  const file = "ui/TransactionTags.vue";
  const style = parse(readFileSync(file, "utf8")).descriptor.styles.find(style => style.scoped);
  const {code, errors} = compileStyle({source: style.content, filename: file, id: "data-v-tag-test", scoped: true});
  assert.equal(errors.length, 0);
  assert.match(code, /\.transaction-tags\[data-v-tag-test\]\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
  assert.match(code, /\.transaction-tag\[data-v-tag-test\]\s*\{[^}]*max-width: 100%;[^}]*overflow-wrap: anywhere;[^}]*color: var\(--tag-ink\);[^}]*background: color-mix\(in srgb, var\(--tag-color\) 12%, transparent\)/);
  const longTag = "LongTag".repeat(17);
  const tag = (name, color, archived = false) => ({ name, color, archived, group: null });
  s.tagCatalogs = {
    8: { enabled: false, tags: [tag("旧标签", "#458AC0", true), tag(longTag, null)] },
    9: { enabled: true, tags: [tag("旧标签", "#DC8374")] },
  };
  const event = { ...expenseTags, kind: "refund", tags: ["旧标签", longTag, "旧标签", "#保留字面"], postings: [[3, 1234]] };
  const amountAt = nodes => descendants(nodes.find(el => el.props.class === "amount")).map(el => el.text).join("");
  const attachmentsBefore = s.settings.showBillImages;
  s.settings.showBillImages = true;
  for (const [ownerBook, color] of [[8, "#458AC0"], [9, "#DC8374"]]) {
    const detailCalls = [];
    const fixture = { ...event, book: ownerBook, imageReceipt: 33, postingLabels: ["自动", "分期1/2"] };
    const display = mount(LedgerRow, { event: fixture, active: false, onDetails: () => detailCalls.push(fixture.id) });
    const nodes = display.all();
    const chips = nodes.filter(el => el.props.class === "transaction-tag");
    assert.deepEqual(chips.map(el => el.text), ["#旧标签", `#${longTag}`, "#保留字面"]);
    assert.equal(chips[0].props.style["--tag-color"], color);
    const [legacy, missing] = chips.slice(1).map(el => el.props.style["--tag-color"]);
    assert.match(legacy, /^#[a-f0-9]{6}$/);
    assert.match(missing, /^#[a-f0-9]{6}$/);
    for (const chip of chips) assert.match(chip.props.style["--tag-ink"], /^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/i);
    assert.deepEqual(postingBadges(nodes), ["自动", "分期1/2", "不计收支"]);
    const thumbnail = nodes.find(el => el.props.class === "bill-thumbnail");
    assert.match(thumbnail?.props.src, /\/receipts\/123\/33\?/);
    const money = amountAt(nodes);
    assert.match(money, /12\.34/);
    assert.doesNotMatch(money, /CNY/);
    nodes.find(el => el.props["aria-keyshortcuts"]).props.onClick();
    assert.deepEqual(detailCalls, [123]);
    display.unmount();
    const empty = mount(LedgerRow, { event: { ...fixture, tags: [] }, active: false });
    assert.equal(empty.all().filter(el => el.props.class === "transaction-tags").length, 0, "no empty tag block");
    assert.equal(amountAt(empty.all()), money, "amount is identical with and without tags");
    empty.unmount();
  }
  s.tagCatalogs[8] = {
    enabled: true, version: "fixture", groups: [],
    tags: [tag("浅色", "#FFFFFF"), tag("深色", "#000000"), tag("空色🌱", null)],
  };
  const names = ["浅色", "深色", "空色🌱", "目录缺项"];
  const fixture = { ...event, book: 8, tags: names };
  const bill = mount(LedgerRow, { event: fixture, active: false });
  const styles = Object.fromEntries(bill.all().filter(el => el.props.class === "transaction-tag")
    .map(el => [el.text.slice(1), el.props.style]));
  assert.equal(styles["空色🌱"]["--tag-color"], "#ff982d", "matches the backend's legacy rename fallback");
  assert.notEqual(styles["空色🌱"]["--tag-color"], styles["目录缺项"]["--tag-color"]);
  const rgb = hex => hex.slice(1).match(/../g).map(part => parseInt(part, 16) / 255);
  const lum = channels => channels.reduce((sum, n, i) => sum + [0.2126, 0.7152, 0.0722][i] *
    (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4), 0);
  for (const style of Object.values(styles)) {
    const ink = style["--tag-ink"].match(/#[0-9a-f]{6}/ig);
    for (const [i, surface] of ["#f0f0f0", "#303034"].entries()) {
      const bg = lum(rgb(surface).map((n, channel) => n * 0.88 + rgb(style["--tag-color"])[channel] * 0.12));
      const fg = lum(rgb(ink[i]));
      assert.ok((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5);
    }
  }
  bill.unmount();
  for (const [component, props] of [
    [mod.exports.EntryTagPicker, {tool: "标签", owner: 7, draft: fixture, files: []}],
    [mod.exports.RecurringTagPicker, {owner: 7, book: 8, tags: names, created: []}],
    [mod.exports.InstallmentTagPicker, {owner: 7, book: 8, date: fixture.date, currency: "CNY",
      accounts: [], creditOnly: false, field: "tags", value: names, title: "标签", max: 12}],
    [mod.exports.Tags, {owner: 7, book: 8}],
  ]) {
    const picker = mount(component, props);
    for (const name of component === mod.exports.Tags ? names.slice(0, 3) : names) {
      const node = picker.all().find(el => el.type === "button" && el.text.trim() === name);
      assert.equal(node?.props.style?.["--tag-color"], styles[name]["--tag-color"], name);
      assert.equal(node?.props.style?.["--tag-ink"], styles[name]["--tag-ink"], name);
    }
    if ([mod.exports.RecurringTagPicker, mod.exports.InstallmentTagPicker].includes(component)) history.back();
    else picker.all().find(el => el.open)?.close();
    picker.unmount();
  }
  s.settings.showBillImages = attachmentsBefore;
  s.tagCatalogs = previousCatalogs;
}
for (const [postingLabels, excludeStats, expected] of [
  [["自动"], true, ["自动", "不计收支"]],
  [["自动"], false, ["自动"]],
  [undefined, true, ["不计收支"]],
  [undefined, undefined, []],
  [["自动", "分期1/2"], true, ["自动", "分期1/2", "不计收支"]],
  [["自动", "不计收支", "不计收支"], true, ["自动", "不计收支"]],
]) {
  const event = { ...source, postingLabels, excludeStats, excludeBudget: true };
  const bill = mount(LedgerRow, { event, active: false });
  assert.deepEqual(postingBadges(bill.all()), expected, "bill list badges");
  bill.unmount();
  for (const mobile of [false, true]) {
    const asset = mount(mod.exports.AccountDetail, {
      account: { ...account, included: false, visible: false },
      flows: { "2020-01": [{ event, delta: 0, balance: 100 }] },
      display: String, showSigns: true, mobile,
    });
    assert.deepEqual(postingBadges(asset.all()), expected, "asset transaction badges");
    asset.unmount();
  }
}
page.unmount();
storage.set(
  "ibook.personalization.9",
  '{"tabOrder":["assets"],"haptics":"bad","extra":1}',
);
owner.value = 9;
assert.deepEqual(prefs.value.tabOrder, [
  "books",
  "assets",
  "savings",
  "reports",
]);
assert.ok(!("haptics" in prefs.value));
assert.ok(!("extra" in prefs.value));
owner.value = 7;
assert.equal(amountMatches(-120050, "200.5", true), true);
assert.equal(amountMatches(-120050, "200.5", false), false);
assert.equal(amountMatches(-120050, "-1,200.50", false), true);
assert.equal(amountMatches(-120050, "+1200", true), false);
set("copyCurrentTime", false);
set("copyCurrentLocation", false);
set("billFlags", false);
set("expenseDiscount", false);
set("rememberEntryType", true);
set("minimumDecimals", 0);
const original = structuredClone(source);
function draft(row) {
  return copyDraft(row, 8, [account, { id: 5, currency: "USD" }], prefs.value);
}
function editor(seed) {
  return mount(Entry, { seed, owner: 7, templateAction: "entry" });
}
const fromDisk = await import("../ui/personalization.ts");
assert.deepEqual(fromDisk.usePersonalization(() => 7).prefs.value, prefs.value);
const storageKey = "ibook.personalization.7";
const retained = structuredClone(prefs.value);
const legacy = JSON.stringify({ ...retained, haptics: true, completionHaptic: "double", backgroundBlur: true });
function loadLegacy() {
  storage.set(storageKey, legacy);
  windowEvents.dispatchEvent(Object.assign(new Event("storage"), { key: storageKey }));
}
loadLegacy();
for (const key of ["haptics", "completionHaptic", "backgroundBlur"])
  assert.ok(!(key in prefs.value));
assert.deepEqual(prefs.value, retained);
assert.equal(storage.get(storageKey), legacy);
set("minimumDecimals", 1);
assert.deepEqual(JSON.parse(storage.get(storageKey)), { ...retained, minimumDecimals: 1 });
assert.equal(storage.get("ibook.personalization.9"), '{"tabOrder":["assets"],"haptics":"bad","extra":1}');
loadLegacy();
storage.set("ibook.personalization.107", JSON.stringify({
  homeButtonStyle: "separate", minimumDecimals: 0, entryOptionsStyle: "compact",
}));
const legacyHome = fromDisk.usePersonalization(() => 107).prefs.value;
assert.equal(legacyHome.homeButtonStyle, "floating");
assert.equal(legacyHome.minimumDecimals, 0);
assert.equal(legacyHome.entryOptionsStyle, "compact");
for (const digits of [0, 1, 2, 5, 6]) {
  const id = 100 + digits;
  storage.set("ibook.personalization." + id, JSON.stringify({ minimumDecimals: digits, showSigns: false }));
  const saved = fromDisk.usePersonalization(() => id).prefs.value;
  assert.equal(saved.minimumDecimals, digits === 6 ? 2 : digits);
  assert.equal(saved.showSigns, false);
}
const backing = globalThis.localStorage;
globalThis.localStorage = {
  getItem() {
    throw Error("blocked");
  },
  setItem() {
    throw Error("blocked");
  },
};
const blocked = usePersonalization(() => 99);
blocked.set("minimumDecimals", 0);
assert.equal(blocked.prefs.value.minimumDecimals, 0);
globalThis.localStorage = backing;
const d = draft(source);
assert.ok(d);
assert.equal(d.id, undefined);
let edit = editor(d);
edit.unmount();
assert.deepEqual(writes, []);
assert.deepEqual(vibrations, []);
edit = editor(d);
for (const key of ["+", "0"]) {
  edit.all().find((el) => el.type === "button" && String(el.text).trim() === key).props.onClick();
}
assert.deepEqual(vibrations, []);
await edit
  .all()
  .find((el) => el.props["aria-label"] === "完成")
  .props.onClick();
assert.equal(writes.length, 1);
assert.equal(writes[0].action, "expense");
assert.deepEqual(writes[0].data, {
  book: 8,
  date: "2020-01-02",
  time: "12:31",
  timezone: "UTC",
  account: 3,
  currency: "CNY",
  owner: 7,
  excludeBudget: true,
  excludeStats: true,
  amount: "1200.50",
  note: "样例备注",
  tags: ["test"],
  category: "示例",
  discount: "1200.5",
  location: source.location,
});
assert.deepEqual(vibrations, []);
assert.deepEqual(source, original);
edit.unmount();
const income = {
  ...source,
  kind: "income",
  income: 120050,
  discount: 0,
  postings: [[3, 120050]],
};
edit = editor(draft(income));
await edit
  .all()
  .find((el) => el.props["aria-label"] === "完成")
  .props.onClick();
edit.unmount();
assert.equal(writes.at(-1).action, "income");
assert.equal(storage.get("ibook.entryMode.7"), "income");
const freshSeed = {
  book: 8,
  tags: [],
  currency: "CNY",
  date: "2025-01-01",
  time: "13:00",
  category: "示例",
};
edit = editor(freshSeed);
assert.equal(
  edit.all().find((el) => el.props["data-mode"]).props["data-mode"],
  "income",
);
edit.unmount();
edit = editor({ ...freshSeed, operation: "expense" });
assert.equal(
  edit.all().find((el) => el.props["data-mode"]).props["data-mode"],
  "expense",
);
assert.ok(
  edit
    .all()
    .some((el) => el.type === "option" && el.props.value === "样例备注"),
);
set("recommendNotes", false);
set("entryTimeStyle", "compact");
set("entryOptionsStyle", "compact");
await nextTick();
assert.ok(
  !edit
    .all()
    .some((el) => el.type === "option" && el.props.value === "样例备注"),
);
assert.ok(edit.all().some((el) => el.props.type === "datetime-local"));
assert.ok(edit.all().some((el) => el.props.class === "entry-chips compact"));
assert.ok(
  !edit.all().some((el) => ["优惠", "标记"].includes(el.props["aria-label"])),
);
edit.unmount();
s.catalogs[8].expense["组"] = { name: "组", parent: "", order: 1 };
s.catalogs[8].expense["组/子"] = { name: "子", parent: "组", order: 2 };
set("categoryStyle", "inline");
edit = editor({ ...freshSeed, operation: "expense" });
await edit
  .all()
  .find((el) => el.props["aria-label"] === "组")
  .props.onClick({});
await nextTick();
const child = edit
  .all()
  .find(
    (el) =>
      el.type === "button" &&
      el.props["aria-pressed"] === false &&
      String(el.text).includes("子"),
  );
assert.ok(child);
await child.props.onClick();
await nextTick();
set("hideRootCategories", true);
await nextTick();
assert.ok(
  edit
    .all()
    .some(
      (el) =>
        el.type === "button" && String(el.props["aria-label"]).includes("子"),
    ),
);
assert.ok(edit.all().some((el) => el.props["aria-label"] === "示例"));
assert.ok(!edit.all().some((el) => el.props["aria-label"] === "组"));
edit.unmount();
const transfer = {
  ...source,
  kind: "transfer",
  income: 0,
  expense: 0,
  discount: 0,
  postings: [
    [3, -120050],
    [5, 15000],
  ],
  confirmedRate: "0.125",
  rateTarget: "USD",
};
edit = editor(draft(transfer));
await edit
  .all()
  .find((el) => el.props["aria-label"] === "完成")
  .props.onClick();
edit.unmount();
assert.equal(writes.at(-1).action, "transfer");
assert.equal(writes.at(-1).data.received, "150");
assert.equal(writes.at(-1).data.confirmedRate, "0.125");
for (const invalid of [
  { kind: "repayment" },
  { canEdit: false },
  { rule: 4 },
  { original: 12 },
  { gross: -1 },
  { book: 9 },
])
  assert.equal(draft({ ...source, ...invalid }), undefined);
set("copyCurrentLocation", true);
set("copyCurrentTime", true);
edit = editor(draft(source));
assert.equal(locations.length, 1);
profileId.value = 8;
locations[0]({ coords: { latitude: 10, longitude: 20 } });
profileId.value = 7;
await edit
  .all()
  .find((el) => el.props["aria-label"] === "完成")
  .props.onClick();
assert.equal(writes.at(-1).data.location, null);
edit.unmount();
console.log(
  "Personalization settings, ledger and posting consumer checks passed.",
);

// The two copy options replace independent fields, including across midnight.
for (const useTime of [false,true]) for (const useLocation of [false,true]) {
  const copied=copyDraft(source,8,[account],{...prefs.value,copyCurrentTime:useTime,copyCurrentLocation:useLocation},new Date("2025-03-01T18:20:00Z"));
  assert.deepEqual([copied.date,copied.time,copied.timezone],useTime?["2025-03-02","02:20","Asia/Shanghai"]:[source.date,source.time,source.timezone]);
  assert.deepEqual(copied.location,useLocation?null:source.location);
}
for(const enabled of [false,true]){
  s.settings.location={enabled,auto:false};
  const before=locations.length;
  edit=editor(draft(source));assert.equal(locations.length,before+Number(enabled));
  if(enabled) locations.at(-1)({coords:{latitude:12,longitude:-34}});
  await edit.all().find(el=>el.props["aria-label"]==="完成").props.onClick();
  assert.deepEqual(writes.at(-1).data.location,enabled?{lat:12,lng:-34,system:"WGS84"}:null);
  edit.unmount();
}

// Follow the app's rendered ledger detail, copy action, asset list and account detail.
location.hash = "#books";
state.accounts.push({ ...account, id: 6, name: "测试日元", currency: "JPY", included: true });
state.catalogs[8].expense["交通/地铁"] = { name: "地铁", parent: "交通", icon: "mask:交通/地铁", color: "#f16554", hidden: false };
state.events.push(
  {
    ...source,
    id: 124,
    category: "地铁",
    categoryPath: "交通/地铁",
    rule: 88,
    postingLabels: ["自动"],
    date: mod.exports.day.value,
    excludeStats: false,
    expense: 120050,
    discount: 0,
    note: "fraction",
    postings: [[3, -120050]],
  },
  {
    ...source,
    id: 125,
    currency: "JPY",
    canEdit: false,
    postingLabels: ["自动"],
    expense: 120000,
    gross: 120000,
    discount: 0,
    note: "whole",
    postings: [[6, -120000]],
  },
);
set("minimumDecimals", 5);
set("showSigns", true);
set("notesFirst", false);
set("copyCurrentLocation", false);
set("copyCurrentTime", false);
const application = mount(mod.exports.App, {});
const settle = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await nextTick();
};
await settle();
const find = (pred) => {
  const el = application.all().find(pred);
  assert.ok(el, "Missing application control: " + pred);
  return el;
};
const click = async (pred) => {
  await find(pred).props.onClick();
  await settle();
};
const contents = (el) =>
  [String(el.text || ""), ...el.children.map(contents)].join("");
const exclusionCount = el => descendants(el).filter(node =>
  node.props.class === "asset-row-excluded" && contents(node) === "不计入").length;
function assetContentOf(element) {
  for (let el = element; el; el = el.parent) {
    if (String(el.props.class).split(" ").includes("asset-row-content")) return el;
  }
}
async function clickAssetTarget(target) {
  const event = {target, detail:1, stopPropagation(){this.stopped = true;}, preventDefault(){this.defaultPrevented = true;}};
  const row = assetContentOf(target);
  const invoke = (el, binding) => {
    event.currentTarget = el;
    for (const fn of [el.props[binding]].flat().filter(Boolean)) fn(event);
  };
  const gestureRow = row.parent?.parent;
  if (gestureRow?.props['data-asset-row'] !== undefined) invoke(gestureRow, 'onClickCapture');
  for (let el = target; el && el !== row.parent && !event.stopped; el = el.parent) invoke(el, 'onClick');
  await settle();
}
function assertAssetTitle(row, name, label) {
  assert.ok(row, `${name}: rendered by the shared account row component`);
  assert.equal(row.props[sharedAssetRowScope], true, "uses the real shared SFC, not duplicate markup");
  const title = descendants(row).find(el => String(el.props.class).split(" ").includes("asset-list-title"));
  assert.ok(title, `${name}: the list row has a distinct title line`);
  const nameNode = title.children.find(el => String(el.props.class).split(" ").includes("asset-list-name"));
  assert.ok(nameNode, `${name}: only the name gets the overflow treatment`);
  assert.equal(nameNode.props[sharedAssetRowScope], true, "name receives the shared scoped ellipsis rule");
  assert.equal(contents(nameNode), name, "full account name stays in the DOM");
  assert.equal(nameNode.props.title, name, "full account name is also available as a tooltip");
  const badges = descendants(row).filter(el => el.props.class === "asset-row-excluded");
  assert.equal(badges.length, label ? 1 : 0, "no duplicate or empty badge");
  if (!label) return;
  assert.ok(title.children.indexOf(badges[0]) > title.children.indexOf(nameNode), "badge sits after the name on the same line");
  assert.equal(contents(badges[0]), label);
  assert.ok(badges[0].props.id, "badge can describe the relevant control by ID");
  return badges[0].props.id;
}
const assetLines = (row, cls) => descendants(row).filter(el => el.props.class === cls);
function assertCombinedCredit(row, expectedBalance = '-¥2,550.00000', expectedQuota = '¥1,234.56000') {
  const [balance, ...otherBalances] = assetLines(row, "asset-row-balance");
  const [quota, ...otherQuotas] = assetLines(row, "asset-row-secondary");
  assert.equal(balance && contents(balance), expectedBalance);
  assert.equal(quota && contents(quota), `可用额度: ${expectedQuota}`);
  assert.equal(otherBalances.length + otherQuotas.length, 0, 'no native amounts on a combined credit row');
  assert.ok(balance.parent === quota.parent, 'one amount stack contains the balance and quota');
  assert.equal(assetLines(row, 'asset-row-hint').length, 1, 'one agreed billing hint');
  return quota;
}
const isCreditDetail = el => el.type === 'dialog' && el.props['aria-label'] === '账户详情' && el.props['data-credit-group'];
function assertCreditDetail(key, name, amount, quota) {
  const modal = find(isCreditDetail);
  assert.equal(modal.open, true);
  assert.ok(topLayer.at(-1) === modal);
  assert.equal(modal.props['data-credit-group'], key);
  assert.equal(contents(descendants(modal).find(el => el.type === 'h2')).replace(/\s*v-if$/, ''), name);
  assert.match(contents(modal), /还款/);
  assert.doesNotMatch(contents(modal), /币种详情|选择.*币种|余额调整/);
  const [balance] = assetLines(modal, 'asset-row-balance');
  const twoPlaces = text => text.replace(/(\.\d{2})\d+$/, '$1');
  assert.equal(contents(balance), twoPlaces(amount.replace(/^-/, '')));
  const hasPending = contents(modal).includes('分期待入账金额：');
  assert.deepEqual(assetLines(modal, 'asset-row-secondary').map(contents), [`可用额度 ${twoPlaces(hasPending ? quota : quota.replace(/^¥/, ''))}`]);
  return descendants(modal).find(el => el.type === 'button' && el.props['aria-label'] === '返回');
}
const isTransaction = el => el.type === "dialog" && el.props["aria-label"] === "账单详情";
const isPosting = id => el => el.type === "button" && el.props["aria-haspopup"] === "dialog" && el.props["data-event-id"] === id;
function assertPostingContext(posting, { route, note, labels = [] }) {
  const nodes = descendants(posting);
  for (const text of [route, note].filter(Boolean)) {
    assert.equal(nodes.filter(el => el.type === "small" && (contents(el) === text || contents(el).endsWith(" · " + text))).length, 1, text);
  }
  assert.deepEqual(postingBadges(nodes), labels);
}
const transactionClose = el => el.props.class === "bill-back" && el.props["aria-label"] === "返回";
async function clickBillControl(predicate) {
  const bill = find(isTransaction);
  const node = descendants(bill).find(predicate);
  assert.ok(node && bill.open, "the control belongs to the active bill");
  await node.props.onClick({currentTarget: node});
  await settle();
}
const copyBill = () => clickBillControl(el => el.type === "button" && el.parent?.props.class === "bill-more" && contents(el) === "复制账单");
// The generated income is still a real row but deliberately has no swipe shortcuts.
const ledgerButton = id => el => el.type === "button" && String(el.props.class).split(" ").includes("row") && el.parent?.props["data-event-id"] === id;
async function openPosting(posting, id) {
  posting.props.onClick({currentTarget: posting});
  await settle();
  const transaction = find(isTransaction);
  assert.ok(topLayer.at(-1) === transaction, "the transaction dialog is the top modal");
  assert.equal(transaction.open, true);
  assert.ok(document.activeElement === find(transactionClose), "the modal close button receives focus");
  assert.equal(application.all().filter(isTransaction).length, 1);
  assert.ok(descendants(transaction).some(el => el.type === "h2" && contents(el) === "账单详情"));
  assert.doesNotMatch(contents(transaction), new RegExp(`流水详情|服务器实际执行|凭证附件|#${id}(?![0-9])`));
  assert.ok(!application.all().some(el => el.props.class === "entry-close"));
  return transaction;
}
// Read the formatted text, not SVG namespace/comment tokens from this synthetic renderer.
const metricText = e => contents(e.children.find(child => child.props.class === "sr-only") ?? e);
const homeExpense = find((e) => e.type === "strong" && e.props["data-flow"] === "expense");
assert.match(metricText(homeExpense), /1,200\.50000$/);
{
  const saved = {accounts:s.accounts, events:s.events, historicalLoanPlans:s.historicalLoanPlans};
  const day = mod.exports.today();
  const loan = {...account, id:6102, name:"合成估值房贷", kind:"房贷", balance:-70000, included:true};
  const card = {...account, id:6103, name:"合成估值信用卡", kind:"信贷", subtype:"信用卡", balance:-11000, included:true};
  const cash = {...account, id:6104, name:"合成估值现金", balance:200000, included:true};
  const openings = [loan, card, cash].map(a => ({...source, id:a.id, date:day, kind:"opening", expense:0,
    postings:[[a.id, a.balance]]}));
  const schedule = {account:loan.id, book:8, currency:"CNY", version:2, principal:100000, paidPeriods:1, totalPeriods:3,
    nextPeriod:2, stage:{firstRepaymentDate:"2024-01-10"}, payments:[], adjustments:[],
    installments:[{period:2, date:"2099-02-10", status:"remaining", principal:30000, interest:5000}],
    // Disagree on purpose: the detail must render the same valuation as the
    // account row rather than reuse unqualified plan totals from state.
    totals:{remainingPrincipal:70000, remainingInterest:15000, total:120000}};
  const original = {accounts:state.accounts, events:state.events, historicalLoanPlans:state.historicalLoanPlans};
  loanValuationFixture = {date:day, currency:"CNY", assets:200000, debt:90000, net:110000, missing:[],
    native:{assets:200000, debt:90000, net:110000}, balances:{6102:-70000,6103:-11000,6104:200000},
    loanDisplay:{6102:{balance:-79000,cny:"-79000"}}, balancesCny:{6102:"-79000",6103:"-11000",6104:"200000"}};
  const layout = [mod.exports.phone.value, mod.exports.tablet.value];
  mod.exports.phone.value = false;
  mod.exports.tablet.value = true;
  Object.assign(state, {accounts:[loan,card,cash], events:openings, historicalLoanPlans:[schedule]});
  Object.assign(s, {accounts:state.accounts, events:state.events, historicalLoanPlans:state.historicalLoanPlans});
  await settle();
  const netCard = find(e => e.type === "button" && e.props["aria-label"] === "净资产");
  assert.match(contents(netCard.parent), /净资产.*1,100\.00000.*总资产2,000\.00000.*总负债900\.00000/);
  netCard.props.onClick();
  await settle();
  const detailButton = () => find(e => e.props["aria-label"] === `${loan.name}详情`);
  const summary = () => find(e => e.props.class === "loan-detail-summary");
  const creditGroup = () => find(e => e.props.class === "asset-group-toggle" && contents(e).includes("信用账户"));
  assert.match(contents(creditGroup()), /欠款: ¥900\.00000/);
  assert.equal(contents(assetLines(assetContentOf(detailButton()), "asset-row-balance")[0]), "-¥790.00000");
  await clickAssetTarget(detailButton());
  assert.match(contents(summary()), /第 2 期应还¥350\.00.*剩余未还\s*790\.00.*贷款总额\s*¥1,200\.00/);
  assert.equal(s.accounts.find(a => a.id === loan.id).balance, -70000);
  history.back();
  await settle();
  Object.assign(state, original);
  Object.assign(s, saved);
  [mod.exports.phone.value, mod.exports.tablet.value] = layout;
  loanValuationFixture = undefined;
  await settle();
  console.log("Loan valuation: actual home net card, wide credit group, loan row and detail use one quote.");
}
set("minimumDecimals", 0);
await settle();
assert.match(metricText(find(e => e.type === "strong" && e.props["data-flow"] === "expense")), /1,201$/);
set("minimumDecimals", 5);
{
  const make = (id, missing, delta, kind = "transfer") => ({
    id, kind, missingTransferSide: missing, book: 8, date: mod.exports.day.value, time: "08:52",
    timezone: "Asia/Shanghai", currency: "CNY", canEdit: kind === "transfer", canDelete: false,
    operationLabel: kind === "metadata" ? "历史记录" : "转账", expense: 0, income: 0,
    historical: {source_ids: [String(id)], source_type: 4, amount: 96000},
    postings: [[3, delta]], tags: ["单边夹具"], note: `单边流水${id}`,
  });
  const received = make(851, "out", 3123), sent = make(852, "in", -764), zero = make(853, "in", 0, "metadata");
  const both = {...make(854, "both", 0), historical: undefined, postings: [], gross: 8765};
  const approved = new Map([received, sent, zero, both].map(event => [event.id, event]));
  const scoped = { currency: "CNY", start: received.date, end: received.date, scope: {books:[8]},
    metricRows: {转账:[{eventId:851,amount:3123},{eventId:852,amount:764},{eventId:854,amount:8765}]} };
  assert.deepEqual(mod.exports.metricEventRows(scoped, "转账", approved).map(x => [x.event.id, x.amount]),
    [[854, 8765], [852, 764], [851, 3123]]);
  s.events.push(received, sent, zero, both);
  find(e => e.props.type === "search").props["onUpdate:modelValue"]("单边夹具");
  await settle();
  assert.match(contents(find(ledgerButton(851))), /\+31\.23000.*→.*测试账户/);
  assert.match(contents(find(ledgerButton(852))), /-7\.64000.*测试账户.*→/);
  assert.doesNotMatch(contents(find(ledgerButton(853))), /960|undefined/);
  assert.match(contents(find(ledgerButton(854))), /87\.65000.*→/);
  assert.doesNotMatch(contents(find(ledgerButton(854))), /\+87\.65000/);
  const accountValue = side => el => el.props["data-transfer-account"] === side;
  const textOnly = el => descendants(el).filter(n => n.type !== "comment").map(n => n.text).join("").trim();
  for (const phone of [false, true]) {
    mod.exports.phone.value = phone;
    await settle();
    await click(ledgerButton(851));
    const nodes = descendants(find(isTransaction));
    assert.equal(textOnly(nodes.find(accountValue("out"))), "未指定账户");
    assert.match(contents(nodes.find(accountValue("in"))), /测试账户/);
    await click(transactionClose);
    await click(ledgerButton(854));
    const none = descendants(find(isTransaction));
    assert.equal(textOnly(none.find(accountValue("out"))), "未指定账户");
    assert.equal(textOnly(none.find(accountValue("in"))), "未指定账户");
    assert.match(contents(find(isTransaction)), /¥87\.65/);
    await click(transactionClose);
  }
  mod.exports.phone.value = false;
  await settle();
  await click(ledgerButton(851));
  const pick = side => e => e.type === "button" && e.props["aria-label"] === side;
  await copyBill();
  assert.equal(textOnly(find(pick("转出账户"))), "未指定账户");
  assert.match(contents(find(pick("转入账户"))), /测试账户/);
  const count = writes.length;
  await click(e => e.props["aria-label"] === "完成");
  assert.equal(writes.length, count + 1);
  assert.equal(writes.at(-1).action, "transfer");
  assert.deepEqual([writes.at(-1).data.account, writes.at(-1).data.to], [null, 3]);
  await clickBillControl(e => e.props["data-bill-action"] === "correct");
  assert.equal(textOnly(find(pick("转出账户"))), "未指定账户");
  assert.match(contents(find(pick("转入账户"))), /测试账户/);
  assert.equal(!!find(pick("转入账户")).props.disabled, false);
  assert.equal(!!find(e => e.type === "input" && e.props["aria-label"] === "金额").props.disabled, false);
  await click(e => e.props["aria-label"] === "完成");
  assert.equal(writes.at(-1).action, "correct");
  const {account: from, to, amount, id, missingTransferSide} = writes.at(-1).data;
  assert.deepEqual([from, to, amount, id, missingTransferSide], [null, 3, "31.23", 851, undefined]);
  await click(transactionClose);
  for (const [id, from, to] of [[852, 3, null], [854, null, null]]) {
    await click(ledgerButton(id));
    await copyBill();
    assert.equal(textOnly(find(pick("转出账户"))), from === null ? "未指定账户" : "测试账户");
    assert.equal(textOnly(find(pick("转入账户"))), "未指定账户");
    await click(e => e.props["aria-label"] === "完成");
    assert.deepEqual([writes.at(-1).action, writes.at(-1).data.account, writes.at(-1).data.to], ["transfer", from, to]);
    await click(transactionClose);
  }
  for (const mobile of [true, false]) {
    const asset = mount(mod.exports.AccountDetail, {account, mobile, showSigns: true, display: ledgerFmt,
      flows: {"2026-01": [received, sent, zero].map(event => ({event, delta: event.postings[0][1], balance: 7000}))}});
    const row = n => asset.all().find(isPosting(n));
    assert.match(contents(row(851)), /→ 测试账户.*\+¥?31\.23000/);
    assert.match(contents(row(852)), /测试账户 →.*-¥?7\.64000/);
    assert.match(contents(row(853)), /测试账户 →/);
    asset.unmount();
  }
  s.events.splice(s.events.findIndex(e => e.id === 851), 4);
  find(e => e.props.type === "search").props["onUpdate:modelValue"]("");
  await settle();
}
{
  const seed = {book: 8, operation: "transfer", currency: "CNY", date: mod.exports.day.value,
    time: "12:00", timezone: "Asia/Shanghai", tags: [], note: "Native optional transfer"};
  const fields = ["转出账户", "转入账户"];
  async function choose(draft, field, name) {
    const opener = draft.all().find(el => el.type === "button" && el.props["aria-label"] === field);
    assert.ok(opener, field);
    await opener.props.onClick({currentTarget: opener});
    await settle();
    const picker = draft.all().find(el => el.type === "dialog" && el.props["data-tool"] === "account" && el.open);
    assert.ok(picker, "actual account picker opens");
    const choice = descendants(picker).find(el => el.props.class === "account-row" && contents(el).includes(name));
    assert.ok(choice, name);
    const inactive = descendants(picker).find(el => el.props.class === "confirm");
    await choice.props.onClick();
    await settle();
    if (inactive) {
      assert.ok(!inactive.props.disabled);
      await inactive.props.onClick();
      await settle();
    }
    assert.match(contents(opener), new RegExp(name));
  }
  for (const [source, target] of [["测试账户", "未指定账户"], ["未指定账户", "测试账户"], ["未指定账户", "未指定账户"]]) {
    const draft = mount(Entry, {owner: 7, seed, templateAction: "entry"});
    const clickDraft = async aria => {
      const button = draft.all().find(el => el.type === "button" && el.props["aria-label"] === aria);
      assert.ok(button, aria);
      await button.props.onClick();
      await settle();
    };
    await clickDraft("7");
    const count = writes.length;
    await choose(draft, fields[0], source);
    await clickDraft("完成");
    assert.equal(writes.length, count, "未选择不是显式未指定");
    await choose(draft, fields[1], target);
    const again = source === target;
    if (again) {
      const saveAgain = draft.all().find(el => el.props.class === "entry-again");
      await saveAgain.props.onClick();
      await settle();
      assert.deepEqual([writes.at(-1).data.account, writes.at(-1).data.to], [null, null]);
      await clickDraft("7");
    }
    await clickDraft("完成");
    const write = writes.at(-1);
    assert.equal(write.action, "transfer");
    assert.deepEqual([write.data.account, write.data.to, write.data.currency, write.data.amount],
      [source === "测试账户" ? 3 : null, target === "测试账户" ? 3 : null, "CNY", "7.00"]);
    assert.equal(writes.length, count + (again ? 2 : 1));
    draft.unmount();
  }
  const edit = mount(Entry, {owner: 7, templateAction: "correct", editing: true,
    seed: {...seed, id: 854, owner: 7, version: 1, amount: "87.65", account: null, to: null,
      original: {operationLabel: "转账"}}});
  await choose(edit, fields[0], "测试账户");
  await choose(edit, fields[1], "测试日元");
  assert.ok(edit.all().some(el => el.type === "label" && contents(el).includes("对方实收（JPY）")),
    "filling both real accounts restores the cross-currency editor");
  await choose(edit, fields[1], "未指定账户");
  assert.ok(!edit.all().some(el => el.type === "label" && contents(el).includes("对方实收（JPY）")));
  await edit.all().find(el => el.props["aria-label"] === "完成").props.onClick();
  assert.deepEqual([writes.at(-1).action, writes.at(-1).data.account, writes.at(-1).data.to], ["correct", 3, null]);
  edit.unmount();
  const template = mount(Entry, {owner: 7, templateAction: "saveTemplate",
    seed: {...seed, name: "模板夹具", id: 855, version: 1, amount: "7.00", account: 3, to: null}});
  await choose(template, fields[0], "未指定账户");
  await template.all().find(el => el.props["aria-label"] === "保存模板").props.onClick();
  assert.deepEqual([writes.at(-1).action, writes.at(-1).data.fields.account, writes.at(-1).data.fields.to],
    ["saveTemplate", null, null]);
  const savedTemplate = writes.at(-1).data.fields;
  template.unmount();
  const post = mount(Entry, {owner: 7, templateAction: "postTemplate",
    seed: {...seed, ...savedTemplate, id: 855, version: 1}});
  await post.all().find(el => el.props["aria-label"] === "完成").props.onClick();
  assert.deepEqual([writes.at(-1).action, writes.at(-1).data.fields.account, writes.at(-1).data.fields.to],
    ["postTemplate", null, null]);
  post.unmount();
  const rule = mount(mod.exports.RuleEditor, {owner: 7, rule: {id: 856, version: 1,
    params: {...seed, account: 3, to: null, period: "month", amount: "12.00"}, next: null, paused: true}});
  await choose(rule, fields[0], "未指定账户");
  await rule.all().find(el => el.type === "form").props.onSubmit({preventDefault(){}});
  assert.deepEqual([writes.at(-1).action, writes.at(-1).data.account, writes.at(-1).data.to], ["editRule", null, null]);
  rule.all().find(el => String(el.props.class).includes("rule-editor") && el.type === "dialog").close();
  rule.unmount();
  console.log("Transfer: explicit three optional shapes, save again, copy, edit, reusable templates and recurring picker passed.");
}
// The same current-month event is reachable through the tablet's daily list and
// receipt, the separate calendar route, and the phone's yearly filter.
{
  const id = 124;
  const assertTaggedRow = (where, expectedAmount) => {
    const node = find(ledgerButton(id));
    assert.deepEqual(tagChips(descendants(node)), ["#test"], where);
    assertSubwayCircle(node, where);
    const amount = descendants(node).find(el => el.props.class === "amount");
    assert.match(contents(amount), expectedAmount);
  };
  mod.exports.tablet.value = true;
  await settle();
  assertTaggedRow("tablet ledger home", /-1,200\.50000/);
  await click(el => el.type === "button" && el.text === "记账小票");
  const receipt = find(el => el.props.class === "day-receipt");
  assert.equal(receipt.open, true);
  assert.ok(tagChips(descendants(receipt)).includes("#test"));
  assertSubwayCircle(receipt, "tablet ledger receipt");
  const dayRow = descendants(receipt).find(el => el.props.class === "row day-receipt-row" && contents(el).includes("地铁"));
  assert.ok(dayRow);
  dayRow.props.onClick({currentTarget: dayRow});
  await settle();
  const dayBill = find(isTransaction);
  assert.ok(dayBill.open && topLayer.at(-1) === dayBill && topLayer.at(-2) === receipt);
  history.back();
  await settle();
  assert.ok(!dayBill.open && receipt.open && document.activeElement === dayRow);
  receipt.close();
  mod.exports.tablet.value = false;
  await settle();
  await click(el => el.props.class === "calendar-link");
  assert.equal(location.hash, "#calendar");
  assertTaggedRow("income/expense calendar", /-1,200\.50000/);
  mod.exports.phone.value = true;
  await nextTick();
  await click(ledgerButton(id));
  const phoneDetail = find(isTransaction);
  assert.equal(phoneDetail.props["aria-label"], "账单详情");
  const billNodes = descendants(phoneDetail);
  assert.deepEqual(billNodes.filter(el => el.props["data-bill-action"]).map(el => contents(el.children.find(child => child.type === "span"))), ["编辑", "删除", "退款", "存为模板"]);
  assert.deepEqual(billNodes.filter(el => el.props["data-bill-group"]).map(group =>
    descendants(group).filter(el => el.props["data-bill-field"]).map(el => el.props["data-bill-field"])), [
    ["类型", "账本"], ["时间", "金额", "货币", "账户"], ["备注", "标签", "图片", "位置"], ["优惠"], ["是否报销"], ["不计收支", "不计预算"],
  ]);
  for (const action of billNodes.filter(el => el.props["data-bill-action"])) {
    const icon = descendants(action).find(el => el.type === "path");
    assert.equal(icon.props.fill, "currentColor");
    assert.equal(icon.props["fill-rule"], "evenodd");
  }
  assert.deepEqual(tagChips(billNodes), ["#test"]);
  assert.doesNotMatch(contents(phoneDetail), /流水详情|复制账单|服务器实际执行|无法更正/);
  const css = parse(readFileSync("ui/BillDetail.vue", "utf8")).descriptor.styles[0].content;
  assert.match(css, /\.bill-navbar\s*\{[^}]*position: sticky[^}]*min-height: calc\(54px \+ env\(safe-area-inset-top\)\)/);
  assert.match(css, /\.bill-actions\s*\{[^}]*repeat\(4, minmax\(0, 1fr\)\)[^}]*gap: 10px/);
  assert.match(css, /\.bill-actions button\s*\{[^}]*min-height: 77px/);
  assert.match(css, /\.bill-row\s*\{[^}]*min-height: 55px/);
  assert.match(css, /\.bill-switch\s*\{[^}]*--bill-switch-width: 63px[^}]*--bill-thumb-width: 37px[^}]*height: 29px[^}]*#59595e/);
  assert.match(css, /\.bill-switch::before\s*\{[^}]*height: 24px[^}]*border-radius: 99px/);
  assert.match(css, /translateX\(calc\(var\(--bill-switch-width\) - var\(--bill-thumb-width\) - 4px\)\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  await click(transactionClose);
  mod.exports.phone.value = false;
  history.back();
  await settle();
  assert.equal(location.hash, "#books");
  const more = find(el => el.props["aria-label"] === "更多" && "data-menu-trigger" in el.props);
  more.rect = { left: 300, right: 350, top: 20, bottom: 64 };
  const previousViewport = [globalThis.innerWidth, globalThis.innerHeight];
  globalThis.innerWidth = window.innerWidth;
  globalThis.innerHeight = window.innerHeight;
  for (const range of ["按年查看", "按月查看"]) {
    await more.props.onClick({currentTarget: more});
    await settle();
    await click(el => el.props["aria-label"] === "选择时间范围");
    await click(el => el.props.role === "radio" && contents(el).includes(range));
    assertTaggedRow(range, /-¥1,200\.50000/);
  }
  [globalThis.innerWidth, globalThis.innerHeight] = previousViewport;
  const search = find(el => el.props.type === "search");
  search.props["onUpdate:modelValue"]("fraction");
  await settle();
  const searchResult = find(ledgerButton(id));
  assertSubwayCircle(searchResult, "ledger search");
  await click(ledgerButton(id));
  assertSubwayCircle(find(isTransaction), "wide transaction detail from search");
  await click(transactionClose);
  search.props["onUpdate:modelValue"]("");
  await settle();
}
// A scheduled receipt opens from search without inventing a tag or a write.
{
  const id = 9124;
  const fixtureDebit = {id:9126, name:"借记卡6789", kind:"银行", currency:"CNY", visible:true,
    accountDisplay:{bank:"中国银行"}};
  const baselineAccounts = state.accounts;
  state.accounts = [...state.accounts, fixtureDebit];
  mod.exports.s.accounts = state.accounts;
  const automatic = {...source, id, date: "2026-02-03", time: "00:00", gross: 635, expense: 635,
    postings: [[fixtureDebit.id, -635]], discount: 0, note: "合成周期扣费", tags: [], location: null, excludeBudget: false, excludeStats: false,
    rule: 8, canEdit: false, canDelete: false, editBlockReason: "流水关联周期规则", deleteBlockReason: "流水关联周期规则", canRefund: true};
  state.events = [...state.events, automatic];
  mod.exports.s.events = state.events;
  mod.exports.phone.value = true;
  const search = find(el => el.props.type === "search");
  search.props["onUpdate:modelValue"](automatic.note);
  await settle();
  const start = writes.length;
  const target = find(ledgerButton(id));
  target.focus(); window.scrollY = 64;
  await target.props.onClick({currentTarget: target});
  await settle();
  const receipt = find(isTransaction), scope = fn => find(node => descendants(receipt).includes(node) && fn(node));
  const value = name => scope(el => el.props["data-bill-field"] === name).children.find(el => el.props.class === "bill-value").props.title;
  assert.equal(value("时间"), "2026年2月3日 00:00");
  assert.equal(value("金额"), "¥6.35");
  assert.equal(value("账户"), "借记卡 6789 (中国银行)");
  assert.equal(mod.exports.s.accounts.find(a => a.id === fixtureDebit.id).name, "借记卡6789");
  assert.deepEqual(["标签", "图片", "位置", "优惠"].map(value), ["无", "无", "无", "无"]);
  assert.deepEqual(tagChips(descendants(receipt)), []);
  const scroll = scope(el => el.props.class === "bill-scroll");
  scroll.scrollTop = 190;
  scroll.props.onScrollPassive({currentTarget: scroll});
  await nextTick();
  assert.match(scope(el => el.type === "header" && String(el.props.class).includes("bill-navbar")).props.class, /is-scrolled/);
  const action = name => scope(el => el.props["data-bill-action"] === name);
  const invoke = async el => { await el.props.onClick({currentTarget: el}); await settle(); };
  for (const name of ["标签", "位置"]) {
    const row = scope(el => el.props["data-bill-field"] === name);
    assert.equal(row.type, "button");
    await invoke(row);
    const sub = topLayer.at(-1);
    assert.equal(sub.props["aria-label"], name);
    assert.match(contents(sub), /这笔账单没有/);
    history.back();
    await settle();
    assert.ok(receipt.open && !sub.open && document.activeElement === row);
  }
  await invoke(action("correct"));
  assert.match(contents(receipt), /流水关联周期规则/);
  await invoke(action("deleteEntry"));
  assert.ok(!application.all().some(el => el.props["aria-labelledby"] === "delete-title"));
  assert.equal(writes.length, start);
  await invoke(action("refund"));
  assert.match(contents(find(el => el.props.id === "editor-title")), /退款/);
  assert.match(contents(find(el => el.props.class === "refund-source editor-group")), /合成周期扣费/);
  await click(el => el.props.class === "circle" && el.props["aria-label"] === "返回" && el.parent?.children.some(child => child.props.id === "editor-title"));
  assert.ok(topLayer.at(-1) === receipt && document.activeElement === action("refund"));
  assert.equal(scroll.scrollTop, 190);
  await invoke(action("saveTemplate"));
  assert.ok(find(el => el.props["aria-label"] === "保存模板"));
  await click(el => el.props["aria-label"] === "保存模板");
  assert.equal(writes.at(-1).action, "saveTemplate");
  assert.equal(writes.at(-1).data.fields.amount, "6.35");
  assert.equal(writes.at(-1).data.fields.account, fixtureDebit.id);
  assert.equal(writes.at(-1).data.id, undefined, "a transaction is not an existing template");
  assert.equal(writes.length, start + 1);
  assert.ok(topLayer.at(-1) === receipt && document.activeElement === action("saveTemplate"));
  history.back();
  await settle();
  assert.ok(!application.all().some(isTransaction));
  assert.ok(document.activeElement === target && window.scrollY === 64);
  search.props["onUpdate:modelValue"]("");
  mod.exports.phone.value = false;
  state.events = state.events.filter(e => e.id !== id);
  mod.exports.s.events = mod.exports.s.events.filter(e => e.id !== id);
  state.accounts = baselineAccounts;
  mod.exports.s.accounts = baselineAccounts;
  await settle();
}
{
  const id = 9125, initialSettings = state.settings, initialClaims = state.claims;
  const regular = {...source, id, version: 3, date: "2026-02-03", gross: 920, discount: 120, expense: 800,
    postings: [[3, -800]], note: "合成普通账单", tags: ["自动", "手工标签"], excludeBudget: false, excludeStats: false,
    canEdit: true, canDelete: true, canRefund: true};
  state.settings = {...initialSettings, claims: true};
  state.claims = [];
  state.events = [...state.events, regular];
  await mod.exports.reload();
  mod.exports.phone.value = false;
  const search = find(el => el.props.type === "search");
  search.props["onUpdate:modelValue"](regular.note);
  await settle();
  const origin = find(ledgerButton(id));
  const invoke = async el => { await el.props.onClick({currentTarget: el}); await settle(); };
  await invoke(origin);
  let receipt = find(isTransaction);
  const field = name => find(el => el.props["data-bill-field"] === name && descendants(receipt).includes(el));
  const action = name => find(el => el.props["data-bill-action"] === name && descendants(receipt).includes(el));
  const openNative = name => application.all().find(el => el.open && el.type === "dialog" && el.props["aria-label"] === name);
  const checked = name => field(name).props["aria-checked"];
  const start = writes.length;
  assert.deepEqual(tagChips(descendants(receipt)), ["#自动", "#手工标签"], "a genuine saved tag is not filtered by its spelling");
  assert.match(contents(field("优惠")), /¥1\.20/);
  await invoke(field("账户"));
  assert.ok(openNative("账户"));
  await click(el => el.props["aria-label"] === "取消" && descendants(openNative("账户")).includes(el));
  await click(el => el.props.class === "entry-close");
  assert.ok(document.activeElement === field("账户"));
  await invoke(field("备注"));
  assert.equal(document.activeElement?.props["aria-label"], "备注");
  await click(el => el.props.class === "entry-close");
  await invoke(action("deleteEntry"));
  const confirm = find(e => e.props["aria-labelledby"] === "delete-title");
  assert.ok(confirm.open && topLayer.at(-1) === confirm);
  history.back();
  await settle();
  assert.ok(!confirm.open && topLayer.at(-1) === receipt && document.activeElement === action("deleteEntry"));
  await invoke(action("deleteEntry"));
  await click(el => topLayer.at(-1)?.props["aria-labelledby"] === "delete-title" && descendants(topLayer.at(-1)).includes(el) && contents(el) === "取消");
  assert.ok(document.activeElement === action("deleteEntry"));
  assert.equal(writes.length, start);
  let failedOnce = false;
  detailWrite = ({action, data}) => {
    if ((data.id ?? data.event) !== id) return;
    const row = state.events.find(e => e.id === id);
    assert.equal(data.owner, 7);
    assert.equal(data.book, row.book);
    assert.equal(data.version, row.version);
    if (action === "setBillFlag") {
      if (data.flag === "excludeBudget" && !failedOnce) {
        failedOnce = true;
        // A second client changed the lock; the failed switch must not flip.
        state.events = state.events.map(e => e.id === id ? {...e, version: e.version + 1} : e);
        return {ok: false, status: 400, json: async () => ({error:"合成版本冲突"})};
      }
      state.events = state.events.map(e => e.id === id ? {...e, [data.flag]: data.value, version: e.version + 1} : e);
    } else {
      assert.equal(action, "claim");
      state.claims = [{event:id, id:9, status:"pending", remaining:800}];
      state.events = state.events.map(e => e.id === id ? {...e, canEdit:false, canDelete:false, canRefund:false} : e);
    }
    return {ok: true, json: async () => ({id})};
  };
  await invoke(field("不计收支"));
  assert.equal(checked("不计收支"), true);
  assert.equal(checked("不计预算"), false);
  await invoke(field("不计预算"));
  assert.match(contents(receipt), /合成版本冲突/);
  assert.equal(checked("不计预算"), false);
  await invoke(field("不计预算"));
  assert.equal(checked("不计预算"), true);
  assert.equal(checked("不计收支"), true);
  await invoke(field("是否报销"));
  assert.equal(checked("是否报销"), true);
  await invoke(field("是否报销"));
  assert.match(contents(receipt), /已有报销记录/);
  assert.equal(checked("是否报销"), true);
  assert.deepEqual(writes.slice(start).map(({action, data}) => [action, data.version]), [
    ["setBillFlag", 3], ["setBillFlag", 4], ["setBillFlag", 5], ["claim", 6],
  ]);
  await click(transactionClose);
  assert.ok(!receipt.open && document.activeElement === origin);
  search.props["onUpdate:modelValue"]("");
  mod.exports.phone.value = false;
  detailWrite = undefined;
  state.claims = initialClaims ?? [];
  state.settings = initialSettings;
  state.events = state.events.filter(e => e.id !== id);
  await mod.exports.reload();
  await settle();
  console.log("Wide bill: real action/form events, isolated version readback, independent switches, conflict and reimbursement guard passed.");
}
{
  const originalAccounts = state.accounts, originalEvents = state.events;
  state.accounts = [...originalAccounts, benefitPayable, benefitPrepaid];
  state.events = [...originalEvents, benefitPrincipal, benefitIncome];
  await mod.exports.reload();
  const search = find(el => el.props.type === "search");
  search.props["onUpdate:modelValue"](benefitPayable.name);
  await settle();
  const invoke = async el => { await el.props.onClick({currentTarget: el}); await settle(); };
  const benefitHarness = {
    open: async id => { const trigger = find(ledgerButton(id)); await invoke(trigger); return trigger; },
    bill: () => find(isTransaction), nodes: descendants, text: contents, invoke, writes,
    close: () => click(transactionClose), top: () => topLayer.at(-1), settle,
  };
  await assertTransferBenefitDetail(benefitHarness);
  await assertTransferBenefitSheet({...benefitHarness, replaceBenefit(fields) {
    state.events = state.events.map(e => e.id === benefitPrincipal.id ? {...e, ...fields} : e);
    state.events.push({...benefitIncome, income: fields.transferBenefit.amount,
      postings: [[fields.transferBenefit.account, fields.transferBenefit.amount]]});
  }, installWrite(confirm) {
    detailWrite = async request => {
      const data = await confirm(request);
      if (typeof data.ok === "boolean") return data;
      const prior = state.events.find(e => e.id === benefitPrincipal.id);
      const cents = Math.round(Number(data.amount) * 100);
      const {transferBenefit: _old, ...base} = prior;
      const linked = cents > 0 && data.mode === "credit";
      const next = {
        ...base, version: data.version + 1,
        postings: [[benefitPayable.id, -(prior.gross + prior.fee - (data.mode === "instant" ? cents : 0))], [benefitPrepaid.id, 900]],
        ...(cents > 0 ? {transferBenefit: {mode: data.mode, amount: cents, account: data.account, currency: "CNY", incomeId: linked ? benefitIncome.id : null}} : {}),
      };
      state.events = state.events.filter(e => e.id !== benefitIncome.id).map(e => e.id === next.id ? next : e);
      if (linked) state.events.push({...benefitIncome, income: cents, postings: [[data.account, cents]]});
      return {ok: true, json: async () => ({id: next.id})};
    };
  }});
  detailWrite = undefined;
  const {books: originalBooks, settings: originalSettings} = state;
  search.props["onUpdate:modelValue"](benefitPrepaid.name);
  state.books = [...originalBooks, {id: 9, name: "另一本合成账本"}];
  await assertTransferBenefitBoundaries({...benefitHarness, all: application.all, historyDepth: () => historyStack.length,
    project: async (events, accounts = [benefitPayable, benefitPrepaid], prefs = {}) => {
      state.events = [...originalEvents, ...events];
      state.accounts = [...originalAccounts, ...accounts];
      state.settings = {...originalSettings, multiBookEnabled: true, assetBooks: {8: prefs}};
      await mod.exports.reload();
      await settle();
    },
    switchBook: async id => { mod.exports.book.value = id; await settle(); assert.equal(mod.exports.book.value, id); },
    useWrite: write => { detailWrite = write; },
  });
  detailWrite = undefined;
  state.books = originalBooks;
  state.settings = originalSettings;
  search.props["onUpdate:modelValue"]("");
  state.events = [...originalEvents, benefitPrincipal, benefitIncome];
  state.accounts = [...originalAccounts, benefitPayable, benefitPrepaid];
  await mod.exports.reload();
  await settle();
  const layout = [mod.exports.phone.value, mod.exports.tablet.value];
  mod.exports.phone.value = true;
  mod.exports.tablet.value = false;
  await settle();
  await click(el => el.type === "button" && el.parent?.props["aria-label"] === "主导航" && contents(el).endsWith("资产"));
  await clickAssetTarget(find(el => el.props["aria-label"] === `${benefitPayable.name}详情`));
  const accountBenefitHarness = {...benefitHarness,
    open: async id => { const trigger = find(isPosting(id)); await openPosting(trigger, id); return trigger; },
    reload: async income => {
      state.events = [...originalEvents, {...benefitPrincipal, transferBenefit: {...benefitPrincipal.transferBenefit, amount: income.income}}, income];
      await mod.exports.reload();
      await settle();
    },
  };
  await assertTransferBenefitAccount(accountBenefitHarness);
  mod.exports.phone.value = false;
  mod.exports.tablet.value = true;
  await settle();
  await click(el => el.props.class === "asset-eye" && el.props["aria-label"] === "遮蔽金额");
  await assertTransferBenefitMask(accountBenefitHarness);
  await click(el => el.props.class === "asset-eye" && el.props["aria-label"] === "显示金额");
  history.back();
  await settle();
  [mod.exports.phone.value, mod.exports.tablet.value] = layout;
  state.accounts = originalAccounts;
  state.events = originalEvents;
  await mod.exports.reload();
  await settle();
  console.log("Transfer benefit: real ledger and paying-account entry points, reciprocal receipts, calculator, duplicate guard, clearing and conflict readback passed.");
  console.log("Transfer benefit scope: exact reciprocal IDs, legacy income, hidden/archived, amount mask, cross-currency, deletion warning and late book-switch response passed.");
}
const input = find((e) => e.props.type === "search");
assert.deepEqual(tagChips(descendants(find(ledgerButton(124)))), ["#test"], "timeline consumes the saved tags");
input.props["onUpdate:modelValue"]("test");
await settle();
assert.deepEqual(tagChips(descendants(find(ledgerButton(123)))), ["#test"], "search by the stored name exposes the same tag");
await click(ledgerButton(123));
assert.deepEqual(tagChips(descendants(find(isTransaction))), ["#test"], "detail shows the same tag once");
assert.equal(descendants(find(isTransaction)).find(el => el.props["data-bill-field"] === "不计收支").props["aria-checked"], true);
await copyBill();
const beforeCopy = writes.length;
await click((el) => el.props.class === "entry-close");
assert.equal(writes.length, beforeCopy);
assert.ok(find(isTransaction).open);
await copyBill();
await click((el) => el.props["aria-label"] === "完成");
assert.equal(writes.length, beforeCopy + 1);
assert.equal(writes.at(-1).data.discount, "1200.5");
assert.deepEqual(writes.at(-1).data.tags, ["test"], "the presentation prefix is never copied into data");
await click(transactionClose);
for (const [query, expected] of [
  ["fraction", "-1,200.50000"],
  ["whole", "-1,200.00000 JPY"],
]) {
  find((e) => e.props.type === "search").props["onUpdate:modelValue"](query);
  await settle();
  const result = contents(find((el) => el.props["aria-keyshortcuts"]));
  assert.ok(
    result.replaceAll(" ", "").includes(expected.replaceAll(" ", "")),
    result,
  );
}
await click(
  (el) =>
    el.type === "button" &&
    contents(el).endsWith("资产") &&
    String(el.parent?.props.class).includes("tabs"),
);
for (const [name, expected, rowAmount, exclusions] of [
  ["测试账户", "-1,200.50000", "¥ -1,200.50000", 1],
  ["测试日元", "-1,200.00000", "JPY -1,200.00000", 0],
]) {
  const nameButton = find((e) => e.props["aria-label"] === name + "详情");
  const row = assetContentOf(nameButton);
  const badgeId = assertAssetTitle(row, name, exclusions ? "不计入" : undefined);
  assert.ok(contents(row).includes(rowAmount));
  assert.equal(nameButton.props["aria-describedby"], badgeId);
  if (name === "测试账户") assert.ok(descendants(row).some(e => e.props['data-logo'] === 'bank-icbc'));
  const beforeSelection = writes.length;
  const target = descendants(row).find(e => e.props.class === "asset-row-balance");
  await clickAssetTarget(target);
  assert.ok(!application.all().some(e => e.type === "dialog" && e.props["aria-label"] === "余额调整"));
  assert.equal(writes.length, beforeSelection);
  const flow = find((e) => String(e.props.class).includes("account-flow"));
  assert.ok(contents(flow).includes(expected));
  if (name === "测试账户") assert.ok(descendants(flow).some(e => e.props['data-logo'] === 'bank-icbc'));
  await clickAssetTarget(nameButton);
  assert.ok(find(e => String(e.props.class).includes("account-flow")) === flow, "wide name and native balance select the same detail");
  assert.equal(exclusionCount(flow), exclusions, "wide detail follows saved inclusion");
  assert.equal(
    flow.children
      .find((e) => e.props.class === "hero")
      .children.find((e) => e.type === "strong").text,
    expected,
  );
  const fixture = name === "测试账户" ? {id: 124, note: "fraction"} : {id: 125, note: "whole"};
  const posting = find(isPosting(fixture.id));
  const labels = fixture.id === 125 ? ["自动", "不计收支"] : ["自动"];
  assertPostingContext(posting, {note: fixture.note, labels});
  if (fixture.id === 124) assertSubwayCircle(posting, "wide account posting");
  const beforeView = writes.length;
  const transaction = await openPosting(posting, fixture.id);
  assert.ok(contents(transaction).includes(fixture.note));
  const switchState = name => descendants(transaction).find(el => el.props["data-bill-field"] === name).props["aria-checked"];
  assert.equal(switchState("不计收支"), labels.includes("不计收支"));
  if (fixture.id === 125) {
    assert.equal((contents(transaction).match(/不计(?:入)?收支/g) || []).length, 1);
    assert.equal(switchState("不计预算"), true);
    assert.ok(!descendants(transaction).some(el => ["更正流水", "复制账单"].includes(contents(el))));
  }
  await click(transactionClose);
  assert.ok(!application.all().includes(transaction));
  assert.ok(document.activeElement === posting, "close returns to posting");
  assert.ok(application.all().includes(flow));
  assert.equal(writes.length, beforeView);
}
{
  const index = s.accounts.length;
  const presentation = s.accountPresentationGroups;
  const name = "宽屏多币种账户长名称（保留全部文本及原有币种入口）".repeat(4);
  s.accounts.push({...account, id: 91, name, presentationLogo:undefined},
    {...account, id: 92, name, currency: "USD", included: true},
    {...account, id: 93, name, currency: "JPY"});
  s.accountPresentationGroups = [[91, 92, 93]];
  await settle();
  const member = currency => find(e => e.props["aria-label"] === `${name} ${currency}详情`);
  const row = assetContentOf(member("CNY"));
  const badgeId = assertAssetTitle(row, name, "CNY/JPY 不计入");
  await clickAssetTarget(descendants(row).find(e => e.props.class === "asset-row-balance"));
  assert.match(contents(row), /请选择账户币种/);
  assert.ok(descendants(row).some(e => e.props['data-logo'] === 'bank-icbc'));
  assert.equal(member("CNY").props["aria-describedby"], badgeId);
  assert.equal(member("JPY").props["aria-describedby"], badgeId);
  assert.equal(member("USD").props["aria-describedby"], undefined);
  s.accounts[index + 1].included = false;
  await settle();
  assertAssetTitle(assetContentOf(member("CNY")), name, "不计入");
  s.accounts.splice(index, 3);
  s.accountPresentationGroups = presentation;
}
{
  const index = s.accounts.length;
  const repaymentDay = Number(mod.exports.today().slice(-2));
  const name = "宽屏信用卡样例";
  s.accounts.push({...account, id: 94, name, currency: "HKD", kind: "信贷", subtype: "信用卡", included:true, accountDisplay: {repaymentDay}});
  await settle();
  const accountButton = find(e => e.props["aria-label"] === `${name}详情`);
  const row = assetContentOf(accountButton);
  const header = application.all().find(e => e.props.class === 'asset-group-toggle' && contents(e).includes('信用账户'));
  assert.ok(header, 'wide credit group uses the shared toggle');
  assert.match(contents(header), /信用账户 \(1\)欠款: HK\$1,234\.56000/);
  await click(e => e === header);
  assert.equal(header.props['aria-expanded'], false);
  await click(e => e === header);
  assert.equal(header.props['aria-expanded'], true);
  assertAssetTitle(row, name);
  const meta = descendants(row).find(e => e.props.class === "asset-row-meta");
  assert.deepEqual(meta?.children.filter(el => el.type === "span").map(contents), ["[信用卡]", "今日还款"]);
  const money = descendants(row).find(e => e.props.class === "asset-row-balance");
  assert.equal(contents(money), '-HK$1,234.56000');
  const quota = descendants(row).filter(e => contents(e) === "可用额度: HK$82.34000");
  assert.equal(quota.length, 1, "wide available credit uses native currency on one line");
  assert.ok(quota[0].parent === money.parent, "wide credit is directly below its balance, not under the name");
  s.accounts.splice(index, 1);
}
{
  const index = s.accounts.length;
  const savedMortgages = s.mortgages;
  const name = "合成宽屏已结清房贷";
  const firstDue = `2020-01-${mod.exports.today().slice(-2)}`;
  s.accounts.push({...account, id: 95, name, kind: "房贷", currency: "HKD", balance: 0});
  s.mortgages = [{id: 951, book: 8, liability: 95, currency: "HKD", firstDue, remaining: 0, original: 12000, paidPeriods: 2,
    history:[{kind:"payment", number:1, date:firstDue, principal:6000, interest:1800, balance:6000},
      {kind:"payment", number:2, date:"2020-02-29", principal:6000, interest:1200, balance:0}], rows:[]}];
  await settle();
  const row = assetContentOf(find(e => e.props["aria-label"] === `${name}详情`));
  assert.match(contents(row), /\[贷款\].*今日还款.*已结清/);
  assert.match(descendants(row).find(e => e.props.class === 'asset-row-hint').props.title, /已结清.*日历参考/);
  const balanceLine = descendants(row).find(e => e.props.class === "asset-row-balance");
  assert.equal(contents(balanceLine), "HK$0.00000");
  assert.equal(contents(balanceLine.parent.children.find(e => e.props.class === 'asset-row-secondary')), "总贷款: HK$150.00000");
  assert.doesNotMatch(contents(row), /可用额度|HK\$120\.00000/);
  s.accounts.splice(index, 1);
  s.mortgages = savedMortgages;
  await settle();
}
{
  const index = s.accounts.length, presentation = s.accountPresentationGroups;
  const name = '宽屏合成外币卡', standalone = '更名后独立人民币卡';
  const common = {...account, name, kind:'信贷', subtype:'信用卡', included:true};
  s.accounts.push({...common, id:75, currency:'GBP'}, {...common, id:73, currency:'USD'},
    {...common, id:74, currency:'HKD'}, {...common, id:76, currency:'CNY', name:standalone},
    {...account,id:7901,name:'合成外币付款端',currency:'USD',kind:'钱包',included:false});
  s.accountPresentationGroups = [[76,74,73,75]];
  await settle();
  const nameButton = find(e => e.props['aria-label'] === `${name}详情`);
  const row = assetContentOf(nameButton);
  assertAssetTitle(row, name);
  const native = assetContentOf(find(e => e.props['aria-label'] === `${standalone}详情`));
  assert.deepEqual(assetLines(native, 'asset-row-balance').map(contents), ['-¥8,900.00000']);
  assert.deepEqual(assetLines(native, 'asset-row-secondary').map(contents), ['可用额度: ¥8,102.00000']);
  assert.match(contents(native), /出账/);
  const amount = '-¥575.00000', total = '¥420.00000';
  assertCombinedCredit(row, amount, total);
  assert.doesNotMatch(contents(row), /出账|8,900|8,102/);
  const header = find(e => e.props.class === 'asset-group-toggle' && contents(e).includes('信用账户'));
  assert.match(contents(header), /信用账户 \(2\)欠款: ¥9,475\.00000/);
  const prev = mod.exports.currency.value;
  mod.exports.currency.value = 'JPY';
  await settle();
  const quota = assertCombinedCredit(row, amount, total);
  const before = writes.length;
  const mixed = [
    {...source, id:7810, book:8, date:'2024-03-04', kind:'expense', currency:'GBP', postings:[[75,-400]], note:'外币消费一'},
    {...source, id:7811, book:8, date:'2024-03-03', kind:'transfer', currency:'USD', postings:[[73,-1234],[74,9567]], note:'整卡内换端'},
    {...source, id:7812, book:8, date:'2024-03-02', kind:'income', currency:'HKD', postings:[[74,738]], note:'外币收入'},
    {...source, id:7813, book:8, date:'2024-03-05', kind:'expense', currency:'CNY', postings:[[76,-600]], note:'独立卡不进入'},
    {...source, id:7814, book:9, date:'2024-03-06', kind:'expense', currency:'GBP', postings:[[75,-600]], note:'另一本账不进入'},
    {...source, id:7815, book:8, date:'2024-03-01', time:'12:00:02', kind:'repayment', currency:'CNY', postings:[[3,-990],[74,930]], note:'合成还款备注'},
    {...source, id:7816, book:8, date:'2024-03-01', time:'12:00:01', kind:'income', currency:'HKD', postings:[[74,120]], note:'合成原始优惠'},
  ];
  s.events.push(...mixed);
  await settle();
  await clickAssetTarget(quota);
  const grouped = find(e => e.type === 'dialog' && e.props['data-credit-group'] === '8/73,74,75');
  const groupPostings = descendants(grouped).filter(e => e.type === 'button' && e.props['data-event-id']);
  assert.deepEqual(groupPostings.map(e => e.props['data-event-id']), [7810, 7811, 7812, 7815, 7816], 'one row per event, ordered by date, seconds and ID');
  assert.match(contents(groupPostings[1]), /USD.*HKD/);
  const periods = descendants(grouped).filter(e => e.type === 'details' && e.props['data-statement-date']);
  assert.deepEqual(periods.map(e => e.props['data-statement-date']), ['2024-03-24']);
  assert.equal(periods[0].children[0].props[creditPeriodScope], true);
  assert.equal(groupPostings[0].props[creditPostingScope], true);
  assert.match(contents(periods[0].children[0]), /2024年03月\s*02月24日 - 03月23日\s*账单金额: ¥21\.30000.*流出: ¥36\.00000.*流入: —/);
  assert.match(contents(groupPostings[0]), /−£4\.00000.*欠款：¥72\.00000/);
  assert.match(contents(groupPostings[0]), /分期 2\/5/);
  assert.equal(descendants(groupPostings[0]).filter(e => e.type === 'small' && contents(e) === '分期 2/5').length, 1);
  assert.ok(descendants(groupPostings[0]).some(e => e.props['data-category-path'] === '示例' && e.props.style?.backgroundColor === '#eb6755'));
  assert.doesNotMatch(contents(groupPostings[0]), /不计收支/);
  assert.match(contents(groupPostings[2]), /HK\$7\.38000—/);
  assert.match(contents(groupPostings[3]), /还款.*合成还款备注.*测试账户 ➜ .*优惠 ¥1\.09000.*\+¥9\.90000.*余额：¥0\.00000/);
  assert.match(contents(groupPostings[4]), /还款优惠.*03-01 12:00 · 还款.*\+HK\$1\.20000/);
  assert.equal(groupPostings[3].props['data-credit-tone'], 'payment');
  assert.equal(groupPostings[4].props['data-credit-tone'], 'benefit');
  const creditNav = descendants(grouped).find(e => e.type === 'header' && e.children.some(child => child.type === 'h1' && child.text === '账户详情'));
  assert.equal(creditNav?.props.class, 'credit-detail-nav', 'the real multi-currency detail uses the shared credit navigation');
  assert.ok('data-v-creditdetailnav-fixture' in creditNav.props);
  assert.deepEqual(descendants(creditNav).filter(e => e.type === 'button').map(e => e.props['aria-label']), ['返回', '记一笔']);
  const mainCard = descendants(grouped).find(e => e.props['aria-label'] === '信用账户欠款');
  const compact = descendants(grouped).find(e => e.props['aria-label'] === '当期账单');
  assert.match(contents(mainCard), /当前欠款 \(CNY\)¥575\.00.*可用额度 ¥420\.00/);
  assert.match(contents(mainCard), /分期待入账金额：¥23\.45 \(含利息：¥1\.20\)/);
  assert.match(contents(compact), /2024年03月账单 \(剩余应还\).*¥12\.30.*本期还款/);
  assert.doesNotMatch(contents(compact), /21\.30|本期金额|下期未出账|至/);
  assert.ok(!descendants(compact).some(e => e.props['data-logo']));
  const swapBill = descendants(compact).find(e => e.props['aria-label'] === '切换账单月份');
  swapBill.props.onClick();
  await settle();
  await click(e => e.type === 'button' && e.props['data-bill-month'] === '2024-02');
  assert.match(contents(compact), /2024年02月账单 \(已还清\).*¥0\.00/);
  swapBill.props.onClick();
  await settle();
  await click(e => e.type === 'button' && e.props['data-bill-month'] === '2024-03');
  assert.equal(document.activeElement === swapBill, true);
  assert.match(contents(compact), /2024年03月账单 \(剩余应还\).*¥12\.30/);
  assert.ok(!descendants(grouped).some(e => e.props['aria-label'] === '切换逐笔欠款或余额'));
  assert.ok(descendants(periods[0]).some(e => e.props.class === 'credit-day-heading' && contents(e).includes('流入: ¥9.49000')));
  await openPosting(groupPostings[1], 7811);
  history.back();
  await settle();
  assert.ok(document.activeElement === groupPostings[1]);
  assert.match(contents(await openPosting(groupPostings[4], 7816)), /合成原始优惠/);
  history.back();
  await settle();
  assert.ok(document.activeElement === groupPostings[4]);
  const pencil = descendants(grouped).find(e => e.props['aria-label'] === '调整余额');
  pencil.props.onClick({currentTarget:pencil});
  await settle();
  assert.match(contents(grouped), /选择要调整的原币余额/);
  const groupAdjustment = e => e.type === 'dialog' && e.props['aria-label'] === '余额调整';
  assert.ok(!application.all().some(groupAdjustment), 'no adjustment target is picked implicitly');
  await click(e => e.type === 'button' && contents(e) === 'GBP' && descendants(grouped).includes(e));
  const sheet = find(groupAdjustment);
  assert.ok(sheet.open);
  assert.equal(writes.length, before);
  await click(e => e.props['aria-label'] === '关闭' && descendants(sheet).includes(e));
  assert.ok(grouped.open && document.activeElement === pencil, 'cancel restores the unified detail and pencil focus');
  const back = assertCreditDetail('8/73,74,75', name, amount, total);
  back.props.onClick();
  await settle();
  assert.ok(document.activeElement === nameButton, 'wide detail restores the group heading');
  assert.equal(writes.length, before);
  assert.ok(!application.all().some(e => e.type === 'dialog' && e.props['aria-label'] === '余额调整'));
  await click(e => e.type === 'button' && contents(e) === '遮蔽金额');
  await clickAssetTarget(nameButton);
  const maskedGroup = find(isCreditDetail);
  assert.match(contents(maskedGroup), /当前欠款 \(CNY\)••••.*可用额度 ••••/);
  assert.match(contents(maskedGroup), /流出: ••••流入: ••••.*欠款：••••/);
  assert.doesNotMatch(contents(maskedGroup), /[¥$]|8\.40000|72\.00000/);
  assert.doesNotMatch(contents(maskedGroup), /575\.00000|420\.00000|21\.30000|4\.00000/);
  await click(e => e.type === 'button' && e.props['aria-label'] === '返回' && descendants(maskedGroup).includes(e));
  await click(e => e.type === 'button' && contents(e) === '显示金额');

  await clickAssetTarget(nameButton);
  const groupNode = () => find(isCreditDetail);
  const groupButton = (label, aria = false) => e => e.type === 'button' && descendants(groupNode()).includes(e) &&
    (aria ? e.props['aria-label'] === label : contents(e) === label);
  const entry = find(groupButton('记一笔', true));
  entry.props.onClick({currentTarget:entry});
  await settle();
  assert.ok(!application.all().some(e => e.props.class === 'entry-sheet'), 'no first member is chosen for a draft');
  await click(groupButton('GBP'));
  assert.equal(groupNode().open, false, 'the native form is above the suspended group');
  const chosen = find(e => e.type === 'button' && e.props['aria-label'] === '账户' && e.props.class !== 'currency-field');
  assert.equal(chosen.props.disabled, true);
  assert.match(contents(chosen), /外币卡.*GBP/);
  await click(e => e.props.class === 'entry-close');
  assert.equal(groupNode().open, true, 'returning from entry reopens the group');
  assert.ok(document.activeElement === entry, `returning from entry restores focus; got ${document.activeElement?.props['aria-label']} (${document.activeElement?.props.class})`);
  const capped = find(groupButton('本期还款'));
  assert.equal(capped.props.disabled, true, 'the CNY aggregate never becomes a guessed native repayment cap');
  const repay = find(groupButton('原币还款'));
  assert.equal(repay.props.disabled, false, 'foreign repayment retains the native currency chooser');
  repay.props.onClick({currentTarget:repay});
  await settle();
  await click(groupButton('HKD'));
  assert.equal(writes.length, before, 'opening statement repayment does not post or prefill an amount');
  const acctButton = label => e => e.type === 'button' && e.props['aria-label'] === label;
  const receiving = find(acctButton('转入账户'));
  assert.equal(receiving.props.disabled, true);
  assert.match(contents(receiving), /外币卡.*HKD/);
  assert.equal(find(acctButton('交换账户')).props.disabled, true);
  await click(acctButton('转出账户'));
  const accountPicker = find(e => e.type === 'dialog' && e.props['data-tool'] === 'account' && e.open);
  const payerRows = descendants(accountPicker).filter(e => e.props.class === 'account-row');
  assert.ok(!payerRows.some(e => /测试账户.*CNY/.test(contents(e))), 'CNY cannot fund the old per-currency group route');
  assert.ok(!payerRows.some(e => contents(e).includes(name)), 'other members cannot fund the same card');
  await click(e => payerRows.includes(e) && contents(e).includes('合成外币付款端'));
  await click(e => descendants(accountPicker).includes(e) && e.props.class === 'confirm');
  const actual = find(e => e.type === 'input' && e.parent?.props.class === 'entry-received');
  assert.equal(actual.props.value ?? '', '', 'a received amount is not auto-converted');
  await click(acctButton('7'));
  await click(acctButton('完成'));
  assert.equal(writes.length, before, 'without a real cross-currency receiving amount nothing is written');

  await click(e => e.props.class === 'entry-close');
  assert.ok(groupNode().open && document.activeElement === repay, 'returning from repayment restores focus');
  {
    const originalState = {accounts:state.accounts, events:state.events, accountPresentationGroups:state.accountPresentationGroups};
    Object.assign(state, {accounts:s.accounts, events:s.events, accountPresentationGroups:s.accountPresentationGroups});
    repay.props.onClick({currentTarget:repay});
    await settle();
    await click(groupButton('USD'));
    await click(acctButton('转出账户'));
    const picker = find(e => e.type === 'dialog' && e.props['data-tool'] === 'account' && e.open);
    await click(e => descendants(picker).includes(e) && e.props.class === 'account-row' && contents(e).includes('合成外币付款端'));
    await click(e => descendants(picker).includes(e) && e.props.class === 'confirm');
    await click(acctButton('7'));
    await click(acctButton('完成'));
    assert.equal(writes.length, before + 1);
    const {action,data} = writes.pop();
    assert.equal(action,'transfer');
    assert.deepEqual([data.account,data.to,data.currency,data.amount,data.received],[7901,73,'USD','7.00',undefined]);
    assert.deepEqual(data.assetGroupEntry,{members:[73,74,75],surface:'visible',currency:'USD',side:'to'});
    assert.ok(groupNode().open && document.activeElement === repay, 'foreign repayment returns to the same group');
    Object.assign(state, originalState);
  }
  {
    const originalState = {accounts:state.accounts, events:state.events, accountPresentationGroups:state.accountPresentationGroups};
    Object.assign(state, {accounts:s.accounts, events:s.events, accountPresentationGroups:s.accountPresentationGroups});
    const start = writes.length;
    const more = find(groupButton('更多', true));
    const editGroup = async () => {
      await click(groupButton('更多', true));
      await click(groupButton('修改账户', true));
    };
    await editGroup();
    assert.equal(groupNode().open, false);
    const form = find(e => e.props.id === 'ledger-editor-form');
    const field = label => descendants(form).find(e => e.props['aria-label'] === label);
    assert.equal(field('还款提醒').props.value, 'off');
    assert.match(contents(field('账单币种')), /人民币.*CNY/);
    assert.match(contents(form), /总信用额度4321\.00/);
    field('每月出账日').props.onChange({target:{value:'4'}});
    field('出账日账单计入当期').props.onChange({target:{checked:false}});
    field('还款日期').props.onChange({target:{value:'afterStatement'}});
    field('还款提醒').props.onChange({target:{value:'sevenAndDue'}});
    await settle();
    field('账单后天数').props.onChange({target:{value:'11'}});
    const quotaEdit = descendants(form).find(e => e.type === 'button' && contents(e).startsWith('总信用额度'));
    globalThis.MouseEvent ??= class MouseEvent {};
    quotaEdit.props.onClick({currentTarget:quotaEdit});
    await settle();
    const limitDialog = find(e => e.type === 'dialog' && e.props['aria-label'] === '总额度');
    descendants(limitDialog).find(e => e.props['aria-label'] === '金额算式').props['onUpdate:modelValue']('540.25');
    await settle();
    await click(e => descendants(limitDialog).includes(e) && e.type === 'button' && contents(e) === '完成');
    await form.props.onSubmit({preventDefault(){}});
    await settle();
    assert.equal(writes.length, start + 1);
    assert.equal(writes.at(-1).action, 'editCreditGroup');
    assert.deepEqual(writes.at(-1).data, {editVersion:1, owner:mod.exports.profileId.value, book:8,
      members:[73,74,75], surface:'visible', revision:0, limitCny:'540.25', repaymentReminderMode:'sevenAndDue',
      schedule:{statementDay:4, statementIncludesDay:false, repaymentMode:'afterStatement', repaymentOffsetDays:11}});
    assert.ok(groupNode().open && document.activeElement === more, 'saving restores the same whole-card detail');
    await editGroup();
    const reopened = find(e => e.props.id === 'ledger-editor-form');
    assert.match(contents(reopened), /总信用额度540\.25/);
    assert.equal(descendants(reopened).find(e => e.props['aria-label'] === '还款提醒').props.value, 'sevenAndDue');
    await click(e => e.props['aria-label'] === '返回' && e.parent.children.some(c => c.props.id === 'editor-title'));
    Object.assign(state, originalState);
    savedCreditGroup = undefined;
  }
  await click(groupButton('返回', true));

  let releaseProjection;
  groupProjectionDelay = new Promise(resolve => { releaseProjection = resolve; });
  await clickAssetTarget(nameButton);
  assert.ok(find(isCreditDetail).open);
  mod.exports.book.value = 9;
  await settle();
  releaseProjection();
  groupProjectionDelay = undefined;
  await settle();
  assert.ok(!application.all().some(isCreditDetail), 'a late response must not restore the group after switching books');
  mod.exports.book.value = 8;
  mod.exports.currency.value = prev;
  s.events.splice(s.events.findIndex(e => e.id === 7810), mixed.length);
  s.accounts.splice(index, 5);
  s.accountPresentationGroups = presentation;
  await settle();
}
const tab = (label) => (el) =>
  el.type === "button" &&
  contents(el).endsWith(label) &&
  String(el.parent?.props.class).includes("tabs");
await click(tab("账本"));
const updateQuery = async (text) => {
  find((e) => e.props.type === "search").props["onUpdate:modelValue"](text);
  await settle();
};
set("fuzzyAmount", false);
await updateQuery("200.5");
assert.ok(!application.all().some((e) => e.props["aria-keyshortcuts"]));
set("fuzzyAmount", true);
await settle();
assert.ok(
  contents(find((e) => e.props["aria-keyshortcuts"])).includes("fraction"),
);
set("retainSearchFilters", true);
await click(tab("资产"));
await click(tab("账本"));
assert.equal(find((e) => e.props.type === "search").value, "200.5");
set("retainSearchFilters", false);
await settle();
assert.equal(find((e) => e.props.type === "search").value, "");
set("homeButtonStyle", "inline");
set("tabOrder", ["reports", "savings", "assets", "books"]);
s.settings.savingsEnabled = false;
await settle();
const nav = find((e) => String(e.props.class).includes("bottom-tabs"));
assert.deepEqual(
  nav.children
    .filter((e) => e.type === "button" && !e.props["aria-label"])
    .map((e) => contents(e).slice(-2)),
  ["统计", "资产", "账本"],
);
assert.equal(nav.props.style["--tab-index"], 2);
await click((e) => e.props.class === "dock-entry");
await click((e) => e.props.class === "entry-close");
storage.set(storageKey, JSON.stringify({ ...prefs.value, backgroundBlur: true }));
windowEvents.dispatchEvent(Object.assign(new Event("storage"), { key: storageKey }));
for (const hidden of [true, false]) {
  document.hidden = hidden;
  for (const [target, event] of [[documentEvents, "visibilitychange"], [windowEvents, "pageshow"]]) {
    target.dispatchEvent(new Event(event));
    await settle();
    assert.ok(!document.documentElement.classList["personal-masked"]);
  }
}
// The same application switches from the wide account detail above to the
// phone account detail without loading any browser or private fixture.
mod.exports.phone.value = true;
await click(tab("资产"));
location.hash = "#assets";
const phoneAccount = find(e => e.type === "button" && e.props["aria-label"] === "测试账户详情");
assert.equal(phoneAccount.props["aria-describedby"], assertAssetTitle(assetContentOf(phoneAccount), "测试账户", "不计入"));
assert.ok(descendants(assetContentOf(phoneAccount)).some(e => e.props['data-logo'] === 'bank-icbc'));
const yenAccount = find(e => e.props["aria-label"] === "测试日元详情");
assertAssetTitle(assetContentOf(yenAccount), "测试日元");
window.scrollY = 230;
const writesBeforeDetail = writes.length;
await clickAssetTarget(descendants(assetContentOf(phoneAccount)).find(e => e.props.class === 'asset-row-balance'));
assert.ok(!application.all().some(e => e.type === "dialog" && e.props["aria-label"] === "余额调整"));
const isDetailHeader = e => e.type === "header" && e.children.some(child => child.type === "h1" && child.text === "账户详情");
const detailHeader = () => find(isDetailHeader);
const buttons = el => el.children.filter(e => e.type === "button");
assert.deepEqual(buttons(detailHeader()).map(e => e.props["aria-label"]), ["返回", "记一笔"]);
assert.ok(!application.all().some(e => e.type === "nav" && e.props["aria-label"] === "主导航"));
const moreInCard = find(e => e.type === "button" && e.props["aria-label"] === "更多" && contents(e.parent).includes("测试账户"));
assert.ok(contents(moreInCard.parent.parent).includes("账户余额 (CNY)"));
assert.equal(exclusionCount(moreInCard.parent.parent), 1, "phone detail shows saved exclusion");
assert.ok(contents(moreInCard.parent.parent).includes("-¥1,200.50000"));
assert.ok(!application.all().some(e => e.type === "button" && e.text === "调整余额"));
const mobilePosting = find(isPosting(124));
assertSubwayCircle(mobilePosting, "phone account posting");
assertPostingContext(mobilePosting, {note: "fraction", labels: ["自动"]});
window.scrollY = 72;
await openPosting(mobilePosting, 124);
history.back();
await settle();
assert.ok(!application.all().some(isTransaction));
assert.ok(document.activeElement === mobilePosting, "Back returns to the phone posting");
assert.equal(window.scrollY, 72);
await buttons(detailHeader())[1].props.onClick({ currentTarget: buttons(detailHeader())[1] });
await settle();
const assetEntrySheet = find(e => e.props["data-mode"] === "expense");
assert.match(contents(assetEntrySheet), /测试账户/);
await click(e => e.props.class === "entry-close");
assert.ok(document.activeElement === buttons(detailHeader())[1], "closing entry returns to the visible detail add button");
const pencil = find(e => e.type === "button" && e.props["aria-label"] === "调整余额");
const adjustment = () => find(e => e.type === "dialog" && e.props["aria-label"] === "余额调整");
const adjustmentInput = () => find(e => e.type === "input" && e.props["aria-label"] === "账户当前余额");
const adjustmentFinish = () => find(e => e.type === "button" && e.props["aria-label"] === "完成余额调整");
function dispatchAmountKey(panel, field, key, modifiers = {}) {
  let prevented = false;
  for (const handler of [].concat(panel.props.onKeydown)) {
    handler({target: field, key, ...modifiers, preventDefault() { prevented = true; }});
  }
  return prevented;
}
async function assertAmountKeyboard(panel, field, initial) {
  const value = () => field.value;
  assert.equal(value(), initial);
  for (const modifiers of [{ctrlKey: true}, {altKey: true}, {metaKey: true}, {isComposing: true}, {keyCode: 229}]) {
    assert.equal(dispatchAmountKey(panel, field, "Enter", modifiers), false, "modified/IME Enter must not submit");
    assert.equal(dispatchAmountKey(panel, field, "8", modifiers), false, "modified/IME digits must not edit");
  }
  assert.equal(value(), initial);
  field.setSelectionRange(0, initial.length);
  assert.equal(dispatchAmountKey(panel, field, "8"), true);
  await settle();
  assert.equal(value(), "8");
  assert.equal(field.selectionStart, 1);
  assert.ok(document.activeElement === field);
  const digit = descendants(panel).find(el => el.type === "button" && el.props["aria-label"] === "2");
  field.setSelectionRange(0, 1);
  digit.props.onClick();
  await settle();
  assert.equal(value(), "2");
  assert.equal(field.selectionStart, 1);
}
const currentPeriod = find(e => e.type === "details" && e.props.class === "account-period");
currentPeriod.props.onToggle({currentTarget: {open: false}});
window.scrollY = 350;
pencil.props.onClick({currentTarget: pencil});
await settle();
assert.equal(adjustment().open, true);
assert.ok(detailHeader(), "the actual underlying detail stays mounted");
mobilePosting.props.onClick({currentTarget: mobilePosting});
await settle();
assert.ok(!application.all().some(isTransaction), "a covered posting cannot open a second top layer");
assert.equal(currentPeriod.props.open, false);
assert.equal(adjustmentInput().props.placeholder, "请输入账户当前余额（-¥1,200.50）");
assert.equal(adjustmentInput().value, "");
assert.equal(adjustmentInput().props.inputmode, "none");
assert.equal(find(e => e.props.type === "checkbox" && e.props["aria-label"] === "将增减金额记为收支").props.checked, false);
await adjustmentFinish().props.onClick();
assert.equal(writes.length, writesBeforeDetail, "blank is not zero");
await assertAmountKeyboard(adjustment(), adjustmentInput(), "");
assert.equal(dispatchAmountKey(adjustment(), adjustmentInput(), "Delete"), true, "readonly field uses the keypad's Delete");
await settle();
assert.equal(adjustmentInput().value, "");
assert.equal(writes.length, writesBeforeDetail, "typing and modified Enter never write a balance");
const belongsTo = root => node => { for (; node; node = node.parent) if (node === root) return true; return false; };
await click(e => e.type === "button" && e.props["aria-label"] === "关闭" && belongsTo(adjustment())(e));
assert.ok(document.activeElement === pencil, "closing balance adjustment returns to its pencil");
assert.equal(window.scrollY, 350);
assert.equal(currentPeriod.props.open, false);
const textButton = label => e => e.type === "button" && contents(e) === label;
const isActionsMenu = e => e.type === "dialog" && e.props["aria-label"] === "账户操作";
async function openActionsMenu(trigger, visibility) {
  trigger.rect = {left: 338, right: 384, top: 124, bottom: 168};
  await trigger.props.onClick({currentTarget: trigger});
  await settle();
  const dialog = find(isActionsMenu);
  assert.equal(trigger.props["aria-expanded"], true);
  assert.equal(dialog.open, true);
  const rows = application.all().filter(e => e.type === "button" && e.closest("dialog") === dialog);
  assert.deepEqual(rows.map(contents), ["修改", visibility, "归档账户", "删除账户"]);
  assert.ok(document.activeElement === rows[0], 'opening menu focuses its first action');
  assert.equal(dialog.props.style.left, "88px");
  assert.equal(dialog.props.style.top, "37px");
  return dialog;
}
const visibleMenu = await openActionsMenu(moreInCard, "隐藏");
assert.equal(mobilePosting.props.disabled, true, "the account menu blocks underlying posting buttons");
mobilePosting.props.onClick({currentTarget: mobilePosting});
await settle();
assert.ok(!application.all().some(isTransaction));
assert.equal(visibleMenu.open, true);
window.innerWidth = 240;
moreInCard.rect = {left: 186, right: 224, top: 46, bottom: 90};
windowEvents.dispatchEvent(new Event("resize"));
await settle();
assert.equal(visibleMenu.props.style.left, "12px");
assert.equal(visibleMenu.props.style.width, "164px");
assert.equal(visibleMenu.props.style.top, "8px");
assert.equal(visibleMenu.props.style["--tip-y"], "60px");
moreInCard.rect = {...moreInCard.rect, top: 194, bottom: 238};
windowEvents.dispatchEvent(new Event("scroll"));
await settle();
assert.equal(visibleMenu.props.style.top, "107px");
window.innerWidth = 400;
visibleMenu.rect = {left: 12, right: 176, top: 107, bottom: 325};
visibleMenu.props.onClick({target: visibleMenu, currentTarget: visibleMenu, clientX: 200, clientY: 250});
await settle();
assert.ok(!application.all().some(isActionsMenu));
assert.ok(document.activeElement === moreInCard, 'outside click restores focus to More');
assert.equal(writes.length, writesBeforeDetail);
await openActionsMenu(moreInCard, "隐藏");
await click(textButton("归档账户"));
assert.ok(application.all().some(textButton("确认归档")));
await click(textButton("取消"));
assert.equal(writes.length, writesBeforeDetail);
const accountText = el => el.type === "comment" ? "" : [el.text, ...el.children.map(accountText)].join("").trim();
const accountEditorTitle = e => e.props.id === "editor-title" && accountText(e) === "修改账户";
const accountEditorBack = e => e.props["aria-label"] === "返回" && e.parent.children.some(accountEditorTitle);
await openActionsMenu(moreInCard, "隐藏");
await click(textButton("修改"));
assert.equal(application.all().filter(e => e.props.id === "editor-title").map(accountText).join("|"), "修改账户");
await click(accountEditorBack);
assert.ok(!application.all().some(accountEditorTitle));
assert.ok(document.activeElement === moreInCard);
assert.equal(writes.length, writesBeforeDetail);
await buttons(detailHeader())[0].props.onClick();
await settle();
assert.ok(!application.all().some(isDetailHeader));
assert.ok(document.activeElement === phoneAccount, "account detail back restores the originating row focus");
assert.equal(window.scrollY, 230);

// The asset home's own More control exposes exactly two usable destinations.
const assetMenuTrigger = () => find(e => e.type === "button" && e.props["aria-controls"] === "asset-home-menu");
const isAssetMenu = e => e.type === "dialog" && e.props.id === "asset-home-menu";
const assetMenu = () => find(isAssetMenu);
const assetMenuRows = () => buttons(assetMenu().children.find(e => e.type === "div"));
const assetRowLabel = row => row.children.filter(el => el.type !== "svg").map(contents).join("");
const openAssetMenu = async () => {
  window.innerWidth = 390;
  window.innerHeight = 844;
  assetMenuTrigger().rect = {right: 314, top: 14, bottom: 58};
  assetMenuTrigger().props.onClick();
  await settle();
  const dialog = assetMenu();
  assert.equal(dialog.open, true);
  assert.equal(assetMenuTrigger().props["aria-expanded"], true);
  assert.equal(document.activeElement === assetMenuRows()[0], true);
  assert.equal(dialog.props.style.top, "14px");
  assert.equal(dialog.props.style.left, "66px");
  assert.equal(dialog.props.style.width, "248px");
  assert.deepEqual(assetMenuRows().map(assetRowLabel), ["分组管理", "已归档账户"]);
  assert.ok(assetMenuRows().every(row => row.children.some(el => el.type === "svg" && el.props["aria-hidden"] === "true")));
};
const beforeMenuWrites = writes.length;
const homeHeader = assetMenuTrigger().parent.parent;
assert.ok(buttons(homeHeader).some(e => e.props["aria-label"] === "添加账户"));
assert.ok(buttons(assetMenuTrigger().parent).some(e => e.props["aria-label"] === "打开设置"));
await openAssetMenu();
const homeMenu = assetMenu();
homeMenu.rect = {left: 66, right: 314, top: 14, bottom: 118};
homeMenu.props.onClick({ target: homeMenu, currentTarget: homeMenu, clientX: 75, clientY: 75 });
assert.equal(assetMenu().open, true);
homeMenu.props.onClick({ target: homeMenu, currentTarget: homeMenu, clientX: 340, clientY: 250 });
await settle();
assert.equal(homeMenu.open, false);
assert.ok(!application.all().some(isAssetMenu));
assert.equal(document.activeElement === assetMenuTrigger(), true);
await openAssetMenu();
const homeMenuEscape = {key: "Escape", stopPropagation() {}, preventDefault() { this.defaultPrevented = true; }};
assetMenu().props.onKeydown(homeMenuEscape);
await settle();
assert.equal(homeMenuEscape.defaultPrevented, true);
assert.ok(!application.all().some(isAssetMenu));
await openAssetMenu();
history.back();
await settle();
assert.ok(!application.all().some(isAssetMenu));
assert.equal(assetMenuTrigger().props["aria-expanded"], false);
assert.equal(document.activeElement === assetMenuTrigger(), true);
assert.equal(location.hash, "#assets");
await click(e => e.type === "button" && e.props["aria-label"] === "打开设置");
await click(e => e.type === "button" && e.parent?.props.class === "settings-menu-group" && assetRowLabel(e) === "资产设置");
assert.ok(application.all().some(e => e.type === "button" && e.props["aria-label"] === "展示币种"));
assert.equal(location.hash, "#valuation");
history.back();
await settle();
history.back();
await settle();
assert.equal(location.hash, "#assets");

const beforeMenuAssetBooks = s.settings.assetBooks;
const menuFixtureIndex = s.accounts.length;
const menuEventIndex = s.events.length;
const archivedPhone = {id:15, assetBook:8, name:"样例归档话费", kind:"钱包", importedBadge:{type:"preset",label:"话费"},
  visible:true, included:false, currency:"CNY"};
const archivedCard = {...archivedPhone, id:18, name:"样例归档饭卡", kind:"充值账户", importedBadge:undefined,
  subtype:"饭卡", visible:false, currency:"USD"};
s.accounts.push(archivedPhone, archivedCard,
  {...account, id:19, assetBook:8, name:"样例归档钱包"},
  {...archivedPhone, id:17, assetBook:9, name:"他账本归档"},
  {...account, id:21, assetBook:8, name:"样例普通隐藏", visible:false});
s.events.push({...source, id:7015, kind:"opening", postings:[[15,2535],[18,-4280],[19,0]]},
  {...source, id:7017, book:9, kind:"opening", postings:[[15,999900]]},
  {...source, id:7018, date:"2020-02-02", currency:"USD", kind:"transfer", missingTransferSide:"out",
    gross:700, postings:[[18,700]], note:"归档前入账"},
  {...source, id:7016, date:"2020-02-04", currency:"USD", kind:"transfer", missingTransferSide:"in",
    gross:700, postings:[[18,-700]], note:"归档前转出", canEdit:true, canDelete:true, canRefund:true});
s.settings.assetBooks = {...beforeMenuAssetBooks, 8: {...beforeMenuAssetBooks?.[8], archivedAccounts:[15,17,18,19],
  folders:{...beforeMenuAssetBooks?.[8]?.folders, 自定义归档组:[19]}, groups:["充值账户", "自定义归档组"]}};
await settle();
assert.ok(!application.all().some(e => e.props["aria-label"] === `${archivedPhone.name}详情`), "excluded archived accounts stay off the ordinary list");
const archiveHomeSection = () => application.all().find(e => e.props.class === "asset-group-toggle");
await click(e => e === archiveHomeSection());
assert.equal(archiveHomeSection().props["aria-expanded"], false);
window.scrollY = 165;
await openAssetMenu();
await assetMenuRows().find(e => assetRowLabel(e) === "分组管理").props.onClick();
await settle();
const organization = () => find(e => e.type === "section" && e.props.class === "asset-organization");
assert.equal(document.activeElement?.text, "分组管理");
assert.match(contents(organization()), /测试账户/);
await click(textButton("创建分组"));
const folder = find(e => e.type === "dialog" && e.props["aria-labelledby"] === "folder-title");
assert.equal(folder.open, true);
folder.close();
await click(e => textButton("返回")(e) && e.parent.parent === organization());
assert.equal(document.activeElement === assetMenuTrigger(), true);
assert.equal(window.scrollY, 165);
await openAssetMenu();
await assetMenuRows().find(e => assetRowLabel(e) === "已归档账户").props.onClick();
await settle();
const archivePage = () => application.all().find(e => e.type === "main" && e.props.class === "archived-accounts-page");
assert.ok(archivePage(), "资产 > 更多 > 已归档账户 opens its own full page, not the management panel");
const archiveNodes = () => descendants(archivePage());
const archiveBack = e => e.type === "button" && e.props["aria-label"] === "返回" && archiveNodes().includes(e);
const archiveTitle = () => archiveNodes().find(e => e.type === "h1");
assert.ok(document.activeElement === archiveTitle());
assert.equal(contents(archiveTitle()), "已归档账户");
assert.equal(application.all().filter(e => e.type === "main" || e.type === "h1" || e.type === "header").map(e => e.type).join("|"), "main|header|h1");
assert.ok(!application.all().some(e => e.type === "nav" || ["添加账户","打开设置","更多","记一笔"].includes(e.props["aria-label"])));
assert.doesNotMatch(contents(archivePage()), /他账本归档|测试账户|样例普通隐藏|总资产|不计入|恢复/);
const archiveGroups = () => archiveNodes().filter(e => e.type === "button" && e.props["aria-controls"] && e.props["aria-expanded"] != null);
assert.deepEqual(archiveGroups().map(assetRowLabel), ["充值账户", "自定义归档组"]);
const memberList = button => archiveNodes().find(e => e.type === "ul" && e.props.id === button.props["aria-controls"]);
assert.deepEqual(archiveGroups().map(button => memberList(button)?.children.filter(e => e.type === "li").length), [2, 1]);
const archiveRow = name => archiveNodes().find(e => e.type === "button" && String(e.props.class).includes("asset-row-archive") && contents(e).includes(name));
const archiveBalance = row => descendants(row).find(e => e.props.class === "asset-row-balance");
const phoneArchiveRow = () => archiveRow(archivedPhone.name);
assertAssetTitle(assetContentOf(phoneArchiveRow()), archivedPhone.name);
assert.ok(descendants(phoneArchiveRow()).some(e => e.props["data-symbol"] === "话费" && e.children.some(child => child.type === "svg")));
assert.equal(contents(descendants(phoneArchiveRow()).find(e => e.props.class === "asset-row-type")), "话费");
assert.equal(contents(archiveBalance(phoneArchiveRow())), "¥25.35000");
assert.equal(contents(archiveBalance(archiveRow(archivedCard.name))), "$-42.80000");
assert.ok(!archiveNodes().some(e => /hidden-asset|asset-row-secondary|asset-row-hint|chevron/.test(String(e.props.class)) && e.type !== "svg"));
assert.equal(archiveNodes().filter(e => e.type === "button").length, 6, "only Back, group toggles and native row buttons are present");
assert.equal(window.scrollY, 0);
await click(e => e === archiveGroups()[0]);
assert.equal(archiveGroups()[0].props["aria-expanded"], false);
assert.equal(memberList(archiveGroups()[0]).props.hidden, true);
assert.equal(archiveGroups()[1].props["aria-expanded"], true);
await click(e => e === archiveGroups()[0]);
assert.equal(archiveGroups()[0].props["aria-expanded"], true);
assert.equal(memberList(archiveGroups()[0]).props.hidden, false);
history.back();
await settle();
assert.equal(document.activeElement === assetMenuTrigger(), true);
assert.equal(window.scrollY, 165);
const openArchive = async () => {
  await openAssetMenu();
  await click(e => assetMenuRows().includes(e) && assetRowLabel(e) === "已归档账户");
};
const archiveEye = () => find(e => e.type === "button" && e.props["aria-keyshortcuts"] === "Shift+Enter");
await archiveEye().props.onClick({detail:0});
await openArchive();
assert.deepEqual(archiveNodes().filter(e => e.props.class === "asset-row-balance").map(contents), ["••••", "••••", "••••"]);
assert.ok(!archiveNodes().some(e => /25\.35|42\.80/.test([contents(e), e.props.title, e.props["aria-label"]].join("|"))), "masked values also stay off accessible labels");
const archivedDetailSurface = () => archiveNodes().find(e => e.props.class === "archived-detail-surface");
const archiveDetailNodes = () => descendants(archivedDetailSurface());
const archiveDetailTitle = () => archiveDetailNodes().find(e => e.type === "h1");
const archiveDetailBack = e => e.type === "button" && e.props["aria-label"] === "返回" && archiveDetailNodes().includes(e);
const archivePosting = id => archiveDetailNodes().find(e => e.type === "button" && e.props["data-event-id"] === id);
const openArchivePosting = async id => {
  const row = archivePosting(id);
  assert.ok(row);
  row.props.onClick({currentTarget:row});
  await settle();
};
const archiveBill = () => application.all().find(e => isTransaction(e) && e.open);
await clickAssetTarget(archiveBalance(archiveRow(archivedCard.name)));
assert.equal(archiveDetailTitle()?.text, "账户详情", "clicking the archived balance opens account detail, not a restore prompt");
assert.match(contents(archivedDetailSurface()), /••••/);
assert.doesNotMatch(contents(archivedDetailSurface()), /42\.80|35\.80|7\.00/);
await openArchivePosting(7016);
assert.ok(archiveBill());
assert.match(contents(archiveBill()), /••••/);
assert.doesNotMatch(contents(archiveBill()), /42\.80|35\.80|7\.00/);
history.back();
await settle();
await click(archiveDetailBack);
await click(archiveBack);
assert.equal(archiveEye().props["aria-label"], "显示金额");
await archiveEye().props.onClick({detail:0});
await openArchive();

await click(e => e === archiveGroups()[1]);
window.scrollY = 110;
const archiveDialog = () => archiveNodes().find(e => e.props.class === "archived-account-action" && e.open);
const archiveMoreButton = () => archiveDetailNodes().find(e => textButton("更多")(e));
const archiveBubble = () => archiveNodes().find(e => String(e.props.class).split(" ").includes("anchored-action-menu") && e.open);
const archiveMenuButton = text => e => textButton(text)(e) && !!archiveBubble() && descendants(archiveBubble()).includes(e);
const openArchiveMenu = async (rect = {left:322, right:378, top:92, bottom:120}) => {
  archiveMoreButton().rect = rect;
  await click(e => e === archiveMoreButton());
};
const pickArchiveAction = async label => { await openArchiveMenu(); await click(archiveMenuButton(label)); };
const archiveActionButton = text => e => textButton(text)(e) && !!archiveDialog() && descendants(archiveDialog()).includes(e);
await clickAssetTarget(archiveBalance(phoneArchiveRow()));
assert.equal(contents(archiveDetailTitle()), "账户详情");
assert.ok(document.activeElement === archiveDetailTitle());
assert.ok(!archiveDialog());
assert.match(contents(archivedDetailSurface()), /样例归档话费.*账户余额 \(CNY\).*25\.35000/);
assert.ok(archiveDetailNodes().some(e => e.props["data-symbol"] === "话费"));
const blockedArchiveControls = archiveDetailNodes().filter(e => e.type === "button" &&
  (['记一笔', '调整余额'].includes(e.props['aria-label']) || textButton("充值")(e)));
assert.equal(blockedArchiveControls.length, 3);
for (const control of blockedArchiveControls) {
  assert.equal(control.props.disabled, true);
  await control.props.onClick({currentTarget:control}); // must be blocked even at the handler boundary
}
await settle();
assert.ok(!application.all().some(e => e.props.id === "editor-title"));
assert.equal(writes.length, beforeMenuWrites);
await openArchiveMenu();
assert.ok(archiveBubble(), "More anchors the three account actions instead of opening a confirmation");
assert.deepEqual(descendants(archiveBubble()).filter(e => e.type === "button").map(contents), ["修改", "取消归档", "删除账户"]);
assert.ok(document.activeElement === find(archiveMenuButton("修改")));
assert.equal(archiveBubble().props.style.width, "240px");
assert.equal(archiveBubble().props.style.left, "72px");
assert.ok(!archiveDialog());
const bubble = archiveBubble();
bubble.rect = {left:72, right:312, top:8, bottom:200};
bubble.props.onClick({target:bubble, currentTarget:bubble, clientX:350, clientY:190});
await settle();
assert.ok(!archiveBubble() && document.activeElement === archiveMoreButton());
const archiveOriginalWidth = window.innerWidth;
window.innerWidth = 280;
await openArchiveMenu({left:90,right:138,top:90,bottom:118});
assert.match(String(archiveBubble().props.class), /archive-action-below/);
assert.equal(archiveBubble().props.style.width, "240px");
assert.equal(archiveBubble().props.style.left, "12px");
history.back();
await settle();
window.innerWidth = archiveOriginalWidth;
assert.ok(!archiveBubble() && document.activeElement === archiveMoreButton());
await pickArchiveAction("修改");
const archivedEditor = () => application.all().find(e => e.props["aria-labelledby"] === "editor-title" && e.props.role === "dialog");
const archivedEditorNodes = () => descendants(archivedEditor());
const archiveEditBack = e => archivedEditorNodes().includes(e) && e.type === "button" && e.props["aria-label"] === "返回";
assert.match(contents(archivedEditor()), /修改账户.*账户名称.*账户备注/);
assert.ok(!archivedEditorNodes().some(e => (e.type === "button" && /余额调整|贷款金额|总额度/.test(contents(e))) || e.props["aria-label"] === "归属账本"));
await click(archiveEditBack);
assert.ok(!archivedEditor() && document.activeElement === archiveMoreButton());
await pickArchiveAction("修改");
const editArchivedName = archivedEditorNodes().find(e => e.props["aria-label"] === "名称");
editArchivedName.props["onUpdate:modelValue"]("合成话费新名");
archiveEditResponse = ({ data }) => {
  const stored = s.accounts.find(a => a.id === data.id);
  stored.name = data.name;
  return {ok:true, json:async () => ({id:data.id})};
};
try {
  await archivedEditorNodes().find(e => e.type === "form").props.onSubmit({preventDefault(){}});
  await settle();
  assert.ok(!archivedEditor() && document.activeElement === archiveMoreButton());
  assert.equal(writes.length, beforeMenuWrites + 1);
  const {action, data} = writes.pop();
  assert.equal(action, "editAccount");
  assert.deepEqual(data, {editVersion:1, owner:7, book:8, id:15, name:"合成话费新名", note:"", included:false});
  assert.ok(s.settings.assetBooks[8].archivedAccounts.includes(15));
  assert.match(contents(archivedDetailSurface()), /合成话费新名.*25\.35000/);
  s.accounts.find(a => a.id === 15).name = "样例归档话费";
  await settle();
} finally { archiveEditResponse = undefined; }
await pickArchiveAction("取消归档");
assert.ok(topLayer.at(-1) === archiveDialog());
assert.match(contents(archiveDialog()), /确认恢复账户.*样例归档话费/);
assert.ok(document.activeElement === find(archiveActionButton("取消")));
assert.deepEqual(descendants(archiveDialog()).filter(e => e.type === "button").map(contents), ["取消", "确认恢复"]);
await click(archiveActionButton("取消"));
assert.ok(!archiveDialog() && document.activeElement === archiveMoreButton());
await click(archiveDetailBack);
assert.ok(!archivedDetailSurface() && document.activeElement === phoneArchiveRow());
assert.equal(window.scrollY, 110);
assert.equal(archiveGroups()[1].props["aria-expanded"], false);
for (const key of ["Enter", "Space"]) {
  // Native buttons deliver one detail=0 click for either keyboard activation.
  const row = phoneArchiveRow();
  assert.equal(row.props.type, "button");
  await row.props.onClick({target:row, currentTarget:row, detail:0});
  await settle();
  assert.equal(contents(archiveDetailTitle()), "账户详情", key);
  assert.ok(!archiveDialog());
  history.back();
  await settle();
  assert.ok(document.activeElement === phoneArchiveRow());
}
for (const target of [row => descendants(row).find(e => e.props["data-symbol"] === "话费"),
  row => descendants(row).find(e => String(e.props.class).includes("asset-list-name")), row => row]) {
  await clickAssetTarget(target(phoneArchiveRow()));
  assert.equal(contents(archiveDetailTitle()), "账户详情");
  history.back();
  await settle();
}

{
  // Actual App -> archived list -> account row -> detail. Supply raw events
  // out of presentation order; App must calculate the resulting balances.
  const {account: phone, source, events, binding} = openingFixture(book.value);
  const saved = s.historicalAccountOpenings;
  const prefs = s.settings.assetBooks[book.value];
  const archiveIds = prefs.archivedAccounts;
  const writeCount = writes.length;
  s.accounts.push(source, phone);
  s.events.push(...events);
  prefs.archivedAccounts = [...archiveIds, phone.id];
  s.historicalAccountOpenings = [binding];
  set("minimumDecimals", 2);
  await settle();
  await clickAssetTarget(archiveBalance(archiveRow(phone.name)));
  assert.equal(contents(archiveDetailTitle()), "账户详情");
  await assertOpeningView({all:archiveDetailNodes, descendants, contents, settle});
  const disallowed = archiveDetailNodes().filter(e => e.type === "button" &&
    (['记一笔', '调整余额'].includes(e.props['aria-label']) || textButton("充值")(e)));
  assert.equal(disallowed.length, 3);
  for (const control of disallowed) {
    assert.equal(control.props.disabled, true);
    await control.props.onClick({currentTarget:control});
  }
  await openArchivePosting(927);
  assert.match(contents(archiveBill()), /保留通讯备注.*对账夹具/);
  assert.doesNotMatch(contents(archiveBill()), /原优惠：|（元数据）/);
  await click(e => archiveBill() && descendants(archiveBill()).includes(e) && transactionClose(e));
  assert.ok(document.activeElement === archivePosting(927));
  assert.equal(s.events.find(e => e.id === 927).note, "保留通讯备注\n原优惠：1.25（元数据）");
  assert.equal(writes.length, writeCount);
  await click(archiveDetailBack);
  assert.ok(document.activeElement === archiveRow(phone.name));
  s.historicalAccountOpenings = saved;
  prefs.archivedAccounts = archiveIds;
  s.events.splice(-events.length, events.length);
  s.accounts.splice(-2, 2);
  set("minimumDecimals", 5);
  await settle();
  console.log("Archived opening: actual detail and original transaction, frozen postings, two tie orders, monthly flows and archived write guards passed.");
}

// This account was hidden before being archived. Its own full history is reachable.
await clickAssetTarget(archiveRow(archivedCard.name));
assert.match(contents(archivedDetailSurface()), /样例归档饭卡.*账户余额 \(USD\).*-\$42\.80000/);
const archivedMonths = () => archiveDetailNodes().filter(e => e.type === "details" && e.props.class === "account-period");
assert.deepEqual(archivedMonths().map(e => e.props.open), [true,false]);
assert.match(contents(archivedMonths()[0]), /2020年 02月.*02月01日 - 02月29日.*2 笔.*流出:.*7\.00000.*流入.*7\.00000/);
assert.match(contents(archivePosting(7016)), /02-04.*样例归档饭卡 → \[外部账户\].*归档前转出.*test.*余额 -\$42\.80000/);
assert.match(contents(archivePosting(7018)), /\[外部账户\] → 样例归档饭卡.*归档前入账.*余额 -\$35\.80000/);
archivedMonths()[1].props.onToggle({currentTarget:{open:true}});
window.scrollY = 91;
await openArchivePosting(7016);
assert.ok(topLayer.at(-1) === archiveBill());
assert.match(contents(archiveBill()), /账单详情.*归档前转出.*1 张/);
assert.equal(contents(descendants(archiveBill()).find(e => e.props["data-transfer-account"] === "in")), "未指定账户");
const archivedImages = descendants(archiveBill()).find(e => e.props["data-bill-field"] === "图片");
await archivedImages.props.onClick({currentTarget: archivedImages});
await settle();
const imagePanel = topLayer.at(-1);
assert.equal(imagePanel.props["aria-label"], "图片");
assert.match(contents(imagePanel), /合成凭证/);
assert.ok(!descendants(imagePanel).some(e => e.type === "input" || e.props["aria-label"] === "删除 合成凭证"));
history.back();
await settle();
assert.ok(!imagePanel.open && archiveBill()?.open && document.activeElement === archivedImages);
await archivedImages.props.onClick({currentTarget: archivedImages});
await settle();
imagePanel.props.onCancel({ stopPropagation() {}, preventDefault() {} });
await settle();
assert.ok(!imagePanel.open && archiveBill()?.open && document.activeElement === archivedImages);
assert.ok(!descendants(archiveBill()).some(e => e.props["data-bill-action"] || e.type === "input"));
assert.ok(descendants(archiveBill()).filter(e => e.props.role === "switch").every(e => e.props.disabled));
await click(e => archiveBill() && descendants(archiveBill()).includes(e) && transactionClose(e));
assert.ok(!archiveBill() && document.activeElement === archivePosting(7016));
assert.deepEqual(archivedMonths().map(e => e.props.open), [true,true]);
assert.equal(window.scrollY, 91);
// A late refresh can withdraw a bill even with its image sheet on top.
const beforeArchivedRead = historyStack.length;
await openArchivePosting(7018);
await clickBillControl(el => el.props["data-bill-field"] === "图片");
const withdrawnImages = topLayer.at(-1);
assert.equal(withdrawnImages.props["aria-label"], "图片");
const archivedInIndex = s.events.findIndex(e => e.id === 7018);
const [archivedInBefore] = s.events.splice(archivedInIndex, 1);
await settle();
assert.ok(!archiveBill() && !archivePosting(7018) && !withdrawnImages.open);
assert.equal(historyStack.length, beforeArchivedRead);
assert.equal(contents(archiveDetailTitle()), "账户详情");
assert.match(contents(archivedDetailSurface()), /流水不存在或当前不可查看/);
s.events.splice(archivedInIndex, 0, archivedInBefore);
await settle();
assert.equal(writes.length, beforeMenuWrites);
await openArchiveMenu();
const actionEscape = {key:"Escape", stopPropagation(){this.stopped = true;}, preventDefault(){this.prevented = true;}};
archiveBubble().props.onKeydown(actionEscape);
await settle();
assert.ok(actionEscape.stopped && actionEscape.prevented);
assert.ok(!archiveDialog() && document.activeElement === archiveMoreButton());
await pickArchiveAction("删除账户");
assert.match(contents(archiveDialog()), /确认删除账户.*样例归档饭卡/);
assert.equal(writes.length, beforeMenuWrites);
await click(archiveActionButton("取消"));
assert.ok(!archiveDialog() && document.activeElement === archiveMoreButton());
assert.equal(writes.length, beforeMenuWrites);
await pickArchiveAction("删除账户");
archiveDeleteResponse = () => ({ok:false, status:400, json:async () => ({error:"账户已有流水，无法删除"})});
try {
  await click(archiveActionButton("确认删除"));
  const rejected = writes.pop();
  assert.equal(rejected.action, "assetPreferences");
  assert.deepEqual(rejected.data, {owner:7, book:8, changes:{organize:{operation:"deleteArchived", account:18}}});
  assert.match(contents(archiveDialog()), /删除失败.*已有流水/);
  assert.ok(s.settings.assetBooks[8].archivedAccounts.includes(18));
  assert.equal(s.events.find(e => e.id === 7016).postings[0][0], 18);
  await click(archiveActionButton("取消"));
} finally { archiveDeleteResponse = undefined; }
await pickArchiveAction("取消归档");
history.back();
await settle();
assert.ok(archivedDetailSurface() && !archiveDialog() && document.activeElement === archiveMoreButton());
assert.equal(writes.length, beforeMenuWrites);
await pickArchiveAction("取消归档");
const savedArchive = s.settings.assetBooks[8];
// Acknowledge a request but leave the archive state intact: keep the same
// idempotency key for a retry and do not report success until state readback.
await click(archiveActionButton("确认恢复"));
assert.match(contents(archiveDialog()), /尚未读回恢复结果/);
assert.ok(archivedDetailSurface());
assert.equal(writes.length, beforeMenuWrites + 1);
const archiveRetryKey = writes.pop().key;
let finishArchiveRestore;
archiveRestoreResponse = ({ data }) => new Promise(resolve => {
  finishArchiveRestore = () => {
    savedArchive.archivedAccounts = savedArchive.archivedAccounts.filter(id => id !== data.changes.organize.account);
    resolve({ok:true, json:async () => ({id:42})});
  };
});
try {
  const confirm = find(archiveActionButton("确认恢复"));
  const accepted = confirm.props.onClick();
  await confirm.props.onClick();
  await settle();
  assert.equal(writes.length, beforeMenuWrites + 1, "double activation still submits exactly one restore");
  assert.equal(archiveDialog().props["aria-busy"], true);
  const {action, data, key} = writes.at(-1);
  assert.equal(action, "assetPreferences");
  assert.ok(key);
  assert.equal(key, archiveRetryKey);
  assert.deepEqual(data, {book:8, owner:7, changes:{organize:{operation:"restore", account:18}}});
  finishArchiveRestore();
  await accepted;
  await settle();
  assert.ok(!archiveDialog() && !archiveRow(archivedCard.name));
  assert.ok(document.activeElement === archiveTitle(), "focus has a stable fallback after deleting the originating row from this list");
  assert.deepEqual(s.settings.assetBooks[8].archivedAccounts, [15,17,19]);
  assert.equal(s.accounts.find(a => a.id === 18).visible, false);
  assert.equal(s.accounts.find(a => a.id === 18).included, false);
  assert.equal(s.events[menuEventIndex].postings.find(([id]) => id === 18)?.[1], -4280);
  writes.pop();
} finally { archiveRestoreResponse = undefined; }
await click(archiveBack);
assert.equal(window.scrollY, 165);
assert.ok(document.activeElement === assetMenuTrigger());
assert.equal(archiveHomeSection().props["aria-expanded"], false);
await click(e => e === archiveHomeSection());

const hiddenMenuEye = archiveEye();
hiddenMenuEye.props.onKeydown({key:"Enter", shiftKey:true, preventDefault(){}});
await settle();
const hiddenFromMenu = find(e => e.type === "dialog" && e.props["aria-labelledby"] === "hidden-assets-title");
assert.equal(hiddenFromMenu.open, true);
assert.match(contents(hiddenFromMenu), /样例普通隐藏/);
assert.match(contents(hiddenFromMenu), /样例归档饭卡/, "a restored hidden account returns to its prior list");
await clickAssetTarget(descendants(hiddenFromMenu).find(e => e.props["aria-label"] === `${archivedCard.name}详情`));
assert.ok(descendants(hiddenFromMenu).some(e => e.props["aria-label"] === "记一笔" && e.props.disabled === false));
assert.ok(descendants(hiddenFromMenu).some(e => textButton("充值")(e) && e.props.disabled === false));
history.back();
await settle();
assert.doesNotMatch(contents(hiddenFromMenu), /样例归档话费|样例归档钱包|他账本归档/);
history.back();
await settle();
assert.equal(hiddenFromMenu.open, false);

// The existing tablet More destination reuses the standalone page and returns
// to the actual wide trigger without replacing the ordinary asset panes.
const beforeArchiveViewport = [globalThis.innerWidth, globalThis.innerHeight];
mod.exports.phone.value = false;
mod.exports.tablet.value = true;
globalThis.innerWidth = 1180;
globalThis.innerHeight = 820;
await settle();
const tabletMore = () => find(e => e.type === "button" && e.props.class === "asset-more");
tabletMore().rect = {left:400, right:444, top:48, bottom:92};
await tabletMore().props.onClick({currentTarget:tabletMore()});
await settle();
await click(e => textButton("归档")(e) && e.parent?.props.class === "popover");
assert.ok(archivePage() && !application.all().some(e => e.props.class === "ipad-rail"));
assert.equal(contents(archiveBalance(phoneArchiveRow())), "¥25.35000");
await clickAssetTarget(phoneArchiveRow());
assert.equal(contents(archiveDetailTitle()), "账户详情", "wide route opens the same archive detail");
await click(archiveDetailBack);
assert.ok(document.activeElement === phoneArchiveRow());
// If refreshed preferences no longer contain this archive, return to its list.
await clickAssetTarget(phoneArchiveRow());
const archiveBeforeRemoval = savedArchive.archivedAccounts;
savedArchive.archivedAccounts = archiveBeforeRemoval.filter(id => id !== archivedPhone.id);
await settle();
assert.ok(!archivedDetailSurface() && !phoneArchiveRow());
assert.ok(document.activeElement === archiveTitle());
savedArchive.archivedAccounts = archiveBeforeRemoval;
await settle();
await click(archiveBack);
assert.ok(document.activeElement === tabletMore());
assert.ok(application.all().some(e => e.props.class === "ipad-rail"));
mod.exports.tablet.value = false;
mod.exports.phone.value = true;
[globalThis.innerWidth, globalThis.innerHeight] = beforeArchiveViewport;
await settle();
savedArchive.archivedAccounts = [];
await openArchive();
assert.match(contents(archivePage()), /暂无归档账户/);
assert.equal(archiveGroups().length, 0);
await click(archiveBack);
const archiveTypeIndex = s.accounts.length;
const archiveTypeEvents = s.events.length;
{
  const name = '合成归档外币卡';
  const assignments = s.accountPresentationGroups;
  const common = {...account, name, kind:'信贷', subtype:'信用卡'};
  s.accounts.push({...common, id:73, currency:'USD'}, {...common, id:74, currency:'HKD'},
    {...common, id:75, currency:'GBP'}, {...common, id:76, name:'合成独立人民币卡'});
  s.accountPresentationGroups = [[73,74,75,76]];
  savedArchive.archivedAccounts = [73,74,75,76];
  s.events.push({...source, id:7811, kind:'transfer', date:'2024-03-03', currency:'USD', postings:[[73,-1234],[74,9567]], canDelete:true});
  const archiveWrites = writes.length;
  await openArchive();
  assert.equal(archiveNodes().filter(e => e.type === 'button' && e.props['aria-label'] === `${name}详情`).length, 1);
  const row = archiveRow(name);
  await clickAssetTarget(archiveBalance(row));
  const panel = find(isCreditDetail);
  assert.equal(panel.props['data-credit-surface'], 'archive');
  assert.equal(panel.props['data-credit-group'], '8/73,74,75');
  assert.ok(!descendants(panel).some(el => el.props['aria-label'] === '记一笔' || (el.type === 'button' && contents(el) === '还款')));
  const archivedPosting = find(isPosting(7811));
  archivedPosting.props.onClick({currentTarget:archivedPosting});
  await settle();
  const archivedTransaction = find(isTransaction);
  assert.ok(archivedTransaction.open && topLayer.at(-1) === archivedTransaction);
  assert.ok(!descendants(archivedTransaction).some(el => el.type === 'button' && /复制账单|更正流水|删除流水/.test(`${contents(el)}${el.props['aria-label']}`)));
  history.back();
  await settle();
  assert.equal(document.activeElement?.props['data-event-id'], 7811);
  const manage = descendants(panel).find(e => e.props['aria-label'] === '管理归档');
  manage.props.onClick({currentTarget:manage});
  await settle();
  await click(el => descendants(panel).includes(el) && el.type === 'button' && contents(el) === 'HKD');
  assert.match(contents(find(e => e.props.class === 'archive-group-management')), /管理归档记录.*HKD/);
  assert.ok(archiveBubble());
  history.back();
  await settle();
  assert.ok(panel.open && document.activeElement?.props['aria-label'] === '管理归档');
  history.back();
  await settle();
  assert.ok(document.activeElement === row);
  assert.equal(writes.length, archiveWrites);
  await click(archiveBack);
  s.accounts.splice(archiveTypeIndex, 4);
  s.events.splice(archiveTypeEvents, 1);
  s.accountPresentationGroups = assignments;
}
s.accounts.push({...account, id:7100, name:"合成归档信用卡", kind:"信贷", subtype:"信用卡"},
  {...account, id:7101, name:"合成归档贷款", kind:"借入", subtype:"贷款"});
s.events.push({...source, id:7100, kind:"opening", postings:[[7100,-2500]]},
  {...source, id:7101, kind:"opening", postings:[[7101,-3700]]});
savedArchive.archivedAccounts = [15,17,19,7100,7101];
await openArchive();
await clickAssetTarget(archiveRow("合成归档信用卡"));
assert.match(contents(archivedDetailSurface()), /合成归档信用卡.*账户余额 \(CNY\).*-¥25\.00.*本期还款/);
assert.ok(archivePosting(7100));
assert.ok(archiveMoreButton());
await openArchiveMenu();
assert.ok(archiveBubble());
history.back();
await settle();
await click(archiveDetailBack);
await clickAssetTarget(archiveRow("合成归档贷款"));
assert.match(contents(archivedDetailSurface()), /合成归档贷款.*账户余额 \(CNY\).*-¥37\.00.*剩余未还/);
assert.ok(archivePosting(7101));
const archivedPlan = archiveDetailNodes().find(e => e.props["aria-label"] === "查看贷款计划");
assert.ok(archivedPlan);
archivedPlan.props.onClick({currentTarget:archivedPlan});
await settle();
assert.equal(contents(archiveDetailTitle()), "贷款计划");
assert.ok(!archiveDetailNodes().some(e => e.props["aria-label"] === "编辑贷款设置"));
await click(archiveDetailBack);
assert.ok(document.activeElement?.props["aria-label"] === "查看贷款计划");
await click(archiveDetailBack);
const emptyArchiveId = 7102;
s.accounts.push({id:emptyArchiveId, assetBook:8, visible:true, included:false, name:"合成未用账户", kind:"钱包", currency:"CNY"});
savedArchive.archivedAccounts.push(emptyArchiveId);
await settle();
await clickAssetTarget(archiveRow("合成未用账户"));
await pickArchiveAction("删除账户");
archiveDeleteResponse = ({data}) => {
  const id = data.changes.organize.account;
  s.accounts.splice(s.accounts.findIndex(a => a.id === id), 1);
  savedArchive.archivedAccounts = savedArchive.archivedAccounts.filter(a => a !== id);
  return {ok:true, json:async () => ({id})};
};
try {
  await click(archiveActionButton("确认删除"));
  assert.equal(writes.pop().data.changes.organize.account, emptyArchiveId);
  assert.ok(!archiveDialog() && !archivedDetailSurface() && !archiveRow("合成未用账户"));
  assert.ok(document.activeElement === archiveTitle());
} finally { archiveDeleteResponse = undefined; }
await click(archiveBack);
s.accounts.splice(archiveTypeIndex);
s.events.splice(archiveTypeEvents);
savedArchive.archivedAccounts = [15, 17, 19];
await openArchive();
await clickAssetTarget(phoneArchiveRow());
const archiveBeforeSwitch = history.state;
book.value = 9;
await settle();
assert.ok(!archivePage() && !archiveBill());
book.value = 8;
await settle();
// Old history in the original book must not resurrect a previous detail.
windowEvents.dispatchEvent(new PopStateEvent(archiveBeforeSwitch));
await settle();
assert.ok(!archivePage() && !archiveBill());
history.go(-2);
await settle();
assert.equal(writes.length, beforeMenuWrites);
console.log("Asset archive: isolated phone/tablet page, native balances/mask, group collapse, focus/history, one restore and hidden-list separation passed.");
s.accounts.splice(menuFixtureIndex, 5);
s.events.splice(menuEventIndex, 4);
s.settings.assetBooks = beforeMenuAssetBooks;
window.innerWidth = 400;
window.innerHeight = 800;

// Imported, visible, excluded, single-currency wallets follow the actual ordinary
// page, not the hidden page or a name-based special case. A true placeholder is
// still filtered by the existing book projection.
const historicalFixtureIndex = s.accounts.length;
const historicalName = "合成历史转账对账长账户名称".repeat(6);
const hiddenHistoricalName = "合成已隐藏历史转账账户";
const historical = {...account, kind: "钱包", source_id: 74000, included: false};
s.accounts.push({...historical, id: 80, name: historicalName},
  {...historical, id: 81, name: hiddenHistoricalName, visible: false},
  {...historical, id: 82, name: "合成不可用占位账户", placeholder: true});
await settle();
const historyAccount = find(e => e.props["aria-label"] === `${historicalName}详情`);
assertAssetTitle(assetContentOf(historyAccount), historicalName, "不计入");
assert.ok(!application.all().some(e => e.props["aria-label"] === "合成不可用占位账户详情"));

s.accounts.push({...account, id: 16, name: "样例隐藏", currency: "USD", visible: false});
const assetEye = () => find(e => e.type === "button" && e.props["aria-keyshortcuts"] === "Shift+Enter");
const hiddenAssetDialog = () => find(e => e.type === "dialog" && e.props["aria-labelledby"] === "hidden-assets-title");
let eye = assetEye();
let hiddenDialog = hiddenAssetDialog();

// Only the summary gets a placeholder; no balance, credit limit or associated
// tooltip/description survives in the account list. A hold must not unmask it.
const creditAccount = {...account, id: 27, name: "样例卡 4321", kind: "信贷", subtype: "信用卡", included: false,
  accountDisplay: {repaymentDay: 15}};
s.accounts.push(creditAccount, {...creditAccount, id: 28, currency: "USD", included: true},
  {...creditAccount, id: 30, name: '隐藏信用样例', visible:false, included:true},
  {...creditAccount, id: 31, name: '信用溢缴样例', included:true},
  {...creditAccount, id: 32, name: '仅外账本信用样例', assetBook:9, included:true});
s.accountPresentationGroups = [[27, 28]];
await settle();
const summaries = () => {
  const card = eye.parent.parent;
  return [card.children.find(e => e.type === "strong"),
    ...card.children.find(e => e.props.class === "submetrics").children
      .flatMap(e => e.children.filter(child => child.type === "b")),
    ...application.all().filter(e => e.props.class === "asset-loan-amount")];
};
const metricsBefore = summaries().map(metricText);
assert.equal(metricsBefore.length, 5);
assert.ok(metricsBefore.every(text => /^¥ -?\d/.test(text)), metricsBefore.join(" | "));
const groups = () => application.all().filter(e => e.props.class === "asset-group-toggle");
const groupLabels = () => groups().map(group => contents(group.children.find(e => e.props.class === "asset-group-label")));
const labelsBefore = groupLabels();
const group = groups().find(e => contents(e).includes("信用账户"));
assert.ok(group);
assert.match(contents(group), /信用账户 \(2\)欠款: ¥2,050\.00000/);
const otherBookCredit = s.accounts.find(a => a.id === 32);
otherBookCredit.assetBook = 8;
await settle();
assert.match(contents(group), /信用账户 \(3\)欠款: 缺少汇率/);
otherBookCredit.assetBook = 9;
await settle();
assert.match(contents(group), /信用账户 \(2\)欠款: ¥2,050\.00000/);
group.props.onClick();
await settle();
assert.equal(group.props["aria-expanded"], false);
const amountNodes = () => application.all().filter(e =>
  ["asset-group-total", "asset-row-balance"].includes(e.props.class));
const originalAmounts = amountNodes().map(contents);
assert.ok(originalAmounts.includes("JPY -1,200.00000"));
const creditGroup = find(e => e.props["aria-label"] === "样例卡 4321详情");
const creditRow = assetContentOf(creditGroup);
const creditBadge = assertAssetTitle(creditRow, "样例卡 4321", "CNY 不计入");
assert.equal(creditGroup.props["aria-describedby"], creditBadge);
assertCombinedCredit(creditRow);
assert.ok(!application.all().some(e => e.props['aria-label'] === '样例卡 4321 USD详情'));
const eyeStrokeCount = () => eye.children.find(e => e.type === "svg").children.filter(e => e.type === "path").length;
const openEyePaths = eyeStrokeCount();
const press = {
  currentTarget: eye, pointerId: 1, clientX: 50, clientY: 50, button: 0,
  isPrimary: true, preventDefault() {},
};
eye.contains = el => el === eye;
document.elementFromPoint = () => eye;
function tapEye() {
  eye.props.onPointerdown(press);
  eye.props.onPointerup(press);
  eye.props.onClick({detail: 1});
}
const writesBeforeMask = writes.length;
tapEye();
await settle();
assert.equal(eye.props["aria-label"], "显示金额");
assert.equal(eyeStrokeCount(), openEyePaths + 1);
assert.equal(summaries().map(metricText).join("|"), "* * *|* * *|* * *|* * *|* * *");
assert.equal(amountNodes().length, 0);
assert.equal(groupLabels().join("|"), labelsBefore.join("|"));
assert.equal(group.props["aria-expanded"], false);
assert.ok(groups().every(e => e.children.some(child => child.type === "svg")));
assert.match(contents(creditRow), /样例卡 4321/);
assert.match(contents(creditRow), /还款/);
assert.match(contents(creditRow), /不计入/);
assert.doesNotMatch(contents(creditRow), /可用额度|1,234\.56|2,550\.00|[•*]/);
assert.ok(!application.all().some(e => String(e.props["aria-describedby"] ?? "").includes("-balance-")));
assert.ok(!application.all().some(e => ["title", "aria-label", "aria-description"].some(key =>
  /1,200\.5|1,234\.56|2,550\.00|87,654|98,765/.test(String(e.props[key] ?? "")))));

const {setTimeout: realTimeout, clearTimeout: realClearTimeout} = window;
let hold;
window.setTimeout = (cb, delay) => delay === 550 ? (hold = cb, -1) : realTimeout(cb, delay);
window.clearTimeout = timer => { if (timer !== -1) realClearTimeout(timer); };
try {
  eye.props.onPointerdown(press);
  assert.equal(typeof hold, "function");
  hold();
  eye.props.onPointerup(press);
  eye.props.onClick({detail: 1});
  await settle();
  assert.equal(hiddenDialog.open, true);
  assert.equal(eye.props["aria-label"], "显示金额");
  assert.match(contents(hiddenDialog), /••••/);
  const hiddenCreditHeader = descendants(hiddenDialog).find(e => e.props.class === 'asset-group-toggle' && contents(e).includes('信用账户'));
  assert.equal(contents(hiddenCreditHeader.children.find(e => e.props.class === 'asset-group-label')), '信用账户 (1)');
  assert.ok(!hiddenCreditHeader.children.some(e => e.props.class === 'asset-group-total'));
  const hiddenAccount = find(e => e.props["aria-label"] === "样例隐藏详情");
  assert.equal(hiddenAccount.props["aria-describedby"], assertAssetTitle(assetContentOf(hiddenAccount), "样例隐藏", "不计入"));
  assert.ok(descendants(assetContentOf(hiddenAccount)).some(e => e.props['data-logo'] === 'bank-icbc'));
  const historyInHidden = descendants(hiddenDialog).find(e => e.props["aria-label"] === `${hiddenHistoricalName}详情`);
  assert.ok(historyInHidden, "hidden history fixture goes through the real hidden-assets entry");
  assertAssetTitle(assetContentOf(historyInHidden), hiddenHistoricalName, "不计入");
  assert.ok(!descendants(hiddenDialog).some(e => e.props["aria-label"] === `${historicalName}详情`));
} finally {
  window.setTimeout = realTimeout;
  window.clearTimeout = realClearTimeout;
}
history.back();
await settle();
assert.equal(hiddenDialog.open, false);
assert.equal(document.activeElement === eye, true);
assert.equal(eye.props["aria-label"], "显示金额");
tapEye();
await settle();
assert.equal(eye.props["aria-label"], "遮蔽金额");
assert.equal(eyeStrokeCount(), openEyePaths);
assert.equal(summaries().map(metricText).join("|"), metricsBefore.join("|"));
assert.equal(amountNodes().map(contents).join("|"), originalAmounts.join("|"));
assertCombinedCredit(creditRow);
assert.equal(writes.length, writesBeforeMask);
group.props.onClick();
await settle();
const groupedQuota = assertCombinedCredit(creditRow);
await clickAssetTarget(groupedQuota);
assert.equal(descendants(find(isCreditDetail)).filter(e => e.props['aria-label'] === '信用账户欠款').length, 1);
assert.doesNotMatch(contents(creditRow), /请选择账户币种/);
const creditBack = assertCreditDetail('8/27,28', '样例卡 4321', '-¥2,550.00000', '¥1,234.56000');
assert.ok(!application.all().some(e => e.type === 'dialog' && e.props['aria-label'] === '余额调整'));
{
  const dialog = find(e => e.props['data-credit-group'] === '8/27,28');
  const more = descendants(dialog).find(e => e.props['aria-label'] === '更多');
  more.props.onClick();
  await settle();
  const edit = descendants(dialog).find(e => e.props['aria-label'] === '修改账户');
  assert.ok(edit, 'the unified account has one edit entry');
  edit.props.onClick({currentTarget:edit});
  await settle();
  const form = find(e => e.props.id === 'ledger-editor-form');
  assert.match(contents(form), /样例卡 4321|账单币种/);
  assert.match(contents(form), /当前欠款.*总信用额度.*账单日.*还款日期.*出账日账单计入当期.*还款提醒.*提醒时间.*账单币种.*人民币.*计入总资产/);
  assert.ok(!descendants(form).some(e => e.props['aria-label'] === '调整余额'));
  const reminder = descendants(form).find(e => e.type === 'select' && e.props['aria-label'] === '还款提醒');
  assert.ok(reminder);
  reminder.props.onChange({target:{value:'sevenAndDue'}});
  await settle();
  assert.equal(reminder.props.value, 'sevenAndDue');
  const editorBack = find(e => e.props['aria-label'] === '返回' && e.parent.children.some(c => c.props.id === 'editor-title'));
  editorBack.props.onClick();
  await settle();
  assert.ok(!application.all().some(e => e.props.id === 'ledger-editor-form'));
  assert.equal(document.activeElement === more, true);
}
creditBack.props.onClick();
await settle();
assert.equal(writes.length, writesBeforeMask);
assert.ok(document.activeElement === creditGroup);
eye = assetEye();
hiddenDialog = hiddenAssetDialog();
{
  const members = s.accounts.filter(a => [27,28].includes(a.id));
  for (const a of members) a.visible = false;
  eye.props.onKeydown({key:"Enter", shiftKey:true, preventDefault(){}});
  await settle();
  assert.equal(hiddenDialog.open, true);
  const heading = descendants(hiddenDialog).find(e => e.props['aria-label'] === '样例卡 4321详情');
  const row = assetContentOf(heading);
  assertAssetTitle(row, '样例卡 4321', 'CNY 不计入');
  await clickAssetTarget(assertCombinedCredit(row));
  const back = assertCreditDetail('8/27,28', '样例卡 4321', '-¥2,550.00000', '¥1,234.56000');
  assert.ok(!application.all().some(e => e.type === 'dialog' && e.props['aria-label'] === '余额调整'));
  back.props.onClick();
  await settle();
  assert.ok(document.activeElement === heading);
  history.back();
  await settle();
  assert.equal(hiddenDialog.open, false);
  assert.equal(writes.length, writesBeforeMask);
}
console.log("Wide, phone and hidden assets: one CNY quota, masked amounts, renamed sibling exclusion, and one group destination passed.");
delete document.elementFromPoint;
s.accounts.splice(historicalFixtureIndex, 3);
s.accounts.splice(s.accounts.findIndex(a => a.id === creditAccount.id), 5);
s.accounts.push({...account, id: 17, name: "样例隐藏", currency: "JPY", visible: false, included: true});
state.accountPresentationGroups = s.accountPresentationGroups = [[16, 17]];
await settle();
assert.ok(!application.all().some(e => e.props["aria-label"]?.startsWith("样例隐藏")), "hidden accounts stay off the ordinary list");

eye.props.onKeydown({key: "Enter", shiftKey: true, preventDefault() {}});
await settle();
assert.equal(hiddenDialog.open, true);
hiddenDialog.scrollTop = 120;
const hiddenButton = find(e => e.type === "button" && e.props["aria-label"] === "样例隐藏 USD详情");
const hiddenHeading = find(e => e.props["aria-label"] === "样例隐藏 账户组详情");
const hiddenBadge = assertAssetTitle(assetContentOf(hiddenHeading), "样例隐藏", "USD 不计入");
assert.ok(descendants(assetContentOf(hiddenHeading)).some(e => e.props['data-logo'] === 'bank-icbc'));
assert.equal(hiddenButton.props["aria-describedby"], hiddenBadge);
assert.equal(find(e => e.props["aria-label"] === "样例隐藏 JPY详情").props["aria-describedby"], undefined);
hiddenButton.props.onClick({currentTarget: hiddenButton});
await settle();
const addHidden = buttons(detailHeader())[1];
assert.match(contents(find(e => e.props.class === "account-balance-card")), /账户余额 \(USD\).*\$0\.00000/);
assert.ok(descendants(find(e => e.props.class === "account-balance-card")).some(e => e.props['data-logo'] === 'bank-icbc'));
assert.equal(exclusionCount(find(e => e.props.class === "account-balance-card")), 1, "hidden detail shows saved exclusion");
assert.equal(addHidden.props.disabled, false, "hiding an account does not disable its detail entry");
addHidden.props.onClick({currentTarget: addHidden});
await settle();
assert.equal(hiddenDialog.open, false);
const hiddenEntry = find(e => e.props["data-mode"] === "expense");
assert.match(contents(hiddenEntry), /样例隐藏/);
await click(e => e.type === "button" && String(e.text).trim() === "2" && descendants(hiddenEntry).includes(e));
await click(e => e.props["aria-label"] === "完成");
assert.equal(writes.length, writesBeforeDetail + 1);
const hiddenWrite = writes.pop();
assert.equal(hiddenWrite.action, "expense");
assert.equal(hiddenWrite.data.account, 16);
assert.equal(hiddenWrite.data.book, 8);
assert.equal(hiddenWrite.data.currency, "USD");
assert.equal(hiddenWrite.data.amount, "2.00");
assert.equal(s.accounts.find(a => a.id === 16).visible, false);
assert.notEqual(s.settings.assetBooks?.[8]?.chooseHidden, true);
assert.equal(hiddenDialog.open, true);
assert.ok(document.activeElement === addHidden, "closing entry returns focus to the hidden detail add button");
assert.equal(writes.length, writesBeforeDetail);

// The regular picker and default account respect discovery preferences, even
// when opened from an explicitly bound detail. Archive always wins.
s.accounts.push({...account, id: 29, name: "选择器归档样本"});
s.settings.assetBooks = {8: {chooseHidden: false, byCategory: false, expense: 16, archivedAccounts: [29]}};
assert.equal(mod.exports.recommended(8, "expense", "示例"), undefined);
addHidden.props.onClick({currentTarget: addHidden});
await settle();
await click(e => e.type === "button" && e.props["aria-label"] === "账户");
const picker = find(e => e.type === "dialog" && e.props["data-tool"] === "account");
const choiceRows = () => descendants(picker).filter(e => e.props.class === "account-row").map(contents);
assert.ok(choiceRows().some(text => text.includes("测试账户")));
assert.ok(choiceRows().every(text => !text.includes("样例隐藏")));
s.settings.assetBooks[8].chooseHidden = true;
await settle();
assert.equal(choiceRows().filter(text => text.includes("样例隐藏")).length, 2);
assert.ok(choiceRows().every(text => !text.includes("选择器归档样本")));
assert.equal(mod.exports.recommended(8, "expense", "示例"), 16);
s.settings.assetBooks[8].expense = 29;
assert.equal(mod.exports.recommended(8, "expense", "示例"), undefined);
await click(e => e.props["aria-label"] === "取消" && descendants(picker).includes(e));
await click(e => e.props.class === "entry-close");
assert.equal(hiddenDialog.open, true);
s.accounts.splice(s.accounts.findIndex(a => a.id === 29), 1);
const hiddenPencil = find(e => e.type === "button" && e.props["aria-label"] === "调整余额");
s.settings.assetBooks = {8: {chooseHidden: false}};
await settle();
hiddenDialog.scrollTop = 260;
hiddenPencil.props.onClick({currentTarget: hiddenPencil});
await settle();
assert.equal(hiddenDialog.open, true);
assert.equal(adjustment().open, true);
assert.ok(topLayer.at(-2) === hiddenDialog && topLayer.at(-1) === adjustment());
assert.equal(adjustmentInput().props.placeholder, "请输入账户当前余额（$0.00）");
assert.equal(find(e => e.props.type === "checkbox" && e.props["aria-label"] === "将增减金额记为收支").props.disabled, false);
history.back();
await settle();
assert.equal(hiddenDialog.open, true);
assert.equal(hiddenDialog.scrollTop, 260);
assert.equal(history.state.hiddenAssetId, 16);
assert.ok(document.activeElement === hiddenPencil);
assert.equal(writes.length, writesBeforeDetail);
const hiddenTransfer = {...source, id:126, date:"2023-06-01", kind:"transfer", note:"合成换汇", confirmedRate:"0.146341",
  rateTarget:"USD", postings:[[3,-8200],[16,1200]], income:0, expense:0};
const hiddenHistorical = {...source, id:128, date:"2022-01-01", note:"合成历史支出", canEdit:false,
  canDelete:false, canRefund:false, postings:[[16,-390]], currency:"USD"};
const loan = {...account, id:18, kind:"借出", name:"合成借出", visible:false};
const repayment = {...source, id:127, date:"2023-06-03", kind:"repayment", note:"合成还款", canEdit:false,
  postings:[[18,-1000],[16,1000]], income:0, expense:0};
s.accounts.push(loan);
s.events.push(hiddenTransfer, hiddenHistorical, repayment);
await settle();
const hiddenPeriod = descendants(hiddenDialog).filter(el => el.type === "details").at(-1);
assert.equal(hiddenPeriod.props.open, false);
hiddenPeriod.open = true;
hiddenPeriod.props.onToggle({currentTarget:hiddenPeriod});
await settle();
const oldPosting = find(isPosting(128));
assert.deepEqual(tagChips(descendants(oldPosting)), ["#test"], "hidden historical expense keeps its tag");
hiddenDialog.scrollTop = 173;
const oldDetail = await openPosting(oldPosting, 128);
assert.ok(topLayer.at(-2) === hiddenDialog, "the account dialog remains underneath the transaction");
assert.equal(hiddenDialog.open, true);
assert.match(contents(oldDetail), /合成历史支出/);
assert.doesNotMatch(contents(oldDetail), /更正流水|删除流水|登记退款|复制账单/);
const detailEscape = {key:"Escape", stopPropagation() { this.stopped = true; }};
oldDetail.props.onKeydown(detailEscape);
assert.equal(detailEscape.stopped, true, "Escape is not sent to the app or the lower dialog");
const cancel = {preventDefault() { this.defaultPrevented = true; }};
oldDetail.props.onCancel(cancel);
await settle();
assert.ok(cancel.defaultPrevented, "Escape prevents the modal's default close before app history is consumed");
assert.ok(topLayer.at(-1) === hiddenDialog, "Escape returns to the account dialog");
assert.equal(hiddenDialog.scrollTop, 173);
assert.equal(hiddenPeriod.props.open, true);
assert.ok(document.activeElement === oldPosting, "Escape restores the old posting's focus");
assert.ok(!application.all().some(isTransaction));
assert.equal(s.accounts.find(a => a.id === 16).visible, false);

const hiddenPosting = find(isPosting(126));
assert.deepEqual(tagChips(descendants(hiddenPosting)), ["#test"], "hidden cross-currency transfer keeps its tag");
assertPostingContext(hiddenPosting, {route: "测试账户 → 样例隐藏", note: hiddenTransfer.note, labels: ["不计收支"]});
const hiddenTransaction = await openPosting(hiddenPosting, 126);
assert.match(contents(hiddenTransaction), /人民币 \(CNY\).*测试账户.*样例隐藏.*\$12\.00.*USD.*合成换汇/);
const hiddenEdit = descendants(hiddenTransaction).find(e => e.props["data-bill-action"] === "correct");
await hiddenEdit.props.onClick({currentTarget: hiddenEdit});
await settle();
assert.equal(hiddenDialog.open, false, "an explicitly chosen editor is not left behind the native modal");
mod.exports.phone.value = false;
await settle();
assert.ok(application.all().includes(hiddenDialog) && application.all().includes(hiddenTransaction), "resizing preserves the suspended hidden parent and bill");
await click(e => e.props.class === "entry-close");
assert.ok(topLayer.at(-1) === hiddenTransaction && topLayer.at(-2) === hiddenDialog);
assert.ok(document.activeElement === hiddenEdit, "closing the editor restores the transaction action focus");
await click(transactionClose);
assert.ok(topLayer.at(-1) === hiddenDialog);
assert.ok(document.activeElement === hiddenPosting, "closing the receipt restores the account row focus");
mod.exports.phone.value = true;
await settle();
assert.equal(hiddenDialog.scrollTop, 173);
assert.equal(hiddenPeriod.props.open, true);
assert.equal(writes.length, writesBeforeDetail);

// A refresh removes access while the old posting is open; do not leave a duplicate Back step.
const historyBeforeWithdrawal = historyStack.length;
const openedBeforeWithdrawal = await openPosting(find(isPosting(128)), 128);
const wrongIndex = s.events.findIndex(e => e.id === 128);
s.events[wrongIndex] = {...hiddenHistorical, book:9, note:"其他账本交易"};
await settle();
assert.equal(openedBeforeWithdrawal.open, false);
assert.ok(!application.all().some(isTransaction));
assert.equal(historyStack.length, historyBeforeWithdrawal, "the unavailable transaction releases its history layer");
assert.ok(topLayer.at(-1) === hiddenDialog);
assert.equal(hiddenDialog.scrollTop, 173);
assert.ok(descendants(hiddenDialog).some(el => el.props.role === "alert" && contents(el) === "流水不存在或当前不可查看"));
// The same handler must also reject the prior stale row when clicked.
oldPosting.props.onClick({currentTarget: oldPosting});
await settle();
assert.ok(!application.all().some(isTransaction));
assert.equal(writes.length, writesBeforeDetail);
const hiddenMore = find(e => e.type === "button" && e.props["aria-label"] === "更多" && contents(e.parent).includes("样例隐藏"));
const hiddenMenu = await openActionsMenu(hiddenMore, "取消隐藏");
assert.ok(hiddenMenu.parent.closest("dialog") === hiddenDialog, "menu opens within the hidden detail's native modal");
const escape = {key:"Escape", preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }};
hiddenMenu.props.onKeydown(escape);
await settle();
assert.ok(escape.prevented && escape.stopped);
assert.ok(!application.all().some(isActionsMenu));
assert.equal(hiddenDialog.open, true);
assert.ok(document.activeElement === hiddenMore, 'Escape restores focus to hidden detail More');
assert.equal(writes.length, writesBeforeDetail);
await openActionsMenu(hiddenMore, "取消隐藏");
await click(textButton("修改"));
assert.ok(application.all().some(accountEditorTitle));
assert.equal(hiddenDialog.open, false);
history.back();
await settle();
assert.ok(!application.all().some(accountEditorTitle));
assert.equal(hiddenDialog.open, true);
assert.equal(document.activeElement === hiddenMore, true);
assert.equal(writes.length, writesBeforeDetail);
await openActionsMenu(hiddenMore, "取消隐藏");
await click(textButton("删除账户"));
assert.equal(writes.length, writesBeforeDetail);
await click(textButton("确认删除"));
assert.deepEqual(writes.at(-1).data.changes.organize, {operation: "delete", account: 16});
assert.ok(application.all().some(e => e.props.role === "alert" && contents(e) === "已有流水，不能删除账户"));
await click(textButton("取消"));
assert.ok(document.activeElement === hiddenMore, "cancel restores focus to the card's More button");
buttons(detailHeader())[0].props.onClick();
await settle();
assert.equal(hiddenDialog.open, true);
assert.equal(hiddenDialog.scrollTop, 120);
assert.ok(document.activeElement === hiddenButton, "returning to hidden assets restores its originating row focus");
const otherCurrency = find(el => el.props["aria-label"] === "样例隐藏 JPY详情");
otherCurrency.props.onClick({currentTarget: otherCurrency});
await settle();
assert.match(contents(hiddenDialog), /账户余额 \(JPY\)/);
assert.ok(!descendants(hiddenDialog).some(isPosting(126)), "a grouped account may not borrow another currency's posting");
buttons(detailHeader())[0].props.onClick();
await settle();

s.accounts.push({...account, ...fixtureRevolving, id: 29, name: "合成隐藏信用", visible: false});
const creditEvents = [
  {...source, id:271, kind:"expense", date:"2023-07-31", currency:"USD", postings:[[29,-1025]], expense:1025},
  {...source, id:272, kind:"expense", date:"2023-08-30", currency:"USD", postings:[[29,-1875]], expense:1875},
  {...source, id:273, kind:"transfer", date:"2023-08-31", currency:"USD", postings:[[5,-2900],[29,2900]], expense:0},
  {...source, id:274, kind:"expense", date:"2023-09-12", currency:"USD", postings:[[29,-720]], expense:720},
];
s.events.push(...creditEvents);
await settle();
const hiddenCreditRow = find(e => e.props["aria-label"] === "合成隐藏信用详情");
hiddenCreditRow.props.onClick({currentTarget: hiddenCreditRow});
await settle();
const hiddenCreditDebt = descendants(hiddenDialog).find(e => e.props["aria-label"] === "信用账户欠款");
assert.match(contents(hiddenCreditDebt), /当前欠款 \(USD\)\$7\.20.*可用额度 292\.80.*出账日 18天后出账/);
assert.doesNotMatch(contents(hiddenCreditDebt), /-\$7|\[其他信用\]/);
const revolvingMore = descendants(hiddenCreditDebt).find(e => e.props["aria-label"] === "更多");
const revolvingMenu = await openActionsMenu(revolvingMore, "取消隐藏");
revolvingMenu.props.onKeydown({key:"Escape", preventDefault() {}, stopPropagation() {}});
await settle();
assert.ok(document.activeElement === revolvingMore, "revolving More uses the actual hidden account menu");
const hiddenStatement = () => descendants(hiddenDialog).find(e => e.props["aria-label"] === "当期账单");
const chooseStatement = async key => {
  descendants(hiddenStatement()).find(e => e.props["aria-label"] === '切换账单月份').props.onClick();
  await settle();
  await click(e => e.type === 'button' && e.props['data-bill-month'] === key);
};
assert.match(contents(hiddenStatement()), /2023年09月账单.*已还清.*\$0\.00/);
assert.equal(descendants(hiddenStatement()).find(textButton("本期还款")).props.disabled, true);
await chooseStatement("2023-08");
assert.match(contents(hiddenStatement()), /2023年08月账单.*已还清.*\$0\.00/);
assert.equal(descendants(hiddenStatement()).find(textButton("本期还款")).props.disabled, true);
await chooseStatement("2023-09");
const byStatement = key => descendants(hiddenDialog).find(e => e.props["data-statement-date"] === key);
const augustCreditFlow = byStatement("2023-08-31");
const septemberCreditFlow = byStatement("2023-09-30");
assert.match(contents(augustCreditFlow), /2023年08月\s*07月31日 - 08月30日.*账单金额: \$29\.00000.*流出: \$29\.00000.*流入: \$0\.00000/);
assert.match(contents(septemberCreditFlow.children[0]), /2023年09月.*账单金额: 未出账/);
assert.doesNotMatch(contents(septemberCreditFlow.children[0]), /账单金额: 未出账\s*\$/);
assert.ok(descendants(augustCreditFlow).some(isPosting(271)) && descendants(augustCreditFlow).some(isPosting(272)));
assert.ok(!descendants(augustCreditFlow).some(isPosting(273)) && descendants(septemberCreditFlow).some(isPosting(273)));
assert.deepEqual(tagChips(descendants(descendants(septemberCreditFlow).find(isPosting(273)))), ["#test"], "credit statement repayment row uses the saved tag");
assert.equal(augustCreditFlow.type, "details");
assert.equal(descendants(augustCreditFlow).filter(e => e.props.class === "credit-day-heading").length, 2);
assert.equal(septemberCreditFlow.props.open, true);
assert.equal(augustCreditFlow.props.open, false);
const expenseDay = descendants(augustCreditFlow).find(e => e.props.class === "credit-day-heading");
assert.match(contents(expenseDay), /08-30 星期三.*流出:/);
assert.doesNotMatch(contents(expenseDay), /流入:/);
augustCreditFlow.props.onToggle({currentTarget:{open:true}});
await settle();
assert.equal(augustCreditFlow.props.open, true);
const creditExpense = descendants(augustCreditFlow).find(isPosting(271));
assert.deepEqual(tagChips(descendants(creditExpense)), ["#test"], "historical credit statement expense uses the saved tag");
assert.match(contents(creditExpense), /-\$10\.25000.*欠款：/);
const creditExpenseDetail = await openPosting(creditExpense, 271);
assert.deepEqual(tagChips(descendants(creditExpenseDetail)), ["#test"]);
await click(transactionClose);
augustCreditFlow.props.onToggle({currentTarget:{open:false}});
await settle();
assert.equal(augustCreditFlow.props.open, false);
const beforeOpenRepayment = writes.length;
const repayHidden = descendants(hiddenCreditDebt).find(textButton("还款"));
assert.ok(repayHidden && !repayHidden.props.disabled);
repayHidden.props.onClick({currentTarget: repayHidden});
await settle();
assert.equal(writes.length, beforeOpenRepayment, "opening the current bill repayment does not post money");
const repayEntry = find(e => e.props["data-mode"] === "transfer");
assert.match(contents(descendants(repayEntry).find(e => e.props["aria-label"] === "转入账户")), /合成隐藏信用/);
await click(e => e.props["aria-label"] === "转出账户" && descendants(repayEntry).includes(e));
const repayPicker = find(e => e.type === "dialog" && e.props["data-tool"] === "account");
await click(e => e.props.class === "account-row" && descendants(repayPicker).includes(e) && /测试账户.*USD/.test(contents(e)));
await click(e => e.props.class === "confirm" && descendants(repayPicker).includes(e));
await click(e => e.type === "button" && String(e.text).trim() === "2" && descendants(repayEntry).includes(e));
await click(e => e.props["aria-label"] === "完成");
assert.equal(writes.length, writesBeforeDetail + 2);
const repaymentWrite = writes.pop();
assert.equal(repaymentWrite.action, "transfer");
assert.equal(repaymentWrite.data.account, 5);
assert.equal(repaymentWrite.data.to, 29);
assert.equal(hiddenDialog.open, true);
buttons(detailHeader())[0].props.onClick();
await settle();
s.accounts.splice(s.accounts.findIndex(a => a.id === 29), 1);
for (const receipt of creditEvents) s.events.splice(s.events.findIndex(e => e.id === receipt.id), 1);
history.back();
await settle();
assert.equal(hiddenDialog.open, false);

assert.equal(writes.length, writesBeforeDetail + 1); // Earlier explicit synthetic delete confirmation.
// The same revolving account and real repayment trigger work on both standard surfaces.
s.accounts.push({...account, ...fixtureRevolving, id:39, name:"合成普通信用"});
await settle();
for (const isPhone of [true, false]) {
  mod.exports.phone.value = isPhone;
  await settle();
  const row = find(e => e.props["aria-label"] === "合成普通信用详情");
  row.props.onClick({currentTarget:row});
  await settle();
  const top = find(e => e.props["aria-label"] === "信用账户欠款");
  assert.match(contents(top), /合成普通信用.*当前欠款 \(USD\)/);
  assert.ok('data-v-creditdetailnav-fixture' in detailHeader().props, 'phone and wide use the same scoped header');
  const pay = descendants(top).find(textButton("还款"));
  assert.ok(pay && !pay.props.disabled);
  const balancePencil = descendants(top).find(e => e.props["aria-label"] === "调整余额");
  balancePencil.props.onClick({currentTarget:balancePencil});
  await settle();
  assert.ok(adjustment().open, "revolving pencil opens the shared balance editor");
  await click(e => e.type === "button" && e.props["aria-label"] === "关闭" && belongsTo(adjustment())(e));
  assert.ok(document.activeElement === balancePencil);
  s.settings.assetBooks[8].repayment = false;
  await settle();
  assert.ok(!descendants(top).some(textButton("还款")));
  pay.props.onClick({currentTarget:pay});
  await settle();
  assert.ok(!application.all().some(e => e.props["data-mode"] === "transfer"), "stale action respects preference");
  s.settings.assetBooks[8].repayment = true;
  await settle();
  const currentPay = descendants(top).find(textButton("还款"));
  currentPay.props.onClick({currentTarget:currentPay});
  await settle();
  const form = find(e => e.props["data-mode"] === "transfer");
  assert.match(contents(descendants(form).find(e => e.props["aria-label"] === "转入账户")), /合成普通信用/);
  await click(e => e.props.class === "entry-close");
  if (isPhone) {
    const bill = find(e => e.props['aria-label'] === '当期账单');
    assert.match(contents(bill), /2027年01月账单 \(剩余应还\).*\$7\.40/);
    assert.match(contents(top), /当前欠款 \(USD\)\$11\.20/);
    const capButton = descendants(bill).find(textButton('本期还款'));
    assert.equal(capButton.props.disabled, false, 'issued carry remains actionable after the heading rolls');
    capButton.props.onClick({currentTarget:capButton});
    await settle();
    const sheet = find(e => e.props['data-mode'] === 'transfer');
    const inside = label => e => e.props['aria-label'] === label && descendants(sheet).includes(e);
    assert.equal(find(inside('转入账户')).props.disabled, true);
    const beforeCap = writes.length;
    await click(inside('转出账户'));
    const picker = find(e => e.type === 'dialog' && e.props['data-tool'] === 'account' && e.open);
    await click(e => e.props.class === 'account-row' && descendants(picker).includes(e) && /测试账户.*USD/.test(contents(e)));
    await click(e => e.props.class === 'confirm' && descendants(picker).includes(e));
    await click(inside('8'));
    await click(inside('完成'));
    assert.equal(writes.length, beforeCap, 'overpaying the USD bill never sends a write');
    assert.ok(descendants(sheet).some(e => e.props.role === 'alert' && contents(e).includes('不能超过该账单剩余应还')));
    await click(e => e.props.class === 'entry-close' && descendants(sheet).includes(e));
    assert.equal(document.activeElement === capButton, true);
    buttons(detailHeader())[0].props.onClick();
    await settle();
  }
}
s.accounts.splice(s.accounts.findIndex(a => a.id === 39), 1);
mod.exports.phone.value = true;
await settle();
{
  s.accounts.push({...account, id:77, name:'未有流水的合成花呗', kind:'信贷', subtype:'蚂蚁花呗', balance:0});
  await settle();
  await clickAssetTarget(find(e => e.props['aria-label'] === '未有流水的合成花呗详情'));
  const summary = find(e => e.props['aria-label'] === '信用账户欠款');
  assert.match(contents(summary), /当前欠款 \(CNY\).*¥0\.00.*出账日 今日出账/);
  const emptyBill = find(e => e.props['aria-label'] === '当期账单');
  assert.match(contents(emptyBill), /2024年12月账单.*已还清.*¥0\.00/);
  assert.ok(descendants(emptyBill).find(textButton('本期还款')).props.disabled);
  assert.ok(application.all().some(e => e.props.role === 'status' && contents(e) === '暂无交易'));
  buttons(detailHeader())[0].props.onClick();
  await settle();
  s.accounts.splice(s.accounts.findIndex(a => a.id === 77), 1);
  await settle();
}
assert.equal(writes.length, writesBeforeDetail + 1);
console.log("Revolving credit: original-currency debt, cross-month postings, statement navigation, hidden/mobile/wide repayment and preference gates passed.");
{
  // Both non-legacy and old API shapes reach the real summary from the same detail.
  const day = '2026-12-22';
  const configured = [
    [{statementDay:28, repaymentDay:15}, '出账日 6天后出账', '2026年12月', 120000, 'CNY'],
    [{statementDay:28, repaymentDay:15}, '出账日 6天后出账', '2026年12月', 0, 'CNY'],
    [{statementDay:2, repaymentMode:'afterStatement', repaymentOffsetDays:20}, '还款日 今日还款', '2026年12月', 8500, 'CNY'],
    [{statementDay:20, repaymentDay:14}, '还款日 23天后还款', '2026年12月', 300, 'CNY'],
    [{statementDay:20, repaymentDay:14}, '还款日 23天后还款', '2026年12月', 0, 'USD'],
    [{statementDay:12, repaymentDay:21}, '出账日 21天后出账', '2027年01月', 125000, 'CNY'],
    [{statementDay:10, repaymentMode:'afterStatement', repaymentOffsetDays:5}, '出账日 19天后出账', '2027年01月', 50, 'CNY'],
  ];
  for (const [schedule, hint, label, balance, currency] of configured) {
    const old = {statementDate:'2026-07-10', repaymentDate:'2026-07-19', start:'2026-06-11', end:'2026-07-10', total:900, remaining:250, hasCharges:true};
    const future = {...old, statementDate:'2027-03-10', start:'2027-02-11', end:'2027-03-10', remaining:5555555};
    const render = mount(mod.exports.AccountDetail, {account:{...account, ...fixtureRevolving, id:86901, name:'合成旧接口贷记卡0042',
      currency, accountDisplay:schedule}, flows:{}, display:() => '', credit:{debt:balance, available:100000, statementAsOf:day,
      statements:{[future.statementDate]:future, ...(balance ? {[old.statementDate]:old} : {})}}, showSigns:true, mobile:true, repay:true});
    try {
      const card = render.all().find(e => e.props['aria-label'] === '信用账户欠款');
      const bill = render.all().find(e => e.props['aria-label'] === '当期账单');
      assert.ok(contents(card).includes(hint));
      assert.ok(contents(bill).includes(`${label}账单`));
      assert.doesNotMatch(contents(bill), /55,555\.55|2027年03月/);
      assert.ok(render.all().some(e => e.props.role === 'status' && contents(e) === '暂无交易'));
    } finally { render.unmount(); }
  }
}
const beforeLoans = writes.length;
s.settings.assetBooks[8].hiddenBills = true;
await settle();
// Returning from a management panel mounts a fresh asset list.
const visibleHomeAccount = find(e => e.type === "button" && e.props["aria-label"] === "测试账户详情");
await visibleHomeAccount.props.onClick({currentTarget: visibleHomeAccount});
await settle();
const visiblePosting = find(isPosting(126));
assert.deepEqual(tagChips(descendants(visiblePosting)), ["#test"], "the other transfer leg uses the same tag");
assertPostingContext(visiblePosting, {route: "测试账户 → 样例隐藏", note: hiddenTransfer.note, labels: ["不计收支"]});
const visibleLeg = await openPosting(visiblePosting, 126);
assert.deepEqual(tagChips(descendants(visibleLeg)), tagChips(descendants(hiddenTransaction)), "both currencies use the same event, not separate postings");
assert.match(contents(visibleLeg), /账单详情.*测试账户.*样例隐藏/);
await click(transactionClose);
await buttons(detailHeader())[0].props.onClick();
await settle();
s.settings.assetBooks[8].hiddenBills = false;
eye.props.onClick({detail:0});
await settle();
await click(el => el.props["aria-label"] === "借出管理");
await click(el => el.props["aria-label"] === "合成借出详情" && String(el.props.class).includes("loan-row-content"));
const loanPosting = find(isPosting(127));
assert.deepEqual(tagChips(descendants(loanPosting)), ["#test"], "loan repayment keeps its tag");
assertPostingContext(loanPosting, {route: "合成借出 → 样例隐藏", note: repayment.note, labels: ["不计收支"]});
const loanTransaction = await openPosting(loanPosting, 127);
assert.match(contents(loanTransaction), /金额••••.*合成借出.*样例隐藏.*转入金额••••.*合成还款/);
assert.ok(descendants(loanTransaction).filter(e => e.props["data-bill-field"] === "金额").every(e => e.type !== "button"));
history.back();
await settle();
assert.ok(!application.all().some(isTransaction));
assert.ok(location.hash.endsWith("/account/18"));
assert.ok(document.activeElement === loanPosting, "Back returns to the loan posting");
assert.equal(writes.length, beforeLoans);

location.hash = "#claims";
windowEvents.dispatchEvent(new Event("hashchange"));
await settle();
assert.deepEqual(tagChips(descendants(find(el => el.props.class === "bill" && contents(el).includes("样例报销")))), ["#test"], "reimbursement summary displays the original transaction's tag");
await click(el => el.type === "button" && el.props.class === "bill" && contents(el).includes("样例报销"));
for (const id of [128, 9999]) {
  const entry = find(el => el.type === "button" && el.props["data-receipt-event"] === id);
  entry.props.onClick({currentTarget: entry});
  await settle();
  assert.ok(!application.all().some(isTransaction));
  assert.ok(application.all().some(el => el.props.role === "alert" && contents(el).includes("流水不存在或当前不可查看")));
}
const claimSource = find(textButton("原账单"));
claimSource.props.onClick({currentTarget: claimSource});
await settle();
const originalBill = find(isTransaction);
assert.match(contents(originalBill), /账单详情.*样例备注/);
assert.deepEqual(tagChips(descendants(originalBill)), ["#test"]);
await click(transactionClose);
assert.ok(document.activeElement === claimSource);
assert.equal(writes.length, beforeLoans);

// An explicitly selected foreign-currency member is the only write target.
// The aggregate remains just a presentation row (its FX data is unrelated).
state.accountPresentationGroups = [[3, 5]];
state.events.push({...source, id: 129, currency: "USD", postings: [[5, 725]]});
state.catalogs[8].income = {工资: {name: "工资", parent: "", icon: "", order: 0}};
location.hash = "#assets";
windowEvents.dispatchEvent(new Event("hashchange"));
await mod.exports.reload();
await settle();
find(e => e.props["aria-label"] === "显示金额").props.onClick({detail:0});
await settle();
const groupedAccount = find(e => e.type === "button" && e.props["aria-label"] === "测试账户 账户组详情");
assertAssetTitle(assetContentOf(groupedAccount), "测试账户", "不计入");
await groupedAccount.props.onClick({currentTarget: groupedAccount});
await settle();
assert.ok(!application.all().some(isDetailHeader), "choosing a group cannot pick a default currency");
const usdMember = find(e => e.type === "button" && e.props["aria-label"] === "测试账户 USD详情" && belongsTo(groupedAccount.parent.parent)(e));
assert.equal(exclusionCount(usdMember), 0, "group-wide badge is not duplicated on each currency");
await usdMember.props.onClick({currentTarget: usdMember});
await settle();
const usdPencil = find(e => e.type === "button" && e.props["aria-label"] === "调整余额");
await usdPencil.props.onClick({currentTarget: usdPencil});
await settle();
assert.equal(adjustmentInput().props.placeholder, "请输入账户当前余额（$7.25）");
const pressAdjustment = async label => {
  const within = belongsTo(adjustment());
  await click(e => e.type === "button" && within(e) &&
    (label === "完成" ? e.props.class === "equals" : (e.props["aria-label"] ?? contents(e).trim()) === label));
};
for (const key of ["1", "+", "1", "×", "6", "÷", "2", "−", "4", ".", "5", "删除", "0"]) {
  await pressAdjustment(key);
  assert.ok(application.all().some(e => e.type === "dialog" && e.props["aria-label"] === "余额调整"), `键盘键 ${key} 不应关闭余额调整`);
}
const beforeZero = writes.length;
let completeRequest;
adjustResponses.push(() => new Promise(resolve => { completeRequest = resolve; }));
const waitForCommit = adjustmentFinish().props.onClick();
await pressAdjustment("完成"); // Duplicate keypad click while the header submission is pending.
assert.equal(writes.length, beforeZero + 1);
assert.deepEqual({account:writes.at(-1).data.account, amount:writes.at(-1).data.amount, currency:writes.at(-1).data.currency,
  expectedBalance:writes.at(-1).data.expectedBalance, asEntry:writes.at(-1).data.asEntry},
  {account:5, amount:"0.00", currency:"USD", expectedBalance:725, asEntry:false});
completeRequest({ok: false, status: 503, json: async () => ({error: "测试网络失败"})});
await waitForCommit;
await settle();
assert.equal(adjustment().open, true);
assert.equal(contents(find(e => e.props.role === "alert" && contents(e) === "测试网络失败")), "测试网络失败");
const originalRequest = writes.at(-1);
adjustResponses.push(() => ({ok: false, status:409, json:async () => ({error: "测试余额已变化",
  adjustment: {balance: 925, date: mod.exports.today(), throughToday: true}})}));
await pressAdjustment("完成");
assert.deepEqual(writes.at(-1), originalRequest, "a retry of the same draft keeps the original key and payload");
assert.equal(adjustmentInput().props.placeholder, "请输入账户当前余额（$9.25）");
assert.ok(adjustment().open);
await pressAdjustment("清空");
for (const key of ["1", "0"]) await pressAdjustment(key);
const asEntry = find(e => e.props["aria-label"] === "将增减金额记为收支");
asEntry.props.onChange({currentTarget: {checked: true}});
await settle();
const beforeCategory = writes.length;
await pressAdjustment("完成余额调整");
assert.equal(writes.length, beforeCategory, "the UI never guesses the category");
find(e => e.type === "select" && e.props["aria-label"] === "收入分类").props.onChange({currentTarget: {value:"工资"}});
await settle();
await pressAdjustment("完成");
assert.equal(writes.at(-1).data.category, "工资");
assert.equal(writes.at(-1).data.expectedBalance, 925);
assert.equal(writes.at(-1).data.asEntry, true);
assert.notEqual(writes.at(-1).key, originalRequest.key);
assert.ok(!application.all().some(e => e.type === "dialog" && e.props["aria-label"] === "余额调整"));
assert.equal(document.activeElement, usdPencil);
delete state.accountPresentationGroups;
state.events.pop();
delete s.settings.assetBooks;
await assertCategoryReport({ application, settle, contents, descendants, writes, source, state, windowEvents, store: mod.exports });
await assertReportMetricTiles({ application, settle, contents, descendants, writes, source, state, windowEvents, store: mod.exports });
// The live map route keeps the same row focused after closing the bill.
{
  const previous = s.events, mapReturnHash = location.hash;
  const event = {...source, date: mod.exports.today(), note: "合成地图账单", tags: ["test"], postings: [[3,-1234]], gross: 1234, expense: 1234};
  s.events = [event];
  history.pushState({}, "", "#billMap");
  windowEvents.dispatchEvent(new Event("hashchange"));
  await settle();
  await click(el => el.props.class === "bm-count");
  await click(el => el.props.class === "bm-callout");
  const mapRow = find(el => el.props.class === "bm-bill");
  assert.deepEqual(tagChips(descendants(mapRow)), ["#test"]);
  assert.match(contents(mapRow), /合成地图账单.*12\.34/);
  mapRow.props.onClick({currentTarget: mapRow});
  await settle();
  assert.ok(find(isTransaction).open);
  assert.deepEqual(tagChips(descendants(find(isTransaction))), ["#test"]);
  history.back();
  await settle();
  assert.equal(location.hash, "#billMap");
  assert.ok(document.activeElement === mapRow && mapRow.isConnected);
  history.back();
  await settle();
  assert.equal(location.hash, mapReturnHash);
  s.events = previous;
  await settle();
}

// Actual rule and installment routes are not proxies for the ledger search.
{
  const keys = ["events", "rules", "installments", "historicalInstallments"];
  const previous = Object.fromEntries(keys.map(key => [key, s[key]]));
  const previousState = Object.fromEntries(keys.map(key => [key, state[key]]));
  const scheduled = {...source, id:123, rule:81, note:"合成周期原账单", canEdit:false};
  const posted = {...source, id:124, note:"合成分期原账单", canEdit:true};
  const forbidden = {...posted, id:125, book:9, note:"其它账本分期"};
  const plan = {id:61, format:2, continuationVersion:1, params:{book:8, mode:"purchase", name:"合成续期", account:3},
    rows:[{posted:124, number:1, principal:500}, {posted:125, number:2, principal:300}]};
  const fixture = {events:[scheduled,posted,forbidden], rules:[{id:81, name:"合成规则", params:{book:8}, history:[]}],
    installments:[plan], historicalInstallments:{book:8,cards:[{key:"fixture", archived:false, name:"合成历史分期", currency:"CNY", account:3,
      total:500, remaining:0, interest:0, links:[{event:124, ordinal:1, role:"principal"}, {event:125, ordinal:2, role:"interest"}]}]}};
  Object.assign(state, fixture);
  Object.assign(s, fixture);
  const before = writes.length;
  const reach = async hash => {
    history.pushState({}, "", hash);
    windowEvents.dispatchEvent(new Event("hashchange"));
    await settle();
  };
  await reach("#rule-bills/81");
  const ruleRow = application.all().find(ledgerButton(123));
  assert.ok(ruleRow, `recurring account/rule fixture: ${s.events.some(e => e.rule === 81)}/${s.rules.some(r => r.id === 81)}`);
  ruleRow.props.onClick({currentTarget: ruleRow});
  await settle();
  assert.match(contents(find(isTransaction)), /账单详情.*合成周期原账单/);
  history.back();
  await settle();
  assert.ok(document.activeElement === ruleRow);
  await reach("#installments");
  for (const card of ["合成续期", "合成历史分期"]) {
    const front = find(el => el.type === "button" && el.props["aria-keyshortcuts"]?.includes("ArrowLeft") && contents(el).includes(card));
    for (const handler of [].concat(front.props.onKeydown)) handler({key:"ArrowLeft", preventDefault(){}});
    await settle();
    const link = find(el => el.props.class === "linked" && el.parent?.parent === front.parent);
    link.props.onClick();
    await settle();
    const list = topLayer.at(-1);
    const rows = descendants(list).filter(el => el.type === "button" && el.props["aria-haspopup"] === "dialog");
    assert.equal(rows.length, 1, "only the scoped, linked installment bill is available");
    rows[0].props.onClick({currentTarget: rows[0]});
    await settle();
    const bill = find(isTransaction);
    assert.match(contents(bill), /账单详情.*合成分期原账单/);
    assert.ok(topLayer.at(-2) === list && topLayer.at(-1) === bill);
    const edit = descendants(bill).find(el => el.props["data-bill-action"] === "correct");
    edit.props.onClick({currentTarget: edit});
    await settle();
    assert.ok(!list.open && !bill.open);
    list.props.onClose();
    await settle();
    history.back();
    await settle();
    assert.ok(list.open && bill.open && document.activeElement === edit);
    history.back();
    await settle();
    assert.ok(!bill.open && list.open && document.activeElement === rows[0]);
    list.close(); list.props.onClose();
    await settle();
  }
  assert.equal(writes.length, before);
  history.go(-2);
  await settle();
  Object.assign(state, previousState);
  Object.assign(s, previous);
  await settle();
  console.log("Bill routes: recurring, current and historical installments; original event scope and native dialog return passed.");
}

application.unmount();
console.log(
  "Wide, phone, hidden/currency and loan postings open the canonical detail; close, Escape, Back, masking, scoped errors and no-write viewing passed.",
);

// Mount both real account modes and the real numeric sheet, with only I/O replaced.
{
  window.addEventListener("popstate", mod.exports.popNumericSheet);
  const seed = {id: 71, book: 8, kind: "银行", subtype: "储蓄卡", currency: "USD", name: "样例储蓄卡",
    note: "保留备注", included: false, visible: false, accountDisplay: {version: 1, bank: "中国银行", selectable: false}};
  s.events.push({...source, id: 810, postings: [[71, 1625]]},
    {...source, id: 811, date: "2999-01-01", postings: [[71, 400]]});
  let done = 0;
  const mountAccount = (action, seed) => mount(mod.exports.AccountEditor, {action, seed, scopedAsset: true,
    owner: 7, onClose: () => done++});
  const formFor = view => view.all().find(e => e.props.id === "ledger-editor-form");
  const control = (form, label) => descendants(form).find(e => ["button", "label", "div"].includes(e.type) &&
    contents(e).startsWith(label));
  const findAccountButton = (view, predicate) => view.all().find(e => e.type === "button" && predicate(e));
  const writeCount = writes.length;
  const create = mountAccount("account", {});
  findAccountButton(create, e => e.props["data-template"] === "储蓄卡").props.onClick();
  await settle();
  findAccountButton(create, e => e.props["data-bank"] === "中国银行").props.onClick();
  await settle();
  const createForm = formFor(create);
  const sections = form => form.children.filter(e => e.type === "section").map(e => e.children.filter(c => c.type !== "comment").length);
  assert.deepEqual(sections(createForm), [3, 3, 1]);
  assert.match(contents(createForm), /账户名称.*账户备注.*账户余额.*账户币种.*计入总资产.*记账时可被选择/);
  assert.equal(control(createForm, "账户币种").type, "button");
  await createForm.props.onSubmit({preventDefault() {}});
  assert.equal(writes.length, writeCount, "creation rejects an empty name");
  create.unmount();

  const view = mountAccount("editAccount", seed);
  const form = formFor(view);
  assert.ok(view.all().some(accountEditorTitle));
  assert.equal(form.props.class, createForm.props.class);
  assert.deepEqual(sections(form), sections(createForm));
  assert.match(contents(form), /中国银行.*储蓄卡.*保留备注.*16\.25/);
  const accountName = descendants(form).find(e => e.props["aria-label"] === "名称");
  assert.equal(accountName.value, seed.name);
  for (const label of ["账户类型", "账户币种"]) {
    const item = descendants(form).find(e => e.props["aria-label"] === label);
    assert.equal(item.type === "button" && !item.props.disabled, false, label + " should not be editable");
    assert.match(contents(item), /已锁定/);
  }
  const total = control(form, "计入总资产").children.find(e => e.props.role === "switch");
  const selectable = control(form, "记账时可被选择").children.find(e => e.props.role === "switch");
  assert.equal(total.checked, false);
  assert.equal(selectable.props.checked, false);
  const balance = control(form, "账户余额");
  globalThis.MouseEvent ??= class extends Event {};
  balance.props.onClick({currentTarget: balance});
  await settle();
  const amountPanel = editor => editor.all().find(e => e.type === "dialog" && e.props["aria-label"] === "余额调整");
  const amountInput = editor => descendants(amountPanel(editor)).find(e => e.props["aria-label"] === "金额算式");
  assert.equal(amountInput(view).value, "16.25");
  await assertAmountKeyboard(amountPanel(view), amountInput(view), "16.25");
  assert.equal(dispatchAmountKey(amountPanel(view), amountInput(view), "Delete"), false, "editable field retains native forward Delete");
  assert.equal(dispatchAmountKey(amountPanel(view), amountInput(view), "Enter"), true);
  await settle();
  assert.ok(!amountPanel(view));
  balance.props.onClick({currentTarget: balance});
  await settle();
  const chooseTarget = async (editor, value) => {
    amountInput(editor).props["onUpdate:modelValue"](value);
    await settle();
    findAccountButton(editor, e => belongsTo(amountPanel(editor))(e) && contents(e) === "完成").props.onClick();
    await settle();
  };
  await chooseTarget(view, "20");
  assert.equal(writes.length, writeCount, "confirming the keypad only changes the local draft");
  findAccountButton(view, accountEditorBack).props.onClick();
  assert.equal(done, 1);
  assert.equal(writes.length, writeCount);
  view.unmount();

  const save = mountAccount("editAccount", seed);
  findAccountButton(save, e => accountText(e) === "中国银行").props.onClick();
  await settle();
  findAccountButton(save, e => e.props["data-bank"] === "农业银行").props.onClick();
  await settle();
  const saveForm = formFor(save);
  assert.equal(descendants(saveForm).find(e => e.props["aria-label"] === "名称").value, seed.name);
  const amountButton = control(saveForm, "账户余额");
  amountButton.props.onClick({currentTarget: amountButton});
  await settle();
  await chooseTarget(save, "20");
  assert.equal(writes.length, writeCount);
  assert.match(contents(saveForm), /20\.00/);
  const toggle = control(saveForm, "记账时可被选择").children.find(e => e.props.role === "switch");
  toggle.props.onChange({target: {checked: true}});
  await settle();
  adjustResponses.push(() => ({ok: false, status: 409, json: async () => ({error: "测试余额已变化",
    adjustment: {balance: 1725, date: mod.exports.today(), throughToday: true}})}));
  const submit = () => saveForm.props.onSubmit({preventDefault() {}});
  await submit();
  await settle();
  const first = writes.at(-1);
  assert.equal(first.action, "editAccount");
  assert.equal(first.data.included, false);
  assert.equal(first.data.note, "保留备注");
  assert.deepEqual(first.data.accountDisplay, {version: 1, bank: "农业银行"});
  for (const field of ["visible", "kind", "subtype", "currency", "amount"]) assert.ok(!(field in first.data));
  assert.equal(first.data.balanceAdjustment.amount, "20.00");
  assert.equal(first.data.balanceAdjustment.expectedBalance, 1625);
  assert.match(contents(saveForm), /测试余额已变化/);
  assert.match(contents(saveForm), /17\.25/);
  assert.equal(done, 1);
  await submit();
  await settle();
  assert.equal(writes.length, writeCount + 2);
  assert.equal(writes.at(-1).data.balanceAdjustment.expectedBalance, 1725);
  assert.notEqual(writes.at(-1).key, first.key);
  assert.equal(done, 2);
  save.unmount();
  const credit = mountAccount("editAccount", {...seed, kind: "信贷", subtype: "信用卡",
    accountDisplay: {version: 1, bank: "中国银行", statementDay: 12, repaymentDay: 21, reminderTime: "09:30"}});
  assert.match(contents(formFor(credit)), /账单日.*还款日期.*提醒时间/);
  credit.unmount();

  const config = {version: 1, statementMode: "monthEnd", repaymentMode: "afterStatement",
    repaymentOffsetDays: 13, statementIncludesDay: false, repaymentReminder: false, reminderTime: "06:40"};
  const legacy = {...seed, kind: "借入", subtype: undefined, legacyCredit: true, accountDisplay: config, limit: 5000};
  const writeStart = writes.length;
  const createCredit = mountAccount("account", {});
  findAccountButton(createCredit, e => e.props["data-template"] === "其他信用").props.onClick();
  await settle();
  const schedule = view => descendants(formFor(view)).find(e => e.props["data-credit-fields"]);
  const change = (view, label, value) => descendants(formFor(view)).find(e => e.props["aria-label"] === label)
    .props.onChange({target: {value, checked: value}});
  const field = (view, label) => descendants(formFor(view)).find(e => e.props["aria-label"] === label);
  const revolvingForm = (view) => {
    assert.equal(schedule(view)?.props["data-credit-fields"], "revolving");
    assert.match(contents(schedule(view)), /当前欠款.*总信用额度.*账单日.*还款日期.*出账日账单计入当期/);
    assert.match(contents(formFor(view)), /还款提醒.*提醒时间.*账户币种.*计入总资产.*记账时可被选择/);
  };
  revolvingForm(createCredit);
  change(createCredit, "账单日", "monthEnd");
  change(createCredit, "还款日期", "afterStatement");
  await settle();
  change(createCredit, "账单后天数", "11");
  const limitButton = control(formFor(createCredit), "总信用额度");
  limitButton.props.onClick({currentTarget: limitButton});
  await settle();
  const limitPanel = createCredit.all().find(e => e.type === "dialog" && e.props["aria-label"] === "总额度");
  const limitInput = descendants(limitPanel).find(e => e.props["aria-label"] === "金额算式");
  limitInput.props["onUpdate:modelValue"]("105.25");
  await settle();
  findAccountButton(createCredit, e => belongsTo(limitPanel)(e) && contents(e) === "完成").props.onClick();
  await settle();
  assert.equal(writes.length, writeStart);
  await formFor(createCredit).props.onSubmit({preventDefault() {}});
  await settle();
  assert.equal(writes.at(-1).action, "account");
  assert.equal(writes.at(-1).data.amount, "0");
  assert.equal(writes.at(-1).data.limit, "105.25");
  assert.deepEqual(writes.at(-1).data.accountDisplay, {version:1, statementMode:"monthEnd", repaymentMode:"afterStatement", repaymentOffsetDays:11});
  createCredit.unmount();
  const draft = mountAccount("editAccount", legacy);
  revolvingForm(draft);
  assert.equal(field(draft, "还款日期").props.value, "afterStatement");
  assert.equal(field(draft, "账单后天数").props.value, 13);
  change(draft, "账单后天数", "9");
  await settle();
  findAccountButton(draft, accountEditorBack).props.onClick();
  draft.unmount();
  assert.equal(writes.length, writeStart + 1);
  const update = mountAccount("editAccount", legacy);
  assert.equal(field(update, "账单后天数").props.value, 13, "cancel did not mutate the seed");
  change(update, "账单后天数", "9");
  change(update, "记账时可被选择", false);
  await settle();
  await formFor(update).props.onSubmit({preventDefault() {}});
  await settle();
  assert.equal(writes.length, writeStart + 2);
  const savedConfig = {...config, repaymentOffsetDays: 9, selectable: false};
  assert.deepEqual(writes.at(-1).data.accountDisplay, savedConfig);
  for (const key of ["balanceAdjustment", "visible", "kind", "limit"]) assert.ok(!(key in writes.at(-1).data));
  update.unmount();
  const viewed = mountAccount("editAccount", {...legacy, accountDisplay: savedConfig});
  assert.equal(field(viewed, "账单后天数").props.value, 9);
  assert.equal(field(viewed, "记账时可被选择").props.checked, false);
  viewed.unmount();
  const configuredLoan = mountAccount("editAccount", {...seed, kind:"信贷", subtype:"贷款",
    accountDisplay: {version: 1, loanTotalPeriods: 38, loanPaidPeriods: 38, firstRepaymentDate:"2020-01-31", repaymentReminder:true}});
  assert.equal(schedule(configuredLoan)?.props["data-credit-fields"], "loan");
  assert.equal(field(configuredLoan, "还款提醒").props.value, "threeAndDue", "old loan boolean uses the shared legacy mapping");
  assert.match(contents(schedule(configuredLoan)), /贷款年利率.*还款方式.*贷款期数.*已还期数/);
  assert.match(contents(formFor(configuredLoan)), /账户备注.*贷款金额.*贷款年利率.*已还期数.*首次还款日.*还款提醒.*账户币种.*计入总资产.*记账时可被选择.*当前欠款/);
  assert.ok(!field(configuredLoan, "账单日"));
  assert.equal(field(configuredLoan, "已还期数").props.value, 38);
  configuredLoan.unmount();
  const loanForm = mountAccount("editAccount", {...seed, kind: "借出", subtype: "借出", accountDisplay: {version: 1, icon: "cash"}});
  assert.ok(descendants(formFor(loanForm)).some(e => e.props["aria-label"] === "图标"));
  loanForm.unmount();
  const previousPreferences = s.settings.assetBooks;
  s.settings.assetBooks = {8: {assignBook: true, archivedAccounts: [seed.id]}};
  const archive = mountAccount("editAccount", {...seed, assetBook: 8, presentationLogo: "fixture"});
  const archiveForm = formFor(archive);
  assert.ok(descendants(archiveForm).some(e => e.props["aria-label"] === "归属账本"));
  assert.equal(control(archiveForm, "账户余额").type, "div");
  assert.equal(control(archiveForm, "记账时可被选择").children.find(e => e.props.role === "switch").props.disabled, true);
  assert.ok(!findAccountButton(archive, e => accountText(e) === "中国银行"));
  archive.unmount();
  s.settings.assetBooks = previousPreferences;
  s.events.splice(s.events.findIndex(e => e.id === 810), 2);
  window.removeEventListener("popstate", mod.exports.popNumericSheet);
  console.log("Shared account form: real create/edit modes, retained settings, draft/cancel, protected fields and guarded save passed.");
}
history.pushState = () => {};

// The account view uses each posting's native signed delta and running balance,
// not transaction-level spending/income, even for a cross-currency transfer.
const native = { id: 300, name: "样例港币", currency: "HKD", balance: 11010 };
const peer = { id: 301, name: "样例外币", currency: "USD" };
s.accounts.push(native, peer);
const transferPosting = {
  event: {id: 700, kind: "transfer", book: 8, date: "2024-03-03", time: "13:27", postings: [[native.id, 5200], [peer.id, -660]], income: 0, expense: 0},
  delta: 5200, balance: 11010,
};
const repaymentPosting = {
  event: {id: 699, kind: "repayment", operationLabel: "还款", book: 8, date: "2024-03-03", postings: [[native.id, -1299], [999, 1299]], income: 0, expense: 0},
  delta: -1299, balance: 5810,
};
const previousPosting = {
  event: {id: 698, kind: "transfer", book: 8, date: "2024-01-22", postings: [[native.id, 7109], [peer.id, -777]]},
  delta: 7109, balance: 7109,
};
{
  const prepaid = { ...native, id: 302, name: "测试储值", kind: "充值账户" };
  const credit = { ...peer, id: 303, name: "测试信用", kind: "信贷", balance: -5000 };
  s.accounts.push(prepaid, credit);
  set("minimumDecimals", 2);
  const charge = { ...transferPosting, event: { ...transferPosting.event,
    tags: ["充值样例"], postings: [[peer.id, -660], [prepaid.id, 5200]] } };
  const payment = { event: { ...repaymentPosting.event, currency: "HKD", tags: ["还款样例"],
    postings: [[prepaid.id, -3900], [credit.id, 500]] }, delta: -3900, balance: 7110 };
  for (const mobile of [true, false]) {
    const openings = [];
    const prepaidDetail = mount(mod.exports.AccountDetail, {
      account: prepaid, mobile, showSigns: true, display: ledgerFmt,
      flows: { "2024-03": [charge, payment] }, onTransaction: id => openings.push(id),
    });
    const chargeRow = prepaidDetail.all().find(isPosting(700));
    const paymentRow = prepaidDetail.all().find(isPosting(699));
    assert.deepEqual(tagChips(descendants(chargeRow)), ["#充值样例"]);
    assert.deepEqual(tagChips(descendants(paymentRow)), ["#还款样例"]);
    assert.match(contents(chargeRow), /充值.*样例外币 → 测试储值.*\+HK\$52\.00/);
    assert.match(contents(paymentRow), /还款.*测试储值 → 测试信用.*-\$5\.00.*余额 HK\$71\.10/);
    paymentRow.props.onClick({currentTarget: paymentRow});
    assert.deepEqual(openings, [699]);
    prepaidDetail.unmount();
  }
  const creditDetail = mount(mod.exports.AccountDetail, {
    account: credit, mobile: true, showSigns: true, display: ledgerFmt,
    credit:{statementAsOf:'2024-03-06', statements:{
      '2024-03-05':{statementDate:'2024-03-05', start:'2024-02-05', end:'2024-03-04', total:350, remaining:350},
      '2024-01-05':{statementDate:'2024-01-05', start:'2023-12-05', end:'2024-01-04', total:200, remaining:0},
    }},
    flows: { "2024-03": [{ ...payment, delta: 500, balance: -5000 },
      {event:{...payment.event, id:696, kind:'adjust', operationLabel:'余额调整', date:'2024-03-02', postings:[[credit.id,0]]}, delta:0, balance:0},
      {event:{...payment.event, id:695, kind:'income', operationLabel:undefined, date:'2024-03-01', postings:[[credit.id,100]]}, delta:100, balance:100}],
      '2023-12': [{event:{...payment.event,id:694,kind:'expense',operationLabel:undefined,date:'2023-12-22',postings:[[credit.id,-300]]},delta:-300,balance:-300}] },
  });
  const creditRow = creditDetail.all().find(isPosting(699));
  assert.deepEqual(tagChips(descendants(creditRow)), ["#还款样例"]);
  assert.match(contents(creditRow), /\+\$5\.00.*欠款：\$50\.00/);
  const zero = creditDetail.all().find(isPosting(696));
  assert.match(contents(zero), /余额调整.*03-02.*\$0\.00.*余额：\$0\.00/);
  assert.equal(zero.props['data-credit-tone'], 'payment');
  const zeroDay = creditDetail.all().find(e => e.props.class === 'credit-day-heading' && contents(e).includes('03-02'));
  assert.doesNotMatch(contents(zeroDay), /流入|流出/);
  assert.match(contents(creditDetail.all().find(isPosting(695))), /余额：\$1\.00/);
  const yearPeriod = creditDetail.all().find(e => e.props['data-statement-date'] === '2024-01-05');
  assert.equal(yearPeriod.props.open, false);
  assert.match(contents(yearPeriod.children[0]), /2024年01月12月05日 - 01月04日\s*账单金额: \$2\.00.*流出: \$3\.00.*流入: \$0\.00/);
  assert.match(contents(yearPeriod), /12-22 星期五/);
  creditDetail.unmount();
  s.accounts.splice(-2, 2);
}
s.settings.timePreferences = {monthStart: 15, hour24: false};
set("minimumDecimals", 2);
const masked = ref(false), signed = ref(true);
const historyDetail = mount({ setup: () => () => h(mod.exports.AccountDetail, {
  account: native, mobile: true, showSigns: signed.value, masked: masked.value,
  display: amount => masked.value ? "••••" : ledgerFmt(amount, "HKD"),
  flows: {"2024-02": [transferPosting, repaymentPosting], "2024-01": [previousPosting],
    "2023-12": [{ ...previousPosting, event: { ...previousPosting.event, id: 697, date: "2024-01-03" } }]},
}) });
const periods = () => historyDetail.all().filter(e => e.type === "details");
assert.deepEqual(periods().map(e => e.props.open), [true, false, false]);
const currentMonth = periods()[0];
const summary = e => e.children.find(child => child.type === "summary");
const summaryText = () => contents(summary(currentMonth));
const rangeText = e => contents(summary(e).children.find(child => child.props.class === "account-period-date")
  .children.find(child => child.type === "small"));
assert.equal(rangeText(currentMonth), "2月15日 - 3月14日");
assert.equal(rangeText(periods()[2]), "12月15日 - 1月14日");
assert.match(summaryText(), /2024年 02月.*流出.*HK\$12\.99.*流入.*HK\$52\.00/);
const currentText = () => contents(currentMonth);
assert.match(currentText(), /03-03 星期日.*流入.*HK\$52\.00.*流出.*HK\$12\.99/);
assert.match(currentText(), /03-03 下午1:27.*样例外币 → 样例港币.*\+HK\$52\.00.*HK\$110\.10/);
assert.match(currentText(), /还款.*-HK\$12\.99.*HK\$58\.10/);
assert.doesNotMatch(currentText(), /未知账户|样例港币 →/);
assert.ok(historyDetail.all().some(e => e.type === "img" && e.props.src?.endsWith(encodeURIComponent("转账") + ".png")));
assert.match(contents(periods()[1]), /2024年 01月.*1月15日 - 2月14日.*流入.*HK\$71\.09/);
currentMonth.open = false;
currentMonth.props.onToggle({currentTarget: currentMonth});
await nextTick();
assert.equal(currentMonth.props.open, false);
signed.value = false;
await nextTick();
assert.doesNotMatch(currentText(), /\+HK\$/);
assert.match(currentText(), /-HK\$12\.99/);
masked.value = true;
s.settings.timePreferences.billTime = false;
await nextTick();
assert.doesNotMatch(currentText(), /HK\$|52\.00|13:27|下午1:27/);
assert.match(currentText(), /••••/);
assert.equal(currentMonth.props.open, false);
historyDetail.unmount();
delete s.settings.timePreferences;
const calendarDetail = mount({ setup: () => () => h(mod.exports.AccountDetail, {
  account: native, mobile: true, showSigns: true, display: String,
  flows: {"2024-03": [transferPosting], "2024-02": [
    { ...previousPosting, event: { ...previousPosting.event, date: "2024-02-05" } },
  ]},
}) });
const calendarPeriods = calendarDetail.all().filter(e => e.type === "details");
assert.equal(rangeText(calendarPeriods[0]), "3月1日 - 3月31日");
assert.equal(rangeText(calendarPeriods[1]), "2月1日 - 2月29日");
calendarDetail.unmount();
console.log("Phone account period, per-posting currency, date, masking and collapse checks passed.");

// Mount the shared chart; feed only synthetic server payloads and inspect its
// rendered totals, ring, legend, counts and comparisons after native clicks.
{
  const { tablet, currency } = mod.exports;
  const saved = {books: s.books, catalogs: s.catalogs, events: s.events,
    statistics: s.settings.statistics, multiBookEnabled: s.settings.multiBookEnabled,
    book: book.value, tablet: tablet.value, currency: currency.value,
    resize: globalThis.ResizeObserver, createElement: document.createElement, getStyle: window.getComputedStyle};
  const group = (name, parent = "") => ({name, parent, icon: "", order: 0});
  const expense = {餐: group("餐"), "餐/面": group("面", "餐"), 书: group("书")};
  const income = {工作: group("工作"), "工作/薪": group("薪", "工作")};
  const item = (book, path, amount, count, metric = "expense") => ({book, path, amount, count, metric, operation: metric});
  const current = [item(8, "餐", 800, 1), item(8, "餐/面", 1200, 2), item(9, "餐/面", 400, 1),
    item(8, "书", 200, 1), item(8, "工作/薪", 600, 1, "income")];
  const previous = [item(8, "餐", 100, 1), item(8, "餐/面", 500, 1), item(9, "餐/面", 700, 1)];
  const requests = [], writesBefore = writes.length;
  const start = "2024-03-01", end = "2024-03-31", previousStart = "2024-02-01", previousEnd = "2024-02-29";
  const response = (params, totals, prior) => {
    const {currency, books, tags, accounts} = params;
    return {start: prior ? previousStart : start, end: prior ? previousEnd : end, previousStart, previousEnd,
      currency, scope: {books, tags, accounts}, matched: totals.length, days: [], components: {},
      expense: totals.filter(row => row.metric === "expense").reduce((sum, row) => sum + row.amount, 0),
      income: totals.filter(row => row.metric === "income").reduce((sum, row) => sum + row.amount, 0)};
  };
  const clients = [];
  const chart = (props = {}) => {
    const mountResult = mount(mod.exports.Reports, props);
    clients.push(mountResult);
    return mountResult;
  };
  const close = () => clients.pop().unmount();
  const control = report => report.all().find(e => e.type === "button" && e.props.class === "category-level");
  const ranks = report => report.all().filter(e => e.props.class === "rank");
  const visibleText = e => descendants(e).filter(n => n.type !== "comment").map(n => n.text).join("").trim();
  const part = (row, predicate) => {
    const node = descendants(row).find(predicate);
    return node ? visibleText(node) : "";
  };
  const cls = name => el => el.props.class === name;
  const readRanks = report => ranks(report).map(row => [
    contents(descendants(row).find(cls("ranklabel")).children.find(e => e.type === "b")),
    part(row, cls("rank-count")),
  ]);
  const ring = report => report.all().find(cls("donut"));
  const annotations = report => report.all().filter(cls("ring-annotation"));
  const annotationText = report => annotations(report).map(visibleText);
  const center = report => report.all().find(e => e.type === "button" && e.props.class === "ring-center");
  let resizeRing;
  const measureText = text => [...text].reduce((width, ch) => width + (ch.charCodeAt(0) > 127 ? 11 : 6), 0);
  async function activate(button) {
    assert.ok(button && typeof button.props.onClick === "function", "rendered button");
    const event = {currentTarget: button, stopPropagation() { this.stopped = true; }};
    button.props.onClick(event);
    await settle();
    return event;
  }
  try {
    globalThis.ResizeObserver = class {
      constructor(callback) { this.resized = width => callback([{contentRect: {width}}]); }
      observe() { resizeRing = this.resized; this.resized(380); }
      disconnect() { if (resizeRing === this.resized) resizeRing = undefined; }
    };
    document.createElement = tag => {
      assert.equal(tag, "canvas");
      return {getContext: () => ({measureText: text => ({width: measureText(text)})})};
    };
    window.getComputedStyle = () => ({fontWeight: "400", fontSize: "11px", fontFamily: "sans-serif"});
    tablet.value = false;
    currency.value = "CNY";
    s.books = [{id: 8, name: "合成甲"}, {id: 9, name: "合成乙"}];
    s.catalogs = {8: {expense, income}, 9: {expense, income}};
    book.value = 8;
    s.events = []; // modern counts must work even if the local state is scoped or absent
    s.settings.statistics = {order: ["category"]};
    s.settings.multiBookEnabled = true;
    categoryReportFixture = params => {
      const prior = Boolean(params.start);
      requests.push(params);
      const totals = (prior ? previous : current).filter(row => !params.books.length || params.books.includes(row.book));
      return {...response(params, totals, prior), categoryTotals: totals};
    };
    const navigation = [];
    const report = chart({openCategory: (id, root, event, scope) => navigation.push([JSON.parse(id), root, scope.metric, event.currentTarget.props.class])});
    await settle();
    const heading = report.all().find(el => el.type === "h2" && contents(el).trim().endsWith("支出分类详情"))?.parent;
    assert.ok(heading, "the phone category details renders");
    assert.equal(descendants(heading).some(el => el.type === "select"), false,
      "category level must not open a native dropdown");
    await activate(report.all().find(cls("filter")));
    const booksFilter = report.all().find(e => e.props["data-filter"] === "books");
    await activate(descendants(booksFilter).find(textButton("重置筛选")));
    await activate(report.all().find(textButton("完成")));
    assert.deepEqual(requests.at(-1).books, []);
    const compare = report.all().find(e => e.type === "button" && contents(e).startsWith("显示环比金额"));
    const toggle = control(report);
    assert.ok(toggle, "initial level is 一级分类 on a phone");
    assert.equal(toggle.props.type, "button");
    assert.match(contents(toggle), /^一级分类\s*⇄$/);
    assert.equal(toggle.props["aria-label"], "分类层级：一级分类，切换为全部分类");
    await activate(compare);
    assert.equal(compare.props["aria-pressed"], true);
    assert.equal(requests.at(-1).date, previousEnd);
    for (const key of ["books", "accounts", "tags", "currency", "period", "convert"])
      assert.deepEqual(requests.at(-1)[key], requests.at(-2)[key]);
    const readsBeforeToggle = requests.length;
    const totals = () => part(center(report), e => e.type === "b");
    const rowAmounts = () => ranks(report).map(row => part(row, cls("rank-money")));
    const changes = () => ranks(report).map(row => part(row, cls("rank-delta")));
    const root = [["餐", "3 笔"], ["餐", "1 笔"], ["书", "1 笔"]];
    const all = [["餐-面", "2 笔"], ["餐", "1 笔"], ["餐-面", "1 笔"], ["书", "1 笔"]];
    assert.deepEqual(readRanks(report), root);
    assert.deepEqual(rowAmounts(), ["¥20.00", "¥4.00", "¥2.00"]);
    assert.deepEqual(changes(), ["▲¥14.00", "▼¥3.00", "▲¥2.00"]);
    const rootRing = ring(report).props.style.background;
    assert.ok(annotationText(report).includes("76.92%餐"));
    const groups = report.all().filter(e => e.type === "button" && e.props.class === "rank-expand");
    assert.equal(groups.length, 3, "even a direct-only category can expand");
    assert.equal(groups[0].props["aria-expanded"], false);
    assert.equal((await activate(groups[0])).stopped, true);
    await activate(groups[1]);
    await activate(groups[2]);
    assert.deepEqual(groups.map(e => e.props["aria-expanded"]), [true, true, true]);
    const details = () => report.all().filter(cls("rank-details")).map(group =>
      descendants(group).filter(cls("rank-detail"))
        .map(row => part(row, cls("rank-detail-name")) + part(row, cls("rank-detail-value"))));
    const firstDetails = ["面¥12.00[2笔/60.00%]", "餐¥8.00[1笔/40.00%]"];
    assert.deepEqual(details(), [firstDetails, ["面¥4.00[1笔/100.00%]"], ["书¥2.00[1笔/100.00%]"]]);
    assert.equal(navigation.length, 0);
    assert.equal(ring(report).props.style.background, rootRing);
    assert.deepEqual(readRanks(report), root);
    const rootBody = descendants(ranks(report)[0]).find(cls("rank-main"));
    const [child, direct] = report.all().filter(e => e.type === "button" && e.props.class === "rank-detail");
    assert.equal(rootBody.props["data-category-rank"], direct.props["data-category-rank"]);
    assert.equal(groups[0].props["data-category-expand"], rootBody.props["data-category-rank"]);
    assert.deepEqual([rootBody, child, direct].map(node => node.props["data-category-scope"]), ["root", "exact", "exact"]);
    await activate(rootBody);
    await activate(child);
    await activate(direct);
    assert.deepEqual(navigation, [[[8, "expense", "餐"], true, "expense", "rank-main"],
      [[8, "expense", "餐/面"], false, "expense", "rank-detail"],
      [[8, "expense", "餐"], false, "expense", "rank-detail"]]);
    await activate(groups[1]);
    assert.deepEqual(groups.map(e => e.props["aria-expanded"]), [true, false, true]);
    await activate(toggle);
    assert.ok(control(report) === toggle, "same native button retains focus");
    assert.match(contents(toggle), /^全部分类\s*⇄$/);
    assert.equal(toggle.props["aria-label"], "分类层级：全部分类，切换为一级分类");
    assert.deepEqual(readRanks(report), all);
    assert.deepEqual(rowAmounts(), ["¥12.00", "¥8.00", "¥4.00", "¥2.00"]);
    assert.deepEqual(changes(), ["▲¥7.00", "▲¥7.00", "▼¥3.00", "▲¥2.00"]);
    assert.notEqual(ring(report).props.style.background, rootRing);
    assert.ok(annotationText(report).includes("46.15%餐-面"));
    assert.equal(report.all().filter(cls("rank-expand")).length, 0);
    await activate(descendants(ranks(report)[0]).find(cls("rank-main")));
    assert.deepEqual(navigation.at(-1), [[8, "expense", "餐/面"], false, "expense", "rank-main"]);
    assert.equal(totals(), "¥26.00");
    await activate(toggle);
    assert.match(contents(toggle), /^一级分类\s*⇄$/);
    assert.deepEqual(readRanks(report), root);
    assert.equal(ring(report).props.style.background, rootRing);
    assert.equal(totals(), "¥26.00");
    assert.equal(compare.props["aria-pressed"], true);
    const tabs = report.all().find(e => String(e.props.class).includes("category-tabs"));
    await activate(center(report));
    assert.ok(control(report) === toggle);
    assert.ok(descendants(tabs).find(textButton("收入")).props["aria-pressed"]);
    assert.match(center(report).props["aria-label"], /总收入.*切换为支出/);
    assert.deepEqual(readRanks(report), [["工作", "1 笔"]]);
    assert.deepEqual(annotationText(report), ["100%工作"]);
    assert.equal(totals(), "¥6.00");
    await activate(toggle);
    assert.deepEqual(readRanks(report), [["工作-薪", "1 笔"]]);
    await activate(toggle);
    assert.deepEqual(readRanks(report), [["工作", "1 笔"]]);
    await activate(center(report));
    assert.ok(descendants(tabs).find(textButton("支出")).props["aria-pressed"]);
    assert.deepEqual(details(), [firstDetails, ["书¥2.00[1笔/100.00%]"]]);
    await activate(descendants(tabs).find(textButton("收入")));
    assert.match(center(report).props["aria-label"], /总收入/);
    await activate(descendants(tabs).find(textButton("支出")));
    assert.deepEqual(changes(), ["▲¥14.00", "▼¥3.00", "▲¥2.00"]);
    assert.equal(requests.length, readsBeforeToggle, "levels and metric tabs don't refetch or change filters");
    await activate(report.all().find(e => e.type === "button" && e.props["aria-label"] === "下期"));
    assert.equal(details().length, 0, "a different period does not inherit expanded rows");
    close();

    tablet.value = true;
    const home = chart({home: true});
    await settle();
    const legend = () => annotationText(home).sort();
    assert.match(contents(control(home)), /^一级分类\s*⇄$/);
    assert.deepEqual(legend(), ["90.91%餐", "书 9.09%"]);
    assert.deepEqual(annotations(home).map(e => e.props["data-side"]).sort(), ["left", "right"]);
    assert.deepEqual(home.all().filter(e => e.type === "polyline" && e.parent.props.class === "ring-leaders")
      .map(e => e.props.stroke).sort(), ranks(home).map(e => e.props.style["--rank"]).sort());
    await activate(control(home));
    assert.deepEqual(legend(), ["36.36%餐", "54.55%餐-面", "书 9.09%"]);
    assert.deepEqual(readRanks(home), [["餐-面", "2 笔"], ["餐", "1 笔"], ["书", "1 笔"]]);
    await activate(control(home));
    assert.deepEqual(legend(), ["90.91%餐", "书 9.09%"]);
    close();

    tablet.value = false;
    s.events = [{...source, date: start, category: "餐", expense: 800, excludeStats: false},
      {...source, id: 124, date: start, category: "面", categoryPath: "餐/面", expense: 1200, excludeStats: false},
      {...source, id: 125, date: start, kind: "income", category: "工作/薪", income: 600, excludeStats: false}];
    categoryReportFixture = params => {
      const prior = Boolean(params.start);
      return {...response(params, prior ? previous.slice(0, 2) : current.slice(0, 2), prior),
        ranks: prior ? {餐: 100, "餐/面": 500} : {餐: 800, "餐/面": 1200},
        ...(prior ? {rootRanks: {餐: 600}} : {})}; // current legacy payload has only exact ranks
    };
    const legacy = chart();
    await settle();
    assert.deepEqual(readRanks(legacy), [["餐", "2 笔"]]);
    await activate(legacy.all().find(e => e.type === "button" && contents(e).startsWith("显示环比金额")));
    assert.match(contents(ranks(legacy)[0]), /¥14\.00/);
    await activate(control(legacy));
    assert.deepEqual(readRanks(legacy), [["餐-面", "1 笔"], ["餐", "1 笔"]]);
    assert.ok(ranks(legacy).every(row => contents(row).includes("¥7.00")));
    await activate(control(legacy));
    assert.deepEqual(readRanks(legacy), [["餐", "2 笔"]]);
    await activate(descendants(legacy.all().find(e => String(e.props.class).includes("category-tabs"))).find(textButton("收入")));
    assert.deepEqual(readRanks(legacy), [["工作", "1 笔"]]);
    await activate(control(legacy));
    assert.deepEqual(readRanks(legacy), [["工作-薪", "1 笔"]]);
    close();

    const longName = "必须完全显示且不能裁切的合成超长分类名称";
    const dense = [item(8, "零额合计/正", 300, 1), item(8, "零额合计/负", -300, 1),
      item(8, longName, 170, 1), ...Array.from({length: 18}, (_, i) => item(8, `类${i+1}`, 120 - i*6, 1))];
    categoryReportFixture = params => ({...response(params, dense, false), categoryTotals: dense,
      ...(params.period === "year" ? {start:"2024-01-01", end:"2024-12-31"} : {})});
    const crowded = chart();
    await settle();
    await activate(crowded.all().find(textButton("年")));
    const annualTotal = () => part(center(crowded), e => e.type === "b");
    const sectorCount = () => (ring(crowded).props.style.background.match(/%(?:,|\))/g) ?? []).length;
    // 170 cents plus the 18-term 120..18 cent series, and a cancelling +300/-300 pair.
    assert.equal(annualTotal(), "¥14.12");
    assert.equal(sectorCount(), 19);
    resizeRing(780);
    await nextTick();
    assert.ok(annotations(crowded).length > 5, "space, not a fixed count, controls callouts");
    assert.ok(annotationText(crowded).some(text => text.includes(longName)), "long names stay intact when measured space allows");
    const wideCount = annotations(crowded).length;
    resizeRing(240);
    await nextTick();
    assert.ok(annotations(crowded).length < wideCount);
    assert.ok(!annotationText(crowded).some(text => text.includes(longName)));
    assert.ok(ranks(crowded).some(row => visibleText(row).includes(longName)), "ranking retains the entire name");
    const lines = crowded.all().filter(e => e.type === "polyline" && e.parent.props.class === "ring-leaders");
    assert.equal(lines.length, annotations(crowded).length);
    const h = parseFloat(ring(crowded).parent.props.style.height);
    const points = lines.map(e => e.props.points.split(" ").map(p => p.split(",").map(Number)));
    assert.ok(points.flat().every(([x,y]) => x >= 0 && x <= 240 && y >= 0 && y <= h));
    for (const [i, label] of annotations(crowded).entries()) {
      const x = parseFloat(label.props.style.left), y = parseFloat(label.props.style.top);
      const lines = label.children.filter(el => el.type === "span");
      const width = Math.max(...lines.map(el => measureText(visibleText(el))));
      assert.ok(label.props["data-side"] === "left" ? x - width >= 0 : x + width <= 240);
      assert.ok(y >= 0 && y + lines.length * 11 <= h);
      assert.ok(Math.abs(points[i].at(-1)[1] - (y + lines.length * 11 / 2)) < .01);
    }
    const zero = ranks(crowded).find(row => part(row, cls("ranklabel")).startsWith("零额合计"));
    await activate(descendants(zero).find(cls("rank-expand")));
    assert.deepEqual(crowded.all().filter(cls("rank-detail")).map(e => part(e, cls("rank-detail-share"))), ["[1笔/—]", "[1笔/—]"]);
    await activate(control(crowded));
    assert.equal(ranks(crowded).length, dense.length);
    assert.equal(annualTotal(), "¥14.12");
    assert.equal(sectorCount(), 20, "the flat positive entry survives its zero-sum parent");
    await activate(control(crowded));
    assert.equal(sectorCount(), 19);
    assert.equal(annualTotal(), "¥14.12");
    close();

    categoryReportFixture = params => ({...response(params, [], false), categoryTotals: [], ranks: {餐: 999}});
    const empty = chart();
    await settle();
    for (const level of ["一级分类", "全部分类", "一级分类"]) {
      assert.match(contents(control(empty)), new RegExp(`^${level}\\s*⇄$`));
      assert.equal(ranks(empty).length, 0);
      assert.equal(annotations(empty).length, 0);
      assert.equal(part(center(empty), e => e.type === "b"), "¥0.00");
      assert.ok(empty.all().some(e => e.type === "p" && contents(e) === "所选范围没有分类支出"));
      await activate(control(empty));
    }
    await activate(center(empty));
    assert.ok(empty.all().some(e => e.type === "p" && contents(e) === "所选范围没有分类收入"));
    await activate(center(empty));
    assert.ok(empty.all().some(e => e.type === "p" && contents(e) === "所选范围没有分类支出"));
    close();

    const yearRequests = [];
    const currentYear = [item(8, "甲", 1434567, 2), item(8, "乙", 455678, 1), item(8, "丙", 100000, 1), item(8, "丁", 45000, 1)];
    const priorYear = [item(8, "甲", 200000, 1), item(8, "乙", 110000, 1), item(8, "丙", 200000, 1), item(8, "丁", 45000, 1)];
    let supplyPrior = payload => payload;
    categoryReportFixture = params => {
      if (params.period !== "year") return {...response(params, [], false), categoryTotals: []};
      yearRequests.push(params);
      const year = Number(params.date.slice(0,4));
      const items = params.start ? priorYear : currentYear;
      const report = {...response(params, items, false), categoryTotals: items,
        start: `${year}-01-01`, end: `${year}-12-31`, previousStart: `${year-1}-01-01`, previousEnd: `${year-1}-12-31`};
      return params.start ? supplyPrior(report) : report;
    };
    const annual = chart();
    await settle();
    await activate(annual.all().find(textButton("年")));
    const compareControl = () => annual.all().find(textButton("显示环比金额 ⇄"));
    const badges = () => annual.all().filter(e => String(e.props.class).split(" ").includes("rank-delta"));
    assert.equal(compareControl()?.props["aria-pressed"], true, "annual ranks show comparison by default");
    assert.equal(yearRequests.length, 2);
    assert.equal(yearRequests[1].date, `${Number(yearRequests[0].date.slice(0,4))-1}-12-31`);
    assert.deepEqual(badges().map(visibleText), ["▲¥1.23万", "▲¥3,456.78", "▼¥1,000.00"]);
    assert.deepEqual(badges().map(badge => badge.props["data-direction"]), ["up", "up", "down"]);
    assert.equal(badges()[0].props.title, "较上期增加¥12,345.67");
    const annualHeading = annual.all().find(cls("heading category-heading"));
    assert.ok(descendants(annualHeading).includes(compareControl()) && descendants(annualHeading).includes(control(annual)));
    assert.equal(annualHeading.children.find(node => node.type === "h2").children[0].type, "svg");
    const reportFile = "ui/Reports.vue";
    const reportStyle = parse(readFileSync(reportFile, "utf8")).descriptor.styles.find(style => style.scoped);
    const {code: comparisonCss, errors: comparisonCssErrors} = compileStyle({
      filename: reportFile, source: reportStyle.content, id: "data-v-report-comparison", scoped: true,
    });
    assert.equal(comparisonCssErrors.length, 0);
    assert.match(comparisonCss, /\.category-heading h2 svg\[data-v-report-comparison\]\s*\{[^}]*background:\s*#ffce34/);
    assert.match(comparisonCss, /\.category-actions > button\[data-v-report-comparison\]\s*\{[^}]*border-radius:\s*7px[^}]*background:\s*light-dark\([^,]+, #303030\)/);
    assert.match(comparisonCss, /\.category-tabs\[data-v-report-comparison\]\s*\{[^}]*inline-size:\s*80px[^}]*block-size:\s*30px/);
    assert.match(comparisonCss, /\.category-tabs button\[aria-pressed="true"\]\[data-v-report-comparison\]\s*\{[^}]*background:\s*#555459[^}]*color:\s*white/);
    assert.match(comparisonCss, /\.rank-delta\[data-v-report-comparison\]\s*\{[^}]*max-inline-size:\s*100%[^}]*overflow-wrap:\s*anywhere/);
    assert.ok(visibleText(ranks(annual)[0]).includes("¥14,345.67"), "the current amount is not abbreviated");
    await activate(compareControl());
    assert.equal(compareControl().props["aria-pressed"], false);
    assert.equal(badges().length, 0);
    await activate(control(annual));
    assert.equal(badges().length, 0);
    await activate(compareControl());
    assert.deepEqual(badges().map(visibleText), ["▲¥1.23万", "▲¥3,456.78", "▼¥1,000.00"]);
    await activate(center(annual));
    assert.equal(badges().length, 0);
    assert.equal(compareControl(), undefined);
    await activate(center(annual));
    assert.equal(badges().length, 3);

    // The server echo must describe the prior period and scope, not just contain totals.
    const nextYear = () => annual.all().find(e => e.props["aria-label"] === "下期");
    for (const invalid of [
      data => ({...data, end: data.previousEnd}),
      data => ({...data, scope: {...data.scope, books: [9]}}),
      data => ({...data, currency: "USD"}),
      data => ({...data, categoryTotals: {}}),
    ]) {
      supplyPrior = invalid;
      await activate(nextYear());
      assert.equal(badges().length, 0, "unverified prior data does not become a zero or a difference");
    }
    const delayed = [];
    supplyPrior = data => new Promise(resolve => delayed.push(payload => resolve({...data, categoryTotals: payload})));
    await activate(nextYear());
    await activate(nextYear());
    assert.equal(badges().length, 0);
    assert.equal(delayed.length, 2);
    delayed[1](priorYear);
    await settle();
    assert.equal(badges().length, 3);
    delayed[0]([]);
    await settle();
    assert.equal(badges().length, 3, "older pending response cannot replace the accepted previous period");
    await activate(nextYear());
    await activate(compareControl());
    delayed[2](priorYear);
    await settle();
    assert.equal(badges().length, 0, "a pending response cannot override hiding the comparison");

    // Exact threshold, a full long current amount, and a known empty comparison.
    currentYear.splice(0, currentYear.length, item(8, "长金额", 1234567890123, 1),
      item(8, "边界", 1000000, 1), item(8, "边界下", 999999, 1));
    const emptyPrior = data => ({...data, categoryTotals: [], expense: 0});
    supplyPrior = emptyPrior;
    await activate(compareControl());
    await activate(nextYear());
    assert.deepEqual(badges().map(visibleText), ["▲¥1,234,567.89万", "▲¥1.00万", "▲¥9,999.99"]);
    assert.ok(visibleText(ranks(annual)[0]).includes("¥12,345,678,901.23"));
    assert.equal(badges()[0].parent.children[badges()[0].parent.children.indexOf(badges()[0]) + 1].props.class, "rank-money",
      "comparison stays immediately before the original amount, outside the count/track/navigation");
    assert.equal(writes.length, writesBefore);
    close();
    await assertAnnualCategoryRanking({chart, close, activate, ranks, control, ring, center, cls, part,
      descendants, settle, s, chooseDeviceAppearance: mod.exports.chooseDeviceAppearance,
      deviceAppearance: mod.exports.deviceAppearance, setFixture: fixture => { categoryReportFixture = fixture; }});
  } finally {
    while (clients.length) close();
    globalThis.ResizeObserver = saved.resize;
    document.createElement = saved.createElement;
    window.getComputedStyle = saved.getStyle;
    categoryReportFixture = undefined;
    Object.assign(s, {books: saved.books, catalogs: saved.catalogs, events: saved.events});
    s.settings.statistics = saved.statistics;
    s.settings.multiBookEnabled = saved.multiBookEnabled;
    book.value = saved.book;
    tablet.value = saved.tablet;
    currency.value = saved.currency;
  }
  console.log("Report categories: two levels, center and tabs, measured callouts, simultaneous expansions, exact navigation IDs, counts, comparison, legacy and empty.");
}

// Separate row renderers outside the journal share the same presentation.
{
  const priorEvents = s.events;
  const priorStatistics = s.settings.statistics;
  const priorViewport = [globalThis.innerWidth, globalThis.innerHeight];
  [globalThis.innerWidth, globalThis.innerHeight] = [400, 800];
  const preset = { ...source, id: 123, date: mod.exports.today(), excludeStats: false,
    note: "测试标签显示", tags: ["行程"], postings: [[3, -1234]], gross: 1234, expense: 1234 };
  const reportMovement = { ...preset, kind: "repayment", operationLabel: "还款", postings: [[3, -1234], [5, 234]], expense: 0 };
  s.events = [reportMovement];
  s.settings.statistics = { order: ["flow"] };
  const priorReportFixture = categoryReportFixture;
  categoryReportFixture = ({ currency, books, tags, accounts }) => ({
    start: "2020-01-01", end: "2099-01-01", days: [], expense: 0, income: 0,
    currency, components: {}, scope: {books, tags, accounts},
    metricTotals: {还款:1234}, metricRows: {还款:[{eventId:123, amount:1234}]},
  });
  const report = mount(mod.exports.Reports, {});
  await settle();
  const repaymentMetric = report.all().find(el => el.type === "button" && contents(el).startsWith("还款"));
  assert.ok(repaymentMetric, "report repayment metric opens a visible row drilldown");
  repaymentMetric.props.onClick({currentTarget:repaymentMetric});
  await nextTick();
  const rows = report.all().find(el => el.props.class === "metric-drill");
  assert.equal(rows.open, true);
  assert.deepEqual(tagChips(descendants(rows)), ["#行程"]);
  assert.match(contents(rows), /12\.34/);
  rows.close();
  const priorTagCatalogs = s.tagCatalogs, priorBooks = s.books;
  s.books = [{id: 8, name: "合成甲"}, {id: 9, name: "合成乙"}];
  s.tagCatalogs = {
    8: {enabled: true, groups: [], tags: [{name: "行程", color: "#ffcc42", group: null}]},
    9: {enabled: true, groups: [], tags: [{name: "行程", color: "#6558d3", group: null}]},
  };
  await nextTick();
  report.all().find(el => el.props.class === "filter").props.onClick();
  await nextTick();
  const filterTags = () => report.all().filter(el => el.props.class === "report-tag");
  assert.equal(filterTags().length, 1);
  assert.equal(filterTags()[0].props.style["--tag-color"], "#ffcc42");
  const booksFilter = report.all().find(el => el.props["data-filter"] === "books");
  descendants(booksFilter).find(el => el.type === "button" && el.text === "重置筛选").props.onClick();
  await nextTick();
  assert.equal(filterTags().length, 1, "same-name tags still use one filter value");
  assert.deepEqual(descendants(filterTags()[0]).filter(el => el.props.class === "report-tag-swatch")
    .map(el => [el.props.title, el.props.style["--tag-color"]]), [["合成甲", "#ffcc42"], ["合成乙", "#6558d3"]]);
  report.all().find(el => el.props["aria-label"] === "关闭" && el.type === "button" && el.parent.props.class === "sheethead").props.onClick();
  report.unmount();
  categoryReportFixture = priorReportFixture;
  s.tagCatalogs = priorTagCatalogs;
  s.books = priorBooks;
  const map = mount(mod.exports.BillMap, { rows: [preset] });
  await nextTick();
  map.all().find(el => el.props.class === "bm-count").props.onClick();
  await nextTick();
  map.all().find(el => el.props.class === "bm-callout").props.onClick();
  await nextTick();
  const mapRow = map.all().find(el => el.props.class === "bm-bill");
  assert.deepEqual(tagChips(descendants(mapRow)), ["#行程"]);
  assert.match(contents(mapRow), /测试标签显示.*12\.34/);
  map.unmount();
  const anchor = element("button");
  anchor.rect = {left: 40, right: 100, top: 40, bottom: 70, height: 30};
  const child = mount(mod.exports.ChildActions, { owner: 7, book: 8, operation: "expense",
    source: "示例", rows: state.catalogs[8].expense, anchor });
  await child.all().find(textButton("查看账单")).props.onClick();
  await settle();
  const childRow = child.all().find(el => el.type === "article");
  assert.deepEqual(tagChips(descendants(childRow)), ["#test"]);
  assert.match(contents(childRow), /CNY.*0\.00.*样例备注/s);
  child.all().find(el => el.type === "dialog").close();
  child.unmount();
  let historicalOpen;
  const archive = mount(mod.exports.SupplementalHistory, { onOpen: event => historicalOpen = event.id });
  await settle();
  await archive.all().find(textButton("42")).props.onClick();
  await settle();
  const archiveRow = archive.all().find(el => el.type === "button" && contents(el).includes("查看账本记录"));
  assert.deepEqual(tagChips(descendants(archiveRow)), ["#行程"]);
  archiveRow.props.onClick({currentTarget: archiveRow});
  assert.equal(historicalOpen, 123);
  archive.unmount();
  s.events = priorEvents;
  s.settings.statistics = priorStatistics;
  [globalThis.innerWidth, globalThis.innerHeight] = priorViewport;
}

// Two different sort interactions. Only confirming a moved category writes.
const beforeSort = writes.length;
const selectedSort = [];
let backs = 0;
history.back = () => { backs++; };
const sortAnchor = element("button");
sortAnchor.rect = { right: 100, top: 36, bottom: 80 };
const menu = mount(mod.exports.BillSort, {
  anchor: sortAnchor,
  field: "time", direction: "desc",
  onSelect: (...args) => selectedSort.push(args),
});
const sortButtons = () => menu.all().filter(el => el.type === "button");
const sortDialog = menu.all().find(el => el.type === "dialog");
assert.equal(sortDialog.props.class, "rule-sort");
assert.equal(sortDialog.style.top, "86px");
await sortButtons()[1].props.onClick();
assert.deepEqual(selectedSort, []);
assert.equal(backs, 0);
sortButtons()[0].props.onClick();
assert.deepEqual(selectedSort, [["amount", "asc"]]);
assert.equal(backs, 1);
menu.unmount();
assert.equal(writes.length, beforeSort);

// Identical month, day and weekday across years must still be distinguishable.
{
  const previousEvents = s.events;
  const rule = { id: 81, history: [] };
  const billed = { ...source, rule: rule.id, date: "2025-01-02", category: "交通/地铁", postingLabels: ["自动"] };
  s.events = [billed];
  portal.props.id = "rule-bills-tools";
  const opened = [];
  const bills = mount(mod.exports.RuleBills, { rule, onDetails: row => opened.push(row.id) });
  const scheduledRow = bills.all().find(ledgerButton(123));
  assertSubwayCircle(scheduledRow, "recurring rule history");
  assert.deepEqual(tagChips(descendants(scheduledRow)), ["#test"], "recurring history displays tags");
  assert.deepEqual(postingBadges(descendants(scheduledRow)), ["自动", "不计收支"]);
  assert.match(contents(scheduledRow), /2025-01-02.*0\.00\s*CNY/);
  scheduledRow.props.onClick();
  assert.deepEqual(opened, [123]);
  const headings = () => bills.all().filter(el => el.props.class === "date-heading");
  const dates = () => headings().map(el => contents(el.children[0]));
  assert.deepEqual(dates(), ["01/02 星期四"]);
  s.events.push({ ...source, id: 124, rule: rule.id, date: "2020-01-02" });
  await nextTick();
  assert.deepEqual(dates(), ["2025/01/02 星期四", "2020/01/02 星期四"]);
  headings()[0].props.onClick();
  await nextTick();
  assert.deepEqual(headings().map(el => el.props["aria-expanded"]), [false, true]);
  const trigger = bills.all().find(el => el.props["aria-label"] === "账单排序");
  trigger.rect = sortAnchor.rect;
  trigger.props.onClick();
  await nextTick();
  const scheduleMenu = bills.all().find(el => el.type === "dialog");
  assert.equal(scheduleMenu.props.class, "rule-sort schedule");
  assert.equal(scheduleMenu.style.top, "36px");
  const actions = () => buttons(scheduleMenu);
  await actions()[1].props.onClick();
  actions()[0].props.onClick();
  await nextTick();
  assert.deepEqual(dates(), ["CNY"]);
  assert.equal(writes.length, beforeSort);
  bills.unmount();
  const categoryBills = mount(mod.exports.RuleBills, { categoryEvents: s.events, tools: portal, onDetails: row => opened.push(row.id) });
  const categoryDates = categoryBills.all().filter(el => el.props.class === "date-heading");
  assert.deepEqual(categoryDates.map(el => contents(el.children[0])), ["2025/01/02 星期四", "2020/01/02 星期四"]);
  const categoryRow = categoryBills.all().find(ledgerButton(123));
  assert.deepEqual(tagChips(descendants(categoryRow)), ["#test"], "primary-category history displays tags");
  assert.match(contents(categoryRow), /0\.00\s*CNY/);
  assert.doesNotMatch(contents(categoryRow), /2025-01-02/, "category history still omits the inline date");
  categoryRow.props.onClick();
  assert.deepEqual(opened, [123, 123]);
  categoryBills.unmount();
  delete portal.props.id;
  s.events = previousEvents;
}

const categories = mount(mod.exports.ChildSort, {
  title: "排序", siblings: ["a", "b"].map(name => [name, { name }]),
  parent: "fixture", owner: 7, book: 8, operation: "expense",
});
const grip = categories.all().find(el => el.props["aria-label"] === "排序 a");
grip.scrollIntoView = () => {};
const key = async key => {
  grip.props.onKeydown({ key, currentTarget: grip, preventDefault() {} });
  await nextTick();
};
await key("Enter");
await key("End");
assert.equal(writes.length, beforeSort);
await key("Tab");
await key("Enter");
await key("Enter");
assert.equal(writes.length, beforeSort);
await key("Enter");
await key("ArrowDown");
await key("Enter");
await settle();
assert.equal(writes.length, beforeSort + 1);
assert.equal(writes.at(-1).action, "category");
assert.deepEqual(writes.at(-1).data.expectedOrder, ["a", "b"]);
assert.deepEqual(writes.at(-1).data.siblingOrder, ["b", "a"]);
categories.unmount();
console.log("Sort condition selection and category reorder checks passed.");

s.tagCatalogs = { 8: { enabled: true, version: "fixture", tags: [],
  groups: [{ id: 1, name: "甲" }, { id: 2, name: "乙" }] } };
const tags = mount(mod.exports.Tags, { owner: 7, book: 8 });
const tagButton = label => tags.all().find(el => el.type === "button" &&
  (el.props["aria-label"] === label || el.text === label));
await tagButton("甲操作").props.onClick();
tagButton("排序").props.onClick();
await nextTick();
const tagWrites = writes.length;
const tagGrip = tagButton("移动甲");
for (const handler of [].concat(tagGrip.props.onKeydown))
  handler({ key: "ArrowDown", preventDefault() {} });
await nextTick();
assert.equal(writes.length, tagWrites);
await tagButton("保存排序").props.onClick();
assert.equal(writes.length, tagWrites + 1);
assert.deepEqual(writes.at(-1).data.order, [2, 1]);
assert.equal(writes.at(-1).data.version, "fixture");
tags.unmount();
console.log("Tag reorder stays in draft until explicitly saved.");

// Exercise the capture listener with and without selector support.
for (const supportsModal of [true, false]) {
  const handled = [];
  let capture;
  const add = window.addEventListener;
  window.addEventListener = (name, fn, ...args) => {
    if (name === "keydown") capture = fn;
    add(name, fn, ...args);
  };
  const form = mount({ setup() {
    const root = mod.exports.useFormSurface(event => handled.push(event.key));
    return () => h("section", { ref: root });
  } });
  window.addEventListener = add;
  const nonmodal = element("dialog");
  nonmodal.open = true;
  let modal;
  document.querySelector = selector => {
    assert.equal(selector, "dialog:modal");
    if (!supportsModal) throw new DOMException("Unsupported selector", "SyntaxError");
    return modal?.open ? modal : null;
  };
  document.querySelectorAll = selector => {
    assert.equal(selector, "dialog[open]");
    return [nonmodal, ...(modal?.open ? [modal] : [])];
  };
  let focused;
  const controls = [0, 1].map(i => ({
    getClientRects: () => [1], closest: () => null, focus() { focused = i; }
  }));
  form.all().find(el => el.type === "section").querySelectorAll = () => controls;
  document.activeElement = controls[1];
  const key = key => capture({ key, preventDefault() {} });
  key("7"); key("Tab");
  assert.equal(focused, 0);
  focused = undefined;
  const sheet = mount(mod.exports.FieldSheet, { title: "金额", inline: true });
  modal = sheet.all().find(el => el.type === "dialog");
  key("7"); key("Escape"); key("Tab");
  assert.deepEqual(handled, ["7"]);
  assert.equal(focused, undefined);
  modal.close();
  key("Escape");
  assert.deepEqual(handled, ["7", "Escape"]);
  sheet.unmount();
  form.unmount();
}
