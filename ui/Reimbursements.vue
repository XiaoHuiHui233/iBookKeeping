<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import { bounds } from "./ledgerRange";
import { timePrefs } from "./store";
import { currencyLabel } from "./currencyCatalog";
import Icon from "./Icon.vue";
import { computed, ref, watch } from "vue";
import { multiBookEnabled, api, book, historicalCurrencies as currencies, currency, fmt, reload, s, today, type Row } from "./store";
import { matchesClaim } from "./reimbursement";
import { randomUUID } from "./uuid";
const props=defineProps<{owner:number}>();
defineEmits<{detail:[number];back:[]}>();
const status=ref("pending"), query=ref(""), rows=ref<Row[]>([]), selected=ref<number[]>([]);
const scopeOpen=ref(false), expanded=ref<number>();
const loading=ref(false), busy=ref(false), error=ref("");
const dialog=ref<HTMLDialogElement>(), date=ref(today()), account=ref<number>();
const draft=ref<{id:number;remaining:number;amount:string;close:boolean}[]>([]);
const formError=ref("");
let version=0, key="", signature="";
const accounts=computed(()=>s.accounts.filter(a=>a.currency===currency.value && !a.placeholder));
const money=(n:number)=>(currency.value==="CNY"?"¥":currency.value+" ")+fmt(n,currency.value);
function accountNames(list:Row[]) {return list.map(a=>a.name).join("、");}
function accountRoute(row:Row) {
  const source = accountNames(row.sourceAccounts);
  const destination = accountNames(row.destinationAccounts);
  const same = row.sourceAccounts.length === row.destinationAccounts.length &&
    row.sourceAccounts.every((a:Row,i:number) => a.id === row.destinationAccounts[i].id);
  return same ? source : [source,destination].filter(Boolean).join(" → ");
}
async function load() {
  const request=++version;
  expanded.value=undefined; selected.value=[]; rows.value=[]; error.value=""; loading.value=true;
  if(!busy.value) dialog.value?.close();
  try {
    if(!book.value) return;
    const data=await api(`books/${book.value}/reimbursements?status=${status.value}&currency=${currency.value}&owner=${props.owner}`);
    if(request===version) rows.value=data.rows;
  } catch(e) {
    if(request===version) error.value=String(e);
  } finally {if(request===version) loading.value=false;}
}
watch([book,currency,status,()=>s.claims,()=>props.owner],load,{immediate:true});
watch(query,()=>{selected.value=[];expanded.value=undefined;});
const visible=computed(()=>rows.value.filter(r=>matchesClaim(r,query.value)).sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id));
const groups=computed(()=>{
  const byMonth=new Map<string,Row[]>();
  for(const r of visible.value){
    const month=bounds(r.date,"按月查看",timePrefs.value)[0].slice(0,7);
    if(!byMonth.has(month))byMonth.set(month,[]);
    byMonth.get(month)!.push(r);
  }
  return [...byMonth];
});
const selectable=(r:Row)=>status.value==="settled" || (r.canSettle && s.settings.claims);
const eligible=(rs:Row[])=>rs.filter(selectable);
const chosen=computed(()=>eligible(visible.value).filter(r=>selected.value.includes(r.id)));
function checked(rs:Row[]) {
  const list=eligible(rs);
  return !!list.length && list.every(r=>selected.value.includes(r.id));
}
function toggle(rs:Row[]) {
  const ids=eligible(rs).map(r=>r.id);
  selected.value=checked(rs)?selected.value.filter(id=>!ids.includes(id)):[...new Set([...selected.value,...ids])];
}
function openConfirm(){
  if(status.value!=="pending" || !chosen.value.length || busy.value)return;
  draft.value=chosen.value.map(r=>({id:r.id,remaining:r.remaining,amount:(r.remaining/100).toFixed(2),close:true}));
  account.value=accounts.value.find(a=>a.visible)?.id ?? accounts.value[0]?.id;
  date.value=today();signature="";formError.value="";dialog.value?.showModal();
}
async function settle(){
  if(status.value!=="pending" || busy.value || !s.settings.claims)return;
  busy.value=true;formError.value="";
  try {
    const items=draft.value;
    if(!items.length || items.some(i=>!chosen.value.some(r=>r.id===i.id && r.remaining===i.remaining)))throw Error("选择已变化，请重新选择");
    const data={owner:props.owner,book:book.value,currency:currency.value,date:date.value,account:account.value,items};
    const serial=JSON.stringify(data);
    if(serial!==signature){signature=serial;key=randomUUID();}
    await api("write",{action:"settleBatch",key,data});
    dialog.value?.close();selected.value=[];
    await reload(false,props.owner);
  } catch(e){if(dialog.value?.open)formError.value=String(e);else error.value=String(e);}
  finally{busy.value=false;}
}
</script>
<template>
<div class="reimburse">
  <header class="topline"><button class="round" aria-label="返回" @click="$emit('back')"><Icon name="back"/></button><div class="segments"><button v-for="[id,title] in [['pending','未报销'],['settled','已报销']]" :aria-pressed="status===id" @click="status=id">{{ title }}</button></div>
  <button class="filter" aria-label="报销筛选" :aria-expanded="scopeOpen" @click="scopeOpen=!scopeOpen"><Icon name="more"/></button></header>
  <div v-if="scopeOpen" class="scope"><select v-if="multiBookEnabled" aria-label="报销账本" v-model="book"><option v-for="b in s.books" :value="b.id">{{ b.name }}</option></select>
  <select aria-label="报销币种" v-model="currency"><option v-for="code in currencies" :key="code" :value="code">{{ currencyLabel(code) }}</option></select></div>
  <label class="search-field"><Icon name="search" :size="18"/><input class="search" type="search" v-model="query" aria-label="搜索报销账单" placeholder="请输入分类/备注/金额等关键词"></label>
  <p v-if="error" role="alert">{{ error }} <button @click="load">重试</button></p>
  <p v-else-if="loading">正在加载…</p><p v-else-if="!visible.length">没有符合条件的报销事项</p>
  <section v-for="[month,rs] in groups" :key="month">
    <header><label><input v-if="eligible(rs).length" type="checkbox" :aria-label="'选择'+month" :checked="checked(rs)" @change="toggle(rs)">{{ month.replace('-','/') }}</label>
    <small>{{ status==='pending'?'待报销':'已报销' }} {{ money(rs.reduce((sum,r)=>sum+(r.displayMinor??0),0)) }}<template v-if="rs.some(r=>r.displayMinor==null)"> · 含未知金额</template></small></header>
    <article v-for="r in rs" :key="r.id"><div class="line">
      <input v-if="selectable(r)" type="checkbox" :aria-label="'选择'+(r.note||r.category)" v-model="selected" :value="r.id">
      <button class="bill" :aria-expanded="expanded===r.id" @click="expanded=expanded===r.id?undefined:r.id"><b>{{ r.category }}</b><strong>{{ r.displayMinor==null?'金额未知':money(r.displayMinor) }}<template v-if="r.parenMinor!=null"> ({{ fmt(r.parenMinor,currency) }})</template></strong>
      <small>{{ r.date.slice(5) }}{{ r.note ? ' · '+r.note : '' }}</small><small>{{ accountRoute(r) }}</small></button></div>
      <div class="detail" v-if="expanded===r.id"><button @click="$emit('detail',r.event)">原账单</button><p>原金额 {{ money(r.original) }} · 支出 {{ money(r.expense) }}</p>
      <p>实际到账 {{ r.actual==null?'未知':money(r.actual) }} · 待核销 {{ money(r.remaining) }}</p>
      <button v-for="id in r.receiptEvents" @click="$emit('detail',id)">到账流水 #{{ id }}</button></div>
    </article>
  </section>
  <footer v-if="eligible(visible).length"><label><input type="checkbox" aria-label="全选" :checked="checked(visible)" @change="toggle(visible)">全选</label>
  <span v-if="chosen.length">{{ chosen.length }} 笔 · {{ money(chosen.reduce((sum,r)=>sum+(r.displayMinor??0),0)) }}<small v-if="status==='pending' && chosen.length>500">每次最多 500 笔</small></span><button v-if="status==='pending' && chosen.length" :disabled="busy || !chosen.length || chosen.length>500" @click="openConfirm">报销到账</button></footer>
  <dialog ref="dialog" aria-label="确认报销到账" @cancel="busy && $event.preventDefault()"><form @submit.prevent="settle"><h2>确认报销到账</h2>
  <p>{{ s.books.find(b=>b.id===book)?.name }} · {{ draft.length }} 笔 · 待核销 {{ money(draft.reduce((n,item)=>n+item.remaining,0)) }}</p>
  <label>到账账户<select required :disabled="busy" v-model="account"><option v-for="a in accounts" :value="a.id">{{ a.name }}</option></select></label>
  <label>到账日期<input required type="date" :disabled="busy" v-model="date"></label>
  <fieldset v-for="item in draft" :key="item.id" :disabled="busy"><legend>{{ chosen.find(r=>r.id===item.id)?.note || '#'+item.id }}</legend>
  <label>实际到账金额<input required inputmode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" v-model="item.amount"><AmountCalculator v-model="item.amount"/></label>
  <label><input type="checkbox" v-model="item.close">结清</label><small>取消勾选可保留未到账的余额。</small></fieldset>
  <p v-if="formError" role="alert">{{ formError }} <button type="button" :disabled="busy" @click="load">重新加载</button></p><button type="button" :disabled="busy" @click="dialog?.close()">取消</button>
  <button :disabled="busy || !s.settings.claims">确认到账</button></form></dialog>
</div>
</template>
<style scoped>
@media not all and (min-width:960px) and (orientation:landscape) {
  :global(main.page.claims){padding-top:max(56px,env(safe-area-inset-top))}
}
.topline,.scope,.line,footer,label{display:flex;align-items:center;gap:8px}
.reimburse>.topline{height:44px}
.segments{display:flex;position:absolute;left:50%;transform:translateX(-50%);padding:3px;background:var(--card);border-radius:24px}
.segments button{min-height:32px;padding:4px 12px;border-radius:22px;background:none;color:var(--muted);white-space:nowrap}
.segments [aria-pressed=true]{background:var(--cell);color:var(--text);box-shadow:0 1px 4px #0004}
.filter{background:transparent;color:var(--muted)}
.scope{margin-top:8px}.scope select:first-child{flex:1}
.search-field{background:var(--card);border-radius:24px;padding:0 14px;margin:8px 0 0}
.search-field .search{min-width:0;margin:0;background:transparent;padding-left:0}
.reimburse section{padding:0;background:transparent;border:0;margin:12px 0}
section header{justify-content:space-between;padding:4px 0 8px}
section label,footer label{margin:0}
article{background:var(--card)}
article:first-of-type{border-radius:16px 16px 0 0}
article:last-of-type{border-radius:0 0 16px 16px}
article:only-of-type{border-radius:16px}
.line{min-height:65px;padding:8px 14px;gap:10px}
article+article .line{border-top:1px solid var(--line)}
.bill{flex:1;min-width:0;background:transparent;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:center;gap:3px;text-align:left;padding:2px;color:var(--text);overflow-wrap:anywhere}
.bill :nth-child(even){text-align:right}
.bill small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bill strong{font-weight:600}
.detail{padding:0 16px 10px 40px}
input[type=checkbox]{appearance:none;flex:none;display:grid;place-content:center;min-height:20px;height:20px;width:20px;border-radius:50%;padding:0;border:1px solid var(--muted);background:transparent}
input[type=checkbox]:checked{background:var(--blue);border-color:var(--blue)}
input[type=checkbox]:checked::after{content:"✓";font-size:14px;color:var(--bg)}
footer{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:min(100%,720px);justify-content:space-between;background:var(--bg);border-top:1px solid var(--line);padding:12px 16px calc(12px + env(safe-area-inset-bottom));min-height:56px;z-index:2}
@media(min-width:960px) and (orientation:landscape){footer{position:sticky;left:auto;transform:none}}
footer button,form button:last-child{color:var(--blue)}
dialog{max-width:min(94vw,440px);max-height:85vh}
form label{justify-content:space-between;margin:10px 0}
fieldset{border:1px solid var(--line);min-width:0}
</style>
