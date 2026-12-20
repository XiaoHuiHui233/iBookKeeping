<script setup lang="ts">
import { afterNumericPop } from "./useRulePicker";
import { isCurrencyReturn, showPickerModal } from "./surfaces/dialog";
import CurrencyField from "./CurrencyField.vue";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import RuleCurrencySheet from "./RuleCurrencySheet.vue";
import AccountBadge from "./AccountBadge.vue";
import AccountBalanceField from "./AccountBalanceField.vue";
import CreditAccountFields from "./CreditAccountFields.vue";
import type { CreditGroupConfiguration } from "./creditGroupDetail";
import { useFormSurface } from "./surfaces/useFormSurface";
import AmountCalculator from "./AmountCalculator.vue";
import { billClock, fractionDigits } from "./store";
import { describe } from "./currencyCatalog";
import {available} from './categoryCatalog'
import LedgerCategory from "./LedgerCategory.vue";
import { phoneSavingTitles, usePhoneSavingsWidth } from "./savingTitles";
import { phone } from "./appearance";
import SavingForm from "./SavingForm.vue";
import EntrySheet from "./EntrySheet.vue";
import Icon from "./Icon.vue";
import {accountCreditProfile,accountType,assetLoanView,loanIcons,bookAccounts,preferences} from "./assetPreferences";
import catalogs from "./bankCatalogs.json";
import issuerLogos from "./accountLogoSources.json";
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
  today,
  type Row,
  currencies,
} from "./store";
const props = defineProps<{ action: string; seed: Row; owner: number; scopedAsset?: boolean; archivedAsset?: boolean }>(),
  emit = defineEmits(["close", "fresh", "templateSaved", "creditGroupSaved"]);
const scopedAsset = props.scopedAsset;
const editGroup = props.action === "editCreditGroup";
const groupConfig = editGroup ? props.seed.groupConfig as CreditGroupConfiguration : undefined;
const editAccount = props.action === "editAccount" || editGroup;
const createAccount = props.action === "account";
const accountEditor = createAccount || editAccount;
const { fixedLoanKind, ...initialSeed } = props.seed;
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
  editAccount: "修改账户",
  editCreditGroup: "修改账户",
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
const choosing = ref(createAccount && !props.seed.loan);
const backButton = ref<HTMLButtonElement>();
const page = useFormSurface(keyboard, backButton);
const previewPanel = ref<HTMLElement>();
const origin = document.activeElement as HTMLElement | null;
const collapsedTypes = reactive(new Set<string>());
function toggleTypes(title: string) {
  if (collapsedTypes.has(title)) collapsedTypes.delete(title);
  else collapsedTypes.add(title);
}
const templates = accountGroups.flatMap(group => group.items);
const selected = ref(templates.find(item => item.kind === f.kind && (!f.subtype || item.name === f.subtype)) ?? templates[0]);
if (createAccount && !f.name) f.name = selected.value.name;
if (accountEditor) f.assetBook ??= null;
if (editAccount) {
  f.note = props.seed.note ?? "";
  f.included = groupConfig ? groupConfig.included : props.seed.included !== false;
  f.visible = props.seed.visible !== false;
}
const subtype = computed(() => editAccount ? props.seed.subtype : selected.value.name);
const scheduleKeys = ["statementMode", "statementDay", "repaymentMode", "repaymentDay", "repaymentOffsetDays", "statementIncludesDay"];
const initialDisplay: Row = groupConfig ? {...groupConfig.schedule,
  repaymentReminderMode:groupConfig.repaymentReminderMode, reminderTime:groupConfig.reminderTime ?? ""}
  : {...props.seed.accountDisplay, ...props.seed.readCreditSchedule};
const displayFields = reactive<Row>({...initialDisplay});
const fieldsChanged = (keys: string[]) => keys.some(key => displayFields[key] !== initialDisplay[key]);
const debit = computed(() => f.kind === "银行" && subtype.value === "储蓄卡");
const creditBank = computed(() => ["信用卡", "贷记卡"].includes(subtype.value) &&
  accountCreditProfile(editAccount ? props.seed : {kind: f.kind, subtype: subtype.value}) === "revolving");
const bankType = computed(() => debit.value || creditBank.value);
const canChangeBank = computed(() => !editGroup && bankType.value && !(editAccount && props.seed.presentationLogo));
const groupIssuer = computed(() => {
  if (!editGroup || !creditBank.value) return;
  const members: Row[] = props.seed.groupMembers;
  const known = new Set(members.map(a => issuerLogos.find(logo => logo.id === a.presentationLogo)?.label).filter(Boolean));
  const labels = known.size ? known : new Set(members.map(a => a.accountDisplay?.bank ||
    (a.importedBadge?.type === "bank" ? a.importedBadge.label : undefined)).filter(Boolean));
  if (labels.size === 1) return [...labels][0];
});
const rawBank = computed(() => (bankType.value ? displayFields.bank : undefined) ||
  groupIssuer.value || (editAccount && props.seed.importedBadge?.type === "bank" ? props.seed.importedBadge.label : "") ||
  (editAccount && issuerLogos.find(logo => logo.id === props.seed.presentationLogo)?.label));
const accountBadge = computed(() => ({
  ...(editAccount ? props.seed : {}), kind: f.kind, subtype: subtype.value,
  accountDisplay: { ...displayFields, bank: bankType.value ? displayFields.bank : undefined },
}));
const archived = computed(() => editAccount && (props.archivedAsset || preferences(f.book).archivedAccounts?.includes(props.seed.id)));
const scheduleProfile = computed(() => {
  const profile = accountCreditProfile(editAccount ? props.seed : {kind: f.kind, subtype: subtype.value});
  return profile === "revolving" || profile === "loan" ? profile : undefined;
});
const creditCreate = computed(() => createAccount && !!scheduleProfile.value);
const liabilityIcon = computed(() => ["借出", "借入"].includes(f.kind));
const loanKind = computed(() => liabilityIcon.value && !scheduleProfile.value);
const canSelectForPosting = computed(() => debit.value || !!scheduleProfile.value);
// Wide asset lists and personal loan pages also use the form to hide/show an account.
const showVisibility = computed(() => !editGroup && (createAccount ? !debit.value : !phone.value || loanKind.value));
const assigned = computed(() => { const prefs = preferences(f.book); return !editGroup && prefs.enabled && prefs.assignBook; });
const openingDebt = ref("");
const amountLabel = computed(() => scheduleProfile.value ? "当前欠款" :
  createAccount && loanKind.value ? f.kind + "金额" : "账户余额");
const sheetLabel = computed(() => activeSheet.value === "limit" ? "总额度" : activeSheet.value === "principal" ? "本金" :
  scheduleProfile.value ? "当前欠款" : "余额调整");
type BalanceBasis = { balance: number; date: string; throughToday: boolean };
function currentBalance(): BalanceBasis {
  const date = today();
  const prefs = preferences(f.book);
  const throughToday = !!(prefs.enabled && prefs.throughToday);
  let balance = 0;
  for (const row of s.events) {
    if (row.book !== f.book || (throughToday && row.date > date)) continue;
    for (const [id, delta] of row.postings) if (id === f.id) balance += delta;
  }
  return { balance, date, throughToday };
}
function balanceText(minor: number) {
  const digits = BigInt(Math.abs(minor)).toString().padStart(3, "0");
  return (minor < 0 ? "-" : "") + digits.slice(0, -2) +
    (fractionDigits(f.currency) || minor % 100 ? "." + digits.slice(-2) : "");
}
const balanceBasis = ref(editAccount && !editGroup ? currentBalance() : undefined);
const loanPlan = editAccount && scheduleProfile.value === "loan" ? assetLoanView(props.seed, f.book)?.plan : undefined;
const boundStage = loanPlan?.version === 2 ? loanPlan : undefined;
const stageKeys = ["loanPrincipal", "loanRate", "repaymentMethod", "loanTotalPeriods", "firstRepaymentDate"] as const;
const savedStage = displayFields.loanStageTerms;
const originalStage: Row = !boundStage ? {} : savedStage?.stageKey === boundStage.stage.stageKey
  ? Object.fromEntries(stageKeys.map(key => [key, savedStage[key]]))
  : {loanPrincipal:balanceText(boundStage.principal), loanRate:boundStage.stage.rate, repaymentMethod:boundStage.stage.method,
    loanTotalPeriods:boundStage.totalPeriods, firstRepaymentDate:boundStage.stage.firstRepaymentDate};
const stageTerms = reactive<Row>({...originalStage});
const stageEdited = () => !!boundStage && stageKeys.some(key => originalStage[key] !== stageTerms[key]);

const canAdjust = computed(() => !archived.value && !props.seed.placeholder &&
  !!balanceBasis.value && Number.isSafeInteger(balanceBasis.value.balance));
const targetBalance = ref<{amount: string; time: string}>();
function invertAmount(value: string) {
  if (!Number(value)) return value.replace(/^[+-]/, "");
  return value.startsWith("-") ? value.slice(1) : "-" + value.replace(/^\+/, "");
}
const amountValue = computed(() => {
  if (!editAccount) return creditCreate.value ? openingDebt.value : String(f.amount ?? "");
  const amount = targetBalance.value?.amount ?? (canAdjust.value ? balanceText(balanceBasis.value!.balance) : "");
  return scheduleProfile.value ? invertAmount(amount) : amount;
});
const originalLimit = computed(() => {
  const value = groupConfig ? (groupConfig.limitCny == null ? null : Number(groupConfig.limitCny))
    : props.seed.limit ?? props.seed.readCreditLimit;
  return editAccount && Number.isSafeInteger(value) ? balanceText(value as number) : "";
});
const limitDraft = ref<string>();
const creditAmount = computed(() => scheduleProfile.value === "loan" ? (boundStage ? stageTerms : displayFields).loanPrincipal ?? "" : limitDraft.value ?? originalLimit.value);
function confirmAmount(value: string) {
  if (activeSheet.value === "limit") { limitDraft.value = value; return; }
  if (activeSheet.value === "principal") { (boundStage ? stageTerms : displayFields).loanPrincipal = value; return; }
  if (!editAccount) {
    if (creditCreate.value) openingDebt.value = value;
    else f.amount = value;
    return;
  }
  if (!canAdjust.value || !value) return;
  if (scheduleProfile.value) value = invertAmount(value);
  targetBalance.value = Number(value.replace(".", "")) === balanceBasis.value!.balance ? undefined : {
    amount: value,
    time: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()),
  };
  error.value = "";
}
watch(targetBalance, () => { key.value = randomUUID(); }, {flush:"sync"});
watch([displayFields, stageTerms, openingDebt, limitDraft], () => { key.value = randomUUID(); }, {deep:true, flush:"sync"});
let pickerScroll = 0;
const directory = ref(false);
const search = ref("");
const bankIndex = ref(-1);
let bankScroll = 0;
let defaultName = selected.value.name;
const groups = computed(() => creditBank.value ? catalogs.credit : catalogs.savings);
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
const changingType = ref(false);
const changingBank = ref(false);
const bankButton = ref<HTMLButtonElement>();
const fieldDialog = ref<HTMLDialogElement>();
type AccountField = "note" | "amount" | "currency" | "limit" | "principal";
const activeSheet = ref<Exclude<AccountField, "note">>();
const pointerSheet = ref(false);
const draft = ref("");
let trigger: HTMLElement | null = null;
function openField(key: AccountField, event: Event) {
  trigger = event.currentTarget as HTMLElement;
  if (key === "note") {
    draft.value = f.note;
    nextTick(() => showPickerModal(fieldDialog.value));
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
  if ([amountValue.value, scheduleProfile.value && creditAmount.value].every(value => !value || validAmount(value, code))) return "";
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
  if (createAccount && subtype.value !== "储蓄卡") setDefaultName(row.name);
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
    ? directory.value ? subtype.value : "选择类型"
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
  if ((props.action === "refund" || accountEditor) && saving.value) return;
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
    : choosing.value ? page.value?.querySelector<HTMLElement>('[data-template="' + selected.value.name + '"]') : bankButton.value ?? backButton.value;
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
const hiddenEditorHistory = history.state?.hiddenAssetEditor;
let accountSaved = false;
function armHistory() {
  history.pushState({...history.state, accountEditor: historyToken}, "", entryUrl);
}
function browserBack(event: PopStateEvent) {
  if (document.querySelector("dialog.amount-sheet[open]")) return;
  if (isCurrencyReturn(event)) return;
  if (location.href !== entryUrl || event.state?.accountEditor === historyToken) return;
  const accountSubpage = directory.value || changingType.value || fieldDialog.value?.open;
  const retain = (saving.value && !accountSaved) || accountSubpage || (createAccount && !fixedLoanKind && !choosing.value);
  if (scopedAsset) {
    if (!retain || !hiddenEditorHistory || event.state?.hiddenAssetEditor === hiddenEditorHistory) return;
    event.stopImmediatePropagation();
    history.pushState({...event.state, hiddenAssetEditor: hiddenEditorHistory}, "", entryUrl);
    back();
    return;
  }
  event.stopImmediatePropagation();
  if (retain) armHistory();
  back();
}
onMounted(() => {
  if (!accountEditor) return;
  if (!scopedAsset) armHistory();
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
function accountDisplayPayload() {
  // Leave legacy fields that no longer have a UI (e.g. a loan's old
  // fixed repayment day) intact. They don't drive the new schedules.
  const fields: Row = editAccount ? {version: 1, ...props.seed.accountDisplay} : {version: 1};
  const keys = [];
  if (liabilityIcon.value) keys.push("icon");
  if (bankType.value) keys.push("bank");
  if (canSelectForPosting.value) keys.push("selectable");
  if (scheduleProfile.value) keys.push("repaymentReminder", "repaymentReminderMode", "reminderTime");
  if (scheduleProfile.value === "revolving" && (!editAccount || fieldsChanged(scheduleKeys))) keys.push(...scheduleKeys);
  if (scheduleProfile.value === "loan") {
    if (!boundStage) keys.push(...stageKeys, "loanTerm", "loanPaidPeriods");
    else if (stageEdited()) fields.loanStageTerms = {stageKey:boundStage.stage.stageKey,
      ...Object.fromEntries(stageKeys.filter(key => stageTerms[key] != null && stageTerms[key] !== "")
        .map(key => [key, stageTerms[key]]))};
  }

  for (const key of keys) {
    if (displayFields[key] != null && displayFields[key] !== "") fields[key] = displayFields[key];
    else delete fields[key];
  }
  return fields;
}
function accountEditData() {
  const data: Row = {editVersion: 1, owner: props.owner, book: f.book, id: f.id,
    name: f.name.trim(), note: f.note, included: f.included};
  if (props.archivedAsset) {
    if (f.book !== book.value || !preferences(f.book).archivedAccounts?.includes(f.id)) throw Error("账户已不在当前归档列表中");
    return {...data, included:props.seed.included !== false};
  }
  if (assigned.value && f.assetBook !== (props.seed.assetBook ?? null)) data.assetBook = f.assetBook;
  if (showVisibility.value && !archived.value && f.visible !== (props.seed.visible !== false)) data.visible = f.visible;
  // Keep untouched versioned presentation data out of a name/notes-only write.
  if (stageEdited() || fieldsChanged([...new Set([...Object.keys(initialDisplay), ...Object.keys(displayFields)])]))
    data.accountDisplay = accountDisplayPayload();
  if (scheduleProfile.value === "revolving" && limitDraft.value !== undefined &&
      (Boolean(limitDraft.value) !== Boolean(originalLimit.value) || Number(limitDraft.value) !== Number(originalLimit.value)))
    data.limit = limitDraft.value || null;
  if (targetBalance.value) {
    const basis = balanceBasis.value;
    if (!canAdjust.value || !basis) throw Error("当前账户不能调整余额");
    data.balanceAdjustment = {...targetBalance.value, currency: f.currency,
      expectedBalance: basis.balance, date: basis.date, throughToday: basis.throughToday};
  }
  return data;
}
function groupEditData(): Row | undefined {
  if (!groupConfig || groupConfig.book !== book.value) throw Error("整卡配置已改变，请重新打开账户");
  const changes: Row = {};
  if (f.name.trim() !== groupConfig.name) changes.name = f.name.trim();
  if (f.note !== groupConfig.note) changes.note = f.note;
  if (f.included !== groupConfig.included) changes.included = f.included;
  if (limitDraft.value !== undefined && limitDraft.value !== originalLimit.value) changes.limitCny = limitDraft.value || null;
  if (fieldsChanged(scheduleKeys)) changes.schedule = Object.fromEntries(scheduleKeys.filter(k => displayFields[k] != null)
    .map(k => [k, displayFields[k]]));
  if (fieldsChanged(["repaymentReminderMode"])) changes.repaymentReminderMode = displayFields.repaymentReminderMode;
  if (fieldsChanged(["reminderTime"])) changes.reminderTime = displayFields.reminderTime || null;
  if (!Object.keys(changes).length) return;
  return {...changes, owner:props.owner, book:groupConfig.book, members:groupConfig.members,
    surface:props.seed.groupSurface, revision:groupConfig.revision, editVersion:1};
}
async function submit() {
  if (saving.value || choosing.value || activeSheet.value || fieldDialog.value?.open) return;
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
    if (accountEditor && !f.name.trim()) throw Error("请填写名称");
    const data = editGroup ? groupEditData() : editAccount ? accountEditData() : { ...f, owner:props.owner } as Row;
    if (!data) { emit("close"); return; }
    if (createAccount) {
      data.subtype = subtype.value;
      if (creditCreate.value) data.amount = invertAmount(openingDebt.value || "0");
      else if (!data.amount && !debit.value) throw Error("请填写" + amountLabel.value);
      else if (!data.amount) delete data.amount;
      if (scheduleProfile.value === "revolving" && limitDraft.value) data.limit = limitDraft.value;
      else delete data.limit;
      const fields = accountDisplayPayload();
      if (Object.keys(fields).length > 1 || props.seed.accountDisplay) data.accountDisplay = fields;
    }
    if (action === "refund") delete data.original;
    delete data.operationLabel;
    delete data.revisions;
    if (["transfer", "repayment"].includes(data.operation)) {
      delete data.category;
      delete data.categoryPath;
    }
    await write(action, data, key.value);
    if (editGroup) emit("creditGroupSaved");
    accountSaved = accountEditor;
    emit("close");
  } catch (e) {
    const failure = e as Error & {status?: number; adjustment?: BalanceBasis};
    const updated = failure.adjustment;
    if (editAccount && targetBalance.value && failure.status === 409 && updated &&
        Number.isSafeInteger(updated.balance) && /^\d{4}-\d{2}-\d{2}$/.test(updated.date) && typeof updated.throughToday === "boolean") {
      balanceBasis.value = updated;
      key.value = randomUUID();
      error.value = `${failure.message}。当前余额 ${balanceText(updated.balance)}，调整后余额 ${targetBalance.value.amount}。`;
    } else error.value = failure.message || String(e);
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
      :class="{ 'phone-saving': phoneSaving, 'account-editor': accountEditor, 'type-picker': choosing && !directory, 'account-form-page': accountEditor && !choosing, 'debit-page': debit && !choosing }"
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
            :disabled="accountEditor && saving"
            @click="back"
          >
            <Icon name="back" :size="accountEditor && !directory ? 26 : 22" />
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
            <svg v-if="accountEditor || phoneSaving" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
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
            <h3><button type="button" :aria-expanded="!collapsedTypes.has(group.title)" @click="toggleTypes(group.title)">{{ group.title }}</button></h3>
            <div v-if="!collapsedTypes.has(group.title)" class="editor-group">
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
        <template v-else-if="accountEditor">
          <form id="ledger-editor-form" class="account-form" :class="{ 'debit-form': debit, 'credit-form': scheduleProfile }" :inert="saving" @submit.prevent="submit">
            <section class="account-basics">
              <div class="account-form-identity">
                <button v-if="canChangeBank && !archivedAsset" ref="bankButton" type="button" @click="changeBank">
                  <AccountBadge :account="accountBadge"/><span>{{ rawBank || '选择机构' }}</span>
                  <span v-if="creditBank && editAccount" class="tail arrow" aria-label="账户类型">信用卡</span>
                </button>
                <span v-else-if="bankType || rawBank" class="account-form-badge" title="机构已锁定">
                  <AccountBadge :account="accountBadge" :members="seed.groupMembers"/><span>{{ rawBank || '未设置机构' }}</span>
                </span>
                <button v-if="createAccount && !fixedLoanKind" type="button" @click="changingType = choosing = true">
                  <AccountBadge v-if="!bankType" :account="accountBadge"/>
                  <span :class="bankType ? 'tail arrow' : 'preset-name'">{{ subtype }}</span>
                </button>
                <span v-else-if="!(creditBank && canChangeBank && !archivedAsset)" class="locked-tail" aria-label="账户类型" title="账户类型已锁定">
                  <AccountBadge v-if="!bankType && !rawBank" :account="accountBadge" :members="seed.groupMembers"/>
                  <span>{{ seed.groupType ?? (creditBank ? '信用卡' : editAccount ? accountType(seed) : subtype) }}</span>
                  <small v-if="editAccount" class="field-lock"><Icon name="lock" :size="13"/><span>已锁定</span></small>
                </span>
              </div>
              <label><span>账户名称</span><input v-model="f.name" aria-label="名称" :placeholder="createAccount && debit && rawBank ? `如：${rawBank}储蓄卡 6688` : '请输入账户名称'" required pattern=".*\S.*" maxlength="120"></label>
              <button type="button" @click="openField('note', $event)">账户备注<span class="tail" :class="{ muted: !f.note }">{{ f.note || '点击填写备注（可不填）' }}</span></button>
              <button v-if="scheduleProfile === 'loan' && !archivedAsset" type="button" aria-label="贷款金额" @click="openField('principal', $event)">贷款金额<span class="tail arrow" :class="{muted: !creditAmount}">{{ creditAmount || '未设置' }}</span></button>
            </section>
            <CreditAccountFields v-if="scheduleProfile && !archivedAsset" :profile="scheduleProfile" :fields="displayFields" :amount="creditAmount"
              :loan-terms="boundStage ? stageTerms : undefined" :verified-paid="boundStage?.paidPeriods"
              @amount="openField('limit', $event)">
              <template #balance>
                <div v-if="editGroup" aria-label="当前欠款" title="整卡欠款来自原币流水，配置不会调整余额">当前欠款<span class="tail">{{ seed.groupDebt }}</span></div>
                <AccountBalanceField v-else :label="amountLabel" :value="amountValue" :archived="!!archived"
                  :blocked="editAccount && !canAdjust" @open="openField('amount', $event)" />
              </template>
            </CreditAccountFields>
            <section>
              <AccountBalanceField v-if="!scheduleProfile || archivedAsset" :label="amountLabel" :value="amountValue" :archived="!!archived"
                :blocked="editAccount && !canAdjust" @open="openField('amount', $event)" />
              <button v-if="createAccount" type="button" @click="openField('currency', $event)">账户币种<span class="tail arrow">{{ describe(f.currency).name }} ({{ f.currency }})</span></button>
              <div v-else :aria-label="editGroup ? '账单币种' : '账户币种'" :title="editGroup ? '统一人民币账单，流水保留原币' : '账户币种已锁定'">{{ editGroup ? '账单币种' : '账户币种' }}<span class="tail">{{ describe(f.currency).name }} ({{ f.currency }})<small class="field-lock"><Icon name="lock" :size="13"/><span>已锁定</span></small></span></div>
              <label>计入总资产<input type="checkbox" :role="editGroup ? undefined : 'switch'" :disabled="archivedAsset" :indeterminate="editGroup && f.included === null" v-model="f.included"></label>
            </section>
            <section v-if="canSelectForPosting && !editGroup"><label>记账时可被选择<input type="checkbox" role="switch" aria-label="记账时可被选择" :disabled="archived"
              :checked="!archived && displayFields.selectable !== false"
              @change="displayFields.selectable = ($event.target as HTMLInputElement).checked ? undefined : false"></label></section>
            <!-- Opening/current debt is distinct from loan principal. Keep both editable. -->
            <section v-if="scheduleProfile === 'loan' && !archivedAsset">
              <AccountBalanceField :label="amountLabel" :value="amountValue" :archived="!!archived"
                :blocked="editAccount && !canAdjust" @open="openField('amount', $event)" />
            </section>
            <section v-if="!editGroup && !archivedAsset && (assigned || liabilityIcon || showVisibility || createAccount && !debit)">
              <label v-if="liabilityIcon">图标<select v-model="displayFields.icon" aria-label="图标">
                <option :value="undefined">默认</option><option v-for="(label,key) in loanIcons" :key="key" :value="key">{{ label }}</option>
              </select></label>

              <label v-if="assigned">归属账本<select v-model="f.assetBook" aria-label="归属账本"><option :value="null">所有账本</option><option v-for="b in selectableBooks.filter(b => createAccount || b.id === f.book)" :key="b.id" :value="b.id">{{ b.name }}</option></select></label>
              <label v-if="createAccount && !debit">期初日期<input type="date" v-model="f.date" required /></label>
              <label v-if="showVisibility">显示账户<input type="checkbox" role="switch" :disabled="archived" v-model="f.visible" /></label>
            </section>
            <p v-if="error" role="alert">{{ error }}</p>
          </form>
          <RuleAmountSheet v-if="activeSheet && activeSheet !== 'currency'" class="debit-field-sheet account-amount"
            :class="{ 'debit-pointer-sheet': pointerSheet }" @keydown.capture="pointerSheet = false"
            :title="sheetLabel" :hint="activeSheet === 'amount' && editAccount
              ? `输入调整后的${amountLabel}，保存账户后生效` : '请输入金额'"
            :value="activeSheet === 'amount' ? amountValue : creditAmount" :digits="fractionDigits(f.currency)"
            :signed="activeSheet === 'amount'" :allow-zero="activeSheet !== 'principal'"
            :allow-empty="activeSheet !== 'amount'" :opening-balance="activeSheet === 'amount' && !editAccount"
            @confirm="confirmAmount" @close="closeSheet" />
          <RuleCurrencySheet v-if="activeSheet === 'currency'" class="account-currency"
            :value="f.currency" :locked="false" :owner="owner" :validate="currencyError"
            @confirm="f.currency = $event" @close="closeSheet" />
          <dialog ref="fieldDialog" class="account-note-dialog" aria-label="账户备注" @close="trigger?.focus({preventScroll:true})">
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
            <span>{{ f.currency === 'CNY' && seed.original.expense > 0
              ? '-¥' + fmt(seed.original.expense) : fmt(-seed.original.expense) + ' ' + f.currency }}
              <small>{{ seed.original.postings.length ? acct(seed.original.postings[0][0]) : '无账户' }}</small>
            </span>
          </section>
          <div class="refund-fields editor-group">
            <label>退款金额<input aria-label="金额" v-model="f.amount" type="number" min="0.01" step="0.01" inputmode="decimal" required :disabled="saving" /><AmountCalculator v-model="f.amount" :disabled="saving"/></label>
            <label>退款时间<input v-model="refundTime" type="datetime-local" :min="seed.original.date + 'T00:00'" required :disabled="saving" /></label>
            <label>入账账户<select v-model="f.account" required :disabled="saving">
              <option v-for="a in bookAccounts(f.book,true).filter(a => a.currency === f.currency)" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select></label>
          </div>
          <div class="refund-note editor-group"><label>退款备注<input v-model="f.note" :disabled="saving" placeholder="请输入退款备注" /></label></div>
          <p v-if="error" role="alert">{{ error }}</p>
        </form>
        <form v-else id="ledger-editor-form" @submit.prevent="submit">
          <SavingForm ref="savingFields" v-if="phoneSaving" :f="f" :owner="owner"/>
          <template v-else>
          <div v-if="['book', 'saving'].includes(action)" class="editor-group">
            <label class="name-row">
              <span v-if="tones[f.kind] && action !== 'book'" class="glyph" :style="{ background: tones[f.kind] }">
                <Icon :name="iconForPlan(f.kind)" />
              </span>
              <span v-else>名称</span>
              <input v-model.trim="f.name" aria-label="名称" :placeholder="action === 'saving' ? '计划名称' : '名称'" required />
            </label>
          </div>
          <div class="editor-group">
            <label v-if="action !== 'book'">{{ action === 'saving' ? '开始日期' : '日期' }}<input type="date" v-model="f.date" required /></label>
            <p v-if="scopedAsset && action === 'adjust'">{{ acct(f.account) }} · {{ f.currency }}</p>
            <label v-if="needAccount">资金账户<select v-model="f.account" required>
                <option v-for="a in bookAccounts(f.book,true)" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
              </select>
            </label>
            <label v-if="action !== 'book' && !(action === 'saving' && f.kind === 'flexible')">
              {{ action === 'adjust' ? '调整后余额' : action === 'saving' ? (f.kind === 'fixed' ? '每期金额' : '首期金额') : '金额' }}
              <input v-model="f.amount" required inputmode="decimal" placeholder="0.00" />
              <AmountCalculator v-model="f.amount" :signed="action === 'adjust'" :disabled="saving"/>
            </label>
            <label v-if="['saving', 'budget'].includes(action)">币种<CurrencyField label="币种" v-model="f.currency" :choices="currencies" /></label>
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
.phone-saving .editor-bar {padding:0;margin:0 -2px 20px}
.phone-saving .editor-bar .circle {width:44px;height:44px;border:1px solid light-dark(var(--line),#343434)}
.phone-saving .editor-bar .circle:not(.confirm) {background:light-dark(var(--card),#191919)}
.phone-saving .editor-bar .confirm {background:#008ffc;border-color:#28acff;color:white}
.phone-saving .editor-bar h2 {font-weight:500}
.saving-help::after {content:"";position:absolute;inset:-12px}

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
.refund-form { display: grid; gap: 10px; }
.refund-form .editor-group { margin: 0; }
.refund-source { min-height: 87px; display: flex; align-items: start; gap: 10px; padding: 14px 18px; }
.refund-source small { display: block; color: var(--muted); overflow-wrap: anywhere; margin-top: 3px; font-weight: 400; }
.refund-source > span:last-child { text-align: right; max-width: 43%; overflow-wrap: anywhere; }
.refund-source :deep(.grow) { font-size: 14px; font-weight: 600; }
.refund-form .refund-fields > label, .refund-form .refund-note > label { min-height: 55px; padding-block: 5px; }
.refund-form .refund-note input::placeholder { color: var(--muted); font-size: 14px; }
.editor-page:has(.refund-form) .editor-bar { padding: max(14px, env(safe-area-inset-top)) 0 10px; }
@media (max-width: 600px) {
  .editor-page:has(.refund-form) .editor-bar .circle {
    width: 44px;
    height: 44px;
    background: light-dark(var(--card), #202020);
    border: 1px solid light-dark(var(--line), #3a3a3a);
  }
  .editor-page:has(.refund-form) .editor-bar .confirm {
    background: #318bf9;
    color: white;
    border-color: #65acff;
  }
  .editor-page:has(.refund-form) .editor-bar svg { width: 26px; height: 26px; }
  .editor-page:has(.refund-form) .editor-bar h2 { font-size: 16px; }
  .refund-form .editor-group { border-radius: 26px; }
  .refund-source .posting-label { font-size: 10px; color: var(--muted); border: none; padding: 2px 4px; }
  .refund-form :is(.refund-fields, .refund-note) { padding: 0 0 0 20px; }
  .refund-form :is(.refund-fields, .refund-note) > label { padding-right: 20px; gap: 4px; }
  .refund-form .refund-fields label:first-child { padding-right: 4px; gap: 0; }
  .refund-fields label :deep(.amount-calculator) {
    background: transparent;
    font-size: 0;
    min-width: 32px;
    padding: 0;
  }
  .refund-fields label :deep(.amount-calculator)::after {
    content: "";
    display: block;
    width: 8px;
    height: 8px;
    border: solid var(--muted);
    border-width: 2px 2px 0 0;
    transform: rotate(45deg);
  }
  .refund-fields input[type=number]::-webkit-inner-spin-button { appearance: none; }
  .refund-fields input[type=datetime-local]::-webkit-calendar-picker-indicator { opacity: .6; }
}
</style>

<style scoped>
.saving-help { position:relative; border-radius: 50%; background: #3b73f7; color: var(--bg); font-size: 12px; width: 17px; height: 17px; min-height: 0; padding: 0; vertical-align: middle; }
</style>

<style scoped>
.account-form-page,.type-picker {
  -webkit-tap-highlight-color:transparent;
  --page-fill:light-dark(var(--bg),#111);
  --form-card:light-dark(var(--card),#1c1c1c);
  --form-divider:light-dark(var(--line),#2b2b2b);
  --inset-left:max(16px,env(safe-area-inset-left));
  --inset-right:max(16px,env(safe-area-inset-right));
  background:var(--page-fill);
  color:light-dark(var(--text),white);
  height:100dvh;
  scroll-padding-block-start:calc(max(7px,env(safe-area-inset-top)) + 58px);
}
:is(.account-form-page,.type-picker) .editor-inner {padding-inline:var(--inset-left) var(--inset-right)}
:is(.account-form-page,.type-picker) .editor-bar {
  margin-inline:calc(-1 * var(--inset-left)) calc(-1 * var(--inset-right));
  padding:max(7px,env(safe-area-inset-top)) var(--inset-right) 10px var(--inset-left);
  background:var(--page-fill);
}
@supports (backdrop-filter:blur(10px)) {
  :is(.account-form-page,.type-picker) .editor-bar {
    background:color-mix(in srgb,var(--page-fill) 79%,transparent);
    backdrop-filter:blur(10px);
  }
}
:is(.account-form-page,.type-picker) .circle {width:44px;height:44px;background:light-dark(var(--cell),#2f2f2f)}
.account-form-page .circle.confirm {background:#0391fe;color:white}
:is(.account-form-page,.type-picker) .editor-bar h2 {font-weight:500}
.type-picker .editor-bar > button:not(.circle) {background:none;color:var(--blue);font-size:15px}
.type-picker .editor-inner {padding-bottom:max(10px,env(safe-area-inset-bottom))}
.type-picker .type-group h3 {margin:0;color:inherit}
.type-picker .type-group h3 button {
  display:flex;align-items:center;justify-content:space-between;width:100%;height:52px;
  padding:0 6px 0 0;background:none;font-size:15px;font-weight:500;
}
.type-picker .type-group .editor-group {margin:0;background:var(--form-card)}
.type-picker .editor-group .type-row {border-color:var(--form-divider);scroll-margin-top:0;padding-right:18px;letter-spacing:-.2px}
.type-picker .type-row::after,.type-picker h3 button::after,.account-form :deep(.arrow::after),.account-form .preset-name::after {
  content:"";display:inline-block;flex:none;width:8px;height:8px;border:solid light-dark(#999,#666);
  border-width:2px 2px 0 0;transform:rotate(45deg);
}
.type-picker h3 button[aria-expanded=true]::after {transform:rotate(135deg)}
.account-form {display:grid;gap:15px;padding-top:10px;min-width:0;grid-template-columns:minmax(0,1fr)}
/* Keep the posting switch clear of the bottom gesture area while scrolling. */
.credit-form {padding-bottom:64px}
.account-form :deep(section) {background:var(--form-card);border-radius:26px;overflow:hidden;padding:0 0 0 20px;margin:0}
.account-form section:first-child {padding-bottom:1px}
.account-form :deep(section > *) {
  box-sizing:border-box; display:flex;align-items:center;gap:10px;width:100%;height:55px;
  padding:0 18px 0 0;margin:0;background:transparent;border:0;border-radius:0;
  color:inherit;font:inherit;text-align:left;white-space:nowrap;
}
.account-form :deep(section > * + *) {box-shadow:0 -1px var(--form-divider)}
@media (min-resolution:2dppx) {
  .account-form :deep(section > * + *) {box-shadow:0 -.67px var(--form-divider)}
  .type-picker .editor-group .type-row {border-width:.67px}
}
.account-form section > .account-form-identity {height:64px}
.account-form :deep(.tail),.account-form :deep(input:not([type])) {margin-left:auto;min-width:0;text-overflow:ellipsis;overflow:hidden;font-size:15px}
.account-form :deep(.tail:not(.arrow)) {padding-right:2px}
.account-form :deep(.muted),.account-form :deep(input::placeholder) {color:light-dark(var(--muted),#4e4e4e);opacity:1}
.account-form :deep(input:not([type])) {margin-block:0;font-size:14px;width:0;flex:1;text-align:right;background:transparent;border:0;padding:0 2px;color:inherit}
.account-form :deep(.tail.muted:not(.arrow)) {
  /* Allow the closing full-width parenthesis to hang at the text edge. */
  margin-right:-7px;letter-spacing:-.4px;transform:translateY(1px)
}
.account-form :deep(button:has(.arrow)) {padding-right:16px}
.account-form :deep(.tail.muted),.account-form :deep(input::placeholder) {font-size:14px}
.account-form :deep(input:not([type]):focus) {font-size:16px}
.account-form :deep(.arrow::after) {margin:0 1px 1px 4px}
.account-form .account-form-identity {padding:0;gap:0}
.account-form-identity > * {display:flex;align-items:center;height:100%;gap:10px;border:0;border-radius:0;padding:0;background:transparent;color:inherit;font:inherit}
.account-form-identity > :first-child {flex:1;min-width:0}
.account-form-identity > :last-child {padding-right:16px}
.account-form-identity > * + :last-child {padding-left:8px;font-size:15px}
.account-form-identity > :first-child > span:nth-child(2) {min-width:0;overflow:hidden;text-overflow:ellipsis}
.account-form-identity .preset-name {display:flex;flex:1;align-items:center;justify-content:space-between;padding-right:2px}
.account-form .locked-tail {flex-shrink:0}
.account-form .field-lock {display:inline-flex;color:var(--muted);margin-left:4px;vertical-align:middle}
.account-form .field-lock span {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.account-form .locked-tail:only-child .field-lock {margin-left:auto}
.account-form-identity > * + .locked-tail {gap:0}
.account-form-identity .tail {flex-shrink:0}
.account-form :deep(:is(select,input[type=number],input[type=date],input[type=time])) {
  margin:0 0 0 auto;min-width:0;max-width:62%;padding:0;background:transparent;
  border:0;color:inherit;font-size:15px;text-align:right;text-align-last:right;
}
.account-form :deep(option) {background:var(--form-card)}
.account-form :deep(input[type=checkbox]:disabled) {opacity:.5}
.account-form [role=alert] {margin:0;color:var(--coral);white-space:normal}
.account-form :deep(input[type=checkbox]) {appearance:none;position:relative;flex:none;margin:0 0 0 auto;padding:0;width:63px;height:28px;border:none;border-radius:20px;background:#666}
.account-form :deep(input[type=checkbox]:checked) {background:#2fd058}
.account-form :deep(input[type=checkbox]::after) {content:"";position:absolute;top:2px;left:2px;width:36px;height:24px;background:white;border-radius:16px}
.account-form :deep(input[type=checkbox]:checked::after) {left:25px}
.credit-form :deep(.long-setting) {white-space:normal}
.account-editor :deep(dialog.account-currency) {padding-bottom:0}
.account-editor :deep(.account-currency .currency-list) {padding-bottom:max(16px,env(safe-area-inset-bottom))}
.account-editor :deep(.account-currency .currency-list button[aria-pressed="true"]) {background:transparent}
.account-editor :deep(.account-currency .currency-list button) {font-size:15px;border-color:var(--form-divider)}
.account-editor :deep(.account-currency p:not([role])) {font-size:12px}
.account-editor :deep(.account-currency .currency-list small) {font-size:12px}
.account-editor :deep(.account-currency .currency-list .quote) {font-size:14px}
.account-editor :deep(.account-currency::backdrop),:global(dialog.amount-sheet.account-amount::backdrop) {background:rgb(0 0 0 / 30%)}
.account-note-dialog {max-width:min(90vw,360px);border:none;border-radius:18px;background:var(--card);color:inherit;padding:20px}
.account-note-dialog label {display:grid;gap:8px;margin-bottom:12px}
.account-note-dialog :is(input,select,textarea) {font:inherit;width:100%;min-width:0}
</style>