import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parse, compileScript } from '@vue/compiler-sfc';
import { build } from 'esbuild';
import { createRenderer, h, nextTick, reactive } from 'vue';
import { nextCreditDates } from '../ui/creditSchedule.ts';

const monthEnd = {statementMode: 'monthEnd', repaymentMode: 'afterStatement', repaymentOffsetDays: 2};
assert.deepEqual(nextCreditDates(monthEnd, '2024-03-01', 'revolving'), {statement: 30, repayment: 1});
assert.deepEqual(nextCreditDates(monthEnd, '2024-01-01', 'revolving'), {statement: 30, repayment: 1});
assert.deepEqual(nextCreditDates({statementDay:31, repaymentDay:31}, '2025-02-28', 'revolving'), {statement: 0, repayment: 0});
assert.deepEqual(nextCreditDates({...monthEnd, repaymentOffsetDays:0}, '2024-02-29', 'revolving'), {statement: 0, repayment: 0});
const loan = {firstRepaymentDate:'2024-01-31', loanTotalPeriods:3, loanPaidPeriods:1};
assert.equal(nextCreditDates(loan, '2024-02-28', 'loan').repayment, 1);
assert.equal(nextCreditDates(loan, '2024-03-01', 'loan').repayment, 30);
assert.equal(nextCreditDates(loan, '2024-04-01', 'loan').repayment, undefined);
assert.equal(nextCreditDates({...loan, loanPaidPeriods:3}, '2024-02-05', 'loan').repayment, undefined);
assert.equal(loan.loanPaidPeriods, 1, 'changing the calendar never records a payment');

const snapshot = await build({
  stdin: {resolveDir: process.cwd(), contents: `
    export {default as Visible} from './ui/MobileAssetGroups.vue';
    export {default as Hidden} from './ui/HiddenAssetsList.vue';
  `}, bundle: true, platform: 'node', format: 'cjs', write: false,
  external: ['vue'], loader: {'.css':'empty', '.svg':'text'},
  plugins: [{name:'components', setup(b) {
    b.onLoad({filter:/\.vue$/}, ({path}) => ({loader:'ts', contents:compileScript(
      parse(readFileSync(path, 'utf8')).descriptor, {id:path, inlineTemplate:true}).content}));
  }}],
});
let activeElement;
let callbacks = new Map();
let timer = 0;
function hold() {
  const pending = [...callbacks.values()];
  callbacks.clear();
  pending.forEach(cb => cb());
}
const frame = new Map();
const windowEvents = new Map();
globalThis.window = {
  location: {pathname:'/', hash:'#assets'},
  scrollY: 0,
  innerHeight: 800,
  addEventListener: (name, fn) => windowEvents.set(name, fn),
  removeEventListener: (name) => windowEvents.delete(name),
  setTimeout: (fn) => (callbacks.set(++timer, fn), timer),
  clearTimeout: (id) => callbacks.delete(id),
  requestAnimationFrame: cb => (frame.set(++timer, cb), timer),
  cancelAnimationFrame: id => frame.delete(id),
};
const docEvents = new Map();
globalThis.document = {
  addEventListener: (name, fn) => docEvents.set(name, fn),
  removeEventListener: (name) => docEvents.delete(name),
};
globalThis.location = window.location;
globalThis.sessionStorage = globalThis.localStorage = {getItem:()=>null, setItem(){}};
globalThis.matchMedia = () => ({matches:false, addEventListener(){}, removeEventListener(){}});
const mod = {exports:{}};
new Function('module', 'exports', 'require', snapshot.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const {Visible, Hidden} = mod.exports;
const initialWindowListeners = [...windowEvents.keys()];
const classes = el => String(el.props.class ?? '').split(' ');
class ElementNode {
  constructor(type, text = '') {
    Object.assign(this, {type, text, props: {}, style: {}, children: []});
  }
  matches(selector) {
    if (selector.startsWith('.')) return classes(this).includes(selector.slice(1));
    if (selector.startsWith('[')) return this.props[selector.slice(1,-1)] !== undefined;
    return this.type === selector;
  }
  closest(selector) {
    return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null;
  }
  querySelector(selector) {return flatten(this).slice(1).find(el => el.matches(selector));}
  getAttribute(name) {return this.props[name] === undefined ? null : String(this.props[name]);}
  focus() {activeElement = this;}
  get parentElement() {return this.parent;}
  get isConnected() {return !!this.closest('root');}
  getBoundingClientRect() {
    const rowIndex = this.parent.children.filter(c => c.props['data-asset-row'] !== undefined).indexOf(this);
    const top = 100 + 70 * rowIndex;
    return {top, bottom: top + 70, height: 70};
  }
}
globalThis.Element = globalThis.HTMLElement = ElementNode;
const flatten = el => [el, ...el.children.flatMap(flatten)];
const remove = el => {
  if (!el.parent) return;
  el.parent.children.splice(el.parent.children.indexOf(el), 1);
  el.parent = undefined;
};
const insert = (el, parent, anchor) => {
  remove(el);
  parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, el);
  el.parent = parent;
};
const renderer = createRenderer({
  createElement: type => new ElementNode(type), createText: t => new ElementNode('text', t),
  createComment: t => new ElementNode('comment', t), setText: (el, t) => el.text = t,
  setElementText: (el, t) => {el.children = []; el.text = t;},
  patchProp: (el, k, _, v) => el.props[k] = v, insert, remove,
  parentNode: el => el.parent, nextSibling: el => el.parent?.children[el.parent.children.indexOf(el)+1],
  insertStaticContent(t, parent, anchor) {const node = new ElementNode('static', t); insert(node, parent, anchor); return [node,node];},
});
const account = (id, name, currency = 'CNY') => ({id, name, currency, kind:'银行', visible:true, included:true});
const accounts = [account(1, '合成甲'), account(2, '合成乙', 'USD'), account(3, '合成乙', 'CNY'), account(4, '合成丙'), account(5, '另一组')];
const grouped = new Map([['资金账户', [[accounts[0]], accounts.slice(1,3), [accounts[3]]]], ['信用账户', [[accounts[4]]]]]);
const makeRows = members => members.map(m => ({first:m[0], members:m}));
function fire(node, handler, fields = {}) {
  const event = {target:node, currentTarget:node, isPrimary:true, button:0, pointerId:1, pointerType:'touch',
    clientX:250, clientY:130, detail:1, preventDefault(){this.defaultPrevented=true;},
    stopPropagation(){this.stopped=true;}, ...fields};
  event.type ??= handler.slice(2).toLowerCase();
  if (handler === 'onPointerdown') docEvents.get('pointerdown')?.(event);
  const cb = node.props[handler];
  for (const fn of Array.isArray(cb) ? cb : cb ? [cb] : []) fn(event);
  return event;
}
const text = el => (el.text + el.children.map(text).join('')).trim();
for (const [Component, middle, operation] of [[Visible, '隐藏', 'hide'], [Hidden, '取消隐藏', 'unhide']]) {
  const calls = {open:[], action:[], reorder:[]};
  const prefs = reactive({rowOrders:{}, inactive:false});
  const props = {
    names: [...grouped.keys()], rows: new Map([...grouped].map(([g,m]) => [g,makeRows(m)])),
    accounts, order:[...grouped.keys()], groups:[[2,3]], groupFor: a => a.id === 5 ? '信用账户' : '资金账户', mortgages:[],
    subtotal: () => '余额：¥100', balance: m => m.length > 1 ? '¥100' : m[0].currency + '1.00',
    money: () => '', typeFor: () => '储蓄卡', credit:{}, asOf:'2026-12-03',
    onOpen: a => calls.open.push(a.id), onAction: (kind, members) => calls.action.push([kind,members.map(a=>a.id)]),
    onReorder: (group, ids) => calls.reorder.push([group, ids]),
  };
  const root = new ElementNode('root');
  const {names, rows: visibleRows, accounts: hidden, order, groups, groupFor, mortgages, ...common} = props;
  const list = Component === Visible ? {names, rows:visibleRows} : {accounts:hidden, order, groups, groupFor, mortgages};
  const app = renderer.createApp({render:() => h(Component, {...common, ...list, ...prefs})});
  app.mount(root);
  const rows = () => flatten(root).filter(el => el.props['data-asset-row'] !== undefined);
  assert.equal(rows().length, 4, 'real asset sections expose four gesture rows');
  const [first, merged, last] = rows();
  const actions = row => row.querySelector('.asset-swipe-actions');
  const detail = row => flatten(row).find(el => el.type === 'button' && el.props['aria-expanded'] !== undefined);
  const swipe = row => {
    fire(row, 'onPointerdown');
    fire(row, 'onPointermove', {clientX:170});
    fire(row, 'onPointerup', {clientX:170});
  };
  swipe(first);
  await nextTick();
  assert.deepEqual(actions(first).children.filter(el=>el.type==='button').map(text), ['删除',middle,'编辑']);
  assert.equal(actions(first).props.inert, false);
  assert.equal(fire(first, 'onClickCapture', {target:detail(first)}).stopped, true);
  assert.deepEqual(calls.open, []);
  assert.deepEqual(calls.action, []);
  swipe(merged);
  await nextTick();
  assert.equal(actions(first).props.inert, true);
  assert.equal(actions(merged).props.inert, false);
  // A touch drag can end without a compatibility click. Its suppression
  // must not swallow the first independent tap on an exposed action.
  const target = actions(merged).children.find(el=>text(el)===middle);
  fire(merged, 'onPointerdown', {target, pointerId:2});
  fire(merged, 'onPointerup', {target, pointerId:2});
  assert.ok(!fire(merged, 'onClickCapture', {target}).stopped, 'first tray tap reaches the action');
  fire(target, 'onClick');
  assert.deepEqual(calls.action, [[operation, [2,3]]]);
  fire(detail(first), 'onClick');
  assert.deepEqual(calls.open, [1]);

  fire(first, 'onPointerdown');
  fire(first, 'onPointermove', {clientY:160});
  hold();
  assert.equal(fire(first, 'onTouchmove', {touches:[{}], cancelable:true}).defaultPrevented, undefined);
  fire(first, 'onPointercancel', {clientY:190});
  assert.deepEqual(calls.reorder, [], 'short vertical scroll never reorders');

  fire(first, 'onPointerdown');
  hold();
  assert.equal(fire(first, 'onTouchmove', {touches:[{}], cancelable:true}).defaultPrevented, true);
  fire(first, 'onPointermove', {clientX:170, clientY:280});
  await nextTick();
  assert.match(first.props.style.transform, /translateY/);
  assert.equal(actions(first).props.inert, true, 'sorting cannot also open the swipe tray');
  assert.deepEqual(calls.reorder, []);
  fire(first, 'onPointerup', {clientX:170, clientY:280});
  assert.deepEqual(calls.reorder, [['资金账户', [2,3,4,1]]]);
  assert.equal(fire(first, 'onClickCapture', {target:detail(first)}).stopped, true);
  assert.deepEqual(rows().map(r=>Number(r.props['data-asset-row'])), [1,2,4,5], 'no optimistic reorder before success');
  prefs.rowOrders = {'资金账户':[2,3,4,1]};
  await nextTick();
  assert.deepEqual(rows().map(r=>Number(r.props['data-asset-row'])), [2,4,1,5], 'saved placement keeps multi-currency row intact');

  fire(last, 'onPointerdown', {clientY:201});
  hold();
  fire(last, 'onPointermove', {clientY:116});
  fire(last, 'onPointercancel', {clientY:116});
  fire(last, 'onPointerup', {clientY:116});
  fire(last, 'onPointerdown', {clientY:201});
  hold();
  fire(last, 'onPointerup', {clientY:201});
  assert.equal(calls.reorder.length, 1, 'cancel and no-movement releases never persist');
  app.unmount();
  assert.equal(frame.size, 0);
  assert.equal(callbacks.size, 0);
}
assert.deepEqual([...windowEvents.keys()], initialWindowListeners);
assert.equal(docEvents.size, 0);
// The same fixed date exercises the actual subtitle of both account lists.
const subtitleCases = [
  ['信贷', '信用卡', {statementDay: 14, repaymentDay: 4}, ['信用卡', '1天后还款']],
  ['信贷', '信用卡', {statementDay: 4, repaymentDay: 14}, ['信用卡', '1天后出账']],
  ['信贷', '信用卡', {statementDay: 3, repaymentDay: 3}, ['信用卡', '今日出账／还款']],
  ['信贷', '信用卡', {repaymentDay: 3}, ['信用卡', '今日还款']],
  ['信贷', '其他信用', {}, ['其他信用']],
  ['银行', '储蓄卡', {statementDay: 4, repaymentDay: 4}, ['储蓄卡']],
  ['借入', undefined, {statementMode: 'monthEnd', repaymentMode: 'afterStatement', repaymentOffsetDays: 4,
    repaymentReminder: false}, ['其他信用', '1天后还款'], true],
  ['信贷', '贷款', {firstRepaymentDate: '2026-11-04', loanTotalPeriods: 2, loanPaidPeriods: 1}, ['贷款', '1天后还款']],
  ['信贷', '贷款', {firstRepaymentDate: '2026-11-04', loanTotalPeriods: 2, loanPaidPeriods: 2,
    repaymentDay: 5}, ['贷款']],
];
for (const Component of [Visible, Hidden]) {
  const rows = subtitleCases.map(([kind, subtype, accountDisplay, , legacyCredit], i) => ({
    ...account(20 + i, `排版样例${i}`), kind, subtype, accountDisplay, legacyCredit,
    included: i !== 0, visible: Component === Visible, balance: 0,
  }));
  const names = ['自定义账户组'];
  const props = {
    balance: () => 'CNY 1.00', subtotal: () => '¥1.00', money: () => '',
    credit: {}, asOf: '2026-12-03', typeFor: a => a.legacyCredit ? '其他信用' : a.subtype,
    ...(Component === Visible ? {names, rows: new Map([[names[0], makeRows(rows.map(a => [a]))]])}
      : {accounts: rows, groups: [], order: names, groupFor: () => names[0], mortgages: []}),
  };
  const root = new ElementNode('root');
  const app = renderer.createApp({render: () => h(Component, props)});
  app.mount(root);
  for (const [i, [, , , expected]] of subtitleCases.entries()) {
    const row = flatten(root).find(el => el.props['data-asset-row'] === rows[i].id);
    const subtitle = row?.querySelector('.asset-row-content')?.querySelector('.asset-row-meta');
    assert.ok(subtitle, `list subtitle for ${rows[i].name}`);
    assert.deepEqual(subtitle.children.filter(el => el.type === 'span').map(text), expected, rows[i].name);
    if (i === 0) assert.equal(text(row.querySelector('.asset-row-excluded')), '不计入');
  }
  app.unmount();
}
console.log('Visible and hidden asset rows: subtitle rendering, swipe, tap, scroll, long press, cancellation and grouped ordering passed.');
