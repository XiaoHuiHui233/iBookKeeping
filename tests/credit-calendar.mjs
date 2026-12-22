// Real asset row and mortgage SFCs, with no browser or ledger access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {compileScript, parse} from '@vue/compiler-sfc';
import {build} from 'esbuild';
import {createRenderer, h} from 'vue';

const storage = new Map();
globalThis.localStorage = {getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v)};
globalThis.document = {cookie:'',documentElement:{dataset:{},style:{setProperty(){}}}};
globalThis.matchMedia = () => Object.assign(new EventTarget(),{matches:false});
globalThis.location = {pathname:'/'};
globalThis.window = Object.assign(new EventTarget(), {location});
const {outputFiles} = await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export {default as AssetRowContent} from './ui/AssetRowContent.vue';
    export {default as Mortgages} from './ui/Mortgages.vue';
    export {s, book} from './ui/store';
    export * from './ui/creditSchedule';
    export * from './ui/loanPlan';
  `}, bundle:true, write:false, platform:'node', format:'cjs', external:['vue'], loader:{'.svg':'text','.css':'empty'},
  plugins:[{name:'vue-template',setup(builder) {
    builder.onLoad({filter:/\.vue$/},({path}) => ({loader:'ts',
      contents:compileScript(parse(readFileSync(path,'utf8')).descriptor,{id:path,inlineTemplate:true}).content,
    }));
  }}],
});
const bundle = {exports:{}};
new Function('module','exports','require',outputFiles[0].text)(bundle,bundle.exports,createRequire(import.meta.url));
const {AssetRowContent,Mortgages,s,book,stageDue,loanView,loanRepaymentCalendar,nextRevolvingCalendar} = bundle.exports;

const node = (tag,text='') => Object.assign(new EventTarget(),{tag,text,props:{},children:[],
  get options() { return this.children.filter(el => el.tag === 'option'); },
});
const remove = el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el),1); el.parent = undefined; };
const insert = (el,parent,anchor) => { remove(el); parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length,0,el); el.parent = parent; };
const renderer = createRenderer({
  insert, remove, createElement:node, createText:t => node('text',t), createComment:() => node('comment'),
  setText:(el,t) => { el.text=t; }, setElementText:(el,t) => { el.children=[]; el.text=t; },
  patchProp:(el,k,_,v) => { el.props[k]=v; }, parentNode:el => el.parent,
  nextSibling:el => el.parent?.children[el.parent.children.indexOf(el)+1],
  insertStaticContent:(t,p,a) => { const el=node('static',t); insert(el,p,a); return [el,el]; },
});
const all = el => [el,...el.children.flatMap(all)];
const text = el => el.text + el.children.map(text).join('');
const at = (root,cls) => all(root).find(el => (el.props.class ?? '').split(' ').includes(cls));
function verifyNoWarnings(root) {
  const warning = /逾期|已到期|未确认还款|-\d+\s*天后/;
  assert.doesNotMatch(text(root),warning);
  for (const el of all(root)) for (const [k,v] of Object.entries(el.props))
    if (k === 'title' || k.startsWith('aria-')) assert.doesNotMatch(String(v),warning);
}
function mount(component,props) {
  const root=node('root');
  renderer.render(h(component,props),root);
  return {root,close:() => renderer.render(null,root)};
}
const row = (members,asOf,credit,layout='phone') => mount(AssetRowContent,{members,asOf,credit,layout,typeFor:() => '信用账户'});
const card = (accountDisplay,extra={}) => ({id:181,name:'合成信用卡',kind:'信贷',subtype:'信用卡',currency:'CNY',balance:0,accountDisplay,...extra});
const credit = (account,asOf,details) => ({assetDisplay:{book:book.value,currency:account.currency,asOf,...details}});
const day = '2026-12-22';

const calendarCases = [
  ['28 出/15 还', {statementDay:28,repaymentDay:15}, '6天后出账'],
  ['2 出、账后 20 天', {statementDay:2,repaymentMode:'afterStatement',repaymentOffsetDays:20}, '今日还款'],
  ['20 出/次月 14 还', {statementDay:20,repaymentDay:14}, '23天后还款'],
  ['12 出/21 还', {statementDay:12,repaymentDay:21}, '21天后出账'],
  ['10 出、账后 5 天', {statementDay:10,repaymentMode:'afterStatement',repaymentOffsetDays:5}, '19天后出账'],
];
test('December 22 asset calendars are independent of debt and settlement, on phone, hidden and wide rows', () => {
  for (const [sample,schedule,hint] of calendarCases) for (const balance of [0,-7000]) {
    const account=card(schedule,{balance,subtype:sample.startsWith('2 出')?'其他信用':'信用卡',currency:'USD'});
    const data=credit(account,day,{schedule,settledCycle:balance===0,due:balance?'2026-11-15':undefined,
      statements:{'2026-10-28':{remaining:balance?2000:0},'2026-11-28':{remaining:balance?5000:0}}});
    for (const layout of ['phone','hidden','wide']) {
      const view=row([account],day,{[account.id]:data},layout);
      try { assert.equal(at(view.root,'asset-row-hint')?.text,hint,`${sample} ${balance} ${layout}`); verifyNoWarnings(view.root); }
      finally { view.close(); }
    }
  }
});

test('combined card selects by the exact shared calendar despite independent or missing member calendars', () => {
  const first=card({statementDay:1,repaymentDay:9},{balance:-3300});
  const second=card({}, {id:182,currency:'USD'});
  for (const [sample,schedule,hint] of calendarCases) {
    const data={181:credit(first,day,{due:'2026-11-09',groupQuota:{members:[181,182],schedule}}),182:credit(second,day,{settledCycle:true})};
    for (const layout of ['phone','hidden','wide']) {
      const view=row([second,first],day,data,layout);
      try { assert.equal(at(view.root,'asset-row-hint')?.text,hint,`${sample} ${layout}`); verifyNoWarnings(view.root); }
      finally { view.close(); }
    }
  }
  const view=row([first,second],day,{181:credit(first,day,{groupQuota:{members:[181,183],schedule:calendarCases[0][1]}}),182:credit(second,day,{})});
  try { assert.equal(at(view.root,'asset-row-hint'),undefined); }
  finally { view.close(); }
});

test('single and inferred group calendars handle leap days, fixed day 31, month-end offsets and invalid config', () => {
  const monthEnd={statementMode:'monthEnd',repaymentMode:'afterStatement',repaymentOffsetDays:2};
  for (const [asOf,fields,hint] of [
    ['2027-01-02',monthEnd,'今日还款'],
    ['2027-03-01',monthEnd,'1天后还款'],
    ['2028-02-28',{statementDay:3,repaymentDay:31},'1天后还款'],
    ['2027-02-28',{statementDay:3,repaymentDay:31},'今日还款'],
    ['2027-02-28',{statementDay:28,repaymentDay:31},'今日还款'],
    ['2027-02-28',{statementDay:29,repaymentMode:'afterStatement',repaymentOffsetDays:-1},'今日出账'],
    ['2027-02-28',{statementDay:0,repaymentDay:32},undefined],
    ['2027-02-30',monthEnd,undefined],
  ]) {
    const one=card(fields), two=card(fields,{id:182,currency:'USD'});
    for (const members of [[one],[one,two]]) {
      const view=row(members,asOf,{});
      try { assert.equal(at(view.root,'asset-row-hint')?.text,hint,`${asOf} ${JSON.stringify(fields)}`); verifyNoWarnings(view.root); }
      finally { view.close(); }
    }
  }
  assert.deepEqual(nextRevolvingCalendar({statementDay:2,repaymentMode:'afterStatement',repaymentOffsetDays:20},day),
    {kind:'repayment',days:0,hint:'今日还款'});
});

test('loan rolls to next valid planned day without moving the first unpaid period or amount', () => {
  const loan={id:183,name:'缩期样本',kind:'房贷',currency:'CNY',balance:-6000};
  const plan={version:2,book:book.value,account:loan.id,currency:'CNY',totalPeriods:4,paidPeriods:1,nextPeriod:2,
    stage:{firstRepaymentDate:'2026-10-18'},installments:[
      {period:2,date:'2026-11-18',status:'remaining',principal:2100,interest:100},
      {period:3,date:'2026-12-18',status:'remaining',principal:1900,interest:100},
      {period:4,date:'2027-01-18',status:'remaining',principal:2000,interest:100},
    ],totals:{remainingPrincipal:6000,remainingInterest:300},payments:[],adjustments:[]};
  const previous=s.historicalLoanPlans, before=JSON.stringify(plan);
  s.historicalLoanPlans=[plan];
  try {
    for (const [asOf,hint] of [[day,'27天后还款'],['2027-01-18','今日还款'],['2027-01-19','30天后还款']]) {
      const view=row([loan],asOf,{},'hidden');
      try {
        assert.equal(at(view.root,'asset-row-hint')?.text,hint);
        const model=loanView(loan,plan);
        assert.equal(loanRepaymentCalendar(model,loan,asOf).hint,hint);
        assert.deepEqual(stageDue(model),{period:2,date:'2026-11-18',amount:2200});
        assert.equal(model.paid,1); assert.equal(model.remainingTotal,6300);
        verifyNoWarnings(view.root);
      } finally { view.close(); }
    }
    assert.equal(JSON.stringify(plan),before);
  } finally { s.historicalLoanPlans=previous; }
});

test('ordinary loans use a valid calendar only; settled references and totals stay intact', () => {
  for (const [accountDisplay,balance,hint,settled] of [
    [{firstRepaymentDate:'2027-01-31',loanTotalPeriods:2,loanPaidPeriods:1},-2000,'今日还款',false],
    [{firstRepaymentDate:'2027-02-30',repaymentDay:0},-2000,undefined,false],
    [{},-2000,undefined,false],
    [{firstRepaymentDate:'2027-01-31',loanTotalPeriods:1,loanPaidPeriods:1},0,'今日还款',true],
  ]) {
    const account={id:184,name:'普通贷款样本',kind:'信贷',subtype:'贷款',currency:'CNY',balance,accountDisplay};
    const view=row([account],'2027-02-28',{},'wide');
    try {
      assert.equal(at(view.root,'asset-row-hint')?.text,hint);
      assert.equal(!!at(view.root,'asset-loan-reference'),settled);
      assert.equal(loanRepaymentCalendar(loanView(account),account,'2027-02-28')?.hint,settled?undefined:hint);
      verifyNoWarnings(view.root);
    } finally { view.close(); }
  }
});

test('native mortgage keeps its actual first unpaid amount and dated rows but rolls its separate hint', async () => {
  const account={id:185,name:'原生房贷',kind:'信贷',currency:'CNY',balance:-4000};
  const asOf='2028-02-29';
  const plan={id:12,book:book.value,currency:'CNY',liability:account.id,name:'合成期表',original:4000,remaining:4000,rate:'2.5',
    firstDue:'2028-01-31',paidPeriods:0,history:[],rows:[
      {number:1,date:'2028-01-31',principal:2100,interest:100,balance:1900},
      {number:2,date:asOf,principal:1900,interest:100,balance:0},
    ]};
  const previous=s.mortgages, fetch=globalThis.fetch;
  s.mortgages=[plan];
  globalThis.fetch=async () => ({ok:true,json:async () => ({mortgages:[plan]})});
  const list=row([account],asOf,{},'hidden'), detail=mount(Mortgages,{asOf});
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(at(list.root,'asset-row-hint')?.text,'今日还款');
    assert.match(text(detail.root), /第 1 期应还.*应还 22\.00.*今日还款/);
    assert.match(text(detail.root), /剩余期表（2 期）第 1 期 · 2028-01-31/);
    verifyNoWarnings(list.root); verifyNoWarnings(detail.root);
  } finally { detail.close(); list.close(); globalThis.fetch=fetch; s.mortgages=previous; }
});
