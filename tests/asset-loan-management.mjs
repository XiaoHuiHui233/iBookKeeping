import assert from 'node:assert/strict';
import { getEventListeners, setMaxListeners } from 'node:events';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { compileScript, parse } from '@vue/compiler-sfc';
import { createRenderer, h, markRaw, nextTick, reactive } from 'vue';
import { readLoanRoute } from '../ui/assetLoans.ts';

// Only the platform boundary is stubbed. There is no browser or network.
// Node 26.7 accepts `true` on add but only reads options.capture on removal.
// Match the DOM so unmounted capture listeners cannot swallow later popstates.
class BrowserEvents extends EventTarget {
  removeEventListener(type, listener, options) {
    super.removeEventListener(type, listener, typeof options === 'boolean' ? { capture: options } : options);
  }
}
const windowEvents = new BrowserEvents();
const documentEvents = new BrowserEvents();
// Repeated in-memory mounts exercise a root whose production listeners live for the page lifetime.
setMaxListeners(0,windowEvents,documentEvents);
const storage = new Map();
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
};
globalThis.location = { pathname: '/', hash: '#assets', get href() { return 'https://unit.invalid/' + this.hash; } };
globalThis.PopStateEvent = class extends Event {
  constructor(state) { super('popstate'); this.state = state; }
};
let stack = [], index = 0;
function point(hash, state) { return { hash, state }; }
globalThis.history = {
  get state() { return stack[index]?.state ?? null; },
  pushState(state, _, hash = location.hash) {
    stack.splice(++index, stack.length, point(hash, state));
    location.hash = hash.startsWith('#') ? hash : new URL(hash).hash;
  },
  replaceState(state, _, hash = location.hash) { stack[index] = point(hash, state); location.hash = hash; },
  back() {
    if (!index) return;
    const { hash, state } = stack[--index];
    location.hash = hash.startsWith('#') ? hash : new URL(hash).hash;
    windowEvents.dispatchEvent(new PopStateEvent(state));
  },
  forward() {
    if (index + 1 >= stack.length) return;
    const { hash, state } = stack[++index];
    location.hash = hash.startsWith('#') ? hash : new URL(hash).hash;
    windowEvents.dispatchEvent(new PopStateEvent(state));
  },
};
globalThis.window = {
  location, scrollY: 0, setTimeout, clearTimeout, setInterval() {}, isSecureContext: true,
  innerWidth: 390, innerHeight: 844,
  scrollTo(_, y) { this.scrollY = y; },
  addEventListener: windowEvents.addEventListener.bind(windowEvents),
  removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
};
globalThis.Document = class {};
globalThis.HTMLElement = class {};
globalThis.document = Object.assign(new Document(), {
  cookie: '',
  documentElement: { dataset: {}, style: { setProperty() {} }, classList: { toggle() {}, remove() {} } },
  addEventListener: documentEvents.addEventListener.bind(documentEvents),
  removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  querySelector() { return null; },
});
globalThis.matchMedia = query => ({ matches: query === '(max-width: 600px)', addEventListener() {}, removeEventListener() {} });

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export {default as LoanManagement} from './ui/LoanManagement.vue';
    export {default as LedgerRow} from './ui/LedgerRow.vue';
    export {default as AssetSettings} from './ui/AssetSettings.vue';
    export {default as AssetCreditGroupDetail} from './ui/AssetCreditGroupDetail.vue';
    export {default as AccountBadge} from './ui/AccountBadge.vue';
    export {default as App} from './ui/App.vue';
    export {phone, tablet} from './ui/appearance';
    export * from './ui/assetPreferences';
    export {accountGroups} from './ui/accountTemplates';
    export {s, book, reload} from './ui/store';
  ` }, bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['vue', 'maplibre-gl/*'], loader: { '.svg': 'text', '.css': 'empty' },
  plugins: [{
    name: 'vue-inline-template', setup(bundle) {
      bundle.onLoad({ filter: /\.vue$/ }, ({ path }) => ({
        loader: 'ts',
        contents: compileScript(parse(readFileSync(path, 'utf8')).descriptor, { id: path, inlineTemplate: true }).content,
      }));
    },
  }],
});
const bundle = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundle, bundle.exports, createRequire(import.meta.url));
const { LoanManagement, LedgerRow, App, AssetSettings, AccountBadge, phone, tablet, accountGroup, groups, preferences, accountGroups, s, book, reload } = bundle.exports;

globalThis.HTMLElement = class {};
function node(tag, text = '') {
  return markRaw(Object.setPrototypeOf({ tag, text, props: {}, children: [], style: {}, classList: { add() {}, remove() {} },
    get options() { return this.children.filter(child => child.tag === 'option'); },
    ownerDocument: document, getRootNode() { return document; },
    focus() { document.activeElement = this; }, scrollTo() {},
    addEventListener(type, listener) { (this.listeners ??= new Map()).set(type, listener); },
    removeEventListener(type) { this.listeners?.delete(type); },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    get isConnected() { return !!this.parent; },
    get parentElement() { return this.parent; },
    showModal() {
      this.open = true;
      flatten(this).find(el => el.props.autofocus === true || el.props.autofocus === "")?.focus();
    }, close() { this.open = false; },
    get offsetHeight() { return 218; },
    getBoundingClientRect() { return { left: 328, top: 118, bottom: 162 }; },
    getAttribute(name) { return this.props[name] == null ? null : String(this.props[name]); },
    matches(selector) { return selector.startsWith('[') && this.getAttribute(selector.slice(1,-1)) !== null; },
    closest(selector) {
      for (let at = this; at; at = at.parent)
        if (selector.startsWith('.') ? (at.props.class || '').split(' ').includes(selector.slice(1))
          : selector.startsWith('[') ? selector.slice(1,-1) in at.props : at.tag === selector) return at;
    },
    querySelector(selector) {
      const attr = /^\[([^=]+)="([^"]*)"\]$/.exec(selector);
      if (attr) return flatten(this).find(el => String(el.props[attr[1]]) === attr[2]);
      if (selector.startsWith('[')) return flatten(this).find(el => selector.slice(1,-1) in el.props);
      if (selector.startsWith('.')) return flatten(this).find(el => (el.props.class || '').split(' ').includes(selector.slice(1)));
    },
  }, HTMLElement.prototype));
}
function remove(el) {
  if (el.parent) {
    const index = el.parent.children.indexOf(el);
    if (index >= 0) el.parent.children.splice(index, 1);
    el.parent = null;
  }
}
function insert(el, parent, anchor) {
  remove(el);
  parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, el);
  el.parent = parent;
}
const portal = node('body');
const renderer = createRenderer({
  insert, remove, querySelector: selector => selector === 'body' ? portal : null,
  createElement: tag => node(tag), createText: text => node('text', text),
  createComment: text => node('comment', text), setText: (el, text) => { el.text = text; },
  setElementText: (el, text) => { el.children = []; el.text = text; },
  patchProp: (el, prop, _, value) => { el.props[prop] = value; },
  parentNode: el => el.parent, nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  insertStaticContent(text, parent, anchor) { const el = node('static', text); insert(el, parent, anchor); return [el, el]; },
});
const flatten = el => [el, ...el.children.flatMap(flatten)];
const text = el => (typeof el.text === 'string' && el.tag !== 'comment' ? el.text : '') + el.children.map(text).join('');
const a = (id, kind, name, extra) => ({ id, kind, name, currency: 'CNY', balance: id * 10, visible: true, ...extra });

const badge = label => ({ type: 'preset', label });
test('historical account logo uses the catalog art without reclassifying the account', () => {
  const original = a(1, '其他', 'Fixture', { importedBadge: badge('公积金') });
  const check = (account, bank) => {
    const root = node('root');
    renderer.render(h(AccountBadge, { account, bank }), root);
    const wrapper = root.children[0];
    return [wrapper.props['data-logo'], wrapper.children.find(el => el.tag === 'img')?.props.src];
  };
  const changed = { ...original, presentationLogo: 'bank-icbc' };
  assert.deepEqual(check(changed), ['bank-icbc', '/account-logos/art/bank-icbc.svg']);
  assert.deepEqual(check(changed), check(undefined, '工商银行'));
  assert.deepEqual(check({ ...original, presentationLogo: 'missing' }), check(original));
  assert.notEqual(check(original)[0], 'bank-icbc');
  assert.equal(accountGroup(changed), accountGroup(original));
});
const classificationCases = [
  ['资金账户', '银行', { subtype: '借记卡' }],
  ['资金账户', '其他', { importedBadge: badge('公积金') }],
  ['资金账户', '钱包', { subtype: '现金钱包', currency: 'HKD', balance: -123 }],
  ['资金账户', '日常账户', { subtype: '微信零钱通' }],
  ['信用账户', '借入', { importedBadge: badge('蚂蚁花呗'), balance: 123 }],
  ['信用账户', '信贷', { subtype: '贷记卡', balance: 123 }],
  ['信用账户', '借入', { importedBadge: badge('其他信用') }],
  ['信用账户', '房贷', {}],
  ['信用账户', '借入', { subtype: '公积金房贷' }],
  ['信用账户', '借入', { legacyCredit: true, importedBadge: badge('借入'), included: true }],
  ['信用账户', '借出', { legacyCredit: true, included: true }],
  ['信用账户', '借出', { subtype: '贷款' }],
  ['充值账户', '交通卡', { subtype: '公交卡' }],
  ['充值账户', '其他', { importedBadge: badge('话费') }],
  ['充值账户', '其他', { subtype: '商城储值卡' }],
  ['理财账户', '投资', { importedBadge: badge('股票') }],
  ['理财账户', '其他', { subtype: '券商' }],
];

test('iCost classification uses structured types regardless of signs, currencies and inclusion', () => {
  assert.deepEqual(groups.slice(0, 4), ['资金账户', '信用账户', '充值账户', '理财账户']);
  for (const [expected, kind, fields] of classificationCases) {
    const account = a(9001, kind, '同名样本', fields);
    for (const variant of [account, { ...account, visible: false, included: false },
      { ...account, currency: 'JPY', balance: -account.balance }]) {
      Object.freeze(variant);
      assert.equal(accountGroup(variant), expected, `${kind}/${fields.subtype ?? fields.importedBadge?.label ?? ''}`);
    }
  }
});

test('creation presets agree with the default list and unknown imports are not classified by name', () => {
  for (const { title, items } of accountGroups)
    for (const { kind, name } of items)
      assert.equal(accountGroup({ kind, subtype: name }), title, name);
  assert.equal(accountGroup({ kind: '其他', name: '话费', importedBadge: { type: 'bank', label: '话费' } }), '其他');
  assert.equal(accountGroup({ kind: '借入', name: '公积金房贷', importedBadge: badge('借入') }), '应付账户');
  assert.equal(accountGroup({ kind: '银行', subtype: '储蓄卡', importedBadge: badge('公积金房贷') }), '资金账户');
  assert.equal(accountGroup({ kind: '银行', subtype: '未识别', importedBadge: badge('贷款') }), '资金账户');
  assert.equal(accountGroup({ kind: '信贷', importedBadge: badge('公积金') }), '信用账户');
  assert.equal(accountGroup({ kind: '其他', importedBadge: badge('其他应付') }), '其他');
  assert.equal(accountGroup({ kind: '借入', legacyCredit: 'true' }), '应付账户');
});
function mount(path, overrides = {}) {
  const writes = [], add = [], nav = [];
  let backs = 0;
  const props = reactive({ page: readLoanRoute(path), accounts: [a(1, '借入', '归档样本'), a(2, '借出', '借出样本'),
    a(3, '借入', '借入样本'), a(4, '借入', '隐藏样本', {visible: false}), a(5, '借入', '其他账本', {assetBook: 8})],
    ownerBook: 7, archivedIds: new Set([1]), onHome: true, assetEnabled: true, active: true,
    balance: account => `${account.currency} ${account.balance}`, save: async changes => {
      writes.push(changes);
      if ('loansOnAssetHome' in changes) props.onHome = changes.loansOnAssetHome;
    },
    onBack: () => backs++, onAdd: seed => add.push(seed),
    onNavigate: (path, replace = false) => { nav.push([path, replace]); props.page = readLoanRoute(path); },
    ...overrides,
  });
  const root = node('root'), app = renderer.createApp({ render: () => h(LoanManagement, props) });
  app.mount(root);
  const buttons = () => flatten(root).filter(n => n.tag === 'button');
  const button = name => {
    const matches = buttons().filter(n => (n.props['aria-label'] || text(n)) === name);
    assert.equal(matches.length, 1, `button: ${name}`);
    return matches[0];
  };
  return { props, writes, add, nav, backs: () => backs, buttons, button, text: () => text(root),
    unmount: () => app.unmount(), async click(name) { await button(name).props.onClick(); await nextTick(); } };
}

test('active segment, account detail and plus dispatch the same scoped kind', async () => {
  const view = mount('assets/loans/in');
  assert.equal(view.button('借入').props['aria-pressed'], true);
  assert.equal(view.button('借出').props['aria-pressed'], false);
  assert.match(view.text(), /借入样本.*CNY 30/);
  assert.match(view.text(), /隐藏样本.*已隐藏/);
  assert.doesNotMatch(view.text(), /归档样本|借出样本|其他账本|暂无数据/);
  await view.click('借入样本详情');
  assert.deepEqual(view.nav.pop(), ['assets/loans/in/account/3', false]);
  await view.click('返回');
  assert.equal(view.backs(), 1);
  view.props.page = readLoanRoute('assets/loans/in');
  await nextTick();
  await view.click('借出');
  assert.deepEqual(view.nav.pop(), ['assets/loans/out', true]);
  assert.equal(view.button('借出').props['aria-pressed'], true);
  await view.click('新增借出账户');
  assert.deepEqual(view.add, [{kind:'借出', loan:true, fixedLoanKind:true}]);
  view.unmount();
});

test('empty state and menu actions perform only the intended preferences or archive write', async () => {
  const view = mount('assets/loans/in', { accounts: [a(1, '借入', '归档样本'), a(2, '借出', '借出样本')] });
  assert.match(view.text(), /暂无数据/);
  await view.click('更多');
  assert.deepEqual(view.buttons().slice(-3).map(n => n.props['aria-label'] || text(n)), ['显示范围同时显示在资产首页', '查看已归档', '排序']);
  await view.click('显示范围同时显示在资产首页');
  await view.click('仅在借入／借出管理页显示');
  assert.deepEqual(view.writes, [{loansOnAssetHome:false}]);
  view.props.page = readLoanRoute('assets/loans/in');
  await nextTick();
  await view.click('更多');
  await view.click('查看已归档');
  assert.match(view.text(), /归档样本/);
  assert.doesNotMatch(view.text(), /借出样本/);
  await view.click('恢复归档样本');
  assert.deepEqual(view.writes[1], {organize:{operation:'restore', account:1}});
  view.unmount();
});

test('sorting swaps active loan accounts without moving other rows in the persisted order', async () => {
  const view = mount('assets/loans/in/sort', { accounts: [a(3, '借入', '甲'), a(2, '借出', '乙'), a(4, '借入', '丙')] });
  assert.equal(view.button('上移甲').props.disabled, true);
  await view.click('下移甲');
  assert.deepEqual(view.writes, [{accountOrder:[4, 2, 3]}]);
  view.unmount();
});

test('only genuine loans appear in the two archive lists', () => {
  const options = {
    archivedIds: new Set([1, 2, 3, 4, 5, 6, 7, 8]),
    accounts: [a(1, '借入', '个人借款', {balance: 0}), a(2, '借出', '个人出借', {visible: false}),
      a(3, '借入', '旧信用甲', {legacyCredit: true, importedBadge: badge('借入')}),
      a(4, '借出', '旧信用乙', {legacyCredit: true}),
      a(5, '借出', '贷款样本', {subtype: '贷款'}), a(6, '房贷', '房贷样本'),
      a(7, '借入', '别的账本', {assetBook: 8}), a(8, '信贷', '消费样本')],
  };
  for (const [segment, name] of [['in', '个人借款'], ['out', '个人出借']]) {
    const view = mount(`assets/loans/${segment}/archive`, options);
    try {
      assert.deepEqual(view.buttons().map(n => n.props['aria-label']).filter(label => label?.startsWith('恢复')), [`恢复${name}`]);
    } finally { view.unmount(); }
  }
});

test('phone asset entries navigate independently and back restores the actual home state', async () => {
  index = 0;
  stack = [point('#assets', null)];
  location.hash = '#assets';
  window.scrollY = 0;
  const requests = [], writes = [];
  let saved = {};
  globalThis.fetch = async (url, options) => {
    requests.push([url, options.method]);
    const endpoint = url.split('?')[0].split('/').at(-1);
    if (endpoint === 'write') {
      const { action, data } = JSON.parse(options.body);
      writes.push({ action, data });
      saved = { ...saved, ...data.changes };
      return { ok: true, json: async () => ({}) };
    }
    const responses = {
      session: { user: 'fixture', profileId: 19 }, 'state-version': { version: '1' },
      state: { books: [{ id: 7, name: '样本账本' }], accounts: [a(1, '钱包', '钱包样本'), a(2, '借入', '借入样本'), a(3, '借出', '借出样本')],
        events: [], settings: { assetBooks: { 7: saved } } },
      assetSummary: { balances: {}, balancesCny: { 1: '0', 2: '0', 3: '0' } }, credit: {},
    };
    assert.ok(endpoint in responses, `unexpected network: ${url}`);
    return { ok: true, json: async () => responses[endpoint] };
  };
  const root = node('root'), app = renderer.createApp(App);
  const visible = el => el.style.display !== 'none' && (!el.parent || visible(el.parent));
  const all = () => [...flatten(root), ...flatten(portal)].filter(visible);
  const find = (tag, label) => all().find(el => el.tag === tag && (el.props['aria-label'] || text(el).trim()) === label);
  const settle = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick(); };
  try {
    app.mount(root);
    await settle();
    const funds = all().find(el => el.tag === 'button' && text(el).startsWith('资金账户'));
    assert.ok(funds, 'asset home rendered with fixture funds group');
    funds.props.onClick();
    await nextTick();
    assert.equal(funds.props['aria-expanded'], false);
    find('button', '遮蔽金额').props.onClick({ detail: 0 });
    await nextTick();
    for (const [kind, slug] of [['借入', 'in'], ['借出', 'out']]) {
      const entry = find('button', `${kind}管理`);
      assert.ok(entry);
      window.scrollY = 371;
      entry.props.onClick();
      await settle();
      assert.equal(location.hash, `#assets/loans/${slug}`);
      assert.equal(find('button', kind).props['aria-pressed'], true);
      assert.equal(find('nav', '主导航'), undefined);
      assert.equal(find('button', `${kind}管理`), undefined);
      find('button', `${kind}样本详情`).props.onClick();
      await settle();
      assert.equal(location.hash, `#assets/loans/${slug}/account/${kind === '借入' ? 2 : 3}`);
      assert.ok(find('h1', `${kind}样本`));
      assert.ok(find('button', '编辑账户'));
      const adjust = find('button', '调整余额');
      adjust.props.onClick({currentTarget:adjust});
      await settle();
      assert.ok(find('dialog', '余额调整')?.open);
      assert.equal(find('input', '账户当前余额')?.props.placeholder, '请输入账户当前余额（••••）');
      history.back();
      await settle();
      assert.equal(find('dialog', '余额调整'), undefined);
      assert.ok(document.activeElement === adjust, 'return to the exact shared loan control');
      find('button', '返回').props.onClick();
      await settle();
      assert.equal(location.hash, `#assets/loans/${slug}`);
      if (kind === '借出') {
        find('button', '新增借出账户').props.onClick();
        await settle();
        assert.ok(find('h2', '新增借出账户'), `headings: ${all().filter(el => el.tag === 'h2').map(text).join(', ')}`);
        assert.equal(find('h2', '选择类型'), undefined);
        history.back();
        await settle();
        assert.equal(location.hash, '#assets/loans/out');
        assert.equal(find('h2', '新增借出账户'), undefined);
      }
      find('button', '返回').props.onClick();
      await settle();
      assert.equal(location.hash, '#assets');
      assert.equal(window.scrollY, 371);
      assert.strictEqual(document.activeElement, entry);
      assert.equal(funds.props['aria-expanded'], false);
      assert.ok(find('button', '显示金额'));
    }
    phone.value = false;
    await settle();
    find('button', '借入管理').props.onClick();
    await settle();
    assert.equal(location.hash, '#assets');
    assert.ok(find('button', '新增借入账户'));
    assert.ok(requests.some(([url]) => url.startsWith('/api/v1/state?owner=19&book=')));
    assert.deepEqual(writes, []);

    phone.value = true;
    await settle();
    assert.ok(find('button', '借入样本详情'));
    find('button', '借入管理').props.onClick();
    await settle();
    await find('button', '更多').props.onClick();
    find('button', '显示范围同时显示在资产首页').props.onClick();
    await settle();
    await find('button', '仅在借入／借出管理页显示').props.onClick();
    await settle();
    assert.equal(find('button', '仅在借入／借出管理页显示').props['aria-pressed'], true);
    assert.deepEqual(writes, [{ action: 'assetPreferences', data: { owner: 19, book: 7, changes: { loansOnAssetHome: false } } }]);
    find('button', '返回').props.onClick();
    await settle();
    assert.ok(find('button', '借入样本详情'));
    find('button', '返回').props.onClick();
    await settle();
    assert.ok(find('button', '借入管理'));
    assert.equal(find('button', '借入样本详情'), undefined);
    assert.equal(find('button', '借出样本详情'), undefined);
  } finally { app.unmount(); phone.value = true; }
});

test('assets and hidden assets share classification and keep the book’s explicit groups and order', async () => {
  index = 0;
  stack = [point('#assets', null)];
  location.hash = '#assets';
  const active = classificationCases.map(([, kind, fields], i) => a(i + 1, kind, `样本${i + 1}`, {included:true, ...fields}));
  const hidden = active.map(account => ({...account, id: account.id + 100, visible:false, included:false}));
  const linkedMortgage = a(40, '借入', '计划对应样本', {included:true});
  const personalLoan = a(41, '借入', '往来样本', {included:true});
  const archived = a(42, '其他', '归档充值样本', {subtype:'商城储值卡'});
  const combined = a(43, '钱包', active[2].name, {subtype:'现金钱包', currency:'USD', included:true});
  const standalone = a(44, '钱包', '港币零钱样本', {subtype:'现金钱包', currency:'HKD', included:true});
  const archivedLoan = a(45, '借入', '已归档往来', {included:true});
  const accounts = [...active, ...hidden, linkedMortgage, personalLoan, archived, combined, standalone, archivedLoan];
  const saved = { groups: ['理财账户', '充值账户', '资金账户', '信用账户'], folders: { 自定义组: [2, 102] }, archivedAccounts:[42,45], loansOnAssetHome:false };
  const fx = Object.fromEntries(accounts.map(({id}) => [id, '100']));
  const native = Object.fromEntries(accounts.map(({id}) => [id, 200]));

  globalThis.fetch = async (url, options) => {
    const endpoint = url.split('?')[0].split('/').at(-1);
    const responses = {
      session: {user:'fixture', profileId:19}, 'state-version':{version:'7'},
      state: {books:[{id:7, name:'分类样本'}], accounts, events:[], accountPresentationGroups:[[3,43]],
        mortgages:[{book:7, liability:40, currency:'CNY', remaining:500, original:1000}], settings:{assetBooks:{7:saved}}},
      assetSummary: {balances:native, balancesCny:fx}, credit:{},
    };
    assert.ok(endpoint in responses, `unexpected request: ${options.method} ${url}`);
    return {ok:true, json:async () => structuredClone(responses[endpoint])};
  };
  const root = node('root'), app = renderer.createApp(App);
  const byClass = (el, cls) => flatten(el).filter(n => typeof n.props.class === 'string' && n.props.class.split(' ').includes(cls));
  const groupNames = (items, ...labels) => items.map(item => {
    const nodes = labels.flatMap(label => byClass(item, label));
    assert.equal(nodes.length, 1, 'each group has one visible heading');
    return text(nodes[0]).replace(/\s*\(\d+\)$/, '');
  });
  const loanEntry = kind => flatten(root).find(el => el.props['aria-label'] === `${kind}管理`);
  const loanAmount = kind => text(byClass(loanEntry(kind), 'asset-loan-amount')[0]);
  function verifyRows(sections, names, rowClass) {
    for (const [i, [expected]] of classificationCases.entries()) {
      const section = sections[names.indexOf(i === 1 ? '自定义组' : expected)];
      assert.equal(byClass(section, rowClass).filter(row => text(row) === active[i].name).length, 1, active[i].name);
    }
  }
  const settle = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick(); };
  try {
    app.mount(root);
    await settle();
    const home = byClass(root, 'asset-phone-group');
    const homeNames = groupNames(home, 'asset-group-label');
    assert.deepEqual(homeNames, [...saved.groups, '自定义组']);
    verifyRows(home, homeNames, 'asset-row-name');
    const funds = home[homeNames.indexOf('资金账户')];
    assert.match(text(byClass(funds, 'asset-group-total')[0]), /^余额：¥/);
    assert.ok(byClass(funds, 'asset-row-balance').some(row => /^HKD/.test(text(row))));
    assert.ok(byClass(funds, 'asset-row-balance').some(row => /^¥ 2(?:\.00)?$/.test(text(row))));
    assert.match(text(home[homeNames.indexOf('信用账户')]), /计划对应样本\[贷款\]/);
    assert.match(text(home[homeNames.indexOf('自定义组')]), /样本2公积金/);
    assert.doesNotMatch(text(root), /归档充值样本|往来样本/);
    const eye = flatten(root).find(el => el.props['aria-keyshortcuts'] === 'Shift+Enter');
    eye.props.onKeydown({key:'Enter', shiftKey:true, preventDefault() {}});
    await settle();
    const hiddenGroups = byClass(root, 'hidden-asset-group');
    const hiddenNames = groupNames(hiddenGroups, 'hidden-group-name', 'asset-group-label');
    assert.deepEqual(hiddenNames, [...saved.groups, '自定义组']);
    verifyRows(hiddenGroups, hiddenNames, 'hidden-asset-name');
    assert.match(text(hiddenGroups[hiddenNames.indexOf('自定义组')]), /样本2不计入公积金/);
    const hiddenCredit = hiddenGroups[hiddenNames.indexOf('信用账户')];
    assert.match(text(hiddenCredit), /\[蚂蚁花呗\]/);
    assert.match(text(byClass(hiddenCredit, 'asset-group-total')[0]), /^欠款: ¥0(?:\.00)?$/);
    history.back();
    await settle();
    assert.match(loanAmount('借入'), /^¥ 2(?:\.00)?$/);
    loanEntry('借入').props.onClick();
    await settle();
    const loanDetails = byClass(root, 'loan-row-content').filter(el => el.tag === 'button');
    assert.deepEqual(loanDetails.map(el => el.props['aria-label']), ['往来样本详情']);
    assert.deepEqual(preferences(7).groups.slice(0, 4), saved.groups);
    for (const panel of ['groups', 'income']) {
      const settingsRoot = node('root');
      const settingsApp = renderer.createApp({render: () => h(AssetSettings, {owner:19, masked:false, panel})});
      settingsApp.mount(settingsRoot);
      try {
        await settle();
        const labels = byClass(settingsRoot, 'name').map(text);
        if (panel === 'groups') assert.deepEqual(labels, [...saved.groups, '应收账户', '应付账户']);
        else assert.ok(labels.includes('样本2公积金'), 'picker shows the reviewed import type');
      } finally { settingsApp.unmount(); }
    }
    assert.deepEqual(JSON.parse(JSON.stringify(s.accounts)), accounts);
    assert.deepEqual(JSON.parse(JSON.stringify(s.settings.assetBooks[7])), saved);

    // An empty personal-loan book still has credit and mortgage accounts.
    // Other books, a placeholder, signs, labels and names cannot fill it.
    history.back();
    s.accounts = [linkedMortgage, a(6, '信贷', '借入', {subtype:'信用卡', included:true, tags:['借入']}),
      ...active.filter(row => row.legacyCredit), ...hidden.filter(row => row.legacyCredit),
      a(8, '房贷', '借出', {included:true}), a(41, '借出', '其他账本', {assetBook:8, included:true}),
      a(42, '借入', '占位', {placeholder:true, included:true})];
    await settle();
    for (const kind of ['借入', '借出']) {
      assert.match(loanAmount(kind), /^¥ 0(?:\.00)?$/);
      loanEntry(kind).props.onClick();
      await settle();
      assert.deepEqual(byClass(root, 'loan-row-content'), []);
      assert.deepEqual(byClass(root, 'loan-empty').map(text), ['暂无数据']);
      history.back();
      await settle();
    }
    phone.value = false;
    await settle();
    loanEntry('借入').props.onClick();
    await settle();
    assert.ok(flatten(root).some(el => el.tag === 'p' && text(el) === '暂无数据'));
  } finally { app.unmount(); phone.value = true; }
});

async function mountHiddenAssets(extraAccounts = [], loanFixture = {}) {
  index = 0;
  stack = [point('#assets', null)];
  location.hash = '#assets';
  window.scrollY = 0;
  storage.delete('active-book:fixture');
  book.value = 7;
  const saved = {};
  const accounts = [
    a(101,'钱包','[原名]合并样本',{visible:false,included:false}),
    a(102,'钱包','[原名]合并样本',{visible:false,currency:'USD'}),
    a(103,'钱包','[原名]合并样本',{currency:'HKD'}),
    a(104,'信贷','隐藏信用样本',{visible:false,subtype:'信用卡',accountDisplay:{statementDay:6}}),
    a(105,'钱包','其他账本账户',{visible:false,assetBook:8}),
    a(106,'银行','空白样本',{visible:false}),
    ...extraAccounts,
  ];
  const e = (id,date,postings,operationLabel,book=7) => ({id,book,date,time:'08:12',currency:'CNY',kind:'income',tags:[],postings,operationLabel});
  const events = [e(1,'2025-04-01',[[101,500]],'最早流水'),
    e(2,'2025-05-05',[[101,-100],[103,100]],'样本转出'), e(3,'2025-05-05',[[101,300]],'样本转入'),
    e(4,'2025-05-04',[[102,250]],'美元流水'), e(5,'2025-05-05',[[101,99900]],'其他账本流水',8), ...(loanFixture.events ?? [])];
  const writes = [], fixture = {accounts,saved,events,writes,currencyPrefs:undefined};
  globalThis.fetch = async (url, options) => {
    const endpoint = url.split('?')[0].split('/').at(-1);
    if (url.split("?")[0].endsWith(`/receipts/${endpoint}`) && events.some(e => e.id === Number(endpoint)) && !options?.body)
      return {ok:true,json:async () => ({items:[]})};
    if (endpoint === 'write') {
      writes.push(JSON.parse(options.body));
      assert.ok(fixture.handleWrite, 'unexpected write');
      return fixture.handleWrite(writes.at(-1));
    }
    if (endpoint === 'creditGroup' && loanFixture.creditGroup) {
      const request = JSON.parse(options.body);
      return {ok:true,json:async () => loanFixture.creditGroup(request, events)};
    }
    const responses = {
      session:{user:'fixture',profileId:19}, 'state-version':{version:String(writes.length+1)},
      state:{books:[{id:7,name:'样本账本'},{id:8,name:'其他账本'}],accounts,events, historicalLoanPlans:loanFixture.plans,
        catalogs:{7:{expense:{其他:{name:'其他',parent:'',hidden:false}}}},
        accountPresentationGroups:[[101,102,103],...(loanFixture.presentationGroups ?? [])],currencyPrefs:fixture.currencyPrefs,settings:{multiBookEnabled:true,assetBooks:{7:saved},
          timePreferences:loanFixture.timePreferences}},
      assetSummary:{balances:{101:700,102:250,103:100},balancesCny:{101:'700',102:'1800',103:'90'},...loanFixture.assetSummary},credit:loanFixture.credit ?? {},
      'fx-quotes':{rows:[]},
    };
    assert.ok(endpoint in responses, `unexpected request: ${options.method} ${url}`);
    return {ok:true,json:async () => structuredClone(responses[endpoint])};
  };
  const root = node('root'), app = renderer.createApp(App);
  const visible = el => el.style.display !== 'none' && (el.tag !== 'dialog' || el.open) && (!el.parent || visible(el.parent));
  const all = () => [...flatten(root),...flatten(portal)].filter(visible);
  const find = (tag,label,from=all()) => from.find(el => el.tag===tag && (el.props['aria-label'] || text(el).trim())===label);
  const dialog = () => all().find(el => el.tag==='dialog' && el.props['aria-labelledby']==='hidden-assets-title');
  const inside = () => dialog() ? flatten(dialog()).filter(visible) : [];
  const settle = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick(); };
  function click(label,from) {
    const button = find('button',label,from);
    assert.ok(button,`missing button: ${label}`);
    button.props.onClick({currentTarget:button,detail:0,preventDefault(){}});
    return button;
  }
  app.mount(root);
  await settle();
  const eye = () => all().find(el => el.props['aria-keyshortcuts']==='Shift+Enter');
  const open = async () => {
    eye().props.onKeydown({key:'Enter',shiftKey:true,preventDefault(){}});
    await settle();
  };
  return Object.assign(fixture,{all,root,app,settle,eye,open,dialog,inside,find,click});
}

for (const width of [600, 601, 1024, 1440]) {
  test(`account automatic expense opens the same bill detail at ${width}px`, async () => {
    const previous = [phone.value, tablet.value, window.innerWidth, window.innerHeight];
    const layout = (w, h) => {
      [window.innerWidth, window.innerHeight] = [w, h];
      phone.value = w <= 600;
      tablet.value = w >= 960 && w > h;
      windowEvents.dispatchEvent(new Event('resize'));
    };
    layout(width, width === 1024 ? 1180 : 844);
    const debit = a(107,'银行','合成扣费账户');
    const automatic = {id:111, book:7, date:'2025-05-05', time:'00:00', timezone:'Asia/Shanghai',
      executedAt:'2025-05-05T02:00:00Z', currency:'CNY', type:'expense', kind:'expense', gross:635, expense:635, income:0,
      postings:[[107,-635]], note:'合成周期扣费', tags:[], rule:42, canEdit:false, canDelete:false, canRefund:true,
      editBlockReason:'流水关联周期规则', deleteBlockReason:'流水关联周期规则'};
    const v = await mountHiddenAssets([debit],{events:[automatic]});
    try {
      v.click('合成扣费账户详情');
      await v.settle();
      const posting = v.all().find(el => el.props['data-event-id'] === automatic.id);
      assert.ok(posting, 'tap the actual account posting');
      posting.props.onClick({currentTarget:posting});
      await v.settle();
      const receipts = v.all().filter(el => el.tag === 'dialog' && /^(账单|流水)详情$/.test(el.props['aria-label']));
      assert.deepEqual(receipts.map(el => el.props['aria-label']), ['账单详情']);
      const [receipt] = receipts, fields = flatten(receipt);
      assert.ok(v.find('h2','账单详情',fields));
      assert.deepEqual(fields.filter(el => el.props['data-bill-action']).map(el => text(el)), ['编辑','删除','退款','存为模板']);
      assert.equal(fields.filter(el => el.props['data-bill-group']).length,6);
      assert.equal(fields.filter(el => el.props.role === 'switch').length,3);
      assert.match(text(receipt), /合成周期扣费/);
      assert.doesNotMatch(text(receipt), /流水详情|服务器实际执行|凭证附件|流水关联周期规则|#111/);
      assert.ok(document.activeElement === v.find('button','返回',fields));
      for (const [w,h] of [[601,844], [1180,820], [820,1180], [600,844]]) {
        layout(w,h);
        await v.settle();
        assert.ok(v.all().includes(receipt), 'resize and rotation must not remount the open receipt');
      }
      history.back();
      await v.settle();
      assert.equal(v.all().includes(receipt),false);
      assert.ok(document.activeElement === posting);
      assert.deepEqual(v.writes,[]);
    } finally {
      v.app.unmount();
      [phone.value, tablet.value, window.innerWidth, window.innerHeight] = previous;
    }
  });
}

test('credit header and phone, hidden and wide rows display remaining loan principal plus interest once', async () => {
  const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
  const accounts = [a(201,'房贷','在贷合成甲',{included:true}), a(202,'房贷','在贷合成乙',{visible:false,included:false}),
    a(205,'信贷','合成双币',{subtype:'贷记卡',included:true}), a(206,'信贷','合成双币',{subtype:'贷记卡',currency:'USD',included:true})];
  const past = '2020-01-01';
  const plans = accounts.slice(0,2).map(account => ({book:7, account:account.id, currency:'CNY',
    installments:[{status:'remaining',date:'2099-01-10'}], totals:{remainingPrincipal:9000,remainingInterest:1000,total:17500}}));
  const events = [201,202,205,206].map((id,i) => ({id:id+100,book:7,date:past,kind:'opening',time:'00:00', tags:[],
    currency:id===206 ? 'USD' : 'CNY', expense:0, income:0, postings:[[id,i<2 ? -9000 : -1000]]}));
  const assetSummary = {date,balances:{201:-9000,202:-9000,205:-1000,206:-1000},
    balancesCny:{201:'-10000',202:'-10000',205:'2000',206:'-7000'},
    native:{assets:0, debt:11000, net:-11000}, assets:0, debt:15000, net:-15000,
    loanDisplay:{201:{balance:-10000,cny:'-10000'},202:{balance:-10000,cny:'-10000'}}};
  const v = await mountHiddenAssets(accounts,{events,plans,assetSummary,presentationGroups:[[205,206]]});
  const classes = (key, scope=v.all()) => scope.filter(el => String(el.props.class).split(' ').includes(key));
  const row = name => classes('asset-row-content').find(el => text(el).includes(name));
  const header = () => classes('asset-group-toggle').find(el => /^信用账户/.test(text(el)));
  try {
    await v.settle();
    assert.match(text(header()), /信用账户\s*\(2\).*欠款: ¥150(?:\.00)?$/);
    assert.match(text(row('在贷合成甲')), /-¥100(?:\.00)?总贷款: ¥175(?:\.00)?/);
    const merged = row('合成双币');
    assert.match(text(merged), /-¥50(?:\.00)?可用额度: —$/);
    assert.doesNotMatch(text(merged), /-\$|USD|CNY/);
    await v.open();
    const hiddenHeader = classes('asset-group-toggle', v.inside()).find(el => /^信用账户/.test(text(el)));
    assert.match(text(hiddenHeader), /信用账户\s*\(2\).*欠款: ¥100(?:\.00)?$/);
    assert.match(text(row('在贷合成乙')), /-¥100(?:\.00)?总贷款: ¥175(?:\.00)?/);
    history.back();
    await v.settle();
    phone.value = false;
    await v.settle();
    assert.match(text(row('在贷合成甲')), /-¥100(?:\.00)?总贷款: ¥175(?:\.00)?/);
    assert.match(text(header()), /欠款: ¥150(?:\.00)?$/);
    assert.match(text(row('合成双币')), /-¥50(?:\.00)?可用额度: —$/);
    // The projector may assign the entire debt to one member with a native
    // balance of zero; the other member has the actual foreign-currency debit.
    assetSummary.balances[205] = 0;
    assetSummary.balancesCny[205] = '-5000';
    assetSummary.balancesCny[206] = '0';
    await reload();
    await v.settle();
    assert.match(text(header()), /欠款: ¥150(?:\.00)?$/);
    assert.match(text(row('合成双币')), /-¥50(?:\.00)?可用额度: —$/);
    for (const missing of [null, undefined]) {
      assetSummary.balancesCny[206] = missing;
      await reload();
      await v.settle();
      assert.match(text(row('合成双币')), /—可用额度: —$/);
      assert.doesNotMatch(text(row('合成双币')), /[¥$]|待核对|缺少汇率/);
      assert.match(text(header()), /欠款: —$/);
    }
    assert.equal(v.writes.length, 0);
  } finally { v.app.unmount(); phone.value = true; }
});

test('loan row contract preserves the nominal due day and the documented full amount after settlement', () => {
  const {loanAssetSummary} = bundle.exports;
  assert.equal(typeof loanAssetSummary, 'function');
  const old = a(201,'房贷','旧贷款',{balance:0,accountDisplay:{firstRepaymentDate:'2001-01-31', loanPrincipal:'100', loanPaidPeriods:12, loanTotalPeriods:12}});
  const native = a(202,'借入','原生贷款');
  const saved = [s.historicalLoanPlans,s.mortgages,book.value];
  try {
    book.value = 7;
    s.historicalLoanPlans = [{book:7,account:201,currency:'CNY',settledOn:'2001-12-31',totals:{total:11300,remainingPrincipal:0}}];
    s.mortgages = [{id:300,book:7,liability:202,currency:'CNY',firstDue:'2002-01-10',original:22000,remaining:0,
      history:[{kind:'payment',principal:20000,interest:1500},{kind:'prepay',principal:2000,interest:0}, {kind:'reprice'}], rows:[]}];
    assert.deepEqual(loanAssetSummary(old), {total:11300,monthlyDay:31,settled:true});
    assert.deepEqual(loanAssetSummary(native), {total:23500,monthlyDay:10,settled:true});
    book.value = 8;
    assert.equal(loanAssetSummary(old).total,undefined, 'other ledger may not use the first ledger’s archived evidence');
    assert.equal(loanAssetSummary(old).monthlyDay,31);
    assert.equal(loanAssetSummary(a(203,'信贷','循环信用',{subtype:'信用卡'})),undefined);
  } finally { [s.historicalLoanPlans,s.mortgages,book.value] = saved; }
});

test('verified historical loan receipts and plan share the phone, hidden and wide paths', async () => {
  const account = (id,name,visible) => a(id,'房贷',name,{visible,balance:0,importedBadge:badge('贷款'),
    accountDisplay:{version:1,loanPrincipal:'100',loanTotalPeriods:3,loanPaidPeriods:1,firstRepaymentDate:'2025-04-10'}});
  const accounts = [account(201,'固定贷款样本',true),account(202,'隐藏贷款样本',false),
    a(203,'信贷','未绑定贷款样本',{balance:-8800,subtype:'贷款',accountDisplay:{version:1,loanPrincipal:'100'}})];
  const events = [], plans = [];
  for (const [aid,base] of [[201,210],[202,220]]) {
    const event = (id,kind,date,postings,additional={}) => ({id:base+id,book:7,kind,date,postings,
      time:'06:12',currency:'CNY',expense:0,income:0,tags:[],canEdit:true,...additional});
    events.push(event(0,'opening','2025-04-01',[[aid,-10000]]),
      event(1,'repayment','2025-04-10',[[103,-3000],[aid,3000]],{tags:['本金示例','本息共用']}),
      event(2,'expense','2025-04-10',[[103,-500]],{expense:500,note:'原利息分录',category:'其他',tags:['利息示例','本息共用']}),
      event(3,'repayment','2025-04-20',[[103,-7000],[aid,7000]]),
      event(4,'expense','2025-04-20',[[103,-100]],{expense:100,category:'其他'}),
      event(5,'expense','2025-04-20',[[103,-100]],{expense:100,note:'同日无关分录',category:'其他',tags:['不关联']}));
    plans.push({version:1,book:7,account:aid,currency:'CNY',principal:10000,totalPeriods:3,paidPeriods:1,
      settledOn:'2025-04-20', installments:[{period:1,date:'2025-04-10',status:'paid',principal:3000,interest:500,rate:'3.5'},
        {period:3,date:'2025-06-10',status:'waived',principal:4000,interest:400,rate:'3.2'}],
      payments:[{principalEvent:base+1,interestEvent:base+2,date:'2025-04-10',principal:3000,interest:500,balanceBefore:10000,balanceAfter:7000},
        {principalEvent:base+3,interestEvent:base+4,date:'2025-04-20',principal:7000,interest:100,balanceBefore:7000,balanceAfter:0}],
      adjustments:[{id:'rate',kind:'rate',date:'2025-04-11',rateBefore:'3.5',rateAfter:'3.2'},
        {id:'custom',kind:'custom',date:'2025-04-15',period:2,balanceBefore:7100,balanceAfter:7000},
        {id:'close',kind:'settlement',date:'2025-04-20',balanceBefore:7000,balanceAfter:0}],
      totals:{total:10600,paidPrincipal:10000,paidInterest:600,paidComplete:true,remainingPrincipal:0,remainingInterest:0}});
  }
  events.push({id:230,book:7,kind:'opening',date:'2025-04-01',currency:'CNY',postings:[[203,-8800]]});
  const v = await mountHiddenAssets(accounts,{events,plans,assetSummary:{balances:{201:0,202:0,203:-8800}}});
  const byClass = key => v.all().find(el => String(el.props.class).split(' ').includes(key));
  const detail = () => byClass('loan-account-detail'), plan = () => byClass('loan-plan-page');
  const tagText = el => flatten(el).filter(n => n.props.class === 'transaction-tag').map(text);
  const click = async (name,scope) => { const el = v.click(name, scope && flatten(scope)); await v.settle(); return el; };
  const openDetail = async name => {
    await click(`${name}详情`);
    assert.ok(detail());
    assert.match(text(detail()), /已还清.*剩余未还.*贷款总额/);
    assert.match(text(detail()), /流入: ¥106(?:\.00)?/);
    assert.match(text(detail()), /流入: ¥71(?:\.00)?/);
    assert.match(text(detail()), /余额：¥0(?:\.00)?/);
    assert.doesNotMatch(text(detail()), /可用额度|本期还款|同日无关分录|本金原流水|利息原流水/);
    assert.deepEqual(tagText(detail()), ['#本金示例','#本息共用','#利息示例']);
  };
  const checkPlan = async () => {
    const link = await click('查看贷款计划', detail());
    assert.ok(plan());
    assert.match(text(plan()), /贷款计划.*已还本息.*剩余本息.*已还本金.*剩余本金.*已还利息.*剩余利息/);
    assert.match(text(plan()), /第 1 期.*已还款.*第 3 期.*提前结清未扣款/);
    assert.match(text(plan()), /仅显示已核实的期表/);
    assert.match(text(plan()), /利率调整.*自定义贷款.*提前结清/);
    assert.equal((await click('按本金',plan())).props['aria-pressed'],true);
    await click('返回',plan());
    assert.equal(plan(),undefined);
    assert.equal(document.activeElement?.props['aria-label'],link.props['aria-label']);
  };
  const editPlan = async hidden => {
    await click('查看贷款计划',detail());
    await click('编辑贷款设置',plan());
    if (hidden) assert.equal(v.dialog(),undefined);
    const heading = v.find('h2','修改账户');
    assert.ok(heading);
    assert.equal(v.find('input','名称')?.value, hidden ? '隐藏贷款样本' : '固定贷款样本');
    assert.ok(v.all().some(el => el.props['data-credit-fields'] === 'loan'));
    await click('返回',heading.parent);
    assert.ok(plan());
    await click('返回',plan());
  };
  try {
    await openDetail('固定贷款样本');
    const scopedInterest = s.events.find(el => el.id === 212);
    scopedInterest.book = 8;
    await v.settle();
    assert.deepEqual(tagText(detail()), ['#本金示例','#本息共用'], 'never show an unavailable interest event’s tags');
    scopedInterest.book = 7;
    await v.settle();
    await checkPlan();
    const principal = flatten(detail()).find(el => el.props['data-event-id'] === 211);
    assert.match(text(principal), /还款.*04-10 06:12.*➜ 固定贷款样本.*\+¥35.*欠款本金：¥70.*本息待核对/);
    assert.ok(!flatten(detail()).some(el => el.props['data-event-id'] === 212));
    principal.props.onClick({currentTarget:principal});
    await v.settle();
    const billDetail = () => v.all().find(el => el.tag === 'dialog' && el.props['aria-label'] === '账单详情');
    const checkPrincipal = () => {
      const dialog = billDetail();
      assert.ok(dialog);
      assert.ok(v.find('h2','账单详情',flatten(dialog)));
      assert.deepEqual(tagText(dialog), ['#本金示例','#本息共用']);
      assert.doesNotMatch(text(dialog), /流水详情|#211/);
      return dialog;
    };
    const principalDetail = checkPrincipal();
    scopedInterest.book = 8;
    await v.settle();
    assert.ok(!v.find('button','利息原流水',flatten(principalDetail)), 'do not link an unviewable original interest posting');
    scopedInterest.book = 7;
    await v.settle();
    v.find('button','利息原流水',flatten(principalDetail)).props.onClick();
    await v.settle();
    const interestDetail = billDetail();
    assert.match(text(interestDetail), /原利息分录/);
    assert.deepEqual(tagText(interestDetail), ['#利息示例','#本息共用']);
    v.find('button','本金原流水',flatten(interestDetail)).props.onClick();
    await v.settle();
    checkPrincipal();
    history.back();
    await v.settle();
    assert.equal(document.activeElement === principal, true);
    await editPlan(false);
    await click('返回',detail());
    await v.open();
    await openDetail('隐藏贷款样本');
    await checkPlan();
    await editPlan(true);
    await click('返回',detail());
    history.back();
    await v.settle();
    phone.value = false;
    await v.settle();
    await openDetail('固定贷款样本');
    await checkPlan();
    await click('未绑定贷款样本详情');
    assert.match(text(detail()), /剩余未还（仅本金） 88\.00.*贷款总额 —/);
    assert.ok(flatten(detail()).some(node => node.props.title === '未核对本息'));
    assert.deepEqual(v.writes,[]);
  } finally { v.app.unmount(); phone.value = true; }
});

test('shortened loan detail presents the next unconfirmed payment, not the balance or a later period', async () => {
  const stageKey = 'f'.repeat(64);
  const old = {version:1,loanPrincipal:'100',loanTotalPeriods:24,loanPaidPeriods:15,loanRate:'5',firstRepaymentDate:'2023-01-01'};
  const account = a(231,'房贷','缩期样本',{balance:-4000,accountDisplay:old});
  const wallet = a(232,'钱包','还款来源样本');
  const event = (id,date,kind,postings,extra={}) => ({id,book:7,kind,date,postings,
    time:'09:00',currency:'CNY',expense:0,income:0,tags:[],canEdit:true,...extra});
  const events = [event(240,'2025-03-01','opening',[[231,-10000]]),
    event(241,'2025-03-14','repayment',[[232,-3000],[231,3000]]),
    event(242,'2025-04-06','repayment',[[232,-3000],[231,3000]]),
    event(243,'2025-04-06','expense',[[232,-200]],{expense:200})];
  const plan = {version:2,book:7,account:231,currency:'CNY',principal:7000,totalPeriods:3,paidPeriods:1,settledOn:null,
    stage:{stageKey,firstRepaymentDate:'2025-04-18',rate:'2.65',method:'等额本息'},nextPeriod:2,
    installments:[{period:1,date:'2025-04-06',status:'paid',principal:3000,interest:200,rate:'2.65'},
      {period:2,date:'2026-12-18',status:'remaining',principal:1900,interest:500,rate:'2.65'},
      {period:3,date:'2027-01-18',status:'remaining',principal:2100,interest:300,rate:'2.65'}],
    payments:[{principalEvent:242,interestEvent:243,date:'2025-04-06',principal:3000,interest:200,
      balanceBefore:7000,balanceAfter:4000,remainingInterestAfter:800}],adjustments:[],
    totals:{total:8000,paidPrincipal:3000,paidInterest:200,paidComplete:true,remainingPrincipal:4000,remainingInterest:800}};
  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : ['2026-12-22T04:00:00Z'])); }
    static now() { return RealDate.parse('2026-12-22T04:00:00Z'); }
  };
  const v = await mountHiddenAssets([account,wallet],{events,plans:[plan],timePreferences:{monthStart:10},
    assetSummary:{date:'2026-12-22',balances:{231:-4000},balancesCny:{231:'-4800'},loanDisplay:{231:{balance:-4800,cny:'-4800'}}}})
    .catch(error => { globalThis.Date = RealDate; throw error; });
  const surface = key => v.all().find(el => String(el.props.class).split(' ').includes(key));
  const detail = () => surface('loan-account-detail'), sheet = () => surface('loan-plan-page');
  const click = async (name,scope) => { const button = v.click(name,scope && flatten(scope)); await v.settle(); return button; };
  try {
    await click('缩期样本详情');
    const main = surface('loan-detail-summary');
    assert.match(text(main), /第 2 期应还¥24\.00.*剩余未还 48\.00.*还款日 27天后还款/);
    assert.match(text(main), /贷款总额 ¥80\.00.*期数：1\/3/);
    assert.doesNotMatch(text(main), /已到期|2026-12-18|年利率|首次还款|本期还款/);
    assert.equal(surface('credit-detail-nav')?.tag, 'header');
    assert.ok(!surface('revolving-statement'));
    assert.ok(v.find('button','更多',flatten(detail())));
    assert.equal(v.find('button','记一笔',flatten(detail())).props.disabled,false);
    const more = await click('更多',main);
    const menu = surface('anchored-action-menu');
    await click('还款',menu);
    const entry = v.all().find(n => n.props['data-mode'] === 'transfer');
    assert.match(text(v.find('button','转入账户',flatten(entry))), /缩期样本/);
    await click('返回',entry);
    assert.equal(document.activeElement === more, true);
    assert.deepEqual(v.writes, []);
    const months = flatten(detail()).filter(n => n.tag === 'details' && n.props['data-loan']);
    assert.deepEqual(months.map(n => n.props.open), [true, false]);
    assert.match(text(months[0].children[0]), /2025年04月04月01日 - 04月30日.*流出: ¥0.*流入: ¥32/);
    assert.doesNotMatch(text(months[0].children[0]), /账单金额/);
    assert.match(text(flatten(detail()).find(n => n.props['data-event-id'] === 242)), /还款来源样本 ➜ 缩期样本.*\+¥32(?:\.00)?.*欠款：¥48(?:\.00)?/);
    assert.match(text(detail()), /04-06 星期日.*流入: ¥32(?:\.00)?/);
    await click('查看贷款计划',detail());
    assert.match(text(sheet()), /贷款金额（CNY）¥70(?:\.00)?.*已还本息.*剩余本息.*已还本金.*剩余本金.*已还利息.*剩余利息/);
    assert.equal(v.find('button','按本金',flatten(sheet())).props['aria-pressed'],true);
    assert.equal(v.find('progress','本金还款进度',flatten(sheet())).props.value,42.9);
    await click('按利息',sheet());
    assert.equal(v.find('progress','利息还款进度',flatten(sheet())).props.value,20);
    assert.deepEqual(flatten(sheet()).filter(n=>n.props['data-status']).map(n=>n.props['data-status']),['paid','remaining','remaining']);
    assert.match(text(sheet()), /第 2 期.*待还（计划）.*2026-12-18.*本金.*利息.*年利率 2\.65%.*¥24/);
    await click('编辑贷款设置',sheet());
    assert.match(text(v.find('button','贷款金额')), /贷款金额70(?:\.00)?/);
    const rate = v.find('input','年利率');
    assert.equal(rate.value,'2.65');
    assert.equal(v.find('select','还款方式').props.value,'等额本息');
    assert.equal(v.find('input','总期数').props.value,3);
    assert.equal(v.find('input','已还期数').props.value,1);
    assert.ok('readonly' in v.find('input','已还期数').props);
    assert.equal(v.find('input','首次还款日').value,'2025-04-18');
    assert.match(text(v.find('div','账户币种')), /\(CNY\).*已锁定/);
    assert.ok(v.find('input','提醒时间'));
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'editAccount');
      assert.equal(data.balanceAdjustment,undefined);
      assert.equal(data.accountDisplay.loanPaidPeriods,15); // original unrelated schedule untouched
      assert.deepEqual(data.accountDisplay.loanStageTerms,{stageKey, loanPrincipal:'70.00',loanRate:'2.55',
        repaymentMethod:'等额本息',loanTotalPeriods:3,firstRepaymentDate:'2025-04-18'});
      account.accountDisplay = data.accountDisplay;
      return {ok:true,json:async()=>({id:231})};
    };
    rate.value = '2.55';
    rate.listeners.get('input')({target:rate});
    await v.all().find(el=>el.props.id==='ledger-editor-form').props.onSubmit({preventDefault(){}});
    await v.settle();
    await click('编辑贷款设置',sheet());
    assert.equal(v.find('input','年利率').value,'2.55');
    await click('返回',v.find('h2','修改账户').parent);
    await click('返回',sheet());
    s.historicalLoanPlans[0].installments.splice(1,1); // exact next period not verified
    await v.settle();
    assert.match(text(detail()), /第 2 期应还—/);
    assert.doesNotMatch(text(detail()), /第 3 期应还|2027-01-18/);
    assert.equal(v.writes.length,1);
  } finally { v.app.unmount(); phone.value = true; globalThis.Date = RealDate; }
});

function swipeAssetRow(row) {
  const event = {isPrimary:true,button:0,pointerId:4,clientX:240,clientY:100,currentTarget:row,target:row};
  row.props.onPointerdown(event);
  row.props.onPointermove({...event,clientX:140});
  row.props.onPointerup({...event,clientX:140,type:'pointerup'});
}

test('visible row deletion requires confirmation; hide failure keeps the row, success moves it to hidden assets', async () => {
  const v = await mountHiddenAssets([a(107,'钱包','可见样本')]);
  const visible = () => v.all().find(n => n.props['data-asset-row']===107);
  const dialog = () => v.all().find(n => n.props['aria-labelledby']==='visible-asset-action-title');
  async function choose(label) {
    const row = visible();
    swipeAssetRow(row);
    await v.settle();
    v.click(label,flatten(row));
    await v.settle();
  }
  const rejected = message => ({ok:false,status:400,json:async()=>({error:message})});
  try {
    await choose('删除');
    assert.ok(dialog(), 'visible delete opens its confirmation');
    assert.match(text(dialog()), /确认删除.*可见样本/);
    assert.deepEqual(v.writes, []);
    v.click('取消',flatten(dialog()));
    await v.settle();
    assert.ok(visible());
    assert.deepEqual(v.writes, []);
    await choose('删除');
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'assetPreferences');
      assert.deepEqual(data,{owner:19,book:7,changes:{organize:{operation:'deleteVisible',account:107}}});
      return rejected('账户已有流水，无法删除');
    };
    v.click('确认删除',flatten(dialog()));
    await v.settle();
    assert.match(text(dialog()), /账户已有流水，无法删除/);
    v.click('取消',flatten(dialog()));
    await v.settle();
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'assetPreferences');
      assert.deepEqual(data,{owner:19,book:7,changes:{organize:{operation:'hide',account:107}}});
      return rejected('样本失败');
    };
    await choose('隐藏');
    assert.match(text(dialog()), /样本失败/);
    assert.ok(visible());
    v.click('取消',flatten(dialog()));
    await v.settle();
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'assetPreferences');
      assert.deepEqual(data,{owner:19,book:7,changes:{organize:{operation:'hide',account:107}}});
      v.accounts.find(a=>a.id===107).visible=false;
      return {ok:true,json:async()=>({id:107})};
    };
    await choose('隐藏');
    assert.equal(dialog(),undefined);
    assert.equal(visible(),undefined);
    await v.open();
    assert.ok(v.inside().some(n=>n.props['data-asset-row']===107));
    assert.equal(v.writes.length,3);
  } finally {v.app.unmount();}
});

test('visible detail menu uses the existing delete guard and moves the selected currency between lists', async () => {
  const v = await mountHiddenAssets([a(107,'钱包','菜单样本',{currency:'USD'})]);
  const choose = async label => {
    const scope = label === '更多' ? v.all().filter(el=>el.props.class==='account-detail-more') : undefined;
    const target = v.click(label,scope);
    await v.settle();
    return target;
  };
  const payload = operation => ({owner:19,book:7,changes:{organize:{operation,account:107}}});
  v.handleWrite = ({action,data}) => {
    assert.equal(action,'assetPreferences');
    const {operation} = data.changes.organize;
    assert.deepEqual(data,payload(operation));
    if (operation === 'deleteVisible')
      return {ok:false,status:400,json:async()=>({error:'引用保护样本'})};
    assert.ok(operation === 'hide' || operation === 'unhide');
    v.accounts.find(row=>row.id===107).visible = operation === 'unhide';
    return {ok:true,json:async()=>({id:107})};
  };
  try {
    await choose('菜单样本详情');
    const trigger = await choose('更多');
    const beforeEdit = getEventListeners(windowEvents, 'popstate');
    await choose('修改');
    assert.match(text(v.find('div','账户币种')), /\(USD\).*已锁定/);
    const editorTitle = v.find('h2','修改账户');
    assert.ok(editorTitle, 'More → 修改 opens the editor');
    v.click('返回', flatten(editorTitle.parent));
    await v.settle();
    assert.ok(!v.find('h2','修改账户'), 'editor Back closes the editor');
    assert.deepEqual(getEventListeners(windowEvents, 'popstate'), beforeEdit,
      'a closed editor must not intercept later Back events on #assets');
    assert.ok(document.activeElement === trigger, 'closing account editor restores focus to More');
    await choose('更多');
    await choose('删除账户');
    assert.ok(!v.find('dialog','账户操作'));
    assert.ok(v.find('h3','确认删除：菜单样本 · USD'));
    assert.deepEqual(v.writes, []);
    await choose('确认删除');
    assert.ok(v.find('p','引用保护样本'));
    await choose('取消');
    await choose('更多');
    await choose('隐藏');
    assert.ok(!v.find('button','菜单样本详情'));
    await v.open();
    await choose('菜单样本详情');
    await choose('更多');
    await choose('取消隐藏');
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.ok(!v.find('button','菜单样本详情',v.inside()));
    history.back();
    await v.settle();
    assert.ok(v.find('button','菜单样本详情'));
    assert.deepEqual(v.writes.map(({data})=>data),['deleteVisible','hide','unhide'].map(payload));
  } finally { v.app.unmount(); }
});

test('visible merged row selects the native member before editing', async () => {
  const v = await mountHiddenAssets();
  try {
    v.accounts.find(a => a.id===101).visible=true;
    v.accounts.find(a => a.id===103).presentationLogo='bank-icbc';
    await reload();
    await v.settle();
    const row = v.all().find(n=>n.props['data-account-ids']==='101,103');
    assert.ok(row);
    swipeAssetRow(row);
    await v.settle();
    v.click('编辑',flatten(row));
    await v.settle();
    assert.deepEqual(v.writes, []);
    v.click('HKD');
    await v.settle();
    assert.ok(v.find('h2','修改账户'));
    assert.deepEqual(v.writes, []);
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'editAccount');
      assert.equal(data.id,103);
      assert.equal(data.book,7);
      assert.equal(data.editVersion,1);
      assert.equal(Object.hasOwn(data,'currency'),false);
      assert.equal(Object.hasOwn(data,'visible'),false);
      assert.ok(!Object.hasOwn(data, 'presentationLogo'));
      return {ok:true,json:async()=>({id:103})};
    };
    const form = v.all().find(el=>el.props.id==='ledger-editor-form');
    assert.match(text(v.find('div','账户币种')), /\(HKD\).*已锁定/);
    assert.ok(flatten(form).some(el=>el.props['data-logo']==='bank-icbc'));
    await form.props.onSubmit({preventDefault(){}});
    await v.settle();
    assert.equal(v.writes.length,1);
    assert.ok(!v.find('h2','修改账户'));
    assert.ok(v.all().some(n=>n.props['data-account-ids']==='101,103'));
  } finally {v.app.unmount();}
});

test('app persists display order once per drop and reads it back separately for both asset lists', async () => {
  const v = await mountHiddenAssets([a(107,'钱包','排序样例'), a(108,'信贷','另一组样例')]);
  const changes = [];
  let reject = true;
  const {setTimeout: realSet, clearTimeout: realClear} = window;
  let hold;
  window.setTimeout = (fn, ms) => ms===480 ? (hold=fn, -1) : realSet(fn, ms);
  window.clearTimeout = id => id===-1 ? hold=undefined : realClear(id);
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  const list = view => (view==='visible' ? v.all().filter(el=>el.props.class?.split?.(' ').includes('mobile-asset-swipe')) : v.inside())
    .filter(el=>el.props['data-asset-row'] !== undefined);
  const ids = view => list(view).map(el=>el.props['data-account-ids']);
  async function drag(view, first) {
    const row = list(view).find(el=>el.props['data-asset-row']===first);
    assert.ok(row);
    Array.from(row.parent.children).filter(el=>el.matches('[data-asset-row]')).forEach((el,i) => {
      el.getBoundingClientRect = () => ({top:100+i*70,height:70,bottom:170+i*70});
    });
    const event = {isPrimary:true,button:0,pointerId:6,clientX:240,clientY:130,currentTarget:row,target:row};
    const count = changes.length;
    row.props.onPointerdown(event);
    hold(); hold=undefined;
    row.props.onPointermove({...event,clientY:225});
    assert.equal(changes.length,count);
    const end = {...event,clientY:225,type:'pointerup'};
    row.props.onPointerup(end);
    row.props.onPointerup(end);
    await v.settle();
    assert.equal(changes.length,count+1);
  }
  v.handleWrite = ({action,data}) => {
    assert.equal(action,'assetPreferences');
    assert.equal(data.book,7);
    assert.equal(data.owner,19);
    const cmd = data.changes.organize;
    assert.equal(cmd.operation,'rowOrder');
    changes.push(cmd);
    if (reject) return {ok:false,status:409,json:async()=>({error:'合成排序失败'})};
    (v.saved.rowOrder ??= {})[cmd.view] = {[cmd.group]:cmd.ids};
    return {ok:true,json:async()=>({})};
  };
  try {
    v.saved.accountOrder=[103,107,101,102,106,108,104];
    await reload();
    await v.settle();
    assert.deepEqual(ids('visible'), ['103','107','108']);
    await drag('visible',103);
    assert.deepEqual(ids('visible'), ['103','107','108']);
    assert.ok(v.find('p','排序未保存：合成排序失败'));
    reject=false;
    await drag('visible',103);
    assert.deepEqual(changes[1], {operation:'rowOrder',view:'visible',group:'资金账户',ids:[107,103]});
    assert.deepEqual(ids('visible'), ['107','103','108']);
    await v.open();
    v.dialog().scrollTop=0;
    assert.deepEqual(ids('hidden'), ['101,102','106','104']);
    await drag('hidden',101);
    assert.deepEqual(changes[2], {operation:'rowOrder',view:'hidden',group:'资金账户',ids:[106,101,102]});
    assert.deepEqual(ids('hidden'), ['106','101,102','104']);
    history.back();
    await reload();
    await v.settle();
    assert.deepEqual(ids('visible'), ['107','103','108']);
    assert.deepEqual(v.saved.accountOrder,[103,107,101,102,106,108,104]);
    await v.open();
    assert.deepEqual(ids('hidden'), ['106','101,102','104']);
  } finally {
    window.setTimeout=realSet; window.clearTimeout=realClear;
    delete window.requestAnimationFrame; delete window.cancelAnimationFrame;
    v.app.unmount();
  }
});

test('hidden detail scopes transactions and returns to the mounted list', async () => {
  const v = await mountHiddenAssets();
  try {
    window.scrollY = 298;
    await v.open();
    assert.ok(v.dialog());
    assert.doesNotMatch(text(v.dialog()), /其他账本账户|HKD ›/);
    const creditToggle = v.inside().find(el => el.props['aria-expanded'] && text(el).startsWith('信用账户'));
    creditToggle.props.onClick();
    v.dialog().scrollTop = 137;
    v.click('[原名]合并样本 账户组详情',v.inside());
    await v.settle();
    assert.ok(v.find('h2','已隐藏资产',v.inside()), 'the aggregate cannot silently select a member');
    const row = v.click('[原名]合并样本 CNY详情',v.inside());
    await v.settle();
    assert.ok(v.find('h1','账户详情',v.inside()));
    assert.match(text(v.dialog()), /样本不计入更多账户余额 \(CNY\)¥7\.00/);
    assert.match(text(v.dialog()), /2025年 05月5月1日 - 5月31日流出 ¥1\.00流入 ¥3\.00/);
    assert.match(text(v.dialog()), /05-05 星期一流入 ¥3\.00流出 ¥1\.00.*样本转入.*样本转出/s);
    assert.doesNotMatch(text(v.dialog()), /美元流水|其他账本流水/);
    assert.deepEqual(v.inside().filter(el => el.tag==='details').map(el => el.props.open),[true,false]);
    history.back();
    await v.settle();
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.equal(v.dialog().scrollTop,137);
    assert.strictEqual(document.activeElement,row);
    assert.equal(creditToggle.props['aria-expanded'],false);
    v.dialog().scrollTop = 150;
    history.forward();
    await v.settle();
    assert.match(text(v.dialog()), /样本转入/);
    history.back();
    await v.settle();
    assert.equal(v.dialog().scrollTop,150);
    assert.strictEqual(document.activeElement,row);
    v.click('[原名]合并样本 USD详情',v.inside());
    await v.settle();
    assert.match(text(v.dialog()), /账户余额 \(USD\)\$2\.50.*美元流水/s);
    assert.doesNotMatch(text(v.dialog()), /样本转出/);
    v.click('返回',v.inside());
    await v.settle();
    v.click('空白样本详情',v.inside());
    await v.settle();
    assert.ok(v.find('p','暂无交易',v.inside()));
    v.click('返回',v.inside());
    await v.settle();
    v.click('返回',v.inside());
    await v.settle();
    assert.equal(v.dialog(),undefined);
    assert.equal(window.scrollY,298);
    assert.strictEqual(document.activeElement,v.eye());
    assert.ok(!v.find('button','空白样本详情'));
    assert.ok(s.accounts.filter(a=>[101,102,104,106].includes(a.id)).every(a=>!a.visible));
    assert.deepEqual(v.writes,[]);
  } finally { v.app.unmount(); }
});

test('hidden detail actions use the chosen native account and only write on confirmation', async () => {
  const v = await mountHiddenAssets();
  const ok = () => ({ok:true,json:async()=>({})});
  const failed = error => ({ok:false,status:400,json:async()=>({error})});
  v.handleWrite = ({action,data}) => {
    assert.equal(data.book,7);
    assert.equal(data.owner,19);
    if (action==='adjust') {
      assert.equal(data.account,102);
      assert.equal(data.currency,'USD');
      assert.equal(data.amount,'12.50');
      assert.equal(data.assetScope,true);
      assert.equal(data.expectedBalance,250);
      assert.equal(data.asEntry,false);
      return ok();
    }
    assert.equal(action,'assetPreferences');
    const {operation,account} = data.changes.organize;
    if (operation==='delete' && account===102) return failed('账户已有流水，无法删除');
    if (operation==='unhide') v.accounts.find(a=>a.id===account).visible=true;
    if (operation==='archive') v.saved.archivedAccounts=[account];
    if (operation==='delete') v.accounts.splice(v.accounts.findIndex(a=>a.id===account),1);
    return ok();
  };
  const choose = async (label) => { v.click(label,v.inside()); await v.settle(); };
  const more = () => choose('更多');
  try {
    await v.open();
    await choose('[原名]合并样本 USD详情');
    assert.equal(v.find('button','记一笔',v.inside()).props.disabled,false, 'explicitly selected hidden wallets remain usable');
    await more();
    await choose('修改');
    assert.ok(v.find('h2','修改账户'));
    assert.match(text(v.find('div','账户币种')), /\(USD\).*已锁定/);
    assert.equal(v.find('input','名称').props['onUpdate:modelValue'] instanceof Function,true);
    history.back();
    await v.settle();
    assert.ok(v.find('h1','账户详情',v.inside()));
    assert.ok(document.activeElement === v.find('button','更多',v.inside()));
    assert.deepEqual(v.writes,[]);
    const adjust = v.click('调整余额',v.inside());
    await v.settle();
    const adjustment = v.find('dialog','余额调整');
    assert.ok(adjustment?.open);
    assert.ok(v.dialog()?.open, 'the account keeps its native top-layer parent');
    const amount = v.find('input','账户当前余额');
    assert.equal(amount.props.placeholder,'请输入账户当前余额（$2.50）');
    assert.equal(amount.value,'');
    for (const key of ['1','2','.','5']) { v.click(key,flatten(adjustment)); await v.settle(); }
    v.click('完成余额调整',flatten(adjustment));
    await v.settle();
    assert.ok(!v.find('dialog','余额调整'));
    assert.ok(document.activeElement === adjust, 'successful adjustment returns focus to the hidden pencil');
    assert.ok(v.find('h1','账户详情',v.inside()));
    await more(); await choose('删除账户');
    assert.equal(v.writes.length,1);
    await choose('取消');
    assert.equal(v.writes.length,1);
    await more(); await choose('删除账户'); await choose('确认删除');
    assert.ok(v.find('p','账户已有流水，无法删除',v.inside()));
    assert.equal(v.accounts.find(a=>a.id===102).visible,false);
    await choose('取消');
    await more(); await choose('取消隐藏');
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.ok(!v.find('button','[原名]合并样本 USD详情',v.inside()));
    assert.equal(v.accounts.find(a=>a.id===102).visible,true);
    await choose('隐藏信用样本详情');
    await more(); await choose('归档账户'); await choose('取消');
    assert.equal(v.saved.archivedAccounts,undefined);
    await more(); await choose('归档账户'); await choose('确认归档');
    assert.ok(!v.find('button','隐藏信用样本详情',v.inside()));
    assert.equal(v.accounts.find(a=>a.id===104).visible,false);
    await choose('空白样本详情');
    await more(); await choose('删除账户'); await choose('确认删除');
    assert.ok(!v.find('button','空白样本详情',v.inside()));
    assert.deepEqual(v.writes.slice(1).map(({data})=>data.changes.organize),[
      {operation:'delete',account:102},{operation:'unhide',account:102},
      {operation:'archive',account:104},{operation:'delete',account:106},
    ]);
  } finally { v.app.unmount(); }
});

test('eligible hidden account prefills native currency and a changed book cannot reuse its draft', async () => {
  const v = await mountHiddenAssets();
  try {
    v.handleWrite = ({action,data}) => {
      assert.equal(action,'expense');
      assert.equal(data.owner,19);
      assert.equal(data.book,7);
      assert.equal(data.account,102);
      assert.equal(data.currency,'USD');
      assert.equal(Number(data.amount),8);
      return {ok:true,json:async()=>({id:9001})};
    };
    v.saved.chooseHidden=true;
    v.currencyPrefs={base:'CNY',default:'CNY',mode:'跟随本位币',order:['CNY','USD'],enabled:['CNY','USD']};
    await reload();
    await v.open();
    v.click('[原名]合并样本 USD详情',v.inside());
    await v.settle();
    v.click('记一笔',v.inside());
    await v.settle();
    assert.ok(!v.dialog(), 'native list dialog is suspended for the existing body editor');
    assert.ok(v.all().some(el=>el.tag==='button' && text(el).trim()==='[原名]合并样本'));
    assert.ok(v.all().some(el=>text(el)==='$'));
    history.back();
    await v.settle();
    assert.ok(v.find('h1','账户详情',v.inside()));
    assert.deepEqual(v.writes,[]);
    v.click('记一笔',v.inside());
    await v.settle();
    v.click('8');
    await v.settle();
    v.click('完成');
    await v.settle();
    assert.equal(v.writes.length,1);
    assert.ok(v.find('h1','账户详情',v.inside()));
    v.click('记一笔',v.inside());
    await v.settle();
    book.value=8;
    await v.settle();
    assert.ok(!v.dialog());
    assert.equal(flatten(portal).some(el=>el.props['aria-modal']==='true'),false);
    assert.equal(v.writes.length,1);
  } finally { v.app.unmount(); }
});

test('top-up opens the native transfer from ordinary and hidden details, with no write on cancel', async () => {
  const v = await mountHiddenAssets([
    a(107,'钱包','卡片甲',{currency:'HKD',importedBadge:badge('公交卡')}),
    a(108,'钱包','卡片乙',{currency:'HKD',importedBadge:badge('公交卡'),visible:false}),
    a(109,'银行','合成付款卡',{subtype:'储蓄卡'}),
    a(110,'钱包','已归档充值样本',{currency:'HKD',importedBadge:badge('公交卡'),visible:false}),
  ]);
  try {
    v.saved.archivedAccounts = [110];
    v.saved.chooseHidden = false;
    v.currencyPrefs = {base:'CNY',default:'CNY',mode:'跟随本位币',order:['CNY','HKD'],enabled:['CNY','HKD']};
    await reload();
    const within = el => flatten(v.all().find(node => node.props['data-mode'] === 'transfer') ?? {children:[]}).includes(el);
    for (const [name, hidden] of [['卡片甲', false], ['卡片乙', true]]) {
      if (hidden) {
        await v.open();
        assert.ok(!v.find('button','已归档充值样本详情',v.inside()));
      }
      v.click(`${name}详情`, hidden ? v.inside() : undefined);
      await v.settle();
      const area = () => hidden ? v.inside() : v.all();
      const card = area().find(el => el.props.class === 'account-balance-card');
      assert.match(text(card), /账户余额 \(HKD\)HK\$0\.00/);
      assert.ok(v.find('button','记一笔',area()));
      assert.ok(v.find('button','更多',flatten(card)));
      const topUp = v.find('button','充值',flatten(card));
      assert.ok(topUp && !topUp.props.disabled, 'classified account has an enabled card action');
      const start = async () => {
        v.click('充值',area());
        await v.settle();
        if (hidden) assert.ok(!v.dialog(), 'hidden native dialog is suspended');
        const transfer = v.all().filter(within);
        assert.equal(text(v.find('button','转入账户',transfer)).trim(),name);
        assert.equal(text(v.find('button','转出账户',transfer)).trim(),'请选择转出账户');
        return transfer;
      };
      const transfer = await start();
      v.click('返回',transfer);
      await v.settle();
      assert.equal(v.writes.length,0);
      assert.ok(!v.all().some(within));
      if (hidden) {
        assert.ok(v.dialog()?.open);
        assert.equal(document.activeElement === topUp,true);
        break;
      }
      v.click('返回',area());
      await v.settle();
    }
    const transfer = await (async () => {
      v.click('充值',v.inside());
      await v.settle();
      return v.all().filter(within);
    })();
    v.click('转出账户',transfer);
    await v.settle();
    const picker = v.all().find(e => e.tag === 'dialog' && e.props['data-tool'] === 'account');
    const payer = flatten(picker).find(e => e.tag === 'button' && e.props.class === 'account-row' && text(e).includes('合成付款卡'));
    payer.props.onClick();
    flatten(picker).find(e => e.props.class === 'confirm').props.onClick();
    await v.settle();
    const received = v.all().find(e => e.tag === 'label' && e.props.class === 'entry-received');
    assert.match(text(received), /对方实收（HKD）/);
    const receivedInput = flatten(received).find(e => e.tag === 'input');
    v.click('8',v.all().filter(within));
    receivedInput.value = '9.12';
    receivedInput.listeners.get('input')({ target: receivedInput });
    receivedInput.props.onInput();
    await v.settle();
    v.handleWrite = () => ({ok:true,json:async()=>({id:9002})});
    v.click('完成',v.all().filter(within));
    v.click('完成',v.all().filter(within));
    await v.settle();
    assert.deepEqual(v.writes.map(({action,data}) => [action,data.book,data.account,data.to,data.currency,Number(data.amount),Number(data.received)]),
      [['transfer',7,109,108,'CNY',8,9.12]]);
    assert.ok(v.dialog()?.open);
  } finally { v.app.unmount(); }
});

test('top-up history displays booked counterpart amounts without changing native flows or balances', async () => {
  const accounts = [
    a(107,'钱包','港币样本',{currency:'HKD',importedBadge:badge('公交卡')}),
    a(108,'钱包','隐藏港币样本',{currency:'HKD',importedBadge:badge('公交卡'),visible:false}),
    a(109,'银行','存入来源',{subtype:'储蓄卡'}),
    a(110,'借入','现行合并信用名称',{legacyCredit:true}),
    a(111,'钱包','普通钱包'),
  ];
  for (const view of ['ordinary','hidden','wide']) {
    phone.value = view !== 'wide';
    tablet.value = view === 'wide';
    const v = await mountHiddenAssets(accounts);
    try {
      const target = view === 'hidden' ? 108 : 107;
      const event = (id,date,kind,postings,note,extra) => ({id,date,kind,postings,note,time:'08:12',
        book:7,currency:'CNY',tags:[],operationLabel:'转账',...extra});
      v.events.push(event(41,'2025-06-01','transfer',[[target,9134],[109,-8000]],'异币充值样本'),
        event(42,'2025-06-02','transfer',[[110,2689],[target,-3207]],'异币还款样本',{currency:'HKD',confirmedRate:'999'}),
        event(43,'2025-06-03','transfer',[[target,-1023],[111,823]],'普通转出',{currency:'HKD'}),
        event(44,'2025-05-01','opening',[[target,1000]],'上月余额',{currency:'HKD',operationLabel:undefined}));
      await reload();
      if (view === 'hidden') await v.open();
      v.click(`${accounts[target - 107].name}详情`,view === 'hidden' ? v.inside() : undefined);
      await v.settle();
      const area = view === 'hidden' ? v.inside() : v.all();
      const row = id => area.find(e => e.tag === 'button' && e.props['data-event-id'] === id);
      const name = accounts[target - 107].name;
      assert.match(text(row(41)),new RegExp(`^充值.*08:12.*存入来源 → ${name}.*异币充值样本.*HK\\$91\\.34.*余额 HK\\$101\\.34`));
      assert.match(text(row(42)),new RegExp(`^还款.*${name} → 现行合并信用名称.*异币还款样本-¥26\\.89余额 HK\\$69\\.27`));
      assert.match(text(row(43)),/转账.*普通转出-HK\$10\.23余额 HK\$59\.04/);
      const periods = area.filter(e => e.tag === 'details');
      assert.deepEqual(periods.map(e => e.props.open),[true,false]);
      assert.match(text(periods[0].children.find(e => e.tag === 'summary')), /流出: HK\$42\.30流入: HK\$91\.34/);
      const days = flatten(periods[0]).filter(e => e.props.class === 'account-day-heading');
      assert.match(text(days[1]), /06-02 星期一流出: HK\$32\.07$/);
      assert.doesNotMatch(text(days[1]), /流入|¥/);
      if (view === 'wide') {
        const card = area.find(e => e.props.class === 'account-balance-card');
        const more = v.click('更多',flatten(card));
        await v.settle();
        assert.equal(more.props['aria-expanded'],true);
        assert.ok(v.find('button','修改'));
        v.click('更多',flatten(card));
        await v.settle();
        v.click('充值',flatten(card));
        await v.settle();
        const editor = v.all().find(e => e.props['data-mode'] === 'transfer');
        assert.equal(text(v.find('button','转入账户',flatten(editor))).trim(),name);
        v.click('返回',flatten(editor));
        await v.settle();
        assert.ok(!v.all().some(e => e.props['data-mode'] === 'transfer'));
      }
      assert.equal(v.writes.length,0);
    } finally {
      v.app.unmount();
      phone.value = true;
      tablet.value = false;
    }
  }
});

test('eye tap masks amounts and a hold opens the list without toggling them', async () => {
  const v = await mountHiddenAssets();
  const realSet = window.setTimeout, realClear = window.clearTimeout;
  let hold;
  try {
    window.setTimeout = (callback,ms) => {
      if (ms!==550) return realSet(callback,ms);
      hold=callback;
      return 'eye-hold';
    };
    window.clearTimeout = id => { if (id==='eye-hold') hold=undefined; else realClear(id); };
    const eye = v.eye();
    const pointer = {isPrimary:true,button:0,pointerId:21,clientX:25,clientY:26,currentTarget:eye,preventDefault(){}};
    eye.contains = target => target===eye;
    document.elementFromPoint = () => eye;
    eye.props.onPointerdown(pointer);
    eye.props.onPointerup(pointer);
    await v.settle();
    assert.equal(v.eye().props['aria-label'],'显示金额');
    assert.ok(!v.dialog());
    eye.props.onPointerdown(pointer);
    assert.equal(typeof hold,'function');
    hold();
    eye.props.onPointerup(pointer);
    eye.props.onClick({detail:1});
    await v.settle();
    assert.ok(v.dialog());
    v.click('[原名]合并样本 USD详情',v.inside());
    await v.settle();
    assert.match(text(v.dialog()), /账户余额 \(USD\)••••/);
    assert.match(text(v.dialog()), /流出 ••••流入 ••••/);
    assert.doesNotMatch(text(v.dialog()), /\$|2\.50/);
    history.back();
    await v.settle();
    history.back();
    await v.settle();
    assert.equal(v.eye().props['aria-label'],'显示金额');
    assert.deepEqual(v.writes,[]);
  } finally {
    window.setTimeout=realSet;
    window.clearTimeout=realClear;
    delete document.elementFromPoint;
    v.app.unmount();
  }
});

test('swiping a hidden row reveals the three shortcuts without writing or opening details', async () => {
  const v = await mountHiddenAssets();
  const pointer = (type, x, y) => ({type, isPrimary:true, button:0, pointerId:9, clientX:x, clientY:y});
  const rowFor = ids => v.inside().find(n => n.props['data-account-ids']===ids);
  const gesture = (row, x, y) => {
    assert.equal(typeof row.props.onPointerdown,'function','the list row owns the swipe gesture');
    row.props.onPointerdown({...pointer('pointerdown',180,10),currentTarget:row});
    row.props.onPointermove({...pointer('pointermove',x,y),currentTarget:row});
    row.props.onPointerup({...pointer('pointerup',x,y),currentTarget:row});
  };
  const returned = data => ({ok:true,json:async()=>data});
  v.handleWrite = ({action,data}) => {
    assert.equal(data.owner,19);
    assert.equal(data.book,7);
    if (action==='editAccount') {
      assert.equal(data.id,104);
      assert.equal(data.editVersion,1);
      assert.equal(Object.hasOwn(data,'currency'),false);
      assert.equal(Object.hasOwn(data,'visible'),false);
      return returned({id:104});
    }
    assert.equal(action,'assetPreferences');
    const {operation,account} = data.changes.organize;
    if (operation==='delete') {
      assert.equal(account,102);
      return {ok:false,status:400,json:async()=>({error:'账户已有流水，无法删除'})};
    }
    assert.equal(operation,'unhide');
    assert.equal(account,104);
    v.accounts.find(a=>a.id===account).visible=true;
    return returned({id:account});
  };
  try {
    await v.open();
    const row = rowFor('104');
    const front = () => v.find('button','隐藏信用样本详情',v.inside());
    const inRow = () => flatten(row);
    const tray = () => inRow().find(el=>el.props.class==='asset-swipe-actions');
    gesture(row,175,90);  // vertical scrolling stays vertical
    await v.settle();
    assert.equal(tray().props.inert,true);
    gesture(row,80,11);
    await v.settle();
    assert.equal(front().props['aria-expanded'],true);
    assert.equal(tray().props.inert,false);
    assert.deepEqual(tray().children.filter(el=>el.tag==='button').map(text),['删除','取消隐藏','编辑']);
    assert.deepEqual(tray().children.filter(el=>el.tag==='button').map(el=>el.props.class),
      ['asset-swipe-delete','asset-swipe-visibility','asset-swipe-edit']);
    let consumed = false;
    row.props.onClickCapture({detail:1,preventDefault(){},stopPropagation(){consumed=true;}});
    assert.equal(consumed,true);
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.deepEqual(v.writes,[]);

    const listDialog = v.dialog();
    listDialog.scrollTop=155;
    v.click('编辑',inRow());
    await v.settle();
    assert.equal(listDialog.open,false);
    assert.ok(v.find('h2','修改账户'));
    const editForm = v.all().find(el=>el.props.id==='ledger-editor-form');
    assert.match(text(v.find('div','账户币种')), /\(CNY\).*已锁定/);
    await editForm.props.onSubmit({preventDefault(){}});
    await v.settle();
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.strictEqual(v.dialog(),listDialog);
    assert.equal(v.dialog().scrollTop,155);
    assert.strictEqual(document.activeElement,front());
    assert.equal(v.accounts.find(a=>a.id===104).visible,false);
    assert.equal(tray().props.inert,true);

    const multi = rowFor('101,102');
    gesture(multi,70,11);
    await v.settle();
    v.click('删除',flatten(multi));
    await v.settle();
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    v.click('USD',v.inside());
    await v.settle();
    assert.equal(v.writes.length,1);
    v.click('确认删除',v.inside());
    await v.settle();
    assert.ok(v.find('p','账户已有流水，无法删除',v.inside()));
    v.click('取消',v.inside());
    await v.settle();
    assert.ok(rowFor('101,102'));

    gesture(row,70,11);
    await v.settle();
    gesture(row,230,11);
    await v.settle();
    assert.equal(tray().props.inert,true);
    gesture(row,70,11);
    await v.settle();
    v.click('取消隐藏',inRow());
    await v.settle();
    assert.ok(v.find('h2','已隐藏资产',v.inside()));
    assert.equal(rowFor('104'),undefined);
    assert.deepEqual(v.writes.map(x=>x.action),['editAccount','assetPreferences','assetPreferences']);
  } finally { v.app.unmount(); }
});

test('shared swipe keeps existing ledger row details, cancellation and edit dispatch', async () => {
  const root = node('root'), state = reactive({active:false}), commands = [];
  const event = {id:111,book:7,date:'2025-01-01',kind:'expense',currency:'CNY',postings:[[1,-500]],
    tags:[],expense:500,income:0,canEdit:true,note:''};
  const app = renderer.createApp({render:()=>h(LedgerRow,{event,active:state.active,
    onReveal:open=>{state.active=open;},onDetails:()=>commands.push('details'),onAction:op=>commands.push(op)})});
  try {
    app.mount(root);
    const row = flatten(root).find(n=>n.props['data-event-id']===111);
    const front = () => flatten(row).find(n=>n.tag==='button');
    const pointer = (type,x,y=20) => ({type,clientX:x,clientY:y,isPrimary:true,button:0,pointerId:4,currentTarget:row});
    front().props.onClick();
    assert.deepEqual(commands,['details']);
    row.props.onPointerdown(pointer('pointerdown',150));
    row.props.onPointermove(pointer('pointermove',55));
    row.props.onPointercancel(pointer('pointercancel',55));
    await nextTick();
    assert.equal(front().props['aria-expanded'],false);
    row.props.onPointerdown(pointer('pointerdown',150));
    row.props.onPointermove(pointer('pointermove',55));
    row.props.onPointerup(pointer('pointerup',55));
    await nextTick();
    assert.equal(front().props['aria-expanded'],true);
    flatten(row).find(n=>n.tag==='button' && text(n)==='编辑').props.onClick();
    assert.deepEqual(commands,['details','correct']);
  } finally { app.unmount(); }
});

test('native top-up credit is its own account posting, in ID-linked order with actual balances and totals', async () => {
  const source = a(107,'银行','合成付款端');
  const target = a(108,'钱包','合成充值端',{importedBadge:badge('公交卡')});
  const sameMinute = {book:7,date:'2025-08-05',time:'08:12:10',currency:'CNY',tags:[],income:0,expense:0};
  const principal = {...sameMinute,id:420,kind:'transfer',type:'transfer',operationLabel:'转账',
    postings:[[108,49500],[107,-49500]],transferBenefit:{mode:'credit',amount:500,account:108,currency:'CNY',incomeId:410}};
  const income = {...sameMinute,id:410,kind:'income',income:500,category:'转账优惠',benefitOf:420,
    postings:[[108,500]],canEdit:false,canDelete:false,canRefund:false};
  const independent = {...sameMinute,id:430,kind:'expense',expense:500,category:'其他',note:'同分钟独立支出',postings:[[108,-500]]};
  const v = await mountHiddenAssets([source,target],{events:[income,independent,principal],assetSummary:{balances:{107:-49500,108:49500}}});
  try {
    v.click('合成充值端详情');
    await v.settle();
    assert.ok(v.find('h1','账户详情'));
    const postings = v.all().filter(e => e.tag === 'button' && String(e.props.class).includes('account-transaction'));
    assert.deepEqual(postings.map(e => e.props['data-event-id']),[430,410,420]);
    assert.match(text(postings[1]),/^充值优惠.*08:12.* · 转账\+¥5\.00余额 ¥500\.00$/);
    assert.match(text(postings[2]),/^充值.*08:12.*合成付款端 ➜ 合成充值端.*优惠 ¥5\.00\+¥495\.00余额 ¥495\.00$/);
    assert.ok(flatten(postings[2]).some(el => el.tag === 'small' && text(el) === '合成付款端 ➜ 合成充值端'));
    for (const [posting,tone] of [[postings[1],'income'],[postings[2],'principal']]) {
      const symbol = flatten(posting).find(el => el.props['data-transfer-tone'] === tone);
      assert.equal(flatten(symbol).find(el => el.tag === 'path').props.d, 'M3 14v-2a6 6 0 0 1 6-6h11l-3-3m3 3-3 3M21 10v2a6 6 0 0 1-6 6H4l3 3m-3-3 3-3');
    }
    const summary = v.all().find(e => e.props.class === 'account-period-heading');
    assert.match(text(summary),/08月01日 - 08月31日流出: ¥5\.00流入: ¥500\.00/);
    assert.match(text(v.all().find(e => e.props.class === 'account-day-heading')), /流出: ¥5\.00流入: ¥500\.00$/);
    assert.match(text(postings[0]),/同分钟独立支出-¥5\.00余额 ¥495\.00$/);
    assert.doesNotMatch(text(postings[0]),/优惠/);
    assert.deepEqual(v.writes,[]);
  } finally { v.app.unmount(); }
});

test('shared ledger row keeps the transfer principal separate from net debit and a genuine child has no swipe actions', async () => {
  const root = node('root'), commands = [], state = reactive({active:false});
  const source = a(107,'银行','合成付款端');
  const target = a(108,'钱包','合成充值端',{importedBadge:badge('公交卡')});
  const fields = {book:7,date:'2025-08-05',time:'08:12:10',currency:'CNY',tags:[],income:0,expense:0,note:'',canEdit:true,canDelete:true,canRefund:true};
  const principal = {...fields,id:421,kind:'transfer',gross:50000,postings:[[108,50000],[107,-49500]],
    transferBenefit:{mode:'instant',amount:500,account:107,currency:'CNY',incomeId:null}};
  const credit = {...fields,id:423,kind:'transfer',postings:[[107,-49000],[108,49000]],
    transferBenefit:{mode:'credit',amount:500,account:108,currency:'CNY',incomeId:422}};
  const child = {...fields,id:422,kind:'income',category:'转账优惠',income:500,benefitOf:423,
    postings:[[108,500]],canEdit:false,canDelete:false,canRefund:false};
  const independent = {...fields,id:424,kind:'income',category:'转账优惠',income:500,postings:[[108,500]]};
  const previous = [s.accounts,s.events,book.value];
  const app = renderer.createApp({render:()=>h('main',[principal,child,independent].map(event=>h(LedgerRow,{event,key:event.id,
    active:state.active, currencyMark:true,onReveal:open=>{state.active=open;},
    onDetails:()=>commands.push(['details',event.id]),onAction:op=>commands.push([op,event.id])})))});
  try {
    [s.accounts,s.events,book.value] = [[source,target],[principal,child,credit,independent],7];
    app.mount(root);
    const row = id => flatten(root).find(n=>n.props['data-event-id']===id);
    const front = id => flatten(row(id)).find(n=>n.tag==='button');
    assert.match(text(front(421)),/^充值.*合成付款端 ➜ 合成充值端.*优惠 ¥5\.00.*-¥500\.00/);
    assert.match(text(front(422)),/^充值优惠.*08:12 · 转账.*\+¥5\.00/);
    assert.equal(flatten(row(422)).filter(n=>n.tag==='button').length,1);
    assert.equal(front(422).props['aria-keyshortcuts'],undefined);
    assert.equal(flatten(row(424)).some(n=>n.props['data-transfer-tone']),false);
    front(422).props.onClick({currentTarget:front(422)});
    assert.deepEqual(commands,[['details',422]]);
    assert.equal(front(421).props['aria-keyshortcuts'],'ArrowLeft ArrowRight');
    const parentRow = row(421);
    const pointer = (type,x) => ({type,clientX:x,clientY:20,isPrimary:true,button:0,pointerId:4,currentTarget:parentRow});
    parentRow.props.onPointerdown(pointer('pointerdown',150));
    parentRow.props.onPointermove(pointer('pointermove',45));
    parentRow.props.onPointerup(pointer('pointerup',45));
    await nextTick();
    assert.equal(front(421).props['aria-expanded'],true);
    flatten(parentRow).find(n=>n.tag==='button' && text(n)==='编辑').props.onClick();
    assert.deepEqual(commands,[['details',422],['correct',421]]);
  } finally { app.unmount(); [s.accounts,s.events,book.value] = previous; }
});

test('payer-side credit stays in its native account across hidden, archive and ledger changes', async () => {
  const source = a(107,'钱包','合成美元转出',{currency:'USD',visible:false});
  const target = a(108,'钱包','合成人民币转入');
  const other = a(109,'钱包','合成其他账本对端',{assetBook:8,importedBadge:badge('公交卡')});
  const fields = {book:7,date:'2025-08-05',time:'08:12',currency:'USD',tags:[],income:0,expense:0};
  const parent = {...fields,id:425,kind:'transfer',postings:[[107,-49500],[108,390000]],
    transferBenefit:{mode:'credit',amount:500,account:107,currency:'USD',incomeId:426}};
  const income = {...fields,id:426,kind:'income',category:'转账优惠',income:500,benefitOf:425,
    postings:[[107,500]],note:'合成付款端入账',canEdit:false,canDelete:false,canRefund:false};
  const sibling = {...parent,book:8,id:427,postings:[[107,-49500],[109,390000]],note:'跨账本合成转账'};
  const v = await mountHiddenAssets([source,target,other],{events:[parent,income,sibling],assetSummary:{balances:{107:-49000,108:390000}}});
  const row = id => v.all().find(e=>e.tag==='button' && e.props['data-event-id']===id);
  const detail = () => v.all().find(e=>e.tag==='dialog' && e.props['aria-label']==='账单详情');
  const click = async (label,area) => { v.click(label,area); await v.settle(); };
  const back = async () => { history.back(); await v.settle(); };
  try {
    await v.open();
    await click('合成美元转出详情',v.inside());
    assert.match(text(row(426)),/^转账优惠.* · 转账.*\+\$5\.00余额 -\$490\.00$/);
    assert.match(text(row(425)),/^转账.*合成美元转出 ➜ 合成人民币转入.*优惠 \$5\.00-\$495\.00余额 -\$495\.00$/);
    assert.equal(row(427),undefined);
    v.dialog().scrollTop = 73;
    const trigger = row(426);
    trigger.props.onClick({currentTarget:trigger});
    await v.settle();
    assert.match(text(detail()), /类型转账优惠.*金额\$5\.00.*账户合成美元转出.*原始账单.*金额\$495\.00/);
    assert.doesNotMatch(text(detail()), /存为模板|是否报销|合成付款端入账/);
    await back();
    assert.equal(detail(),undefined);
    assert.equal(v.dialog().scrollTop,73);
    assert.ok(document.activeElement === trigger);
    await back();
    await back();
    v.saved.hiddenBills = true;
    await reload();
    await v.settle();
    await click('合成人民币转入详情');
    assert.equal(row(426),undefined,'benefit is not posted to the other endpoint');
    assert.match(text(row(425)),/优惠 \$5\.00\+¥3,?900\.00余额 ¥3,?900\.00$/);
    await click('返回');
    v.saved.archivedAccounts = [107];
    await reload();
    await v.settle();
    v.eye().props.onClick({detail:0});
    await v.settle();
    await click('更多');
    await click('已归档账户');
    const archive = v.all().find(e=>e.props.class==='archived-accounts-page');
    assert.ok(archive);
    const archivedRow = flatten(archive).find(e=>e.tag==='button' && String(e.props.class).includes('asset-row-archive') && text(e).includes(source.name));
    archivedRow.props.onClick({currentTarget:archivedRow});
    await v.settle();
    assert.match(text(row(426)),/^转账优惠.*••••余额 ••••$/);
    assert.match(text(row(425)),/优惠 ••••••••余额 ••••$/);
    assert.doesNotMatch(text(row(425))+text(row(426)),/\$|¥|495\.00|490\.00|其他账本/);
    assert.equal(v.find('button','记一笔',flatten(archive)).props.disabled,true);
    book.value = 8;
    await v.settle();
    assert.equal(row(426),undefined);
    assert.equal(row(425),undefined);
    assert.deepEqual(v.writes,[]);
  } finally { v.app.unmount(); }
});


// Optional cross-layer check: feed the synthetic API + logical restore result
// produced by tests/test_card_cny.py; do not recalculate CNY in this fixture.
if (process.env.CARD_CNY_FIXTURE) test('render restored PostgreSQL card projection without client revaluation', async () => {
  const {members, payer, projection, rows} = JSON.parse(readFileSync(process.env.CARD_CNY_FIXTURE, 'utf8'));
  const previous = [s.accounts, book.value];
  const {AssetCreditGroupDetail} = bundle.exports;
  const root = node('root');
  const postings = rows.map(event => ({event, legs:event.postings.flatMap(([id, amount]) => {
    const account = members.find(a => a.id === id);
    return account ? [{account, amount}] : [];
  })}));
  const money = (n, code) => (code === 'USD' ? '$' : '¥') + (Number(n) / 100).toFixed(2);
  const app = renderer.createApp({render: () => h(AssetCreditGroupDetail, {
    members, asOf:projection.asOf, debt:'—', rows:postings, projection, masked:false, archived:false, loadFailed:false,
    choices:{entry:[],repayment:[],archive:[],adjust:[]}, accountName:id=>s.accounts.find(a=>a.id===id)?.name,
    nativeMoney:money, cnyMoney:n=>money(n,'CNY')})});
  try {
    [s.accounts,book.value] = [[...members,payer],projection.book];
    app.mount(root); await nextTick();
    const lines = flatten(root).filter(el => el.tag === 'button' && el.props['data-event-id']);
    assert.deepEqual(lines.map(e => e.props['data-event-id']), rows.map(r=>r.id).reverse());
    assert.match(text(lines[0]), /\+¥200\.00欠款：¥339\.18/);
    assert.match(text(lines[1]), /−\$65\.42欠款：¥539\.18/);
    assert.match(text(root), /流出: ¥439\.18/);
    assert.match(text(root), /流入: ¥200\.00/);
    assert.doesNotMatch(text(root), /待核对|欠款：(?:GBP|HK|\$|£)/);
    console.log('Restored PostgreSQL → Vue:', lines.map(text).join(' | '));
  } finally { app.unmount(); [s.accounts,book.value] = previous; }
});

test('merged credit account retains native benefit amounts while its subtotals stay in the group currency', async () => {
  const {AssetCreditGroupDetail} = bundle.exports;
  const usd = a(107,'信贷','合成整卡',{currency:'USD'}), cny = a(108,'信贷','合成整卡');
  const payer = a(109,'钱包','合成整卡付款端');
  const base = {book:7,date:'2025-08-05',time:'08:12',currency:'USD',tags:[]};
  const principal = {...base,id:429,kind:'transfer',postings:[[109,-350000],[107,49500]],
    transferBenefit:{mode:'credit',account:107,currency:'USD',amount:500,incomeId:430}};
  const benefit = {...base,id:430,kind:'income',benefitOf:429,category:'转账优惠',income:500,postings:[[107,500]]};
  const historical = {...base,id:428,kind:'repayment',operationLabel:'还款',postings:[[109,-14000],[107,2000]]};
  const spending = {...base,id:427,time:'08:13',kind:'expense',category:'合成消费',postings:[[107,-6542]]};
  const cnyWithoutEvidence = {...base,id:426,time:'08:12:59',kind:'expense',currency:'CNY',postings:[[108,-10000]]};
  const postings = [benefit,principal,historical,spending,cnyWithoutEvidence].map((event,i)=>({event,legs:[{
    account:event.id === 426 ? cny : usd,amount:event.postings.at(-1)[1],balance:[52000,51500,2000,-6542,-10000][i]}]}));
  const state = reactive({masked:false}), root = node('root'), opened = [];
  const previous = [s.accounts,book.value];
  const fmt = (n,code) => (code === 'USD' ? '$' : '¥') + (Number(n)/100).toFixed(2);
  const app=renderer.createApp({render:()=>h(AssetCreditGroupDetail,{members:[usd,cny],asOf:'2025-08-06',debt:'¥0.00',rows:postings,
    projection:{flowsCny:{430:'3500',429:'350000',428:'14000',427:'-43918'},
      balancesCny:{430:'15000',429:'-5000',428:'0',427:'-53918',426:null},repaymentsCny:{428:'14000'}},
    masked:state.masked,archived:false,loadFailed:false,
    choices:{entry:[],repayment:[],archive:[],adjust:[]},accountName:id=>[usd,cny,payer].find(account=>account.id===id)?.name,
    nativeMoney:fmt,cnyMoney:n=>fmt(n,'CNY'),onTransaction:id=>opened.push(id)})});
  try {
    [s.accounts,book.value] = [[usd,cny,payer],7];
    app.mount(root);
    const row = id=>flatten(root).find(el=>el.tag==='button' && el.props['data-event-id']===id);
    assert.match(text(row(427)),/−\$65\.42欠款：¥539\.18$/);
    assert.match(text(row(426)),/−¥100\.00—$/);
    assert.match(text(row(430)),/^转账优惠.*08:12 · 转账.*\+\$5\.00余额：¥150\.00$/);
    assert.match(text(row(429)),/^转账.*合成整卡付款端 ➜ 合成整卡.*优惠 \$5\.00\+\$495\.00欠款：¥50\.00$/);
    assert.match(text(row(428)),/^还款.*\+¥140\.00余额：¥0\.00$/);
    assert.match(text(root),/流出: —流入: ¥3675\.00/);
    assert.doesNotMatch(text(root),/待核对|未核对|缺少汇率/);
    row(430).props.onClick({currentTarget:row(430)});
    assert.deepEqual(opened,[430]);
    state.masked=true;
    await nextTick();
    assert.match(text(row(429)),/优惠 ••••••••(?:欠款：)?••••/);
    assert.doesNotMatch(text(row(430))+text(row(429)),/\$|¥/);
  } finally { app.unmount(); [s.accounts,book.value] = previous; }
});

for (const surface of ['visible','hidden']) {
  test(`RMB card repayment writes one real payer leg and reopens the receipt (${surface})`, async () => {
    const visible = surface === 'visible';
    const usd = a(208,'信贷','合成外币整卡',{subtype:'信用卡',currency:'USD',visible,included:true});
    const hkd = {...usd,id:209,currency:'HKD'};
    const payer = a(210,'银行','合成人民币借记卡',{assetBook:7,subtype:'储蓄卡'});
    const wrongBook = a(211,'银行','合成其他账本付款账户',{assetBook:8});
    const locked = a(212,'银行','合成不可记账付款账户',{subtype:'储蓄卡',accountDisplay:{selectable:false}});
    const fromForeign = a(213,'银行','合成外币付款账户',{currency:'USD'});
    const base = {book:7,date:'2025-08-05',time:'13:00:00',currency:'USD',tags:[], expense:0, income:0};
    const spending = {...base,id:502,kind:'expense',gross:6542,expense:6542,postings:[[208,-6542]],note:'合成美元消费'};
    const prior = {...base,id:507,time:'12:59:59',kind:'opening',currency:'HKD',gross:11000,postings:[[209,-11000]]};
    const repayment = {...base,id:503,time:'13:01',kind:'repayment',currency:'CNY',gross:20000,version:1,
      postings:[[210,-20000]],cardRepayment:{members:[208,209],amount:20000},canEdit:true,canDelete:true,note:'合成实扣'};
    const wrongGroup = {...repayment,id:504,cardRepayment:{members:[208,209,213],amount:20000}};
    const wrongLedger = {...repayment,id:505,book:8};
    const sameSecond = {...base,id:501,kind:'transfer',currency:'HKD',postings:[[209,-100],[208,100]],note:'合成整卡内换币'};
    const events = [wrongGroup, wrongLedger, sameSecond, prior, spending];
    const requests = [];
    const v = await mountHiddenAssets([usd,hkd,payer,wrongBook,locked,fromForeign],{events,presentationGroups:[[209,208]],
      assetSummary:{balances:{208:-6542,209:-150},balancesCny:{208:'-43918',209:'-10000'}},
      creditGroup(request,fresh) {
        requests.push(request);
        const posted = fresh.some(e => e.id === 503);
        return {...request,currency:'CNY',billingCycle:null,statements:{},debt:posted ? '33918' : '53918',
          flowsCny:{501:'0',502:'-43918',...(posted ? {503:'20000'} : {})},
          balancesCny:{507:'-10000',501:'-10000',502:'-53918',...(posted ? {503:'-33918'} : {})},
          repaymentsCny:posted ? {503:'20000'} : {}};
      }});
    const group = () => v.all().find(e => e.props['data-credit-group'] === '7/208,209');
    const rows = () => flatten(group()).filter(e => e.tag === 'button' && e.props['data-event-id']);
    const receipt = () => v.all().find(e => e.tag === 'dialog' && e.props['aria-label'] === '账单详情');
    const put = (field,value) => field.props[field.tag === 'select' ? 'onChange' : 'onInput']({target:{value}});
    let respond;
    v.handleWrite = ({action,data,key}) => {
      assert.equal(action,'repayCreditGroup');
      assert.deepEqual(data,{owner:19,book:7,members:[208,209],surface,account:210,amount:'200.00',date:'2025-08-05',time:'13:01',note:'合成实扣'});
      assert.match(key,/^[0-9a-f-]{36}$/);
      return new Promise(resolve => { respond = resolve; });
    };
    try {
      if (!visible) await v.open();
      v.click('合成外币整卡详情', visible ? v.all() : v.inside());
      await v.settle();
      assert.deepEqual(rows().map(e => e.props['data-event-id']),[502,501,507]);
      assert.match(text(rows()[0]),/−\$65\.42欠款：¥539\.18/);
      assert.match(text(group()),/流出: ¥439\.18/);
      const trigger = v.click('人民币整卡还款', flatten(group()));
      await v.settle();
      const form = v.find('form','人民币整卡还款',flatten(group()));
      assert.ok(form);
      const fields = flatten(form);
      const select = v.find('select','付款账户',fields);
      assert.ok(fields.some(e => e.tag === 'option' && String(e.props.value) === '210'));
      for (const id of [208,209,211,212,213]) assert.ok(!fields.some(e => e.tag === 'option' && String(e.props.value) === String(id)));
      put(select,'210');
      const amount = v.find('input','银行实际扣款',fields);
      put(amount,'200.001');
      put(v.find('input','日期',fields),'2025-08-05');
      put(v.find('input','时间',fields),'13:01');
      put(v.find('textarea','备注',fields),'合成实扣');
      await v.settle();
      form.props.onSubmit({preventDefault(){}});
      await v.settle();
      assert.equal(v.writes.length,0);
      assert.match(text(form),/精确到分/);
      put(amount,'200');
      await v.settle();
      form.props.onSubmit({preventDefault(){}});
      form.props.onSubmit({preventDefault(){}});
      assert.equal(v.writes.length,1);
      // A successful write response without the exact state event does not
      // pretend read-back succeeded. Retry uses the same operation key.
      respond({ok:true,json:async()=>({id:503})});
      await v.settle();
      assert.match(text(form),/尚未读回/);
      assert.ok(v.all().includes(form));
      form.props.onSubmit({preventDefault(){}});
      assert.equal(v.writes.length,2);
      assert.equal(v.writes[0].key,v.writes[1].key);
      v.events.push(repayment);
      respond({ok:true,json:async()=>({id:503})});
      await v.settle();
      assert.ok(!v.all().includes(form));
      assert.ok(document.activeElement === trigger);
      assert.equal(requests.at(-1).surface,surface);
      assert.deepEqual(rows().map(e => e.props['data-event-id']),[503,502,501,507]);
      const paid = rows()[0];
      assert.match(text(paid),/\+¥200\.00欠款：¥339\.18/);
      assert.match(text(group()),/流入: ¥200\.00/);
      assert.doesNotMatch(text(group()),/待核对|未核对/);
      paid.props.onClick({currentTarget:paid});
      await v.settle();
      const currentReceipt = receipt();
      assert.ok(currentReceipt);
      const target = flatten(currentReceipt).find(e => e.props['data-transfer-account'] === 'in');
      assert.equal(text(target),'人民币整卡还款');
      assert.doesNotMatch(text(currentReceipt),/未指定账户|转入金额/);
      v.click('编辑',flatten(currentReceipt));
      await v.settle();
      assert.match(text(currentReceipt),/不支持编辑/);
      v.click('删除',flatten(currentReceipt));
      await v.settle();
      const deletion = v.all().find(e => e.props.role === 'alertdialog');
      assert.ok(deletion, 'use the existing permitted deletion confirmation');
      v.click('取消',flatten(deletion));
      await v.settle();
      history.back();
      await v.settle();
      assert.ok(!receipt());
      assert.ok(document.activeElement === paid);
      history.back(); // whole-card origin
      await v.settle();
      if (!visible) { history.back(); await v.settle(); } // hidden account list
      v.click('合成人民币借记卡详情');
      await v.settle();
      const payerPosting = () => v.all().find(e => e.tag === 'button' && e.props['data-event-id'] === 503);
      if (!visible) {
        assert.ok(!payerPosting(),'ordinary surfaces obey the hidden-bill setting');
        s.settings.assetBooks[7].hiddenBills = true;
        v.saved.hiddenBills = true;
        await v.settle();
      }
      const debitRow = payerPosting();
      assert.ok(debitRow,'payer sees its real historical debit');
      assert.match(text(debitRow),/人民币整卡还款.*-¥200\.00/);
      debitRow.props.onClick({currentTarget:debitRow});
      await v.settle();
      assert.match(text(receipt()),/转出账户合成人民币借记卡转入账户人民币整卡还款/);
      const index = s.events.findIndex(e => e.id === 503);
      s.events.splice(index,1,{...repayment,canDelete:false});
      await v.settle();
      v.click('删除',flatten(receipt()));
      await v.settle();
      assert.match(text(receipt()),/不支持删除/);
      assert.ok(!v.all().some(e => e.props.role === 'alertdialog'));
      history.back();
      await v.settle();
      assert.ok(document.activeElement === debitRow);
      assert.equal(v.writes.length,2);
    } finally { v.app.unmount(); }
  });
}

test('full instant discount keeps the zero payer leg, route and balance without inventing income', async () => {
  const source = a(107,'银行','合成立减付款端');
  const target = a(108,'钱包','合成立减充值端',{importedBadge:badge('公交卡')});
  const transfer = {id:431,book:7,date:'2025-08-05',time:'08:12',currency:'CNY',kind:'transfer',gross:5000,tags:[],
    postings:[[107,0],[108,5000]],transferBenefit:{mode:'instant',amount:5000,account:107,currency:'CNY',incomeId:null}};
  const v = await mountHiddenAssets([source,target],{events:[transfer],assetSummary:{balances:{107:0,108:5000}}});
  const rows = () => v.all().filter(e=>e.tag==='button' && String(e.props.class).includes('account-transaction'));
  const click = async label => { v.click(label); await v.settle(); };
  try {
    await click('合成立减付款端详情');
    assert.deepEqual(rows().map(e=>e.props['data-event-id']),[431]);
    assert.match(text(rows()[0]),/^充值.*合成立减付款端 ➜ 合成立减充值端.*优惠 ¥50\.00¥0\.00余额 ¥0\.00$/);
    const totals = v.all().find(e=>e.props.class==='account-period-totals');
    assert.equal(text(totals),'流出 ¥0.00流入 ¥0.00');
    await click('返回');
    await click('合成立减充值端详情');
    assert.deepEqual(rows().map(e=>e.props['data-event-id']),[431]);
    assert.match(text(rows()[0]),/优惠 ¥50\.00\+¥50\.00余额 ¥50\.00$/);
    assert.deepEqual(v.writes,[]);
  } finally { v.app.unmount(); }
});