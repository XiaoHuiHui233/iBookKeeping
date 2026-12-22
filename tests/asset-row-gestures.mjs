import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parse, compileScript } from '@vue/compiler-sfc';
import { build } from 'esbuild';
import { createRenderer, h, nextTick, reactive, toRaw } from 'vue';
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
    export {default as Badge} from './ui/AccountBadge.vue';
    export {accountGroup, accountType} from './ui/assetPreferences.ts';
    export {accountSymbols} from './ui/accountSymbols.ts';
    export {book, s} from './ui/store.ts';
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
const {Visible, Hidden, Badge, accountGroup, accountType, accountSymbols, book, s} = mod.exports;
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
const text = el => el.type === 'comment' ? '' : (el.text + el.children.map(text).join('')).trim();
{
  const imported = label => ({type:'preset', label});
  const legacy = {kind:'借入', importedBadge:imported('借入')};
  const badgeRoot = new ElementNode('root');
  for (const [fields, attr, value] of [
    [{...legacy, legacyCredit:true}, 'data-symbol', '其他信用'],
    [{...legacy, subtype:'公积金房贷'}, 'data-symbol', '贷款'],
    [legacy, 'data-symbol', '借入'],
    [{...legacy, legacyCredit:true, accountDisplay:{icon:'wallet'}}, 'data-user-icon', 'wallet'],
    [{...legacy, legacyCredit:true, presentationLogo:'bank-icbc', accountDisplay:{icon:'wallet'}}, 'data-user-icon', 'wallet'],
    [{...legacy, legacyCredit:true, presentationLogo:'bank-icbc'}, 'data-logo', 'bank-icbc'],
    [{...legacy, legacyCredit:true, subtype:'京东白条'}, 'data-logo', 'reference-preset-645f6ff9738808a8'],
    [{...legacy, importedBadge:imported('美团月付')}, 'data-logo', 'preset-meituan'],
    [{kind:'交通卡', subtype:'八达通'}, 'data-logo', 'reference-preset-9909fade19c7c039'],
    [{kind:'钱包', subtype:'微信零钱通'}, 'data-logo', 'reference-preset-e2396c7833f78170'],
    [{kind:'钱包', subtype:'现金钱包', currency:'HKD'}, 'data-symbol', '现金钱包'],
    [{kind:'其他', importedBadge:imported('公积金')}, 'data-symbol', '公积金'],
    [{kind:'钱包', subtype:'其他资产'}, 'data-symbol', '其他资产'],
  ]) {
    renderer.render(h(Badge, {account:fields}), badgeRoot);
    const mark = badgeRoot.children[0];
    assert.equal(mark.props[attr], value, `${accountType(fields)}: ${attr}`);
    if (attr === 'data-symbol') {
      assert.ok(classes(mark).includes('gold'));
      assert.equal(mark.querySelector('path').props.d, accountSymbols[value]);
      if (value === '公积金') assert.match(mark.querySelector('path').props.d, /C8\.6 15 7 13\.6/, 'the house contains the centered heart cut-out');
    }
  }
  const debit = {kind:'银行', subtype:'储蓄卡'};
  renderer.render(h(Badge, {account:debit, members:[debit, {...debit,presentationLogo:'bank-icbc'}]}), badgeRoot);
  assert.equal(badgeRoot.children[0].props['data-logo'], 'bank-icbc', 'a verified sibling brand can identify a merged currency row');
  renderer.render(h(Badge, {account:debit, members:[debit, {...debit,presentationLogo:'bank-icbc'},
    {...debit,presentationLogo:'bank-boc'}]}), badgeRoot);
  assert.equal(badgeRoot.children[0].props['data-logo'], undefined, 'two different verified brands cannot identify the same merged row');
  renderer.render(null, badgeRoot);
}
for (const [Component, middle, operation] of [[Visible, '隐藏', 'hide'], [Hidden, '取消隐藏', 'unhide']]) {
  const calls = {open:[], action:[], reorder:[]};
  const prefs = reactive({rowOrders:{}, inactive:false});
  const props = {
    names: [...grouped.keys()], rows: new Map([...grouped].map(([g,m]) => [g,makeRows(m)])),
    accounts, order:[...grouped.keys()], groups:[[2,3]], groupFor: a => a.id === 5 ? '信用账户' : '资金账户',
    subtotal: () => '余额：¥100', balance: m => m.length > 1 ? '¥100' : m[0].currency + '1.00',
    money: () => '', typeFor: () => '储蓄卡', credit:{}, asOf:'2026-12-03',
    onOpen: a => calls.open.push(a.id), onAction: (kind, members) => calls.action.push([kind,members.map(a=>a.id)]),
    onReorder: (group, ids) => calls.reorder.push([group, ids]),
  };
  const root = new ElementNode('root');
  const {names, rows: visibleRows, accounts: hidden, order, groups, groupFor, ...common} = props;
  const list = Component === Visible ? {names, rows:visibleRows} : {accounts:hidden, order, groups, groupFor, creditSubtotal:props.subtotal};
  const app = renderer.createApp({render:() => h(Component, {...common, ...list, ...prefs})});
  app.mount(root);
  const rows = () => flatten(root).filter(el => el.props['data-asset-row'] !== undefined);
  assert.equal(rows().length, 4, 'real asset sections expose four gesture rows');
  const [first, merged, last] = rows();
  const actions = row => row.querySelector('.asset-swipe-actions');
  const detail = row => flatten(row).find(el => el.type === 'button' && el.props['aria-expanded'] !== undefined);
  const clickTarget = (row, target) => {
    const captured = fire(row, 'onClickCapture', {target});
    if (captured.stopped) return;
    for (let node = target; node && node !== row; node = node.parent) {
      if (fire(node, 'onClick', {target}).stopped) break;
    }
  };
  clickTarget(first, first.querySelector('.asset-row-balance'));
  clickTarget(first, first.querySelector('.account-badge'));
  clickTarget(first, first.querySelector('.asset-row-content'));
  assert.deepEqual(calls.open.splice(0), [1,1,1], 'balance, badge and the row background all open the same account');
  clickTarget(merged, merged.querySelector('.asset-row-balance'));
  await nextTick();
  assert.match(text(merged), /请选择账户币种/);
  assert.deepEqual(calls.open, [], 'the combined amount never guesses a currency');
  clickTarget(merged, flatten(merged).find(el => el.props['aria-label'] === '合成乙 USD详情'));
  assert.deepEqual(calls.open.splice(0), [2], 'the currency control opens the corresponding child once');
  const swipe = row => {
    fire(row, 'onPointerdown');
    fire(row, 'onPointermove', {clientX:170});
    fire(row, 'onPointerup', {clientX:170});
  };
  swipe(first);
  await nextTick();
  assert.deepEqual(actions(first).children.filter(el=>el.type==='button').map(text), ['删除',middle,'编辑']);
  assert.equal(actions(first).props.inert, false);
  clickTarget(first, first.querySelector('.asset-row-balance'));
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
  ['借入', undefined, {statementMode:'monthEnd'}, ['[其他信用]', '17天后出账'], true],
  ['借入', undefined, {statementDay:5, repaymentMode:'afterStatement', repaymentOffsetDays:10}, ['[其他信用]', '1天后还款'], true],
  ['信贷', '其他信用', {statementDay:15}, ['[其他信用]', '1天后出账']],
  ['信贷', '贷款', {firstRepaymentDate:'2026-10-11', loanTotalPeriods:2, loanPaidPeriods:2, loanPrincipal:'200'}, ['[贷款]', '28天后还款'], undefined, '已结清'],
  ['信贷', '贷款', {repaymentDay:11}, ['[贷款]', '28天后还款']], // zero balance and no principal are not settlement evidence
  ['信贷', '贷款', {loanTotalPeriods:1, loanPaidPeriods:1, repaymentDay:14}, ['[贷款]', '今日还款'], undefined, '已结清'],
  ['信贷', '贷款', {loanTotalPeriods:1, loanPaidPeriods:1}, ['[贷款]'], undefined, '已结清'],
  ['信贷', '贷款', {firstRepaymentDate:'2025-10-11', loanTotalPeriods:2, loanPaidPeriods:1}, ['[贷款]', '28天后还款']],
];
const earlierCases = [
  ['信贷', '贷记卡', {statementDay: 14, repaymentDay: 4}, ['[信用卡]', '1天后还款'], undefined, undefined, 'bank-icbc', '贷记卡1234'],
  ['信贷', '信用卡', {statementDay: 4, repaymentDay: 14, bank:'民生银行'}, ['[信用卡]', '1天后出账'], undefined, undefined, 'bank-cmbc'],
  ['信贷', '信用卡', {statementDay: 3, repaymentDay: 3}, ['[信用卡]', '今日还款'], undefined, undefined, 'bank-bankcomm'],
  ['信贷', '信用卡', {repaymentDay: 3}, ['[信用卡]', '今日还款'], undefined, undefined, undefined, '工商银行 1111'],
  ['信贷', '其他信用', {}, ['[其他信用]']],
  ['银行', '储蓄卡', {statementDay: 4, repaymentDay: 4}, ['储蓄卡']],
  ['借入', undefined, {statementMode: 'monthEnd', repaymentMode: 'afterStatement', repaymentOffsetDays: 4,
    repaymentReminder: false}, ['[其他信用]', '1天后还款'], true],
  ['信贷', '贷款', {firstRepaymentDate: '2026-11-07', loanTotalPeriods: 2, loanPaidPeriods: 1}, ['[贷款]', '4天后还款']],
  ['借入', undefined, {repaymentDay:4}, ['[蚂蚁花呗]', '1天后还款'], undefined, undefined, 'reference-preset-6c9c5c50fee17218'],
  ['借入', '其他信用', {repaymentDay:10}, ['[其他信用]', '7天后还款']],
];
const shortMonth = [['房贷', undefined, {firstRepaymentDate:'2024-01-31', loanTotalPeriods:1, loanPaidPeriods:1}, ['[贷款]', '今日还款'], undefined, '已结清']];
for (const [cases, asOf] of [[subtitleCases, '2026-12-14'], [earlierCases, '2026-12-03'], [shortMonth, '2026-02-28']]) for (const Component of [Visible, Hidden]) {
  const rows = cases.map(([kind, subtype, accountDisplay, [type], legacyCredit, , logo, name], i) => ({
    ...account(20 + i, name ?? `排版样例${i}`), kind, subtype, accountDisplay, legacyCredit,
    importedBadge:legacyCredit || type === '[蚂蚁花呗]' ? {type:'preset', label:legacyCredit ? '借入' : '花呗'} : undefined,
    presentationLogo:logo === 'bank-icbc' || logo === 'bank-bankcomm' ? logo : undefined,
    included: i !== 0, visible: Component === Visible, balance: 0,
  }));
  const names = ['自定义账户组'];
  const props = {
    balance: () => 'CNY 1.00', subtotal: () => '¥1.00', money: () => '',
    credit: {}, asOf, typeFor: accountType,
    ...(Component === Visible ? {names, rows: new Map([[names[0], makeRows(rows.map(a => [a]))]])}
      : {accounts: rows, groups: [], order: names, groupFor: () => names[0], creditSubtotal: () => ''}),
  };
  const root = new ElementNode('root');
  const app = renderer.createApp({render: () => h(Component, props)});
  app.mount(root);
  for (const [i, [, , , expected, , reference, logo, name]] of cases.entries()) {
    const row = flatten(root).find(el => el.props['data-asset-row'] === rows[i].id);
    const subtitle = row?.querySelector('.asset-row-content')?.querySelector('.asset-row-meta');
    assert.ok(subtitle, `list subtitle for ${rows[i].name}`);
    assert.deepEqual(subtitle.children.filter(el => el.type === 'span').map(text), expected, `${Component === Visible ? 'visible' : 'hidden'} ${rows[i].name}`);
    const note = subtitle.querySelector('.asset-loan-reference');
    assert.equal(note ? text(note) : undefined, reference);
    if (reference && expected[1]) assert.match(subtitle.querySelector('.asset-row-hint').props.title, /日历参考.*不是实际待还/);
    const badge = row.querySelector('.account-badge');
    assert.equal(badge.props['data-logo'], logo);
    if (logo) assert.ok(badge.querySelector('img').props.src.includes('/account-logos/'));
    if (expected[0] === '[其他信用]') assert.equal(badge.props['data-symbol'], '其他信用');
    if (expected[0] === '[贷款]') assert.equal(badge.props['data-symbol'], '贷款');
    if (name) {
      assert.equal(text(row.querySelector('.asset-list-name')), name === '贷记卡1234' ? '贷记卡\u00a01234' : name);
      assert.equal(row.querySelector('.asset-list-name').props.title, name);
    }
    if (i === 0) assert.equal(text(row.querySelector('.asset-row-excluded')), '不计入');
  }
  app.unmount();
}
book.value = 71;
s.historicalLoanPlans = [{version:1, book:71, account:49, currency:'HKD', principal:120000,
  totalPeriods:4, paidPeriods:1, settledOn:'2026-11-20', installments:[], payments:[], adjustments:[],
  totals:{paidPrincipal:120000, paidInterest:30000, paidComplete:true, remainingPrincipal:0, remainingInterest:0, total:150000}}];
for (const Component of [Visible, Hidden]) {
  const revolving = {...account(48, '合成外币信用', 'HKD'), kind:'借入', legacyCredit:true, importedBadge:{type:'preset', label:'借入'}};
  const mortgage = {...account(49, '合成贷款', 'HKD'), kind:'房贷', balance:0,
    accountDisplay:{firstRepaymentDate:'2026-11-11', loanPrincipal:'1200', loanTotalPeriods:4, loanPaidPeriods:1}};
  const unknown = {...account(50, '合成本息未提供'), kind:'房贷', balance:0, accountDisplay:{repaymentDay:14}};
  const zero = {...account(51, '合成零余额信用卡'), kind:'信贷', subtype:'信用卡', balance:0, accountDisplay:{repaymentDay:14}};
  const cny = {...zero, id:52, name:'合成双币信用卡', accountDisplay:{repaymentDay:15}};
  const usd = {...cny, id:53, currency:'USD', accountDisplay:{repaymentDay:21, bank:'民生银行'}};
  const accounts = [revolving, mortgage, unknown, zero, cny, usd];
  const money = (n, currency) => `${n < 0 ? '-' : ''}${{CNY:'¥', HKD:'HK$', USD:'$'}[currency]}${(Math.abs(n)/100).toFixed(2)}`;
  const display = (currency, fields) => ({book:71, asOf:'2026-12-14', currency, ...fields});
  const conflicting = {52:{assetDisplay:display('CNY', {schedule:{repaymentDay:15}, available:8800,
    groupQuota:{members:[52,53], availableCny:'0', observed:true}})},
    53:{assetDisplay:display('USD', {schedule:{repaymentDay:21}, available:-1500})}};
  const props = {
    subtotal: () => '欠款: ¥12.34', money,
    cnyMoney: cents => money(Number(cents), 'CNY'),
    credit: {48:{available:0}, 49:{available:500}, 51:{available:30000}, ...conflicting},
    asOf:'2026-12-14', typeFor:accountType,
    ...(Component === Visible ? {names:['信用账户'], rows:new Map([['信用账户', makeRows([[revolving], [mortgage], [unknown], [zero], [cny, usd]])]])}
      : {accounts, groups:[[52,53]], order:['信用账户'], groupFor:accountGroup, creditSubtotal: () => '欠款: ¥12.34'}),
  };
  const prefs = reactive({masked:false});
  const opened = [];
  const root = new ElementNode('root');
  const app = renderer.createApp({render:() => h(Component, {...props, ...prefs, onOpen:() => opened.push(['native']),
    onOpenGroup:(members, trigger) => opened.push([members.map(a => a.id), trigger]),
    balance:([a, ...others]) => others.length ? '-¥200.00' : money(a.id === 48 ? -1234 : 0, a.currency)})});
  app.mount(root);
  const group = root.querySelector('.asset-group-toggle');
  assert.ok(group, 'both credit group headings use the same toggle');
  assert.equal(text(group.querySelector('.asset-group-count')), '(5)');
  assert.equal(text(group.querySelector('.asset-group-total')), '欠款: ¥12.34');
  assert.ok(group.querySelector('svg'));
  fire(group, 'onClick');
  await nextTick();
  assert.equal(group.props['aria-expanded'], false);
  fire(group, 'onClick');
  await nextTick();
  const row = root.querySelector('.asset-row-content');
  const balance = row.querySelector('.asset-row-balance');
  const quota = balance.parent.children.find(el => text(el) === '可用额度: HK$0.00');
  assert.ok(quota, 'a zero credit amount shares the same right-hand stack as its native balance');
  assert.ok(quota.parent.children.indexOf(quota) > quota.parent.children.indexOf(balance));
  if (Component === Hidden) {
    const arrow = row.querySelector('.hidden-asset-chevron');
    assert.equal(arrow?.props['aria-hidden'], 'true');
  }
  const mortgageRow = flatten(root).find(el => el.props['data-asset-row'] === 49);
  assert.match(text(mortgageRow), /\[贷款\]28天后还款已结清HK\$0\.00总贷款: HK\$1500\.00/);
  assert.doesNotMatch(text(mortgageRow), /可用额度|1200\.00/);
  const unknownRow = flatten(root).find(el => el.props['data-asset-row'] === 50);
  assert.match(text(unknownRow), /\[贷款\]今日还款.*总贷款: 待核对/);
  assert.doesNotMatch(text(unknownRow), /已结清/);
  const zeroRow = flatten(root).find(el => el.props['data-asset-row'] === 51);
  assert.match(text(zeroRow), /\[信用卡\]今日还款¥0\.00可用额度: ¥300\.00/);
  const merged = flatten(root).find(el => el.props['data-asset-row'] === 52);
  const controls = code => flatten(merged).find(el => el.props['aria-label'] === `合成双币信用卡 ${code}详情`);
  const lines = cls => flatten(merged).filter(el => el.matches(cls)).map(text);
  const clickTarget = target => {
    if (fire(merged, 'onClickCapture', {target}).stopped) return;
    for (let node = target; node && node !== merged; node = node.parent)
      if (fire(node, 'onClick', {target}).stopped) break;
  };
  assert.equal(merged.querySelector('.account-badge').props['data-logo'], 'bank-cmbc');
  assert.deepEqual(lines('.asset-row-balance'), ['-¥200.00']);
  assert.deepEqual(lines('.asset-row-secondary'), ['可用额度: ¥0.00（核对值）']);
  assert.deepEqual(lines('.asset-row-hint'), [], 'conflicting schedules are not resolved by member order');
  assert.equal(controls('USD'), undefined);
  clickTarget(merged.querySelector('.asset-row-secondary'));
  await nextTick();
  assert.deepEqual(opened.map(([ids]) => ids), [[52,53]], 'clicking the amount activates the full group exactly once');
  const heading = flatten(merged).find(el => el.props['aria-label'] === '合成双币信用卡详情');
  assert.ok(heading);
  assert.equal(toRaw(opened[0][1]) === heading, true, 'detail returns to the stable group heading');
  assert.equal(controls('USD'), undefined);
  assert.doesNotMatch(text(merged), /请选择账户币种/);
  clickTarget(merged.querySelector('.account-badge'));
  clickTarget(merged.querySelector('.asset-row-content'));
  assert.deepEqual(opened.map(([ids]) => ids), [[52,53], [52,53], [52,53]], 'badge and row background use the same target');
  prefs.credit = {...props.credit, 52:{assetDisplay:display('CNY', {available:8800, schedule:{repaymentDay:15},
    groupQuota:{members:[52,53], availableCny:null, missingRate:true}})}};
  await nextTick();
  assert.deepEqual(lines('.asset-row-secondary'), ['可用额度: 缺少汇率']);
  prefs.credit = {...props.credit, 52:{assetDisplay:display('CNY', {available:8800,
    groupQuota:{members:[52,999], availableCny:'99999'}})}};
  await nextTick();
  assert.deepEqual(lines('.asset-row-secondary'), ['可用额度: 待核对'], 'an unrelated group must not expose any quota');
  prefs.masked = true;
  await nextTick();
  assert.doesNotMatch(text(root), /欠款:|总贷款:|可用额度:|[¥$]/);
  app.unmount();
}
s.historicalLoanPlans = [];
{
  // Bare imported cards have no native limit or accountDisplay; resolved
  // evidence must appear in the real row without altering the account.
  const card = {...account(70, '贷记卡  6789', 'USD'), kind:'借入', subtype:'贷记卡',
    importedBadge:{type:'bank', label:'中国民生银行'}};
  const liability = {...account(71, '迁入在贷'), kind:'房贷', balance:-90000};
  const props = reactive({asOf:'2026-12-31', credit:{70:{available:null}}, masked:false});
  const money = (n, c) => `${n < 0 ? '-' : ''}${c === 'USD' ? '$' : '¥'}${(Math.abs(n)/100).toFixed(2)}`;
  for (const Component of [Visible, Hidden]) {
    const root = new ElementNode('root');
    const rows = [card, liability];
    const app = renderer.createApp({render: () => h(Component, {...props, money, balance: ([a]) => money(a.balance ?? -2500, a.currency),
      typeFor:accountType, subtotal: () => '欠款: ¥1100.00',
      ...(Component === Visible ? {names:['信用账户'], rows:new Map([['信用账户', makeRows(rows.map(a => [a]))]])}
        : {accounts:rows, groups:[], order:['信用账户'], groupFor:accountGroup, creditSubtotal: () => '欠款: ¥1100.00'})})});
    app.mount(root);
    const row = flatten(root).find(el => el.props['data-asset-row'] === card.id);
    assert.doesNotMatch(text(row), /可用额度|出账|还款/);
    assert.equal(row.querySelector('.account-badge').props['data-logo'], 'bank-cmbc', 'canonical catalog asset from imported issuer');
    props.credit = {70:{available:null, assetDisplay:{asOf:props.asOf, book:71, currency:'USD', available:4500,
      schedule:{statementMode:'monthEnd', repaymentMode:'afterStatement', repaymentOffsetDays:2}}}};
    s.historicalLoanPlans = [{book:71, account:liability.id, currency:'CNY', installments:[{status:'remaining', date:'2027-01-29'}],
      totals:{remainingPrincipal:90000, remainingInterest:10000, total:123000}}];
    await nextTick();
    assert.match(text(row), /\[信用卡\]今日出账-\$25\.00可用额度: \$45\.00/);
    const loanRow = flatten(root).find(el => el.props['data-asset-row'] === liability.id);
    assert.match(text(loanRow), /\[贷款\]29天后还款-¥900\.00总贷款: ¥1230\.00/);
    props.credit = {70:{...props.credit[70], assetDisplay:{...props.credit[70].assetDisplay, due:'2026-12-31'}}};
    await nextTick();
    assert.match(text(row), /今日出账/, 'projected debt never overrides the next calendar event');
    props.asOf = '2027-01-01';
    await nextTick();
    assert.doesNotMatch(text(row), /出账|还款|可用额度/);
    s.historicalLoanPlans = [];
    await nextTick();
    assert.match(text(loanRow), /-¥900\.00总贷款: 待核对/);
    props.masked = true;
    await nextTick();
    assert.doesNotMatch(text(root), /欠款:|总贷款:|可用额度:|[¥$]/);
    app.unmount();
    props.asOf = '2026-12-31';
    props.credit = {70:{available:null}};
    props.masked = false;
  }
}
console.log('Visible and hidden asset rows: badges, reference dates, native amounts, masking, swipe, tap, scroll, long press and grouped ordering passed.');
