// Compile and mount the real Reports route with synthetic API responses. No browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc';
import { createRenderer, markRaw, nextTick } from 'vue';

const downloaded = [];
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { cookie: '', documentElement: { dataset: {}, style: { setProperty() {} } }, createElement: tag => {
  assert.equal(tag, 'a');
  return { click() { downloaded.push([this.download, this.href]); } };
} };
globalThis.location = { pathname: '/' };
globalThis.window = { location: globalThis.location, addEventListener() {}, removeEventListener() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const css = new Map();
const output = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export {default as Reports} from './ui/Reports.vue';
    export {s, book, currency, month} from './ui/store.ts';
    export {tablet} from './ui/appearance.ts';
  ` },
  bundle: true, platform: 'node', format: 'cjs', write: false, external: ['vue'],
  loader: { '.svg': 'text', '.css': 'empty' },
  plugins: [{ name: 'in-memory-sfc', setup(loader) {
    loader.onLoad({ filter: /\.vue$/ }, ({ path }) => {
      const file = path.split('/').at(-1);
      const id = `fixture-${file.slice(0, -4).toLowerCase()}`;
      const { descriptor, errors } = parse(readFileSync(path, 'utf8'));
      assert.equal(errors.length, 0);
      css.set(file, descriptor.styles.filter(style => style.scoped).map(style => {
        const compiled = compileStyle({ source: style.content, filename: path, id, scoped: true });
        assert.equal(compiled.errors.length, 0);
        return compiled.code;
      }).join('\n'));
      const compiled = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'component' });
      return { loader: 'ts', contents: `${compiled.content}\ncomponent.__scopeId = 'data-v-${id}';\nexport default component;` };
    });
  } }],
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', output.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const { Reports, s, book, currency, month, tablet } = mod.exports;
const requests = [];
const nativeFetch = globalThis.fetch;
let scenario = 'historical';
function day(date, expense = 0, income = 0, activity = Number(Boolean(expense || income))) {
  return { date, expense, income, surplus: income - expense, activity, net: null, assets: null, debt: null };
}
globalThis.fetch = async (url, { body }) => {
  assert.equal(url, '/api/v1/report');
  const params = JSON.parse(body);
  requests.push(params);
  const annual = params.period === 'year';
  const current = scenario === 'current';
  const days = !annual ? [day('2024-05-01', 511, 899), day('2024-05-02')] : current
    ? [day('2026-01-05', 1), day('2026-02-02', 0, 2), day('2026-03-01')]
    : scenario === 'future' ? [day('2027-01-01'), day('2027-12-31')]
    : [day('2024-02-29', 12345678, 0), day('2024-03-01', 0, 9876543), day('2024-12-31')];
  const year = days[0].date.slice(0, 4);
  return { ok: true, json: async () => ({
    start: `${year}-${annual ? '01' : '05'}-01`, end: `${year}-${annual ? '12-31' : '05-31'}`,
    today: current ? '2026-03-05' : '2026-01-09', days, components: {}, currency: params.currency,
    expense: days.reduce((sum, row) => sum + row.expense, 0), income: days.reduce((sum, row) => sum + row.income, 0),
    scope: { books: params.books, accounts: params.accounts, tags: params.tags },
  }) };
};
const make = (type, text = '') => markRaw({
  type, text, props: {}, children: [], parent: null, style: {},
  get options() { return this.children.filter(node => node.type === 'option'); },
  addEventListener(name, handler) { this.props[`listen:${name}`] = handler; },
  removeEventListener(name) { delete this.props[`listen:${name}`]; },
  showModal() { this.open = true; },
  close() { this.open = false; this.props.onClose?.(); },
});
const walk = node => [node, ...node.children.flatMap(walk)];
const text = node => [node.text, ...node.children.map(text)].join('').trim();
const detach = el => {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
  el.parent = null;
};
const insert = (el, parent, pivot) => {
  detach(el);
  parent.children.splice(pivot ? parent.children.indexOf(pivot) : parent.children.length, 0, el);
  el.parent = parent;
};
const root = make('root'), portal = make('portal');
const renderer = createRenderer({
  createElement: type => make(type), createText: t => make('text', t), createComment: () => make('comment'),
  setText: (el, t) => { el.text = t; }, setElementText: (el, t) => { el.children = []; el.text = t; },
  patchProp: (el, key, old, value) => { el.props[key] = value; if (key === 'value') el._value = value; },
  setScopeId: (el, id) => { el.props[id] = true; },
  querySelector: () => portal, insert, remove: detach, parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  insertStaticContent(html, parent, pivot) {
    const el = make('static', html); insert(el, parent, pivot); return [el, el];
  },
});
const only = (nodes, pred, message) => {
  const matches = nodes.filter(pred);
  assert.equal(matches.length, 1, message);
  return matches[0];
};
const nodes = () => [...walk(root), ...walk(portal)];
const button = (label, container) => only(container ? walk(container) : nodes(), n => n.type === 'button' && text(n) === label, label);
const settle = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick(); };
const click = async node => { node.props.onClick(); await settle(); };
const rows = table => walk(table).filter(n => n.type === 'tr' && n.parent.type === 'tbody');
const labels = table => rows(table).map(n => text(n.children[0]));
const cellNodes = row => row.children.filter(node => node.type === 'th' || node.type === 'td');
const cells = row => cellNodes(row).map(text);
const table = container => only(walk(container ?? root), n => n.type === 'table', 'only one table in this surface');
book.value = 17;
month.value = '2024-05';
s.books = [{ id: 17, name: '样例甲' }, { id: 23, name: '样例乙' }];
s.settings = {
  multiBookEnabled: true,
  timePreferences: { monthStart: 19, weekStart: 4 },
  statistics: { showEmpty: true, order: ['summary'], customRange: true },
};
const app = renderer.createApp(Reports);
app.mount(root);
await settle();
assert.equal(requests.at(-1).date, '2024-05-19');
assert.ok(walk(table()).some(el => text(el) === '日均'), 'month keeps the existing daily footer');
await click(button('年'));
assert.equal(requests.at(-1).period, 'year');
assert.deepEqual(requests.at(-1).books, [17]);
const annual = table();
assert.ok(annual.props['data-v-fixture-annualreportsummary']);
assert.equal(annual.props['aria-label'], '年账单汇总 (CNY)');
assert.deepEqual(walk(annual).filter(n => n.props.scope === 'col').map(text), ['日期','支出','收入','结余']);
assert.deepEqual(labels(annual), ['总计','月均', ...Array.from({ length: 12 }, (_, i) => `${12 - i}月`)]);
assert.equal(walk(annual).some(n => n.type === 'tfoot'), false);
assert.deepEqual(cells(rows(annual)[0]), ['总计', '¥12.35万', '¥98,765.43', '-¥24,691.35']);
assert.deepEqual(cells(rows(annual)[1]), ['月均', '¥10,288.07', '¥8,230.45', '-¥2,057.61']);
const balanceCells = () => rows(table()).map(row => cellNodes(row)[3]);
const tone = cell => cell.props['data-balance-tone'];
assert.ok(balanceCells().every(cell => !tone(cell)), 'annual color defaults to neutral');
await click(button('不显示结余颜色 ⇄'));
assert.equal(tone(balanceCells()[0]), 'negative');
assert.equal(tone(balanceCells()[11]), 'positive');
await click(button('显示结余颜色 ⇄'));
assert.ok(balanceCells().every(cell => !tone(cell)));

{
  await click(button('分享当前页面'));
  assert.equal(downloaded.length, 0, 'opening preview does not download or send anything');
  const dialog = only(nodes(), n => n.type === 'dialog' && n.open, 'local preview opened');
  const live = only(nodes(), n => n.type === 'table' && !walk(dialog).includes(n));
  assert.deepEqual(rows(table(dialog)).map(cells), rows(live).map(cells));
  assert.ok(text(dialog).includes('样例甲'));
  await click(button('保存报表', dialog));
  assert.equal(downloaded.length, 1);
  const [name, url] = downloaded[0];
  assert.equal(name, '期间报表.json');
  const data = await (await nativeFetch(url)).json();
  assert.deepEqual(data.annualSummary.total, { expense: 12345678, income: 9876543, surplus: -2469135 });
  assert.equal(data.annualSummary.monthCount, 12);
  assert.equal(data.annualSummary.months.length, 12);
  assert.equal(dialog.open, false);
}

s.settings.statistics.showEmpty = false;
await settle();
assert.deepEqual(labels(table()), ['总计','月均','3月','2月']);
assert.equal(cells(rows(table())[1])[1], '¥10,288.07', 'empty months hidden, not excluded from denominator');
scenario = 'current';
currency.value = 'USD';
await settle();
assert.equal(requests.at(-1).currency, 'USD');
assert.ok(nodes().some(n => n.type === 'h2' && text(n) === '年账单汇总 (USD)'));
assert.deepEqual(labels(table()), ['总计','月均','2月','1月']);
assert.deepEqual(cells(rows(table())[1]), ['月均', '$0.00', '$0.01', '$0.00'], 'round difference independently of displayed flow averages');
await click(button('筛选'));
const filter = only(nodes(), n => n.type === 'dialog' && n.open);
const otherBook = only(walk(filter), n => n.type === 'input' && n.props['aria-label'] === '样例乙');
otherBook.checked = true;
otherBook.props['listen:change']();
await click(button('完成', filter));
assert.deepEqual(requests.at(-1).books, [17, 23]);
assert.deepEqual(labels(table()), ['总计','月均','2月','1月']);
scenario = 'future';
currency.value = 'EUR';
await settle();
assert.deepEqual(labels(table()), ['总计','月均']);
assert.deepEqual(cells(rows(table())[1]), ['月均', '—', '—', '—']);
tablet.value = true;
await settle();
assert.deepEqual(labels(table()), ['总计','月均'], 'desktop renders the same annual table');
tablet.value = false;
await settle();
for (const [label, period] of [['周', 'week'], ['自定义', 'custom'], ['月', 'month']]) {
  await click(button(label));
  assert.equal(requests.at(-1).period, period);
  assert.ok(walk(table()).some(n => n.type === 'tfoot'), `${period} keeps the legacy summary`);
}
app.unmount();

const layout = css.get('AnnualReportSummary.vue');
assert.match(layout, /table-layout:\s*fixed/);
assert.match(layout, /height:\s*35px/);
assert.match(layout, /white-space:\s*nowrap/);
assert.match(layout, /prefers-reduced-motion:\s*no-preference/);
assert.doesNotMatch(layout, /scaleX\(/);
assert.match(readFileSync('ui/style.css', 'utf8'), /padding:\s*16px 16px calc\(110px \+ env\(safe-area-inset-bottom\)\)/);
// Static width budget at the reference 393 CSS pixels. This is not font measurement.
const innerWidth = 393 - 2 * 16 - 2 * 15;
const dateShare = Number(layout.match(/\.annual-month-col[^}]*width:\s*(\d+)%/)[1]) / 100;
const colPadding = Number(layout.match(/height:\s*35px;\s*padding:\s*0 (\d+)px/)[1]);
const maxFontSize = Number(layout.match(/clamp\(10px, 3\.85cqw, (\d+)px\)/)[1]);
assert.ok(innerWidth * dateShare - 2 * colPadding >= 3 * maxFontSize, 'month label width');
assert.ok(innerWidth * (1 - dateShare) / 3 - 2 * colPadding >= '-¥99,999.99'.length * 0.6 * maxFontSize,
  'five-digit fixed-point amount width budget');
console.log('Annual report table, share, scope, cent rounding and static geometry passed');
