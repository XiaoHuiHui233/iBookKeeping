<script setup lang="ts">
import { afterNumericPop } from "./useRulePicker";
import { isCurrencyReturn } from "./surfaces/dialog";
import CurrencyField from "./CurrencyField.vue";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import RuleCurrencySheet from "./RuleCurrencySheet.vue";
import AccountBadge from "./AccountBadge.vue";
import { useFormSurface } from "./surfaces/useFormSurface";
import AmountCalculator from "./AmountCalculator.vue";
import { billClock, fractionDigits } from "./store";
import { describe } from "./currencyCatalog";
import {available} from './categoryCatalog'
import LedgerCategory from "./LedgerCategory.vue";
import { phoneSavingTitles, usePhoneSavingsWidth } from "./savingTitles";
import SavingForm from "./SavingForm.vue";
import EntrySheet from "./EntrySheet.vue";
import Icon from "./Icon.vue";
import {loanIcons,bookAccounts,preferences} from "./assetPreferences";
import catalogs from "./bankCatalogs.json";
import { accountGroups } from "./accountTemplates";
import { iconForPlan } from "./iconTokens";
import { randomUUID } from "./uuid";
import {
  reactive,
  ref,
  computed,
  watch,
  onBeforeUnmount,
  onMounted,
  nextTick,
} from "vue";
import {
  selectableBooks,
  s,
  book,
  day,
  currency,
  error,
  api,
  write,
  names,
  fmt,
  acct,
  type Row,
  currencies,
} from "./store";
const props = defineProps<{ action: string; seed: Row; owner: number; scopedAsset?: boolean }>(),
  emit = defineEmits(["close", "fresh", "templateSaved"]);
const scopedAsset = props.scopedAsset;
const { fixedLoanKind, presentationLogo, ...initialSeed } = props.seed;
const f = reactive<Row>({
  date: day.value,
  book: book.value,
  currency: currencies.value.includes(currency.value) ? currency.value : currencies.value[0] || "",
  account: props.action==="entry" ? undefined : bookAccounts(book.value,true)[0]?.id,
  to: bookAccounts(book.value,true)[1]?.id,
  operation: props.action === "entry" ? undefined : "expense",
  name: "",
  amount: "",
  received: "",
  category: available(book.value,"expense")[0]?.[0],
  note: "",
  tags: [],
  kind: "钱包",
  included: true,
  visible: true,
  release: true,
  backfill: true,
  time:
    ["entry", "refund", "postTemplate", "saveTemplate"].includes(props.action)
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: props.action === "saveTemplate" ? undefined : "Asia/Shanghai",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date())
      : "00:00",
  timezone: "Asia/Shanghai",
  period: "month",
  count: 3,
  mode: "purchase",
  interest: "0",
  initial: "0",
  target: "",
  end: day.value,
  ...initialSeed,
});
const phoneWidth = props.action === "saving" && usePhoneSavingsWidth();
// Keep the active form and its validation together when the device rotates.
const phoneSaving = ref(Boolean(phoneWidth && phoneWidth.value));
const planHelp = ref<HTMLDialogElement>();
if (phoneSaving.value) {
  if (f.kind === "fixed") {
    f.period = props.seed.period ?? "week";
    f.count = props.seed.count ?? 1;
  }
  if (f.kind !== "flexible") {
    f.recordTransfer = props.seed.recordTransfer ?? true;
    f.account = props.seed.account ?? "";
    f.to = props.seed.to ?? "";
  } else if (!props.seed.end) {
    const end = new Date(f.date + "T00:00:00Z");
    const month = end.getUTCMonth();
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    if (end.getUTCMonth() !== month) end.setUTCDate(0);
    f.end = end.toISOString().slice(0, 10);
    f.endClock = new Intl.DateTimeFormat("en-GB", {
      timeZone: f.timezone, hour: "2-digit", minute: "2-digit",
    }).format(new Date());
  }
}
const refundTime = computed({
  get: () => f.date + "T" + f.time,
  set: (value: string) => { [f.date, f.time] = value.split("T"); },
});
const savingFields = ref<InstanceType<typeof SavingForm>>();
const preview = ref<Row | null>(null),
  saving = ref(false),
  key = ref(randomUUID());
watch(
  f,
  () => {
    preview.value = null;
    key.value = randomUUID();
  },
  { deep: true, flush: "sync" },
);
const title: Record<string, string> = {
  refund: "退款",
  editAccount: "编辑账户",
  book: "新建账本",
  account: "添加账户",
  saving: "新建存钱计划",
  settle: "确认到账",
  checkin: "存钱打卡",
  budget: "月度预算",
  adjust: "调整余额",
};
const needAccount = computed(() =>
  ["refund", "settle", "adjust"].includes(
    props.action,
  ) && !(props.scopedAsset && props.action === "adjust"),
);
const choosing = ref(props.action === "account" && !props.seed.loan);
const backButton = ref<HTMLButtonElement>();
const page = useFormSurface(keyboard, backButton);
const previewPanel = ref<HTMLElement>();
const origin = document.activeElement as HTMLElement | null;
const templates = accountGroups.flatMap(group => group.items);
const selected = ref(templates.find(item => item.kind === f.kind) ?? templates[0]);
if (props.action === "account" && !f.name) f.name = selected.value.name;
const accountEditor = ["account", "editAccount"].includes(props.action);
const subtype = computed(() => props.action === "editAccount" ? f.subtype : selected.value.name);
const displayFields = reactive<Row>({...props.seed.accountDisplay});
// The creation wizard retains drafts when the user revisits another preset.
const formDisplay = computed(() => props.action === "editAccount" || ["借入","借出"].includes(f.kind)
  ? displayFields : { bank: displayFields.bank });
const openingDebt = ref("");
watch([displayFields, openingDebt], () => { key.value = randomUUID(); }, {deep:true, flush:"sync"});
let pickerScroll = 0;
const directory = ref(false);
const search = ref("");
const bankIndex = ref(-1);
let bankScroll = 0;
let defaultName = selected.value.name;
const groups = computed(() => selected.value.name === "信用卡" ? catalogs.credit : catalogs.savings);
const filteredBanks = computed(() => {
  const query = search.value.trim().toLowerCase();
  let position = 0;
  return groups.value.map(group => ({
    title: group.title,
    rows: group.rows.map(name => ({name, position: position++}))
      .filter(row => row.name.toLowerCase().includes(query)),
  })).filter(group => group.rows.length);
});
function setDefaultName(name: string) {
  if (!f.name || f.name === defaultName) f.name = name;
  defaultName = name;
}
const debit = computed(() => props.action === "account" && selected.value.name === "储蓄卡" && !choosing.value);
const changingType = ref(false);
const changingBank = ref(false);
const bankButton = ref<HTMLButtonElement>();
const fieldDialog = ref<HTMLDialogElement>();
type DebitField = "note" | "amount" | "currency";
const activeSheet = ref<Exclude<DebitField, "note">>();
const pointerSheet = ref(false);
const draft = ref("");
let trigger: HTMLElement | null = null;
function openField(key: DebitField, event: Event) {
  trigger = event.currentTarget as HTMLElement;
  if (key === "note") {
    draft.value = f.note;
    nextTick(() => fieldDialog.value?.showModal());
  } else {
    pointerSheet.value = event instanceof MouseEvent && event.detail > 0;
    activeSheet.value = key;
  }
}
function closeSheet() {
  activeSheet.value = undefined;
  nextTick(() => trigger?.focus({ preventScroll: true }));
}
function validAmount(value: string, code: string) {
  return /^[+-]?(?:[0-9]{1,12}(?:[.][0-9]{0,2})?|[.][0-9]{1,2})$/.test(value)
    && (fractionDigits(code) !== 0 || Number.isInteger(Number(value)));
}
function currencyError(code: string) {
  if (!f.amount || validAmount(f.amount, code)) return "";
  return fractionDigits(code) ? "金额格式无效，最多两位小数" : code + " 金额须为整数";
}
function confirmNote() {
  f.note = draft.value;
  fieldDialog.value?.close();
}
function changeBank() {
  changingBank.value = true;
  search.value = "";
  directory.value = choosing.value = true;
}
function pickBank(row: {name: string; position: number}) {
  bankScroll = page.value?.scrollTop ?? 0;
  bankIndex.value = row.position;
  if (selected.value.name !== "储蓄卡") setDefaultName(row.name);
  changingBank.value = false;
  displayFields.bank = row.name;
  directory.value = false;
  choosing.value = false;
}
function jumpToGroup(index: number) {
  page.value?.querySelectorAll(".bank-section")[index]?.scrollIntoView({block:"start"});
}
const tones: Record<string, string> = {
  钱包: "#ba8546",
  银行: "#527dc1",
  交通卡: "#558b7d",
  信贷: "#9166ab",
  借入: "#bb6759",
  借出: "#518f82",
  flexible: "#5995cf",
  fixed: "#bb7366",
  "52-week": "#698e79",
  "365-day": "#9b8253",
};
const pageTitle = computed(() =>
  choosing.value
    ? directory.value ? selected.value.name : "选择类型"
    : props.action === "saving"
      ? names[f.kind] + "存钱法"
      : fixedLoanKind ? `新增${f.kind}账户` : title[props.action],
);
const saveLabel = computed(() =>
  props.action === "saving" && !preview.value
    ? "预览"
    : "保存",
);
function choose(item: typeof templates[number]) {
  if (changingType.value) {
    changingType.value = false;
    if (item.name === selected.value.name) {
      choosing.value = false;
      return;
    }
  }
  pickerScroll = page.value?.scrollTop ?? 0;
  search.value = "";
  bankIndex.value = -1;
  bankScroll = 0;
  setDefaultName(item.name === "储蓄卡" ? "" : item.name);
  selected.value = item;
  f.kind = item.kind;
  if (["储蓄卡","信用卡"].includes(item.name)) {
    directory.value = true;
    return;
  }
  choosing.value = false;
}
function back() {
  if (props.action === "refund" && saving.value) return;
  if (activeSheet.value) closeSheet();
  else if (fieldDialog.value?.open) fieldDialog.value.close();
  else if (changingType.value) changingType.value = choosing.value = false;
  else if (changingBank.value) {
    changingBank.value = directory.value = choosing.value = false;
  } else if (directory.value) directory.value = false;
  else if (props.action === "account" && !choosing.value && !fixedLoanKind) {
    directory.value = bankIndex.value >= 0;
    choosing.value = true;
  } else emit("close");
}
watch([choosing, directory], async () => {
  await nextTick();
  page.value?.scrollTo(0, directory.value ? bankScroll : choosing.value ? pickerScroll : 0);
  const target = directory.value
    ? page.value?.querySelector<HTMLElement>('[data-position="' + bankIndex.value + '"]') ?? backButton.value
    : choosing.value ? page.value?.querySelector<HTMLElement>('[data-template="' + selected.value.name + '"]') : debit.value ? bankButton.value : backButton.value;
  target?.focus({ preventScroll: true });
});
watch(preview, async (value) => {
  if (value) {
    await nextTick();
    previewPanel.value?.focus();
  }
});
function keyboard(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    back();
  }
}
// Keep browser Back in the open account flow while preserving its live draft.
const entryUrl = location.href;
const historyToken = randomUUID();
function armHistory() {
  history.pushState({...history.state, accountEditor: historyToken}, "", entryUrl);
}
function browserBack(event: PopStateEvent) {
  if (document.querySelector("dialog.amount-sheet[open]")) return;
  if (isCurrencyReturn(event)) return;
  if (location.href !== entryUrl || event.state?.accountEditor === historyToken) return;
  event.stopImmediatePropagation();
  if (props.action === "account" && !fixedLoanKind && (!choosing.value || directory.value || changingType.value)) armHistory();
  back();
}
onMounted(() => {
  if (!accountEditor || scopedAsset) return;
  armHistory();
  window.addEventListener("popstate", browserBack, true);
});
onBeforeUnmount(() => {
  window.removeEventListener("popstate", browserBack, true);
  if (accountEditor && !scopedAsset) afterNumericPop(() => {
    if (history.state?.accountEditor === historyToken && location.href === entryUrl) history.back();
  });
  // The hidden-assets dialog restores its specific trigger after reopening.
  if (!scopedAsset) nextTick(() => origin?.focus());
});
async function submit() {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    const action = props.action;
    if (savingFields.value && !savingFields.value.validate()) return;
    if (
      action === "saving" &&
      !preview.value
    ) {
      const requestedKey = key.value;
      const result = await api("preview", { action, data: f });
      if (requestedKey === key.value) preview.value = result;
      return;
    }
    const data = { ...f, owner:props.owner } as Row;
    if (action === "account") data.subtype = selected.value.name;
    if (debit.value && !data.amount) delete data.amount;
    if (accountEditor) {
      const fields: Row = { version: 1 };
      const keys = [];
      if (["借出", "借入"].includes(f.kind)) keys.push("icon");
      if (["储蓄卡", "信用卡"].includes(subtype.value)) keys.push("bank");
      if (f.kind === "银行" && subtype.value === "储蓄卡" && displayFields.selectable === false) fields.selectable = false;
      if (f.kind === "信贷") keys.push("statementDay", "repaymentDay", "reminderTime");
      if (subtype.value === "贷款") keys.push("loanRate", "repaymentMethod", "loanTerm");
      for (const field of keys)
        if (displayFields[field] != null && displayFields[field] !== "") fields[field] = displayFields[field];
      if (Object.keys(fields).length > 1 || props.seed.accountDisplay) data.accountDisplay = fields;
      if (action === "account" && f.kind === "信贷")
        data.amount = openingDebt.value.startsWith("-") ? openingDebt.value.slice(1) : openingDebt.value ? "-" + openingDebt.value : "0";
    }
    if (action === "refund") delete data.original;
    delete data.operationLabel;
    delete data.revisions;
    if (["transfer", "repayment"].includes(data.operation)) {
      delete data.category;
      delete data.categoryPath;
    }
    await write(action, data, key.value);
    emit("close");
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <Teleport to="body">
    <EntrySheet v-if="['entry', 'correct','saveTemplate','postTemplate'].includes(action)" :template-action="action" @template-saved="emit('templateSaved',$event)" :editing="action === 'correct'" @fresh="emit('fresh')" :seed="f" :owner="props.owner" @close="emit('close')" />
    <div
      v-else
      ref="page"
      class="editor-page"
      :class="{ 'phone-saving': phoneSaving, 'account-editor': accountEditor, 'debit-page': debit }"
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-title"
    >
      <div class="editor-inner">
        <header class="editor-bar">
          <button
            ref="backButton"
            class="circle"
            type="button"
            aria-label="返回"
            @click="back"
          >
            <Icon name="back" :size="debit ? 26 : 22" />
          </button>
          <h2 id="editor-title">{{ phoneSaving ? phoneSavingTitles[f.kind] : pageTitle }}
            <button v-if="phoneSaving" class="saving-help" type="button" aria-label="计划帮助" @click="planHelp?.showModal()">?</button>
          </h2>
          <button v-if="choosing" type="button" @click="changingBank || changingType ? back() : emit('close')">取消</button>
          <button
            v-if="!choosing"
            class="circle confirm"
            form="ledger-editor-form"
            type="submit"
            :aria-label="saveLabel"
            :title="saveLabel"
            :disabled="saving"
          >
            <svg v-if="debit" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m3.5 13 6 7.5L20.5 4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <Icon v-else name="check" />
          </button>
        </header>
        <dialog v-if="phoneSaving" ref="planHelp" aria-label="计划帮助">
          <h3>{{ phoneSavingTitles[f.kind] }}</h3>
          <p v-if="f.kind==='fixed'">按选定的周期和持续时长，每期存入固定金额。</p>
          <p v-else-if="f.kind==='flexible'">设置起止时间和目标金额，打卡时填写存入金额。</p>
          <p v-else>从首期金额开始，每期增加设定的递增金额，共 {{ f.kind==='52-week' ? '52 周' : '365 天' }}。</p>
          <button type="button" @click="planHelp?.close()">关闭</button>
        </dialog>
        <div v-if="directory" class="bank-directory">
          <input v-model="search" type="search" aria-label="搜索银行" placeholder="搜索银行" />
          <p v-if="!filteredBanks.length" role="status">没有找到银行</p>
          <section v-for="group in filteredBanks" :key="group.title" class="type-group bank-section">
            <h3>{{ group.title }}</h3>
            <div class="editor-group">
              <button v-for="row in group.rows" :key="row.position" class="type-row" :data-bank="row.name" :data-position="row.position" @click="pickBank(row)">
                <AccountBadge :bank="row.name" /><span>{{ row.name }}</span>
              </button>
            </div>
          </section>
          <nav v-if="!search.trim()" class="bank-index" aria-label="银行索引">
            <button v-for="(group,i) in groups" :key="group.title" @click="jumpToGroup(i)">{{ i ? group.title : "🔥" }}</button>
          </nav>
        </div>
        <template v-else-if="choosing">
          <div
            v-for="group in accountGroups"
            :key="group.title"
            class="type-group"
          >
            <h3>{{ group.title }}</h3>
            <div class="editor-group">
              <button
                type="button"
                class="type-row"
                v-for="item in group.items"
                :key="item.name"
                :data-template="item.name"
                @click="choose(item)"
              >
                <AccountBadge :account="{ kind:item.kind, subtype:item.name }" />
                <span>{{ item.name }}</span>
              </button>
            </div>
          </div>
        </template>
        <template v-else-if="debit">
          <form id="ledger-editor-form" class="debit-form" @submit.prevent="submit">
            <section>
              <div class="debit-bank">
                <button ref="bankButton" type="button" @click="changeBank">
                <AccountBadge :bank="displayFields.bank"/><span>{{ displayFields.bank }}</span></button>
                <button type="button" @click="changingType = choosing = true"><span class="tail arrow">储蓄卡</span></button>
              </div>
              <label><span>账户名称</span><input v-model="f.name" aria-label="名称" :placeholder="'如：' + displayFields.bank + '储蓄卡 6688'" required pattern=".*\S.*" maxlength="120"></label>
              <button type="button" @click="openField('note', $event)">账户备注<span class="tail" :class="{ muted: !f.note }">{{ f.note || '点击填写备注（可不填）' }}</span></button>
            </section>
            <section>
              <button type="button" @click="openField('amount', $event)">账户余额<span class="tail arrow" :class="{ muted: !f.amount }">{{ f.amount || '请输入账户余额' }}</span></button>
              <button type="button" @click="openField('currency', $event)">账户币种<span class="tail arrow">{{ describe(f.currency).name }} ({{ f.currency }})</span></button>
              <label>计入总资产<input type="checkbox" role="switch" v-model="f.included"></label>
            </section>
            <section v-if="preferences(f.book).enabled && preferences(f.book).assignBook"><label>归属账本<select v-model="f.assetBook"><option :value="null">所有账本</option><option v-for="b in selectableBooks.filter(b=>action==='account' || b.id===f.book)" :key="b.id" :value="b.id">{{ b.name }}</option></select></label></section>
            <section><label>记账时可被选择<input type="checkbox" role="switch" :checked="displayFields.selectable !== false"
              @change="displayFields.selectable = ($event.target as HTMLInputElement).checked ? undefined : false"></label></section>
            <p v-if="error" role="alert">{{ error }}</p>
          </form>
          <RuleAmountSheet v-if="activeSheet === 'amount'" class="debit-field-sheet"
            :class="{ 'debit-pointer-sheet': pointerSheet }" @keydown.capture="pointerSheet = false"
            title="余额调整" hint="请输入金额" :value="f.amount" :digits="fractionDigits(f.currency)"
            signed allow-zero opening-balance @confirm="f.amount = $event" @close="closeSheet" />
          <RuleCurrencySheet v-if="activeSheet === 'currency'"
            :value="f.currency" :locked="false" :owner="owner" :validate="currencyError"
            @confirm="f.currency = $event" @close="closeSheet" />
          <dialog ref="fieldDialog" class="debit-dialog" aria-label="账户备注" @close="trigger?.focus({preventScroll:true})">
            <form @submit.prevent="confirmNote">
              <label>账户备注<textarea v-model="draft" autofocus></textarea></label>
              <button type="button" @click="fieldDialog?.close()">取消</button><button>确定</button>
            </form>
          </dialog>
        </template>
        <form v-else-if="action === 'refund'" id="ledger-editor-form" class="refund-form" @submit.prevent="submit">
          <section class="refund-source editor-group">
            <LedgerCategory :event="seed.original">
              <small>{{ seed.original.date }} {{ billClock(seed.original.time) }} · {{ seed.original.note }}</small>
              <small v-if="seed.original.postingLabels?.includes('自动')"><span class="posting-label">自动</span></small>
            </LedgerCategory>
            <span>{{ fmt(-seed.original.expense) }} {{ f.currency }}
              <small>{{ seed.original.postings.length ? acct(seed.original.postings[0][0]) : '无账户' }}</small>
            </span>
          </section>
          <div class="refund-fields editor-group">
            <label>退款金额<input aria-label="金额" v-model="f.amount" type="number" min="0.01" step="0.01" inputmode="decimal" required :disabled="saving" /><AmountCalculator v-model="f.amount" :disabled="saving"/></label>
            <label>退款时间<input v-model="refundTime" type="datetime-local" :min="seed.original.date + 'T00:00'" required :disabled="saving" /></label>
            <label>存入账户<select v-model="f.account" required :disabled="saving">
              <option v-for="a in bookAccounts(f.book,true).filter(a => a.currency === f.currency)" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select></label>
          </div>
          <div class="refund-note editor-group"><label>退款备注<input v-model="f.note" :disabled="saving" /></label></div>
          <p v-if="error" role="alert">{{ error }}</p>
        </form>
        <form v-else id="ledger-editor-form" @submit.prevent="submit">
          <SavingForm ref="savingFields" v-if="phoneSaving" :f="f" :owner="owner"/>
          <template v-else>
          <div
            v-if="['book', 'saving', 'account', 'editAccount'].includes(action)"
            class="editor-group"
          >
            <label class="name-row">
              <AccountBadge v-if="accountEditor" :account="{ kind:f.kind, subtype, accountDisplay:formDisplay,
                presentationLogo:action === 'editAccount' ? presentationLogo : undefined }" />
              <span
                v-else-if="tones[f.kind] && action !== 'book'"
                class="glyph"
                :style="{ background: tones[f.kind] }"
                ><Icon :name="iconForPlan(f.kind)"
              /></span>
              <span v-else>名称</span><span v-if="accountEditor">账户名称</span>
              <input
                v-model.trim="f.name"
                aria-label="名称"
                :placeholder="action === 'saving' ? '计划名称' : '名称'"
                required
              />
            </label>
            <label v-if="accountEditor">账户备注<input v-model="f.note" /></label>
          </div>
          <div class="editor-group">
            <button
              v-if="action === 'account' && !fixedLoanKind"
              type="button"
              class="kind-row"
              @click="back"
            >
              账户类型<span>{{ selected.title }} · {{ selected.name }}　›</span>
            </button>
            <p v-if="accountEditor && displayFields.bank && ['储蓄卡','信用卡'].includes(subtype)">{{ displayFields.bank }}</p>
            <label v-if="action !== 'book' && !accountEditor"
              >{{ action === "saving" ? "开始日期" : "日期"
              }}<input type="date" v-model="f.date" required
            /></label>
            <p v-if="scopedAsset && action === 'adjust'">{{ acct(f.account) }} · {{ f.currency }}</p>
            <label v-if="needAccount"
              >资金账户<select v-model="f.account" required>
                <option v-for="a in bookAccounts(f.book,true)" :value="a.id">
                  {{ a.name }} · {{ a.currency }}
                </option>
              </select></label
            >
            <label v-if="accountEditor && ['借出','借入'].includes(f.kind)">图标<select v-model="displayFields.icon" aria-label="图标">
              <option :value="undefined">默认</option><option v-for="(label,key) in loanIcons" :key="key" :value="key">{{ label }}</option>
            </select></label>
            <label v-if="accountEditor && preferences(f.book).enabled && preferences(f.book).assignBook">归属账本<select v-model="f.assetBook"><option :value="null">所有账本</option><option v-for="b in selectableBooks.filter(b=>action==='account' || b.id===f.book)" :key="b.id" :value="b.id">{{ b.name }}</option></select></label>

            <label v-if="action === 'account' && f.kind === '信贷'">{{ subtype === "贷款" ? "贷款金额" : "欠款" }}<input v-model="openingDebt" inputmode="decimal" pattern="-?[0-9]+([.][0-9]+)?" placeholder="0.00" /></label>
            <label v-if="action === 'account' && f.kind === '信贷'"
              >信用额度<input v-model="f.limit" inputmode="decimal" /><AmountCalculator v-model="f.limit"/></label
            >
            <template v-if="accountEditor && f.kind === '信贷'">
              <template v-if="subtype === '贷款'">
                <label>利率<input v-model.trim="displayFields.loanRate" maxlength="120" /></label>
                <label>还款方式<input v-model.trim="displayFields.repaymentMethod" maxlength="120" /></label>
                <label>贷款期<input v-model.trim="displayFields.loanTerm" maxlength="120" /></label>
              </template>
              <label v-else>账单日<input v-model.number="displayFields.statementDay" type="number" min="1" max="31" /></label>
              <label>还款日期<input v-model.number="displayFields.repaymentDay" type="number" min="1" max="31" /></label>
              <label>提醒时间（仅记录）<input type="time" v-model="displayFields.reminderTime" /></label>
            </template>
            <label
              v-if="
                ![
                  'book',
                  'editAccount',
                ].includes(action) &&
                !(action === 'account' && f.kind === '信贷') && !(action === 'saving' && f.kind === 'flexible')
              "
              >{{
                action === "account"
                  ? f.kind === "借出" || f.kind === "借入" ? f.kind + "金额" : "账户余额"
                  : action === "adjust"
                    ? "调整后余额"
                    : action === "saving"
                      ? f.kind === "fixed"
                        ? "每期金额"
                        : "首期金额"
                      : "金额"
              }}<input
                v-model="f.amount"
                required
                inputmode="decimal"
                placeholder="0.00"
            /><AmountCalculator v-model="f.amount" :signed="['adjust','account'].includes(action)" :disabled="saving"/></label>
            <label
              v-if="
                ['account', 'saving', 'budget'].includes(action)
              "
              >币种<CurrencyField label="币种" v-model="f.currency" :choices="currencies" /></label
            >
            <label v-if="action === 'account'">期初日期<input type="date" v-model="f.date" required /></label>
            <p v-if="action === 'editAccount'">币种 {{ f.currency }}</p>
            <label
              v-if="
                action === 'saving' && f.kind === 'fixed'
              "
              >周期<select v-model="f.period">
                <option value="day">每天</option>
                <option value="week">每周</option>
                <option value="month">每月</option>
                <option value="year">每年</option>
              </select></label
            >
            <label
              v-if="
                (action === 'saving' && f.kind === 'fixed')
              "
              >期数<input type="number" v-model.number="f.count" required
            /></label>
            <template v-if="action === 'saving'">
              <label>已有积累<input inputmode="decimal" v-model="f.initial" required /><AmountCalculator v-model="f.initial"/></label
              ><template v-if="f.kind === 'flexible'"
                ><label>目标金额<input inputmode="decimal" v-model="f.target" required /><AmountCalculator v-model="f.target"/></label
                ><label
                  >结束日期<input type="date" v-model="f.end" required /></label
              ></template>
              <p v-if="['52-week', '365-day'].includes(f.kind)">
                {{
                  f.kind === "52-week"
                    ? "连续 52 周，每周比上周多存一个首期金额。"
                    : "连续 365 天，每天比前一天多存一个首期金额。"
                }}
              </p></template
            >
            <label v-if="action === 'settle'"
              ><input
                type="checkbox"
                v-model="f.close"
              />少报直接结清，差额自担</label
            >
            <label v-if="action === 'checkin'"
              >关联已有转账<select v-model="f.event">
                <option :value="undefined">{{ s.savings.find(plan => plan.id === f.id)?.parameters?.recordTransfer ? "按计划账户记录转账" : "仅记录进度" }}</option>
                <option
                  v-for="e in s.events.filter((e) => e.kind === 'transfer')"
                  :value="e.id"
                >
                  {{ e.date }} {{ acct(e.postings[1][0]) }} +{{
                    fmt(e.postings[1][1])
                  }}
                </option>
              </select></label
            >
          </div>
          <div
            v-if="['account', 'editAccount'].includes(action)"
            class="editor-group"
          >
            <label
              ><input type="checkbox" v-model="f.included" />计入总资产</label
            >
            <label><input type="checkbox" v-model="f.visible" />显示账户</label>
          </div>
          </template>
          <section
            ref="previewPanel"
            class="editor-preview"
            v-if="preview"
            tabindex="-1"
          >
            <h3>保存前预览</h3>
            <div v-if="preview.revisions?.at(-1)?.changes?.length">
              <h4>此次影响的已入账流水</h4>
              <p v-for="c in preview.revisions.at(-1).changes">
                #{{ c.event }} · 余额变化 {{ fmt(c.balanceDelta) }} · 支出变化
                {{ fmt(c.expenseDelta) }}
              </p>
            </div>
            <template v-if="preview.rows"
              ><p v-for="r in preview.rows">
                {{ r.date }}　本金 {{ fmt(r.principal) }}　利息
                {{ fmt(r.interest) }}
              </p></template
            >
            <p v-else>
              目标 {{ fmt(preview.target) }} · 截止 {{ preview.end }}
            </p>
          </section>
          <p v-if="error" role="alert" class="editor-error">{{ error }}</p>
          <button v-if="preview" class="preview-save" :disabled="saving">
            确认保存
          </button>
        </form>
      </div>
    </div></Teleport
  >
</template>
<style scoped>
.bank-directory { padding-right: 16px; }
.bank-directory input { width:100%; }
.bank-section { background: transparent; padding:0; margin:0; scroll-margin-top:calc(72px + env(safe-area-inset-top)); }

.bank-index { position:fixed; right:max(8px,calc((100vw - 640px)/2)); top:50%; transform:translateY(-50%); display:grid; max-height:75dvh; overflow:auto; z-index:2; }
.bank-index button { color:#0091ff; border:0; background:transparent; min-height:0; font-size:11px; line-height:1.2; padding:1px 5px; }
:global(html[data-theme="dark"]) .bank-section .editor-group { background:#1c1c1c; }
:global(html[data-theme="dark"]) .bank-section { --line:#2b2b2b; }
.phone-saving .editor-inner {padding-top:max(40px,env(safe-area-inset-top))}
.phone-saving .editor-bar {margin-bottom:16px}

.editor-page {
  position: fixed;
  inset: 0;
  z-index: 100;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--bg, #111);
  color: var(--text, #f4f4f4);
  color-scheme: inherit;
  font:
    16px/1.4 -apple-system,
    BlinkMacSystemFont,
    "PingFang SC",
    system-ui,
    sans-serif;
}
.editor-inner {
  max-width: 640px;
  margin: auto;
  padding: 0 16px max(36px, env(safe-area-inset-bottom));
}
.editor-bar {
  position: sticky;
  top: 0;
  z-index: 1;
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  gap: 6px;
  background: var(--bg, #111);
  padding: 14px 0;
}
.editor-bar h2 {
  text-align: center;
  font-weight: 600;
  line-height: 1.2;
  font-size: 17px;
  letter-spacing: 0;
  margin: 0;
}
.editor-page .circle {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  min-height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--cell, #232323);
  color: var(--text, #f4f4f4);
}
.editor-page .confirm {
  background: var(--blue, #3f8ef7);
  color: light-dark(var(--text), white);
  justify-self: end;
}
.account-editor .editor-inner {
  padding-inline: max(18px, env(safe-area-inset-left)) max(18px, env(safe-area-inset-right));
}
.account-editor .editor-bar > button { white-space:nowrap; padding-inline:0; }
.account-editor .editor-bar { padding-top: calc(14px + env(safe-area-inset-top)); }
.account-editor form .editor-group { margin: 20px 0; }
.account-editor .editor-group .type-row { min-height: 60px; scroll-margin-top: calc(70px + env(safe-area-inset-top)); }
.account-editor .editor-group .type-row { gap:10px; font-weight:600; }
.account-editor .type-row:last-child { border-bottom: 0; }
.account-editor .type-row:focus-visible { outline: 2px solid var(--blue); outline-offset: -3px; }
.type-group h3 {
  margin: 18px 0 9px;
  color: var(--muted, #999);
  font-size: 13px;
  font-weight: 500;
}
.editor-group,
.editor-preview {
  background: var(--card, #1c1c1c);
  border: 0;
  border-radius: 20px;
  padding: 0 15px;
  margin: 12px 0;
  overflow: hidden;
}
.type-group .editor-group {
  border-radius:30px; padding-right:0;
  margin-top: 0;
}
.editor-group > label,
.editor-group .type-row,
.editor-group .kind-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 52px;
  margin: 0;
  padding: 6px 0;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--line, #292929);
  border-radius: 0;
  font-size: 15px;
}
.editor-group > :last-child {
  border-bottom: 0;
}
.editor-group button {
  color: inherit;
}
.editor-group .type-row,
.editor-group .kind-row {
  width: 100%;
  text-align: left;
}
.type-row span:nth-child(2) {
  flex: 1;
}
.type-row > svg,
.kind-row span {
  color: var(--muted, #999);
}
.glyph {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 50%;
  color: light-dark(var(--text), white);
}
.editor-group label input:not([type="checkbox"]),
.editor-group label select {
  flex: 1;
  width: 0;
  min-width: 0;
  margin: 0;
  text-align: right;
  color: var(--text, #eee);
  background: transparent;
  border: 0;
  padding: 6px 0;
  min-height: 40px;
  border-radius: 4px;
  font: inherit;
}
.editor-group label select {
  appearance: none;
  padding-right: 17px;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='m4 2 4 4-4 4' fill='none' stroke='gray' stroke-width='1.5'/%3E%3C/svg%3E")
    right center / 12px no-repeat;
}
.editor-group option {
  direction: ltr;
  background: light-dark(var(--card), #232323);
}
.editor-group label.name-row {
  min-height: 66px;
}
.editor-group label.name-row input:not([type="checkbox"]) {
  text-align: left;
  font-size: 17px;
}
.editor-group > label input[type="checkbox"] {
  appearance: none;
  order: 2;
  position: relative;
  width: 46px;
  height: 28px;
  min-height: 0;
  flex: none;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 20px;
  background: light-dark(var(--line), #424246);
}
.editor-group > label input[type="checkbox"]:checked {
  background: var(--switch, #67cd67);
}
.editor-group > label input[type="checkbox"]::after {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: white;
}
.editor-group > label input[type="checkbox"]:checked::after {
  left: 21px;
}
.editor-group p,
.editor-group > div {
  font-size: 14px;
  color: var(--muted, #999);
  margin: 0;
  padding: 12px 0;
}
.editor-group fieldset {
  border: 0;
  padding: 8px 0;
  margin: 0;
  border-bottom: 1px solid var(--line, #292929);
}
.editor-group fieldset label {
  display: inline-flex;
  align-items: center;
  padding: 4px 8px;
  margin: 2px;
  background: var(--cell, #232323);
  border-radius: 9px;
}
.editor-group fieldset input {
  accent-color: var(--blue, #55b0f9);
}
.editor-group > div button,
.preview-save {
  color: var(--blue, #55b0f9);
  border: 0;
  background: var(--cell, #232323);
  border-radius: 12px;
}
.editor-preview {
  padding: 15px;
  scroll-margin-top: 72px;
}
.editor-preview h3 {
  margin: 0;
}
.preview-save {
  width: 100%;
  min-height: 46px;
}
.editor-error {
  color: var(--coral, #de6d5b);
}
.editor-page :focus-visible {
  outline: 2px solid var(--blue, #55b0f9);
  outline-offset: -2px;
}
.refund-form { display:grid; gap:13px; padding-top:clamp(12px,5.4dvh,46px) }
.refund-form .editor-group { margin:0 }
.refund-source { min-height:84px; display:flex; align-items:center; gap:10px }
.refund-source small { display:block; color:var(--muted); overflow-wrap:anywhere }
.refund-source > span:last-child { text-align:right }
.refund-form .refund-fields { margin-top:1px }
.refund-fields > label { min-height:54px }
.refund-form .refund-note > label { min-height:51px; padding-block:5px }
</style>

<style scoped>
.saving-help { border-radius: 50%; background: var(--blue); color: white; font-size: 12px; width: 17px; height: 17px; min-height: 0; padding: 0; vertical-align: middle; }
</style>

<style scoped>
.debit-page {
  -webkit-tap-highlight-color:transparent;
  --page-fill: light-dark(var(--bg), #111);
  background: var(--page-fill);
  color: light-dark(var(--text), white);
  height: 100dvh;
}
.debit-page .editor-inner {padding-inline:max(16px,env(safe-area-inset-left)) max(16px,env(safe-area-inset-right))}
.debit-page .editor-bar {background:var(--page-fill);padding-block:max(7px,env(safe-area-inset-top)) 20px}
.debit-page .circle {width:44px;height:44px;background:light-dark(var(--cell),#2f2f2f)}
.debit-page .circle.confirm {background:#0391fe;color:white}
.debit-form {display:grid;gap:15px}
.debit-form section {background:light-dark(var(--card),#1c1c1c);border-radius:26px;overflow:hidden;padding:0 0 0 20px;margin:0}
.debit-form section:first-child {padding-bottom:1px}
.debit-form section > * {
  box-sizing:border-box; display:flex;align-items:center;gap:10px;width:100%;height:55px;
  padding:0 18px 0 0;margin:0;background:transparent;border:0;border-radius:0;
  color:inherit;font:inherit;text-align:left;white-space:nowrap;
}
.debit-form section > * + * {border-top:1px solid light-dark(var(--line),#2b2b2b)}
.debit-form section > .debit-bank {height:64px}
.debit-form .tail,.debit-form input:not([type]) {margin-left:auto;min-width:0;text-overflow:ellipsis;overflow:hidden;font-size:15px}
.debit-form .tail:not(.arrow) {padding-right:2px}
.debit-form .muted,.debit-form input::placeholder {color:light-dark(var(--muted),#4e4e4e);opacity:1}
.debit-form input:not([type]) {margin-block:0;font-size:14px;width:0;flex:1;text-align:right;background:transparent;border:0;padding:0 2px;color:inherit}
.debit-form .tail.muted:not(.arrow) {
  /* Allow the closing full-width parenthesis to hang at the text edge. */
  margin-right:-7px;letter-spacing:-.4px;transform:translateY(1px)
}
.debit-form button:has(.arrow) {padding-right:16px}
.debit-form .tail.muted,.debit-form input::placeholder {font-size:14px}
.debit-form input:not([type]):focus {font-size:16px}
.debit-form .arrow::after {content:"";display:inline-block;width:8px;height:8px;border:solid #666;border-width:2px 2px 0 0;transform:rotate(45deg);margin:0 1px 1px 4px}
.debit-page h2 {font-weight:500}
.debit-form .debit-bank {padding:0;gap:0}
.debit-bank button {display:flex;align-items:center;height:100%;gap:10px;border:0;border-radius:0;padding:0;background:transparent;color:inherit;font:inherit}
.debit-bank button:first-child {flex:1;min-width:0}
.debit-bank button:last-child {padding-inline:8px 16px}
.debit-bank button > span:nth-child(2) {min-width:0;overflow:hidden;text-overflow:ellipsis}
.debit-bank .tail {flex-shrink:0}
.debit-form input[type=checkbox] {appearance:none;position:relative;flex:none;margin:0 0 0 auto;padding:0;width:63px;height:28px;border:none;border-radius:20px;background:#666}
.debit-form input[type=checkbox]:checked {background:#2fd058}
.debit-form input[type=checkbox]::after {content:"";position:absolute;top:2px;left:2px;width:36px;height:24px;background:white;border-radius:16px}
.debit-form input[type=checkbox]:checked::after {left:25px}
.debit-dialog {max-width:min(90vw,360px);border:none;border-radius:18px;background:var(--card);color:inherit;padding:20px}
.debit-dialog label {display:grid;gap:8px;margin-bottom:12px}
.debit-dialog :is(input,select,textarea) {font:inherit;width:100%;min-width:0}
</style>
