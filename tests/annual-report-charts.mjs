// Real Reports.vue + Vue renderer, with an isolated clock and only a synthetic report API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc';
import { createRenderer, nextTick } from 'vue';

const NativeDate = Date;
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : ['2025-03-14T16:15:00Z'])); }
  static now() { return NativeDate.parse('2025-03-14T16:15:00Z'); }
};
globalThis.window = { location:{pathname:'/'}, addEventListener() {}, removeEventListener() {} };
globalThis.document = { cookie:'', documentElement:{dataset:{}, style:{setProperty() {}}, classList:{toggle(){}, remove(){}}} };
globalThis.matchMedia = () => ({ matches:false, addEventListener() {}, removeEventListener() {} });
globalThis.localStorage = {getItem:() => null, setItem() {}};

const bundle = await build({
  stdin:{resolveDir:process.cwd(), contents:`export {default as Reports} from './ui/Reports.vue'; export {s, book, currency, today} from './ui/store'; export {tablet, appearance} from './ui/appearance';`},
  bundle:true, format:'cjs', write:false, platform:'node', external:['vue'],
  plugins:[{name:'vue-memory', setup(builder) {
    builder.onLoad({filter:/\.vue$/}, ({path}) => {
      const {descriptor, errors} = parse(readFileSync(path,'utf8'), {filename:path});
      assert.equal(errors.length, 0);
      return {loader:'ts', contents:compileScript(descriptor, {id:path, inlineTemplate:true}).content};
    });
  }}],
});
const module = {exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
const { Reports, s, book, currency, today, tablet, appearance } = module.exports;
assert.equal(today(), '2025-03-15', 'chart cutoff follows Shanghai business day, not UTC');

const make = (type, text = '') => ({type, text, children:[], props:{}, handlers:new Map(),
  get options() { return this.children.filter(n=>n.type==='option'); },
  getBoundingClientRect() { return {width:393}; },
  addEventListener(name, fn) { this.handlers.set(name, fn); },
  showModal() { this.open = true; },
  close() { this.open = false; this.props.onClose?.(); },
});
const remove = node => {
  if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1);
  node.parent = undefined;
};
const insert = (node, parent, anchor) => {
  remove(node);
  parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, node);
  node.parent = parent;
};
const portal = make('portal');
const renderer = createRenderer({
  insert, remove, createElement: type => make(type), createText: t => make('text',t), createComment: t => make('comment',t),
  setText: (n,t) => { n.text=t; }, setElementText: (n,t) => { n.children=[]; n.text=t; },
  patchProp: (n,k,_,v) => { n.props[k]=v; if (k === 'value') n.value=v; },
  parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n)+1], querySelector: () => portal,
  insertStaticContent(text,parent,anchor) { const n=make('static',text); insert(n,parent,anchor); return [n,n]; },
});
const root = make('root');
const flatten = n => [n,...n.children.flatMap(flatten)];
const all = () => [...flatten(root),...flatten(portal)];
const contents = n => n.text + n.children.map(contents).join('');
const settle = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick(); };
const click = async n => { assert.ok(n?.props.onClick, 'expected a real click target'); n.props.onClick({target:n,currentTarget:n}); await settle(); };
const label = (text, nodes=all()) => nodes.find(n => n.props['aria-label'] === text);
const button = (text, nodes=all()) => nodes.find(n => n.type === 'button' && contents(n).trim() === text);
const shift = (day,i) => new Date(Date.parse(day)+i*86400000).toISOString().slice(0,10);
const requests = [];
let fixtureMode = 'mixed';
Object.assign(s, {books:[{id:8,name:'合成甲'},{id:9,name:'合成乙'}],
  settings:{multiBookEnabled:true, statistics:{order:['spending','assets'],customRange:true}},
  accounts:[{id:7,name:'合成账户',kind:'钱包',currency:'CNY'}]});
book.value=8;

globalThis.fetch = async (url, opts) => {
  assert.equal(url, '/api/v1/report');
  const p = JSON.parse(opts.body);
  requests.push(p);
  const {period, date} = p, year=date.slice(0,4);
  const start = period === 'year' ? `${year}-01-01` : p.start ?? `${date.slice(0,7)}-01`;
  const end = period === 'year' ? `${year}-12-31` : p.end ?? shift(start,period==='week'?6:27);
  const caseRows = {
    '01-05':{expense:300, income:800, net:-52000000},
    '01-31':{expense:0, income:0, net:-50000000},
    '02-10':{expense:501, income:0, net:-45000000},
    '02-28':{expense:0, income:0, net:null, missing:['USD']},
    '03-15':{expense:0, income:0, net:30000},
    '03-16':{expense:0, income:99000000, net:99000000},
    '12-31':{expense:0, income:90000000, net:90000000},
  };
  const days=[];
  const multiplier=p.currency==='USD' ? 2 : p.accounts.length ? 3 : 1;
  for(let d=start;d<=end;d=shift(d,1)) {
    const spec = caseRows[d.slice(5)];
    let expense = (spec?.expense ?? 0)*multiplier, income = (spec?.income ?? 0)*multiplier;
    if (d>today() && fixtureMode!=='bookedFuture') [expense,income]=[0,0];
    if (fixtureMode==='positive') [expense,income]=[0,Math.max(expense,income)];
    if (fixtureMode==='negative') [expense,income]=[Math.max(expense,income),0];
    if (fixtureMode==='zero') [expense,income]=[0,0];
    if (fixtureMode==='tiny' && d.slice(5)==='02-10') expense=1;
    const net=spec?.net===null && p.convert ? null : (spec?.net ?? 20000)*multiplier;
    const dateOnly = fixtureMode==='legacy' && d.slice(5)==='02-28';
    days.push({date:d,expense,income,activity:Number(!!(expense||income)),
      ...(dateOnly ? {} : {surplus:income-expense, net, assets:net===null ? null : Math.max(0,net)+45000, debt:net===null ? null : Math.max(0,-net)+45000}),
      ...(net===null ? {missing:spec.missing} : {})});
  }
  const sum = key => days.reduce((a,row)=>a+row[key],0);
  return {ok:true, json:async () => ({start,end,today:today(),scope:{books:p.books,accounts:p.accounts,tags:p.tags},
    currency:p.currency,converted:p.convert,days,expense:sum('expense'),income:sum('income'),components:{},categoryTotals:[]})};
};

const app = renderer.createApp(Reports);
app.mount(root);
await settle();
const chart = kind => all().find(n => n.props['data-annual-chart'] === kind);
const nodes = kind => { assert.ok(chart(kind), `annual ${kind} is rendered`); return flatten(chart(kind)); };
const ticks = kind => nodes(kind).filter(n => n.type==='button' && n.props['data-annual-month']);
assert.equal(!!chart('spending'), false, 'ordinary monthly report still starts in daily mode');
await click(button('年'));
assert.equal(requests.at(-1).period,'year');
assert.equal(ticks('spending').length,12,'annual transaction trend has 12 distinct selectable month slots');
assert.equal(ticks('assets').length,12,'annual asset trend has its own 12 month slots');
const selection = kind => contents(nodes(kind).find(n => 'data-annual-selection' in n.props));
const mean = () => contents(nodes('spending').find(n => 'data-annual-mean' in n.props));
const plotNode = (kind, attr) => nodes(kind).find(n => attr in n.props);
const tracks = () => nodes('spending').filter(n => 'data-annual-track' in n.props);
const bars = () => nodes('spending').filter(n => 'data-annual-bar' in n.props);
assert.deepEqual(ticks('spending').map(n=>n.props['data-annual-month']),Array.from({length:12},(_,i)=>`2025-${String(i+1).padStart(2,'0')}`));
assert.deepEqual(ticks('spending').map(n=>!!n.props.disabled),[false,false,false,...Array(9).fill(true)]);
assert.match(mean(), /¥0\.00/, '+500 and -501 cents and an empty current month: monthly mean rounded only for display');
assert.match(selection('spending'), /2025年3月.*¥0\.00/);
assert.equal(tracks().length,12);
assert.deepEqual(tracks().map(n=>n.props.width),Array(12).fill(14));
assert.equal(plotNode('spending','data-annual-plot').props.viewBox,'0 0 325 162');
const zero = plotNode('spending','data-annual-zero').props.y1;
assert.ok(zero>0 && zero<162);
assert.ok(Math.abs(bars()[0].props.y+bars()[0].props.height-zero)<1e-8,'positive bar terminates at the actual zero line');
assert.equal(bars()[0].props['data-annual-sign'],'positive');
assert.equal(bars()[1].props.y,zero,'negative bar goes down from zero');
assert.equal(bars()[1].props['data-annual-sign'],'negative');
assert.ok(bars()[1].props.height>0);
assert.equal(bars().length,2,'zero and future values do not produce colored bars');
assert.match(selection('assets'), /2025年3月.*¥300\.00/,'Shanghai today, not the larger future value');
await click(ticks('assets')[0]);
assert.match(selection('assets'), /2025年1月.*-¥500,000\.00/,'last snapshot, not a sum or earliest snapshot');
assert.ok(nodes('assets').some(n=>contents(n)==='-50.00w'),'left axis keeps the sign and abbreviates ten thousands');
assert.match(selection('spending'), /2025年3月/,'an asset selection does not move the transaction chart');
const hit = (kind, month) => nodes(kind).find(n=>n.props['data-annual-hit']===month);
await click(hit('spending','2025-02'));
assert.match(selection('spending'), /2025年2月.*-¥5\.01/);
assert.match(selection('assets'), /2025年1月/,'a bar selection does not move the asset chart');
await click(label('切换图表类型',nodes('spending')));
assert.equal(bars().length,0);
assert.match(plotNode('spending','data-annual-line').props.d,/C/,'chart type control switches to a monthly line');
await click(label('切换图表类型',nodes('spending')));
await click(button('收入',nodes('spending')));
assert.match(selection('spending'), /2025年2月.*¥0\.00/,'metric switch keeps its month');
await click(button('结余',nodes('spending')));

const picker = kind => label(`查看${kind==='assets'?'资产':'收支'}月份`,nodes(kind));
const pick = async (kind,value) => { const el=picker(kind); el.props.onChange({target:{value}}); await settle(); };
await pick('spending','2025-01');
assert.match(selection('spending'), /2025年1月.*¥5\.00/);
await pick('spending','2025-12');
assert.match(selection('spending'), /2025年1月/,'the picker cannot commit a future month');

await click(label('汇率折算设置',nodes('assets')));
const checkbox = nodes('assets').find(n=>n.type==='input' && n.props.type==='checkbox');
assert.ok(checkbox?.handlers.get('change'),'the original FX control remains wired');
checkbox.checked=true;
checkbox.handlers.get('change')({target:checkbox});
await settle();
assert.equal(requests.at(-1).convert,true);
await click(hit('assets','2025-02'));
assert.match(selection('assets'), /2025年2月.*(?:缺少 USD 汇率|无有效快照)/);
const assetLine = () => plotNode('assets','data-annual-line').props.d;
assert.equal((assetLine().match(/M/g) ?? []).length,2);
assert.doesNotMatch(assetLine(), /C/,'a missing February quote breaks the line across January and March');
assert.equal(plotNode('assets','data-annual-area'),undefined,'the area cannot fill across a missing snapshot');
await pick('assets','2025-03');
await click(button('总资产',nodes('assets')));
assert.match(selection('assets'), /2025年3月.*¥750\.00/);
await click(button('总负债',nodes('assets')));
assert.match(selection('assets'), /2025年3月.*¥450\.00/);
await click(button('净资产',nodes('assets')));

currency.value='USD';
await settle();
assert.equal(requests.at(-1).currency,'USD');
assert.match(selection('spending'), /2025年1月.*US\$10\.00/);
assert.match(selection('assets'), /2025年3月.*US\$600\.00/);
currency.value='CNY';
await settle();
await click(all().find(n=>n.type==='button' && n.props.class==='filter'));
const acct = label('合成账户');
assert.ok(acct?.handlers.get('change'));
acct.checked=true;
acct.handlers.get('change')({target:acct});
await settle();
await click(button('完成'));
assert.deepEqual(requests.at(-1).books,[8]);
assert.deepEqual(requests.at(-1).accounts,[7]);
assert.match(selection('spending'), /2025年1月.*¥15\.00/,'filter refresh preserves that chart’s selection');
assert.match(selection('assets'), /2025年3月.*¥900\.00/);

const refresh = async mode => { fixtureMode=mode; s.events=[]; await settle(); };
const zeroY = () => plotNode('spending','data-annual-zero').props.y1;
const meanY = () => plotNode('spending','data-annual-mean-line').props.y1;
await refresh('bookedFuture');
assert.ok(ticks('spending').at(-1).props.disabled===false,'only real posted future flows retained by annualMonths are selectable');
assert.ok(ticks('assets').at(-1).props.disabled,'even a booked future flow is not a known stock snapshot');
await pick('spending','2025-03');
assert.match(selection('spending'), /¥2,970,000\.00/,'uses the shared report flow when the backend admits a future dated posting');
assert.match(selection('assets'), /2025年3月.*¥900\.00/,'future flow does not change the stock cutoff');
await refresh('positive');
assert.equal(zeroY(),161,'all-positive baseline is at the foot of the tracks');
assert.ok(meanY()<zeroY() && bars().every(n=>n.props.y<zeroY()));
const settings = s.settings.statistics;
s.settings.statistics={...settings,order:['assets','spending','summary'],showEmpty:false};
await settle();
assert.deepEqual(all().filter(n=>n.props['data-annual-chart']).map(n=>n.props['data-annual-chart']),['assets','spending']);
const summary = flatten(label('年账单汇总 (CNY)'));
const averageRow = summary.find(n=>n.type==='tr' && contents(n).startsWith('月均'));
const averageBalance = contents(averageRow.children.filter(n=>n.type==='td').at(-1));
assert.equal(averageBalance,'¥13.01');
assert.match(mean(), /¥13\.01/,'hiding the empty March table row changes neither monthly mean');
assert.ok(!summary.some(n=>n.type==='th' && contents(n)==='3月'));
s.settings.statistics={...settings,visible:{assets:false}};
await settle();
assert.ok(chart('spending') && !chart('assets'),'annual replacement respects chart visibility');
s.settings.statistics=settings;
await settle();
await refresh('negative');
assert.equal(zeroY(),1,'all-negative baseline is at the head of the tracks');
assert.ok(meanY()>zeroY() && bars().every(n=>n.props.y===zeroY()));
await refresh('zero');
assert.equal(zeroY(),81);
assert.equal(meanY(),zeroY());
assert.equal(bars().length,0);
await refresh('tiny');
assert.ok(bars()[1].props.height<1 && bars()[1].props.height>0);
assert.equal(bars()[1].props.y,zeroY());
await refresh('legacy');
await pick('assets','2025-02');
assert.match(selection('assets'), /无有效快照/,'an absent month-end stock never becomes zero or an older known value');
assert.equal((assetLine().match(/M/g) ?? []).length,2);
assert.match(mean(), /¥0\.01/,'older days without surplus still use income minus expense');

await refresh('mixed');
await click(label('上期'));
assert.ok(ticks('spending').every(n=>!n.props.disabled));
assert.match(selection('spending'), /2024年12月/);
assert.match(selection('assets'), /2024年12月/);
assert.match(assetLine(), /C/);
await click(label('下期'));
await click(label('下期'));
assert.ok(ticks('assets').every(n=>n.props.disabled));
assert.equal(picker('assets').props.disabled,true);
assert.match(mean(), /—/,'no elapsed months do not turn into a zero average');
assert.equal(plotNode('spending','data-annual-mean-line'),undefined);
await click(label('上期'));

appearance.value='light';
tablet.value=true;
await settle();
assert.equal(document.documentElement.dataset.theme,'light');
assert.ok(label('统计周期')?.type==='select');
assert.equal(ticks('spending').length,12,'wide reports render the same monthly data');
assert.equal(ticks('assets').length,12);
tablet.value=false;
await settle();
await click(button('周'));
assert.equal(chart('spending'),undefined);
assert.equal(requests.at(-1).period,'week');
assert.ok(label('净资产每日趋势'));
await click(button('自定义'));
const form = all().find(n=>n.type==='form');
const dateFields = flatten(form).filter(n=>n.type==='input');
for(const [el,val] of [[dateFields[0],'2024-12-29'],[dateFields[1],'2025-01-03']]) {
  el.value=val;
  el.handlers.get('input')({target:el});
}
form.props.onSubmit({preventDefault() {}});
await settle();
assert.equal(chart('assets'),undefined);
assert.deepEqual([requests.at(-1).start,requests.at(-1).end],['2024-12-29','2025-01-03']);
assert.ok(label('净资产每日趋势'));
app.unmount();

const home = renderer.createApp(Reports,{home:true});
home.mount(root);
await settle();
assert.equal(requests.at(-1).period,'month');
assert.equal(chart('spending'),undefined);
assert.ok(label('净资产每日趋势'));
home.unmount();

// Check the scoped constraints in addition to the actual viewBox/rect geometry above.
const {descriptor} = parse(readFileSync('ui/AnnualReportChart.vue','utf8'));
const {code,errors} = compileStyle({source:descriptor.styles[0].content,filename:'AnnualReportChart.vue',id:'data-v-annual-fixture',scoped:true});
assert.equal(errors.length,0);
assert.match(code, /\.annual-grid\[data-v-annual-fixture\][^}]+repeat\(12,minmax\(0,1fr\)\)/);
assert.match(code, /\.annual-chart\[data-v-annual-fixture\][^}]+--plot-height:162px/);
assert.match(code, /\.has-values-axis \.month-axis\[data-v-annual-fixture\][^}]+grid-column:2/);
assert.match(code, /prefers-reduced-motion:reduce/);
console.log('Annual report chart scenarios passed');
