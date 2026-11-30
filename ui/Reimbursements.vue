<script setup lang="ts">
import Editor from "./Editor.vue";
import { bookAccounts } from "./assetPreferences";
import AmountCalculator from "./AmountCalculator.vue";
import { bounds } from "./ledgerRange";
import { timePrefs } from "./store";
import { currencyLabel } from "./currencyCatalog";
import Icon from "./Icon.vue";
import { computed, ref, watch, nextTick } from "vue";
import { multiBookEnabled, api, book, historicalCurrencies as currencies, currency, fmt, reload, s, today, type Row } from "./store";
import { matchesClaim } from "./reimbursement";
import { randomUUID } from "./uuid";
const props=defineProps<{owner:number}>();
defineEmits<{detail:[number];back:[]}>();
const status=ref("pending"), query=ref(""), rows=ref<Row[]>([]), selected=ref<number[]>([]);
const scopeOpen=ref(false), expanded=ref<number>();
const loading=ref(false), busy=ref(false), error=ref("");
const dialog=ref<HTMLDialogElement>(), date=ref(today()), account=ref<number|null>(null);
const draft=ref<{id:number;remaining:number;amount:string;close:boolean}[]>([]);
const formError=ref("");
const singleEdit=ref(false), adding=ref(false);
let version=0, key="", signature="";
const accounts=computed(()=>bookAccounts(book.value,true).filter(a=>a.currency===currency.value));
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
  if(!adding.value) singleEdit.value=false;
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
const stage = ref<"menu"|"date"|"amount"|"accounts"|"short"|"confirm">("menu");
const accountQuery=ref("");
const time=ref(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit"}).format(new Date()));
const editingDate=ref(""), editingAmounts=ref<string[]>([]);
const shortIndex=ref(0);
const shortages=computed(()=>draft.value.filter(i=>Math.round(Number(i.amount)*100)<i.remaining));
const shortage=computed(()=>shortages.value[shortIndex.value]);
const total=computed(()=>draft.value.reduce((sum,i)=>sum+Math.round(Number(i.amount)*100),0));
const destination=computed(()=>accounts.value.find(a=>a.id===account.value));
watch(chosen, list=>{
  draft.value=list.map(r=>draft.value.find(i=>i.id===r.id && i.remaining===r.remaining)
    ?? {id:r.id,remaining:r.remaining,amount:(r.remaining/100).toFixed(2),close:false});
});
function show(next:typeof stage.value){
  stage.value=next;
  formError.value="";
  if(!dialog.value?.open) dialog.value?.showModal();
  nextTick(()=>dialog.value?.querySelector<HTMLElement>("[data-focus]")?.focus());
}
function editDate(){editingDate.value=date.value+"T"+time.value;show("date");}
function editAmounts(){editingAmounts.value=draft.value.map(i=>i.amount);show("amount");}
async function editOne(r:Row){
  selected.value=[r.id];
  await nextTick();
  editingAmounts.value=[(r.remaining/100).toFixed(2)];
  singleEdit.value=true;
}
function leaveSingle(){
  singleEdit.value=false;
  selected.value=[];
  expanded.value=undefined;
}
function nextSingle(){
  draft.value[0].amount=editingAmounts.value[0];
  shortIndex.value=0;
  if(shortages.value.length)show("short");
  else openAccounts();
}
function applyDraft(){
  if(stage.value==="date") [date.value,time.value]=editingDate.value.split("T");
  else draft.value.forEach((item,i)=>item.amount=editingAmounts.value[i]);
  dialog.value?.close();
}
const credits=ref<Row>({});
async function openAccounts(){
  if(!draft.value.length || draft.value.length>500 || busy.value)return;
  accountQuery.value="";account.value=null;credits.value={};show("accounts");
  const requestedScope=scope();
  if(accounts.value.some(a=>a.kind==="信贷")){
    try{
      const result=await api("credit",{month:date.value.slice(0,7),book:book.value,owner:props.owner});
      if(requestedScope===scope())credits.value=result;
    }catch{ /* The account balance is still available when credit details are unavailable. */ }
  }
}
function selectAccount(id:number|null){
  account.value=id;shortIndex.value=0;
  show(!singleEdit.value && shortages.value.length?"short":"confirm");
}
function chooseShort(close:boolean){
  shortage.value.close=close;
  if(singleEdit.value){openAccounts();return;}
  if(++shortIndex.value>=shortages.value.length)show("confirm");
  else nextTick(()=>dialog.value?.querySelector<HTMLElement>("[data-focus]")?.focus());
}
let savedSelection:{scope:string;items:typeof draft.value}|undefined;
const scope=()=>JSON.stringify([props.owner,book.value,currency.value,status.value]);
function addAccount(){
  savedSelection={scope:scope(),items:draft.value.map(i=>({...i}))};
  dialog.value?.close();adding.value=true;
}
async function returnFromAccount(){
  const saved=savedSelection;savedSelection=undefined;
  await load();
  adding.value=false;
  if(!saved || saved.scope!==scope()){leaveSingle();return;}
  selected.value=saved.items.filter(i=>visible.value.some(r=>r.id===i.id && r.remaining===i.remaining)).map(i=>i.id);
  await nextTick();
  draft.value=draft.value.map(i=>saved.items.find(old=>old.id===i.id)??i);
  if(selected.value.length) openAccounts();
  else leaveSingle();
}
async function settle(){
  if(stage.value!=="confirm" || !dialog.value?.open || status.value!=="pending" || busy.value || !s.settings.claims)return;
  busy.value=true;formError.value="";
  try {
    const items=draft.value;
    if((account.value!==null && !destination.value) || items.length!==chosen.value.length || !items.length || items.some(i=>!chosen.value.some(r=>r.id===i.id && r.remaining===i.remaining)))throw Error("选择已变化，请重新选择");
    const data={owner:props.owner,book:book.value,currency:currency.value,date:date.value,time:time.value,account:account.value,items};
    const serial=JSON.stringify(data);
    if(serial!==signature){signature=serial;key=randomUUID();}
    await api("write",{action:"settleBatch",key,data});
    signature="";singleEdit.value=false;dialog.value?.close();selected.value=[];
    await reload(false,props.owner);
  } catch(e){if(dialog.value?.open)formError.value=String(e);else error.value=String(e);}
  finally{busy.value=false;}
}
</script>
<template>
<div class="reimburse">
  <form v-if="singleEdit && chosen[0]" @submit.prevent="nextSingle">
    <header class="topline"><button type="button" class="round" aria-label="返回" @click="leaveSingle"><Icon name="back"/></button><h2>报销</h2><button class="round" aria-label="下一步">✓</button></header>
    <article aria-label="原单" class="source-card"><strong>{{ chosen[0].category }} · {{ money(chosen[0].original) }}</strong>
      <small>{{ chosen[0].date }} · {{ chosen[0].note }}</small><span>{{ accountNames(chosen[0].sourceAccounts) }}</span><small>待报销</small></article>
    <label>报销金额<input required aria-label="报销金额" inputmode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" v-model="editingAmounts[0]"><AmountCalculator v-model="editingAmounts[0]"/></label>
  </form>
  <template v-else>
  <header class="topline"><button class="round" aria-label="返回" @click="$emit('back')"><Icon name="back"/></button><div class="segments"><button v-for="[id,title] in [['pending','未报销'],['settled','已报销']]" :aria-pressed="status===id" @click="status=id">{{ title }}</button></div>
  <button v-if="status==='pending'" :disabled="!chosen.length || chosen.length>500 || busy" @click="openAccounts">报销</button></header>
  <button class="filter" aria-label="报销筛选" :aria-expanded="scopeOpen" @click="scopeOpen=!scopeOpen"><Icon name="more"/></button>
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
      <div class="detail" v-if="expanded===r.id"><button v-if="r.canSettle" @click="editOne(r)">报销</button><button @click="$emit('detail',r.event)">原账单</button><p>原金额 {{ money(r.original) }} · 支出 {{ money(r.expense) }}</p>
      <p>实际到账 {{ r.receivedMinor==null?'未知':money(r.receivedMinor) }} · 已核销 {{ r.actual==null?'未知':money(r.actual) }} · 待核销 {{ money(r.remaining) }}</p>
      <button v-for="id in r.receiptEvents" @click="$emit('detail',id)">到账流水 #{{ id }}</button></div>
    </article>
  </section>
  <footer v-if="eligible(visible).length"><label><input type="checkbox" aria-label="全选" :checked="checked(visible)" @change="toggle(visible)">全选</label>
  <span v-if="status==='pending'">报销金额：{{ money(total) }}<small>{{ date }} {{ time }}</small></span>
  <span v-else>{{ chosen.length }} 笔 · {{ money(chosen.reduce((sum,r)=>sum+(r.displayMinor??0),0)) }}</span>
  <button v-if="status==='pending'" :disabled="!chosen.length || busy" @click="show('menu')">修改报销</button></footer>
  </template>
  <dialog ref="dialog" :class="stage" aria-labelledby="claim-dialog-title" @cancel="busy && $event.preventDefault()" @click.self="!busy && $event.target===dialog && ($event.offsetX<0 || $event.offsetY<0 || $event.offsetX>dialog!.clientWidth || $event.offsetY>dialog!.clientHeight) && dialog?.close()">
    <template v-if="stage==='menu'"><h2 id="claim-dialog-title">修改报销</h2><button data-focus @click="editDate">调整报销时间</button><button @click="editAmounts()">修改金额</button></template>
    <form v-else-if="stage==='date' || stage==='amount'" @submit.prevent="applyDraft">
      <h2 id="claim-dialog-title">{{ stage==='date'?'调整报销时间':'修改金额' }}</h2>
      <label v-if="stage==='date'">实际到账时间<input required type="datetime-local" data-focus v-model="editingDate"></label>
      <fieldset v-else v-for="(item,i) in draft" :key="item.id"><legend>{{ chosen[i]?.category }} · {{ chosen[i]?.date }}</legend><p>{{ chosen[i]?.note }} · 待报销 {{ money(item.remaining) }}</p>
      <label>报销金额<input aria-label="报销金额" required :data-focus="i===0?true:undefined" inputmode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" v-model="editingAmounts[i]"><AmountCalculator v-model="editingAmounts[i]"/></label></fieldset>
      <button type="button" @click="dialog?.close()">取消</button><button>确定</button></form>
    <template v-else-if="stage==='accounts'"><header><button @click="dialog?.close()">关闭</button><h2 id="claim-dialog-title">报销到账户</h2><button @click="addAccount">添加账户</button></header>
      <input type="search" data-focus v-model="accountQuery" placeholder="请输入账户名称" aria-label="搜索账户">
      <button @click="selectAccount(null)">不选择账户</button><button v-for="a in accounts.filter(a=>a.name.includes(accountQuery.trim()))" :key="a.id" @click="selectAccount(a.id)">{{ a.name }} · {{ a.subtype || a.kind }} <small>{{ money(a.balance) }} {{ a.currency }}<template v-if="credits[a.id]?.available!=null"> · 可用额度 {{ money(credits[a.id].available) }}</template></small></button></template>
    <template v-else-if="stage==='short' && shortage"><h2 id="claim-dialog-title">自定义报销金额</h2><p>{{ chosen.find(r=>r.id===shortage.id)?.note }} · 差额 {{ money(shortage.remaining-Math.round(Number(shortage.amount)*100)) }}</p>
      <button data-focus @click="chooseShort(false)">留在待报销</button><button @click="chooseShort(true)">直接报销</button><button @click="dialog?.close()">取消</button></template>
    <template v-else-if="stage==='confirm'"><h2 id="claim-dialog-title">{{ destination?'确定将所选账单报销到「'+destination.name+'」吗？':'确定报销所选账单，不计入任何账户吗？' }}</h2>
      <p>{{ draft.length }} 笔 · {{ money(total) }} · {{ date }} {{ time }}</p><p v-if="formError" role="alert">{{ formError }}</p>
      <button data-focus :disabled="busy" @click="dialog?.close()">取消</button><button :disabled="busy" @click="settle">确定</button></template>
  </dialog>
  <Editor v-if="adding" action="account" :owner="owner" :seed="{currency}" @close="returnFromAccount"/>
</div>
</template>
<style scoped>
@media not all and (min-width:960px) and (orientation:landscape) {
  :global(main.page.claims){padding-top:max(56px,env(safe-area-inset-top))}
}
.topline,.scope,.line,footer,label{display:flex;align-items:center;gap:8px}
.source-card{display:grid;gap:6px;padding:16px;margin:16px 0;border-radius:16px}
.topline{height:44px}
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
.reimburse{padding-bottom:80px}.topline{justify-content:space-between}footer small{display:block}
dialog{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:18px;color:var(--text);backdrop-filter:blur(18px)}
dialog.confirm,dialog.short{inset:0;margin:auto;text-align:center;background:color-mix(in srgb,var(--card) 88%,transparent)}
dialog::backdrop{background:#0007}dialog>button{display:block;width:100%;margin-top:6px}
dialog.menu{margin:auto max(12px,calc((100vw - 700px)/2)) 80px auto}
dialog.accounts{width:min(100%,520px);margin:auto auto 0;border-radius:24px 24px 0 0;min-height:40vh}
.accounts header{display:flex;align-items:center;justify-content:space-between}.accounts input{width:100%}
</style>
