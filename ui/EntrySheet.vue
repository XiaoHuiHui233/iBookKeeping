<script setup lang="ts">
import CurrencyField from "./CurrencyField.vue";
import InlineFormPanel from "./surfaces/InlineFormPanel.vue";
import { useFormSurface } from "./surfaces/useFormSurface";
import AmountCalculator from "./AmountCalculator.vue";
import { catalog as tagCatalog } from "./tagCatalog";
import { converted, entryCurrency, useQuotes } from "./currencyCatalog";
import { currencies, fractionDigits, fxPrefs } from "./store";
import {bookAccounts,preferences,recommended,billVisible,postingAccount} from "./assetPreferences";
import { isForeignGroupPayer, type CreditGroupEntry } from "./creditGroupDetail";
import NumericKeypad from "./NumericKeypad.vue";
import { prefs as appearance } from "./deviceAppearance";
import { editExpression, numericKey } from "./numericInput";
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
import { api, reload, locationPreferences, profileId, s, names, today, type Row } from "./store";
import { randomUUID } from "./uuid";
import CategoryManager from './CategoryManager.vue'
import { draftTransferTitle } from "./store";
import {available, catalog, categoryLabel} from './categoryCatalog'
import EntryCategories from "./EntryCategories.vue";
import Icon from "./Icon.vue";
import AccountBadge from "./AccountBadge.vue";
import EntryPicker from "./EntryPicker.vue";
import "./entry.css";
import {book as activeBook} from "./store";
import {usePersonalization,lastEntryMode,rememberEntryMode,type EntryMode as Mode} from "./personalization";

const { seed, owner, templateAction, editing = false } = defineProps<{ seed: Row; owner: number; templateAction?: string; editing?: boolean }>();
const emit = defineEmits(["close", "fresh", "templateSaved"]);
const template = templateAction === "saveTemplate" || templateAction === "postTemplate";
const savingTemplate = templateAction === "saveTemplate";
const {prefs}=usePersonalization(()=>owner);
const prefilled = !!seed.copied || editing || (template && (!!seed.id || !!seed.billTemplate));
const modes: Mode[] = ["expense", "income", "transfer"];
const defaultMode = templateAction === "entry" && prefs.value.rememberEntryType
  ? lastEntryMode(owner) : "expense";
const mode = ref<Mode>(prefilled
  ? (seed.operation === "repayment" ? "transfer" : seed.operation)
  : seed.repayTo ? "transfer" : seed.operation ?? defaultMode);
const f = reactive({ ...seed, tags: [...seed.tags] } as Row);
const assetEntry = seed.scopedAssetEntry === true;
const groupEntry = seed.assetGroupEntry as CreditGroupEntry | undefined;
const groupRepayment = groupEntry?.side === "to";
const billRepayment = seed.billRepayment as import("./creditDetailSummary").BillRepayment | undefined;
const lockedRepayment = groupRepayment || !!billRepayment;
const optionalTransfer = !assetEntry && !seed.repayTo && !(editing && seed.operation === "repayment");
const draftCurrency = (account?: number) => (assetEntry && postingAccount(f.book, account)?.currency) || entryCurrency(account, f.book);
if (!prefilled) {
  f.currency=draftCurrency(f.account);
  if(s.accounts.find(a=>a.id===f.account)?.currency!==f.currency) f.account=null;
}
const entryTarget = assetEntry && seed.operation === "transfer" ? seed.to : seed.repayTo;
const source = ref<number|null|undefined>(prefilled || assetEntry ? seed.account : undefined),
  target = ref<number|null|undefined>(prefilled ? seed.to : entryTarget);
const selectedAccount = computed(() => s.accounts.find(a => a.id === f.account));
const outgoingAccount = computed(() => s.accounts.find(a => a.id === source.value));
const incomingAccount = computed(() => s.accounts.find(a => a.id === target.value));
const moneySymbol = computed(() => {
  const account = mode.value === "transfer" ? source.value : f.account;
  const code = (mode.value === "transfer" ? sourceCode.value : s.accounts.find(a => a.id === account)?.currency) || f.currency;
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
  if (prefilled || assetEntry || mode.value==="transfer") return;
  if (accountManual.value) return;
  f.account=recommended(f.book,mode.value,categories[mode.value]);
}
watch(()=>[f.book,mode.value,categories.expense,categories.income,s.accounts,s.settings],suggest,{immediate:true});
const notes=computed(()=>prefs.value.recommendNotes ? [...new Set<string>(s.events.filter(e=>e.book===f.book && billVisible(e) && e.kind===mode.value &&
  (mode.value==='transfer' || (e.categoryPath??e.category)===categories[mode.value])).map(e=>e.note).filter(n=>typeof n==='string' && n.trim()))] : []);
const compactDate=computed({get:()=>f.date+'T'+f.time,set:(value:string)=>{[f.date,f.time]=value.split('T')}});
const clockLabel = computed(() => {
  const day = f.date && f.date !== today() ? f.date.slice(5).replace("-", "/") + " " : "";
  return day + (f.time || "").slice(0, 5);
});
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
    ? draftTransferTitle(target.value ?? undefined, source.value ?? undefined)
    : draftTransferTitle(source.value ?? undefined, target.value ?? undefined);
});
const sheet = useFormSurface(keyboard, undefined, () => !!tool.value || managing.value || pickingCategory.value);
const fees = reactive({ expense: "", transfer: "", income: "" });
if (prefilled) fees[mode.value] = seed.fee || "";
watch([source, target], () => {
  f.received = "";
  if (!editing) fees.transfer = "";
});
const sourceCode=computed(()=>mode.value === "transfer"
  ? outgoingAccount.value?.currency || (source.value === null ? incomingAccount.value?.currency : undefined) || f.currency
  : selectedAccount.value?.currency || f.currency);
const targetCode=computed(()=>mode.value==="transfer" ? (cross.value ? incomingAccount.value?.currency : undefined) :
  (editing ? seed.original.rateTarget : (template || seed.copied) && seed.rateTarget) || fxPrefs.value.base);
const hasPair=computed(()=>!!sourceCode.value && !!targetCode.value && sourceCode.value!==targetCode.value);
const {rows:quotes,error:quoteError}=useQuotes(()=>owner,()=>hasPair.value?targetCode.value:"",()=>f.date);
const rate=ref(editing ? seed.original.confirmedRate || "" : seed.confirmedRate || "");
const manual=ref(editing || !!seed.copied || !!seed.confirmedRate || (prefilled && !!seed.received));
watch([sourceCode,targetCode],()=>{
  manual.value=editing;rate.value="";
});
watch([quotes,sourceCode],()=>{
  if(!manual.value && !groupEntry) rate.value=quotes.value[sourceCode.value]?.rate || "";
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
  优惠: "gift",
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
  ...(mode.value === "transfer" ? ["手续费"] : []),
  ...(locationPreferences.value.enabled ? ["位置"] : []),
  "标签",
  ...(templateAction !== "saveTemplate" && (s.settings.billImagesEnabled !== false || editing || files.value.length || committed.value) ? ["图片"] : []),
  ...(mode.value === "expense" ? ["手续费"] : []),
  ...(prefs.value.billFlags || f.excludeStats || f.excludeBudget ? ["标记"] : []),
]);
function switchMode(m: Mode) {
  if (lockedRepayment) return;
  mode.value = m;
  panel.value = "";
  message.value = "";
}
function openPanel(name: string) {
  if ((billRepayment && name === "转入账户") || (groupEntry && (name === "账户" || (groupRepayment ? name === "转入账户" : name === "转出账户")))) return;
  if (name === "位置") captureGeneration++;
  opener = document.activeElement as HTMLElement;
  if (["账户","转入账户","转出账户","标记","标签","位置","图片"].includes(name)) {
    panel.value = "";
    tool.value = name;
    return;
  }
  panel.value = name;
}
async function hidePanel() {
  panel.value = "";
  await nextTick();
  opener?.focus();
}
function clearAccount(event: MouseEvent) {
  opener = (event.currentTarget as HTMLElement).previousElementSibling as HTMLElement;
  closeTool({account: null});
}
async function closeTool(change?:Row) {
  if (change) {
    if ("files" in change) files.value = change.files;
    else if (tool.value === "转出账户") {
      if (!groupRepayment || isForeignGroupPayer(postingAccount(f.book, change.account), groupEntry!.members)) source.value = change.account;
    }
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
function press(k: string) {
  if (locked.value) return;
  expression.value = editExpression(expression.value, k).value;
}
function submitExpression(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  save(false);
}
function keyboard(e: KeyboardEvent) {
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
  const key = numericKey(e);
  if (key) {
    e.preventDefault();
    press(key);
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
const detailAmountField = ref<HTMLInputElement>();
const detailNoteField = ref<HTMLInputElement>();
const detailReceivedField = ref<HTMLInputElement>();
const detailRateField = ref<HTMLInputElement>();
const detailCurrencyField = ref<InstanceType<typeof CurrencyField>>();
onMounted(async () => {
  draftOpen = true;
  captureDraftLocation();
  if (!editing || !seed.billField) return;
  const field = seed.billField;
  await nextTick();
  const inputs: Record<string, HTMLInputElement | undefined> = {
    金额: detailAmountField.value, 备注: detailNoteField.value, 实收: detailReceivedField.value, 汇率: detailRateField.value,
  };
  if (inputs[field]) { inputs[field]?.focus(); return; }
  if (field === "类型") {
    sheet.value?.querySelector<HTMLElement>('.category-grid [aria-pressed="true"], .category-grid button')?.focus();
    return;
  }
  if (field === "货币") { detailCurrencyField.value?.show(); return; }
  openPanel(field === "时间" ? "交易时间" : field);
  await nextTick();
  if (panel.value) sheet.value?.querySelector<HTMLElement>(".entry-scroll input")?.focus();
});
onBeforeUnmount(() => {
  draftOpen = false;
  captureGeneration++;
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
  if (assetEntry && (owner !== profileId.value || activeBook.value !== seed.book || f.book !== seed.book))
    throw Error("账本已切换，请重新打开账户");
  if (groupEntry && (groupRepayment ? (!transfer || target.value !== seed.repayTo || groupEntry.currency === "CNY" ||
      !isForeignGroupPayer(postingAccount(f.book, source.value), groupEntry.members))
      : account !== seed.account)) throw Error(groupRepayment ? "请选择卡外外币付款账户；人民币扣款请使用人民币整卡还款" : "整卡记账端已改变，请重新选择金额币种");
  if (billRepayment && (!transfer || target.value !== seed.repayTo)) throw Error("还款账户已改变，请重新打开账单");
  if (!editing) {
    const selected = transfer ? [account, target.value] : [account];
    if (selected.some(id => id != null && !postingAccount(f.book, id)))
      throw Error(template ? "模板账户不可用，请重新选择" : "账户不可用，请重新选择");
  }
  if (transfer) {
    if (source.value === undefined || target.value === undefined)
      throw Error(optionalTransfer ? "请分别选择账户或未指定账户" : "请选择转出和转入账户");
    if ((!optionalTransfer && (!source.value || !target.value)) ||
        (source.value !== null && source.value === target.value))
      throw Error("请选择不同的转出和转入账户");
  }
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
    ...(groupEntry ? {assetGroupEntry:groupEntry} : {}),
  };
  if(!account && (!transfer || target.value === null) && !editing && !currencies.value.includes(data.currency)) throw Error("请在货币和汇率中启用记账货币");
  if(hasPair.value && rate.value) Object.assign(data,{confirmedRate:rate.value,rateTarget:targetCode.value});
  else if(editing && seed.original.confirmedRate) data.confirmedRate=null;
  if (transfer) {
    data.to = target.value;
    if (cross.value) {
      const signed = editing && Number(seed.received) < 0 && f.received.startsWith("-");
      data.received = editing && f.received === seed.received ? seed.received
        : signed ? "-" + moneyField(f.received.slice(1), true) : moneyField(f.received, true);
    }
    if (billRepayment) {
      const [whole, fraction = ""] = (data.received ?? data.amount).split(".");
      const cents = BigInt(whole + fraction.padEnd(2, "0"));
      if (cents > BigInt(billRepayment.maximum)) throw Error("还款不能超过该账单剩余应还");
      if (f.date !== today()) throw Error("本期还款仅可记录今天；补记请使用普通还款");
      data.assetBillRepayment = {month:billRepayment.month, current:billRepayment.current};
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
    if (!again || billRepayment) {
      emit("close");
      return;
    }
    if (editing) {
      emit("fresh");
      return;
    }
    tagVersion.value = tagCatalog(f.book).version;
    const retainUnassignedSource = mode.value === "transfer" && source.value === null;
    const retainUnassignedTarget = mode.value === "transfer" && target.value === null;
    const previousCurrency = sourceCode.value;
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
    f.currency=retainUnassignedSource && retainUnassignedTarget ? previousCurrency : draftCurrency(seed.account);
    if(s.accounts.find(a=>a.id===seed.account)?.currency!==f.currency) f.account=null;
    manual.value=false;
    rate.value=groupEntry ? "" : quotes.value[sourceCode.value]?.rate || "";
    accountManual.value=seed.account!=null;
    suggest();
    source.value=retainUnassignedSource ? null : assetEntry ? seed.account : undefined;
    target.value=retainUnassignedTarget ? null : entryTarget;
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
    <EntryPicker v-if="tool" :tool="tool" :draft="{...f, account:tool==='转出账户'?source:tool==='转入账户'?target:f.account}" :files="files" :owner="owner" :existing="committed || (editing?seed.id:undefined)" :other="tool==='转出账户'?target:tool==='转入账户'?source:undefined" :unassigned-transfer="optionalTransfer" :foreign-payer-members="groupRepayment && tool === '转出账户' ? groupEntry?.members : undefined" @close="closeTool()" @apply="closeTool"/>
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
            :disabled="locked || ((editing || lockedRepayment) && mode !== m)"
            @click="switchMode(m)"
          >
            {{ names[editing && m === mode ? seed.operation : m] }}
          </button>
        </div>
        <button v-if="!template && !billRepayment && !seed.billDetail" class="entry-again" :disabled="busy" @click="save(true)">
          保存再记
        </button>
      </header>
      <main class="entry-scroll" :inert="locked">
        <InlineFormPanel v-if="panel" :title="panel" @collapse="hidePanel">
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
        </InlineFormPanel>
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
              ><button aria-label="转出账户" :disabled="!!groupEntry && !groupRepayment" @click="openPanel('转出账户')"><AccountBadge v-if="outgoingAccount" :account="outgoingAccount" />{{outgoingAccount?.name || (source === null && optionalTransfer ? '未指定账户' : '请选择转出账户')}}<small v-if="groupEntry && outgoingAccount"> {{ outgoingAccount.currency }}</small></button></label
            ><button
              aria-label="交换账户"
              :disabled="!!groupEntry || !!billRepayment || source === undefined || target === undefined"
              @click="[source, target] = [target, source]"
            >
              <Icon name="transfer" :size="20" /></button
            ><label
              ><button aria-label="转入账户" :disabled="lockedRepayment" @click="openPanel('转入账户')"><AccountBadge v-if="incomingAccount" :account="incomingAccount" />{{incomingAccount?.name || (target === null && optionalTransfer ? '未指定账户' : '请选择转入账户')}}<small v-if="groupEntry && incomingAccount"> {{ incomingAccount.currency }}</small></button></label
            >
          </div>
          <output v-if="source || target">{{ transferTitle }}</output>
          <label v-if="cross" class="entry-received"
            >对方实收（{{
              s.accounts.find((a) => a.id === target)?.currency
            }}）<input ref="detailReceivedField" v-model="f.received" @input="changeReceived" inputmode="decimal" /><AmountCalculator v-model="f.received" :signed="editing && Number(seed.received)<0" @update:modelValue="changeReceived"/></label
        ></template>
      </main>
      <div v-if="mode==='transfer' ? optionalTransfer && source === null && target === null : !f.account" class="entry-fx"><label>记账币种<CurrencyField ref="detailCurrencyField" label="记账币种" v-model="f.currency" :choices="[...new Set([...currencies,...(editing && seed.currency ? [seed.currency] : [])])]" /></label></div>
      <div v-if="hasPair" class="entry-fx"><label>本笔汇率（{{sourceCode}} → {{targetCode}}）<input ref="detailRateField" v-model="rate" maxlength="23" @input="manual=true" inputmode="decimal" placeholder="未设置"/><AmountCalculator v-model="rate" rate="fx" @update:modelValue="manual=true"/></label><small>{{quoteError || (rate ? '保存即确认本笔汇率' : '未确认汇率')}} {{!manual ? quotes[sourceCode]?.date : ''}}</small></div>
      <p v-if="message" class="entry-error" role="alert">{{ message }}</p>
      <div :class="savingTemplate ? 'entry-toolstrip' : 'entry-toolbar'">
        <nav class="entry-chips" :class="{compact:prefs.entryOptionsStyle==='compact'}" aria-label="交易选项">
          <span v-for="chip in chips" :key="chip" class="entry-chip">
            <button
              :disabled="(chip==='账户' && !!groupEntry) || (chip==='标签' && !tagCatalog(f.book).enabled) || busy || (!!committed && chip!=='图片') || (editing && (chip === '报销' || (chip === '手续费' && seed.operation === 'repayment')))"
              @click="openPanel(chip)"
              :aria-label="chip"
              :aria-pressed="chip === '报销' ? claim : undefined"
            >
              <AccountBadge v-if="chip === '账户' && selectedAccount" :account="selectedAccount" />
              <i v-else-if="chip === '报销'" class="entry-claim" :class="{ checked: claim }" aria-hidden="true"></i>
              <svg v-else-if="chip === '位置'" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path fill="currentColor" d="M1 7 15 1 9 15 8 8Z"/>
              </svg>
              <Icon v-else :name="chipIcons[chip]" :size="16" />
              <span class="entry-chip-label">{{ chip === "账户" ? (selectedAccount?.name || "无账户") + (groupEntry ? ` · ${groupEntry.currency}` : "")
                : chip === "位置" && f.location?.label ? f.location.label : chip }}</span>
              <span v-if="
                (chip === '图片' && files.length) ||
                (chip === '标记' && (f.excludeBudget || f.excludeStats)) ||
                (chip === '位置' && f.location && !f.location.label) ||
                (chip === '标签' && f.tags.length) ||
                (chip === '优惠' && Number(f.discount)) ||
                (chip === '手续费' && Number(fees[mode]))
              ">•</span>
            </button>
            <button v-if="chip === '账户' && selectedAccount && !savingTemplate && !groupEntry" aria-label="清除所选账户"
              class="entry-clear" :disabled="locked" @click="clearAccount">
              <Icon name="close" :size="16" />
            </button>
          </span>
        </nav>
        <button :disabled="locked" :aria-label="savingTemplate ? '模板设置' : '记账设置'" @click="openPanel('设置')">
          <Icon name="settings" :size="24"/>
        </button>
      </div>
      <div class="entry-card">
        <div class="entry-money" :class="{ condensed: !savingTemplate && appearance.font === 'DIN' }"><span>{{ moneySymbol }}</span>
          <input
            ref="detailAmountField" aria-label="金额"
            v-model="expression"
            inputmode="none"
            maxlength="96"
            :placeholder="savingTemplate ? '0.00' : '0.' + '0'.repeat(prefs.minimumDecimals)"
            :disabled="locked"
            @input="
              expression = expression
                .replaceAll('*', '×')
                .replaceAll('/', '÷')
                .replaceAll('-', '−')
            "
            @keydown.enter="submitExpression"
          />
        </div>
        <div><span v-if="savingTemplate" class="template-clock"><Icon name="clock" :size="15"/>{{f.time}}</span><input v-else-if="prefs.entryTimeStyle==='compact'" aria-label="交易时间" type="datetime-local" :step="1" v-model="compactDate" :disabled="locked"/><button v-else
            aria-label="交易时间"
            :disabled="locked"
            @click="openPanel('交易时间')"
          >
            <Icon name="clock" :size="16" />{{ clockLabel }}
          </button>
          <input
            ref="detailNoteField" aria-label="备注" :list="notes.length ? 'entry-local-notes' : undefined"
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
      <NumericKeypad embedded :disabled="locked" :finish-disabled="busy"
        :finish-label="savingTemplate ? '保存模板' : '完成'" @press="press" :finish="() => save(false)">
        <template v-if="savingTemplate">保存<br/>模板</template><template v-else>完成</template>
      </NumericKeypad>
    </section>
  </div>
</template>
