<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import { catalog as tagCatalog } from "./tagCatalog";
import { currencyLabel, converted, entryCurrency, useQuotes } from "./currencyCatalog";
import { currencies, fractionDigits, fxPrefs } from "./store";
import {bookAccounts,preferences,recommended,billVisible} from "./assetPreferences";
import { padRows, operators } from "./deviceAppearance";
import {amount} from "./amount";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import { api, reload, locationPreferences, profileId, s, names, type Row } from "./store";
import { randomUUID } from "./uuid";
import CategoryManager from './CategoryManager.vue'
import { draftTransferTitle } from "./store";
import {available, catalog, categoryLabel} from './categoryCatalog'
import EntryCategories from "./EntryCategories.vue";
import Icon from "./Icon.vue";
import EntryPicker from "./EntryPicker.vue";
import "./entry.css";
import {book as activeBook} from "./store";
import {usePersonalization,lastEntryMode,rememberEntryMode,type EntryMode as Mode} from "./personalization";

const { seed, owner, templateAction, editing = false } = defineProps<{ seed: Row; owner: number; templateAction?: string; editing?: boolean }>();
const emit = defineEmits(["close", "fresh", "templateSaved"]);
const template = templateAction === "saveTemplate" || templateAction === "postTemplate";
const savingTemplate = templateAction === "saveTemplate";
const {prefs}=usePersonalization(()=>owner);
const prefilled = !!seed.copied || editing || (template && !!seed.id);
const modes: Mode[] = ["expense", "income", "transfer"];
function vibrate(pattern: number | number[]) {
  if (!prefs.value.haptics || profileId.value !== owner) return;
  try { navigator.vibrate?.(pattern); } catch {}
}
const defaultMode = templateAction === "entry" && prefs.value.rememberEntryType
  ? lastEntryMode(owner) : "expense";
const mode = ref<Mode>(prefilled
  ? (seed.operation === "repayment" ? "transfer" : seed.operation)
  : seed.repayTo ? "transfer" : seed.operation ?? defaultMode);
const f = reactive({ ...seed, tags: [...seed.tags] } as Row);
if (!prefilled) {
  f.currency=entryCurrency(f.account,f.book);
  if(s.accounts.find(a=>a.id===f.account)?.currency!==f.currency) f.account=null;
}
const source = ref<number|undefined>(prefilled ? seed.account : undefined),
  target = ref<number|undefined>(prefilled ? seed.to : seed.repayTo);
const moneySymbol = computed(() => {
  const account = mode.value === "transfer" ? source.value : f.account;
  const code = s.accounts.find(a => a.id === account)?.currency || f.currency;
  if (!code) return "";
  if (code === "CNY") return "¥";
  return new Intl.NumberFormat("zh-CN", {style: "currency", currency: code, currencyDisplay: "narrowSymbol"})
    .formatToParts(0).find(part => part.type === "currency")?.value || code;
});
const cross = computed(
  () =>
    source.value &&
    target.value &&
    s.accounts.find((a) => a.id === source.value)?.currency !==
      s.accounts.find((a) => a.id === target.value)?.currency,
);
const categories = reactive({
  expense: mode.value === "expense" ? seed.category : "",
  income: mode.value === "income" ? seed.category : "",
});
const accountManual=ref(prefilled || seed.account!=null);
function suggest() {
  if (prefilled || mode.value==="transfer") return;
  if (accountManual.value && (f.account==null || bookAccounts(f.book,true).some(a=>a.id===f.account))) return;
  accountManual.value=false;
  f.account=recommended(f.book,mode.value,categories[mode.value]);
}
watch(()=>[f.book,mode.value,categories.expense,categories.income,s.accounts,s.settings],suggest,{immediate:true});
const notes=computed(()=>prefs.value.recommendNotes ? [...new Set<string>(s.events.filter(e=>e.book===f.book && billVisible(e) && e.kind===mode.value &&
  (mode.value==='transfer' || (e.categoryPath??e.category)===categories[mode.value])).map(e=>e.note).filter(n=>typeof n==='string' && n.trim()))] : []);
const compactDate=computed({get:()=>f.date+'T'+f.time,set:(value:string)=>{[f.date,f.time]=value.split('T')}});
const managing = ref(false);
const pickingCategory = ref(false);
watch(() => s.catalogs[f.book], () => {
  for (const op of ["expense", "income"] as const) {
    if ((template || seed.copied) && categories[op]) continue;
    if (editing && f.book === seed.book && op === seed.operation && categories[op] === seed.category) continue;
    const choices = available(f.book, op);
    if (!choices.some(([key]) => key === categories[op]))
      categories[op] = choices[0]?.[0] || "";
  }
}, { immediate: true });
const panel = ref(""),
  message = ref(""),
  busy = ref(false),
  committed = ref(0);
const files = ref<File[]>([]),
  tool = ref(""),
  claim = ref(template && !!seed.reimbursable);
const expression = ref(prefilled ? String(seed.amount) : "");
const transferTitle = computed(() => {
  if (editing && source.value === seed.account && target.value === seed.to &&
      expression.value === seed.amount && f.received === seed.received)
    return seed.original.operationLabel;
  return /^[-−]/.test(expression.value)
    ? draftTransferTitle(target.value, source.value)
    : draftTransferTitle(source.value, target.value);
});
const sheet = ref<HTMLElement>();
const fees = reactive({ expense: "", transfer: "", income: "" });
if (prefilled) fees[mode.value] = seed.fee || "";
watch([source, target], () => {
  f.received = "";
  if (!editing) fees.transfer = "";
});
const sourceCode=computed(()=>s.accounts.find(a=>a.id===(mode.value==="transfer"?source.value:f.account))?.currency || f.currency);
const targetCode=computed(()=>mode.value==="transfer" ? s.accounts.find(a=>a.id===target.value)?.currency :
  (editing ? seed.original.rateTarget : (template || seed.copied) && seed.rateTarget) || fxPrefs.value.base);
const hasPair=computed(()=>!!sourceCode.value && !!targetCode.value && sourceCode.value!==targetCode.value);
const {rows:quotes,error:quoteError}=useQuotes(()=>owner,()=>hasPair.value?targetCode.value:"",()=>f.date);
const rate=ref(editing ? seed.original.confirmedRate || "" : seed.confirmedRate || "");
const manual=ref(editing || !!seed.copied || !!seed.confirmedRate || (prefilled && !!seed.received));
watch([sourceCode,targetCode],()=>{
  manual.value=editing;rate.value="";
});
watch([quotes,sourceCode],()=>{
  if(!manual.value) rate.value=quotes.value[sourceCode.value]?.rate || "";
});
watch([expression,rate,targetCode],()=>{
  if(!cross.value || !rate.value)return;
  try {f.received=converted(draftAmount(),rate.value,fractionDigits(targetCode.value)===0)}
  catch {f.received=""}
});
function changeReceived(){manual.value=true;rate.value=""}
const pendingTemplate = ref<Row>();
const locked = computed(() => busy.value || !!committed.value || !!pendingTemplate.value);
let key = randomUUID();
let opener: HTMLElement | null = null;
const chipIcons: Record<string, string> = {
  账户: "wallet",
  报销: "receipt",
  优惠: "tag",
  位置: "target",
  标签: "tag",
  图片: "paperclip",
  手续费: "coins",
  标记: "settings",
};
const chips = computed(() => [
  ...(mode.value === "transfer" ? [] : ["账户"]),
  ...(mode.value === "expense"
    ? [...(s.settings.claims ? ["报销"] : []), ...(prefs.value.expenseDiscount || Number(f.discount) ? ["优惠"] : [])]
    : []),
  ...(locationPreferences.value.enabled ? ["位置"] : []),
  "标签",
  ...(templateAction !== "saveTemplate" && (s.settings.billImagesEnabled !== false || editing || files.value.length || committed.value) ? ["图片"] : []),
  ...(mode.value === "income"
    ? []
    : ["手续费"]),
  ...(prefs.value.billFlags || f.excludeStats || f.excludeBudget ? ["标记"] : []),
]);
function switchMode(m: Mode) {
  if (!template && !editing) vibrate(8);
  mode.value = m;
  panel.value = "";
  message.value = "";
}
async function openPanel(name: string) {
  if (name === "位置") captureGeneration++;
  opener = document.activeElement as HTMLElement;
  if (["账户","转入账户","转出账户","标记","标签","位置","图片"].includes(name)) {
    panel.value = "";
    tool.value = name;
    return;
  }
  panel.value = name;
  await nextTick();
  sheet.value
    ?.querySelector<HTMLElement>(
      ".entry-options input,.entry-options select,.entry-options button",
    )
    ?.focus();
}
async function hidePanel() {
  panel.value = "";
  await nextTick();
  opener?.focus();
}
async function closeTool(change?:Row) {
  if (change) {
    if ("files" in change) files.value = change.files;
    else if (tool.value === "转出账户") source.value = change.account;
    else if (tool.value === "转入账户") target.value = change.account;
    else {
      if ("account" in change) accountManual.value=true;
      Object.assign(f,change);
      if (!editing && "account" in change && change.account == null) f.currency=entryCurrency(undefined,f.book);
    }
  }
  tool.value = "";
  await nextTick();
  opener?.focus();
}
function press(k: string, tapped = false) {
  if (locked.value) return;
  if (tapped && !template && !editing) vibrate(8);
  if (k === "删除") {
    expression.value = expression.value.slice(0, -1);
    return;
  }
  if (expression.value.length >= 96) return;
  if (
    k === "." &&
    expression.value
      .split(/[+×−÷]/)
      .at(-1)
      ?.includes(".")
  )
    return;
  if (k === "." && !/\d$/.test(expression.value)) expression.value += "0";
  expression.value += k;
}
function keyboard(e: KeyboardEvent) {
  if (document.querySelector("dialog.amount-sheet[open]")) return;
  if (tool.value || managing.value || pickingCategory.value) return;
  if (e.defaultPrevented || e.isComposing) return;
  if (e.key === "Tab") {
    const controls = Array.from(
      sheet.value?.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex='0']",
      ) || [],
    ).filter((el) => el.getClientRects().length && !el.closest("[inert]"));
    const first = controls[0],
      last = controls.at(-1);
    if (
      e.shiftKey &&
      (document.activeElement === first ||
        document.activeElement === sheet.value)
    ) {
      e.preventDefault();
      last?.focus();
    }
    if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (busy.value) return;
    if (panel.value) hidePanel();
    else if (!busy.value) emit("close");
    return;
  }
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    panel.value ||
    (e.target as HTMLElement).matches(
      "input,select,textarea,[contenteditable=true]",
    )
  )
    return;
  const map: Record<string, string> = {
    "*": "×",
    "/": "÷",
    "-": "−",
    Backspace: "删除",
    Delete: "删除",
  };
  if (/^[0-9.+*/-]$/.test(e.key) || map[e.key]) {
    e.preventDefault();
    press(map[e.key] || e.key);
    sheet.value?.focus();
  } else if (
    e.key === "Enter" &&
    !(e.target as HTMLElement).closest("button")
  ) {
    e.preventDefault();
    save(false);
  }
}
let captureGeneration = 0;
let draftOpen = false;
function captureDraftLocation() {
  const generation = ++captureGeneration;
  const prefs = locationPreferences.value;
  if (!draftOpen || templateAction !== "entry" || !owner || owner !== profileId.value ||
      !prefs.enabled || (seed.copied ? !seed.copyLocation : !prefs.auto) || f.location || !window.isSecureContext) return;
  try {
    navigator.geolocation?.getCurrentPosition(({coords}) => {
      if (generation !== captureGeneration || owner !== profileId.value || activeBook.value!==f.book || !locationPreferences.value.enabled || f.location) return;
      const {latitude: lat, longitude: lng} = coords;
      if (Number.isFinite(lat) && Math.abs(lat) <= 90 &&
          Number.isFinite(lng) && Math.abs(lng) <= 180)
        f.location = {lat, lng, system: "WGS84"};
    }, () => {}, {timeout: 10000, maximumAge: 0});
  } catch {
    // Some browser policies throw synchronously. Manual entry stays available.
  }
}
watch([activeBook,()=>f.book,profileId],()=>{captureGeneration++},{flush:"sync"});
watch(locationPreferences, prefs => {
  if ((!seed.copied && !prefs.auto) || !prefs.enabled) captureGeneration++;
  if (!prefs.enabled) {
    f.location = seed.location;
    if (tool.value === "位置") tool.value = "";
  }
}, {flush: "sync"});
onMounted(() => {
  draftOpen = true;
  captureDraftLocation();
  window.addEventListener("keydown", keyboard, true);
  sheet.value?.focus();
});
onBeforeUnmount(() => {
  draftOpen = false;
  captureGeneration++;
  window.removeEventListener("keydown", keyboard, true);
});
function draftAmount() {
  if (editing && expression.value === seed.amount) return seed.amount;
  if (editing && Number(seed.amount) < 0 && /^[-−]/.test(expression.value))
    return amount(expression.value, false, 2, true);
  return amount(expression.value);
}
const tagVersion = ref(tagCatalog(f.book).version);
watch(()=>f.book,id=>{tagVersion.value=tagCatalog(id).version});
function payload() {
  const transfer = mode.value === "transfer",
    account = transfer ? source.value : f.account;
  if(seed.copied && (owner!==profileId.value || activeBook.value!==seed.book || f.book!==seed.book)) throw Error("账本已切换，请重新复制");
  if (template || seed.copied) {
    const eligible = bookAccounts(f.book, true);
    const selected = transfer ? [account, target.value] : [account];
    if (selected.some(id => id != null && !eligible.some(a => a.id === id)))
      throw Error(seed.copied ? "账户不可用，请重新选择" : "模板账户不可用，请重新选择");
  }
  if (transfer && !account) throw Error("请选择转出账户");
  if (transfer && (!target.value || target.value === account))
    throw Error("请选择不同的转出和转入账户");
  if (!f.date || !f.time) throw Error("请填写日期和交易时间");
  const data: Row = {
    book: f.book,
    date: f.date,
    time: f.time,
    timezone: f.timezone,
    account: account ?? null, currency: sourceCode.value, owner,
    excludeBudget: !!f.excludeBudget, excludeStats: !!f.excludeStats,
    ...(f.tagChanges ? {tagChanges:f.tagChanges} : {}),
    amount: draftAmount(),
    note: f.note,
    tags: [...f.tags],
    ...(tagVersion.value ? {tagVersion:tagVersion.value} : {}),
  };
  if(!account && !editing && !currencies.value.includes(data.currency)) throw Error("请在货币和汇率中启用记账货币");
  if(hasPair.value && rate.value) Object.assign(data,{confirmedRate:rate.value,rateTarget:targetCode.value});
  else if(editing && seed.original.confirmedRate) data.confirmedRate=null;
  if (transfer) {
    data.to = target.value;
    if (cross.value) {
      const signed = editing && Number(seed.received) < 0 && f.received.startsWith("-");
      data.received = editing && f.received === seed.received ? seed.received
        : signed ? "-" + moneyField(f.received.slice(1), true) : moneyField(f.received, true);
    }
  } else {
    data.category = categories[mode.value as "expense" | "income"];
    if (!data.category) throw Error("请先添加分类");
  }
  if (mode.value === "expense" && f.discount)
    data.discount = moneyField(f.discount);
  if (
    (mode.value === "expense" || transfer) &&
    fees[mode.value]
  )
    data.fee = moneyField(fees[mode.value]);
  if (mode.value === "expense") {
    const cents = (value: string) => {
      const [units, fraction = ""] = value.split(".");
      return BigInt(units + fraction.padEnd(2, "0"));
    };
    const gross = cents(data.amount),
      discount = cents(data.discount || "0");
    if (discount > 0n && discount > gross) throw Error("优惠不能超过原价");
    if (claim.value && gross - discount + cents(data.fee || "0") === 0n)
      throw Error("无可报销余额");
  }
  data.location = f.location || null;
  if (editing) Object.assign(data, { id: seed.id, owner: seed.owner, version: seed.version });
  return data;
}
function moneyField(value: string, positive = false) {
  if (!/^\d+(\.\d{1,2})?$/.test(value) || (positive && !Number(value)))
    throw Error("请填写有效金额（最多两位小数）");
  return value;
}
function templateName() {
  if (f.name?.trim()) return f.name.trim();
  if (seed.id) return seed.name;
  const category = mode.value === "transfer" ? names.transfer :
    categoryLabel(catalog(f.book,mode.value),categories[mode.value]);
  return (f.note?.trim() || category).slice(0,120);
}
async function save(again: boolean) {
  if (busy.value) return;
  captureGeneration++;
  busy.value = true;
  message.value = "";
  try {
    if (files.value.length && s.settings.billImagesEnabled === false) throw Error("账单图片已关闭，请先移除待上传图片");
    if (!editing && !committed.value && mode.value!=="transfer" && f.account==null && !accountManual.value &&
        preferences(f.book).enabled && preferences(f.book).remind && bookAccounts(f.book,true).length) {
      await openPanel("账户");
      return;
    }
    if (!committed.value) {
      if (template) {
        if (!pendingTemplate.value) {
          const {book, date, time, timezone, owner, tagChanges, ...values} = payload();
          if (Object.keys(tagChanges || {}).length) throw Error("请在标签管理中修改收藏");
          const fields = {...values, operation: mode.value, reimbursable: mode.value === "expense" && claim.value};
          const reference = seed.id ? {id: seed.id, version: seed.version} : {};
          const command = templateAction === "saveTemplate" ? {name: templateName()} : {date, time, timezone};
          pendingTemplate.value = {action: templateAction, key, data: {owner, book, ...reference, ...command, fields}};
        }
        try {
          committed.value = (await api("write", pendingTemplate.value)).id;
          pendingTemplate.value = undefined;
        } catch (err) {
          const status = err instanceof Error && "status" in err ? Number(err.status) : 0;
          if (status >= 400 && status < 500) pendingTemplate.value = undefined;
          throw err;
        }
      } else {
        const data = payload();
        const action = editing ? "correct" : mode.value;
        if (action === "expense" && claim.value) {
          if (!s.settings.claims) throw Error("请先开启报销");
          Object.assign(data, { reimbursable: true });
        }
        committed.value = (await api("write", { action, data, key })).id;
        if (!editing && committed.value && owner===profileId.value) {
          if (prefs.value.rememberEntryType) rememberEntryMode(owner,mode.value);
          if(prefs.value.completionHaptic!=='none') vibrate(prefs.value.completionHaptic==='double'?[20,55,20]:20);
        }
      }
    }
    while (files.value.length) {
      const photo = files.value[0];
      const bytes = new Uint8Array(await photo.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await api("receipts/" + committed.value, {
        name: photo.name, owner,
        data: btoa(binary),
      });
      files.value.shift();
    }
    await reload(false, owner);
    if (template) {
      emit("templateSaved", templateAction === "postTemplate");
      return;
    }
    if (!again) {
      emit("close");
      return;
    }
    if (editing) {
      emit("fresh");
      return;
    }
    tagVersion.value = tagCatalog(f.book).version;
    key = randomUUID();
    committed.value = 0;
    expression.value = "";
    f.note = "";
    f.tags = [];
    fees.expense = fees.transfer = "";
    f.discount = "";
    f.received = "";
    files.value = [];
    Object.assign(f,{location:null,excludeBudget:false,excludeStats:false,tagChanges:undefined,account:seed.account});
    f.currency=entryCurrency(seed.account,f.book);
    if(s.accounts.find(a=>a.id===seed.account)?.currency!==f.currency) f.account=null;
    manual.value=false;
    rate.value=quotes.value[sourceCode.value]?.rate || "";
    accountManual.value=seed.account!=null;
    suggest();
    source.value=target.value=undefined;
    claim.value = false;
    if (!seed.copied) captureDraftLocation();
    panel.value = "";
    await nextTick();
    sheet.value?.focus();
  } catch (err) {
    message.value =
      (pendingTemplate.value ? "请求结果待确认，请重试。" : committed.value ? "已保存，可重试后续步骤。" : "") +
      String(err instanceof Error ? err.message : err);
    if(template || message.value.includes("标签已更新")) await reload(true,owner).catch(()=>{});
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="entry-backdrop" :class="{'template-editor':savingTemplate}">
    <EntryPicker v-if="tool" :tool="tool" :draft="{...f, account:tool==='转出账户'?source:tool==='转入账户'?target:f.account}" :files="files" :owner="owner" :existing="committed || (editing?seed.id:undefined)" :other="tool==='转出账户'?target:tool==='转入账户'?source:undefined" @close="closeTool()" @apply="closeTool"/>
    <CategoryManager v-if="managing" :book="f.book" :owner="owner" :initial="mode" @close="managing=false"/>
    <section
      class="entry-sheet"
      :data-mode="mode"
      ref="sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-title"
      tabindex="-1"
    >
      <h2 class="entry-sr" id="entry-title">记一笔</h2>
      <header class="entry-head">
        <button
          class="entry-close"
          aria-label="返回"
          :disabled="busy"
          @click="emit('close')"
        >
          <Icon name="close" />
        </button>
        <div class="entry-modes">
          <button
            v-for="m in modes"
            :aria-pressed="mode === m"
            :disabled="locked || (editing && mode !== m)"
            @click="switchMode(m)"
          >
            {{ names[editing && m === mode ? seed.operation : m] }}
          </button>
        </div>
        <button v-if="!template" class="entry-again" :disabled="busy" @click="save(true)">
          保存再记
        </button>
      </header>
      <main class="entry-scroll" :inert="locked">
        <section v-if="panel" class="entry-options" :aria-label="panel">
          <header>
            <strong>{{ panel }}</strong><button @click="hidePanel">收起</button>
          </header>
          <label v-if="panel === '报销'"
            ><input type="checkbox" v-model="claim" />待报销</label
          >
          <label v-if="panel === '优惠'"
            >优惠金额<input inputmode="decimal" v-model="f.discount"
          /><AmountCalculator v-model="f.discount"/></label>
          <label v-if="panel === '手续费'"
            >手续费<input inputmode="decimal" v-model="fees[mode]"
          /><AmountCalculator v-model="fees[mode]"/></label>
          <label v-if="savingTemplate && panel === '设置'">模板名称<input v-model="f.name" maxlength="120"/></label>
          <template v-else-if="panel === '设置' || panel === '交易时间'"
            ><label>日期<input type="date" v-model="f.date" /></label
            ><label>交易时间<input type="time" :step="editing ? 1 : 60" v-model="f.time" /></label
            ><label
              >时区<select v-model="f.timezone">
                <option
                  v-for="z in new Set([seed.timezone,
                    'Asia/Shanghai',
                    'Asia/Hong_Kong',
                    'America/New_York',
                    'Europe/London',
                    'UTC',
                  ])"
                >
                  {{ z }}
                </option>
              </select></label
            ></template
          >
        </section>
        <EntryCategories
          v-else-if="mode !== 'transfer'"
          :inline="prefs.categoryStyle==='inline'" :hide-roots="prefs.hideRootCategories" :operation="mode" :book="f.book" :allow-manage="savingTemplate || !editing"
          :category="categories[mode]"
          :retained="prefilled && seed.book === f.book && seed.operation === mode ? seed.category : undefined"
          @manage="managing=true"
          @modal="pickingCategory = $event"
          @select="categories[mode as 'income' | 'expense'] = $event"
        />
        <template v-else
          ><div class="entry-transfer">
            <label
              ><button aria-label="转出账户" @click="openPanel('转出账户')">{{s.accounts.find(a=>a.id===source)?.name || '请选择转出账户'}}</button></label
            ><button
              aria-label="交换账户"
              @click="[source, target] = [target, source]"
            >
              <span aria-hidden="true">⇅</span></button
            ><label
              ><button aria-label="转入账户" @click="openPanel('转入账户')">{{s.accounts.find(a=>a.id===target)?.name || '请选择转入账户'}}</button></label
            >
          </div>
          <output>{{ transferTitle }}</output>
          <label v-if="cross" class="entry-received"
            >对方实收（{{
              s.accounts.find((a) => a.id === target)?.currency
            }}）<input v-model="f.received" @input="changeReceived" inputmode="decimal" /><AmountCalculator v-model="f.received" :signed="editing && Number(seed.received)<0" @update:modelValue="changeReceived"/></label
        ></template>
      </main>
      <div v-if="mode!=='transfer' && !f.account" class="entry-fx"><label>记账币种<select v-model="f.currency"><option disabled value="">请选择货币</option><option v-for="c in [...new Set([...currencies,...(editing?[seed.currency]:[])])]" :key="c" :value="c">{{ currencyLabel(c) }}</option></select></label></div>
      <div v-if="hasPair" class="entry-fx"><label>本笔汇率（{{sourceCode}} → {{targetCode}}）<input v-model="rate" maxlength="23" @input="manual=true" inputmode="decimal" placeholder="未设置"/><AmountCalculator v-model="rate" rate="fx" @update:modelValue="manual=true"/></label><small>{{quoteError || (rate ? '保存即确认本笔汇率' : '未确认汇率')}} {{!manual ? quotes[sourceCode]?.date : ''}}</small></div>
      <p v-if="message" class="entry-error" role="alert">{{ message }}</p>
      <div class="entry-toolstrip"><nav class="entry-chips" :class="{compact:prefs.entryOptionsStyle==='compact'}" aria-label="交易选项">
        <button
          v-for="chip in chips"
          :disabled="(chip==='标签' && !tagCatalog(f.book).enabled) || busy || (!!committed && chip!=='图片') || (editing && (chip === '报销' || (chip === '手续费' && seed.operation === 'repayment')))"
          @click="openPanel(chip)"
          :aria-label="chip"
        >
          <Icon :name="chipIcons[chip]" :size="15" />{{
            chip === "账户"
              ? s.accounts.find((a) => a.id === f.account)?.name || "无账户"
              : chip
          }}<span
            v-if="
              (chip === '图片' && files.length) ||
              (chip === '标记' && (f.excludeBudget || f.excludeStats)) ||
              (chip === '报销' && claim) ||
              (chip === '标签' && f.tags.length) ||
              (chip === '优惠' && f.discount) ||
              (chip === '位置' && f.location) ||
              (chip === '手续费' && fees[mode])
            "
            >•</span
          >
        </button>
      </nav><button v-if="savingTemplate" :disabled="locked" aria-label="模板设置" @click="openPanel('设置')"><Icon name="settings"/></button></div>
      <div class="entry-card">
        <div class="entry-money"><span>{{ moneySymbol }}</span>
          <input
            aria-label="金额"
            v-model="expression"
            inputmode="none"
            maxlength="96"
            :placeholder="savingTemplate ? '0.00' : '0.'"
            :disabled="locked"
            @input="
              expression = expression
                .replaceAll('*', '×')
                .replaceAll('/', '÷')
                .replaceAll('-', '−')
            "
            @keydown.enter.prevent="save(false)"
          />
        </div>
        <div><span v-if="savingTemplate" class="template-clock"><Icon name="clock" :size="15"/>{{f.time}}</span><input v-else-if="prefs.entryTimeStyle==='compact'" aria-label="交易时间" type="datetime-local" :step="1" v-model="compactDate" :disabled="locked"/><button v-else
            aria-label="交易时间"
            :disabled="locked"
            @click="openPanel('交易时间')"
          >
            <Icon name="clock" :size="15" />{{ f.time }}
          </button>
          <input
            aria-label="备注" :list="notes.length ? 'entry-local-notes' : undefined"
            v-model="f.note"
            :disabled="locked"
            placeholder="点击填写备注"
          /><datalist id="entry-local-notes"><option v-for="n in notes" :key="n" :value="n"/></datalist><button
            aria-label="交易设置"
            :disabled="locked"
            @click="openPanel('设置')"
          >
            <Icon name="right" :size="16" />
          </button>
        </div>
      </div>
      <div class="entry-pad">
        <template
          v-for="(row, i) in padRows" :key="i"
          ><button
            v-for="k in row"
            :disabled="locked"
            @click="press(k, true)"
            :aria-label="k"
          >
            {{ k === "删除" ? "⌫" : k }}
          </button>
          <div v-if="i < 2" class="entry-ops">
            <button
              v-for="k in operators[i]"
              :disabled="locked"
              @click="press(k, true)"
            >
              {{ k }}
            </button>
          </div>
          <button
            v-if="i === 2"
            class="entry-done" :aria-label="savingTemplate ? '保存模板' : '完成'"
            :disabled="busy"
            @click="save(false)"
          >
            <template v-if="savingTemplate">保存<br/>模板</template><template v-else>完成</template>
          </button></template
        >
      </div>
    </section>
  </div>
</template>
