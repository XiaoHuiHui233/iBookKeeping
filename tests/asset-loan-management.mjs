import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { compileScript, parse } from '@vue/compiler-sfc';
import { createRenderer, h, markRaw, nextTick, reactive } from 'vue';
import { readLoanRoute } from '../ui/assetLoans.ts';

// Only the platform boundary is stubbed. There is no browser or network.
const windowEvents = new EventTarget();
const documentEvents = new EventTarget();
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
};
globalThis.window = {
  location, scrollY: 0, setTimeout, clearTimeout, setInterval() {}, isSecureContext: true,
  scrollTo(_, y) { this.scrollY = y; },
  addEventListener: windowEvents.addEventListener.bind(windowEvents),
  removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
};
globalThis.document = {
  cookie: '',
  documentElement: { dataset: {}, style: { setProperty() {} }, classList: { toggle() {}, remove() {} } },
  addEventListener: documentEvents.addEventListener.bind(documentEvents),
  removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  querySelector() { return null; },
};
globalThis.matchMedia = query => ({ matches: query === '(max-width: 600px)', addEventListener() {}, removeEventListener() {} });

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export {default as LoanManagement} from './ui/LoanManagement.vue';
    export {default as App} from './ui/App.vue';
    export {phone} from './ui/appearance';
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
const { LoanManagement, App, phone } = bundle.exports;

function node(tag, text = '') {
  return markRaw({ tag, text, props: {}, children: [], style: {}, classList: { add() {}, remove() {} },
    get options() { return this.children.filter(child => child.tag === 'option'); },
    ownerDocument: document, getRootNode() { return document; },
    focus() { document.activeElement = this; }, scrollTo() {}, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect() { return { bottom: 0 }; },
    closest(tag) { for (let at = this; at; at = at.parent) if (at.tag === tag) return at; },
    querySelector(selector) {
      const attr = /^\[([^=]+)="([^"]*)"\]$/.exec(selector);
      return attr ? flatten(this).find(el => String(el.props[attr[1]]) === attr[2]) : undefined;
    },
  });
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
