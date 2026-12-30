<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { randomUUID } from "./uuid";
import Icon from "./Icon.vue";
import Attachments from "./Attachments.vue";
import TransactionTags from "./TransactionTags.vue";
import LedgerEventSymbol from "./LedgerEventSymbol.vue";
import { fmt, names, s, type Row } from "./store";
import { describe } from "./currencyCatalog";
import { categoryOperation, eventCategoryLabel } from "./categoryCatalog";
import { eventSystemIcon } from "./eventSystemIcon";
import { unassignedEndpoints } from "./transferProjection";
import { isTopUpAccount } from "./topUpAccount";
import { creditGroupRepaymentLabel, isCreditGroupRepayment } from "./creditGroupDetail";
import logos from "./accountLogoSources.json";
import { cycleFocus } from "./surfaces/dialog";

const p = defineProps<{ event: Row; note?: string; readOnly: boolean; masked: boolean;
  claimed: boolean; pending: boolean; linked?: string; fieldEdits: string[]; message: string; canCopy: boolean; canViewClaim: boolean;
  benefitParent?: Row; benefitIncome?: boolean; benefitAccount?: Row }>();
const emit = defineEmits<{
  close: []; action: [string, HTMLElement]; field: [string, HTMLElement];
  flag: ["claim" | "excludeStats" | "excludeBudget"]; linked: []; viewClaim: []; benefitLink: [];
}>();
const actions = [
  ["correct", "编辑", "M3 17v4h4L19 9l-4-4L3 17Zm13-13 1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.9 1.9a1.5 1.5 0 0 1 0 2.1L20 8l-4-4Z"],
  ["deleteEntry", "删除", "M9 2h6l1 2h4a1.2 1.2 0 0 1 0 2.4H4A1.2 1.2 0 0 1 4 4h4l1-2ZM5 8h14l-1 12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 8Zm4 2.5a.8.8 0 0 0-.8.8l.4 7a.8.8 0 0 0 1.6-.1l-.4-7a.8.8 0 0 0-.8-.7Zm6 0a.8.8 0 0 0-.8.7l-.4 7a.8.8 0 0 0 1.6.1l.4-7a.8.8 0 0 0-.8-.8Z"],
  ["refund", "退款", "M1.5 3h3.3a1 1 0 0 1 1 .8L6.5 6H22l-2.1 8.3A2.2 2.2 0 0 1 17.8 16H8.4a2.2 2.2 0 0 1-2.2-1.7L4 5H1.5a1 1 0 0 1 0-2Zm12 4-3.7 3.7 1.2 1.2 1.7-1.7v4h1.6v-4l1.7 1.7 1.2-1.2L13.5 7ZM10.5 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm9 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"],
  ["saveTemplate", "存为模板", "M16 2 8 13h6l-2 9 10-13h-7l2-7h-1ZM3 6h6v1.6H3V6ZM1 11h5v1.6H1V11Zm2 5h7v1.6H3V16Z"],
] as const;
const none = "无";
const row = (label: string, value?: string, control = label, view = !!value && value !== none && value !== "••••") => ({ label, value: value || none, control, view });
const money = (amount: number, code: string) => p.masked ? "••••" :
  (amount < 0 ? "−" : "") + describe(code).symbol + fmt(Math.abs(amount), code);
const currencyName = (code: string) => { const unit = describe(code); return `${unit.name} (${unit.code})`; };
const billAccount = (id: number | undefined, book: number) => s.accounts.find(a => a.id === id && !a.placeholder &&
  (a.assetBook == null || a.assetBook === book));
function accountLabel(a: Row | undefined, includePreset = false) {
  if (!a?.name) return "账户不可用";
  const issuer = a.accountDisplay?.bank || (a.importedBadge?.type === "bank" ? a.importedBadge.label : undefined) ||
    (a.presentationLogo?.startsWith("bank-") ? logos.find(logo => logo.id === a.presentationLogo)?.label : undefined) ||
    (includePreset && a.importedBadge?.type === "preset" ? a.importedBadge.label : undefined);
  // Match the card label without modifying the shared or persisted account name.
  const displayName = a.name.replace(/借记卡(?=[0-9]{4}(?![0-9]))/g, "借记卡 ");
  return issuer && !a.name.includes(issuer) ? `${displayName} (${issuer})` : displayName;
}
function accountName(id: number | null | undefined) {
  return id == null ? "未指定账户" : accountLabel(billAccount(id, p.event.book), generated.value || !!p.event.canSetTransferBenefit || !!p.event.transferBenefit);
}
const generated = computed(() => p.event.kind === "income" && Number.isSafeInteger(p.event.benefitOf) && p.event.benefitOf > 0);
const cardRepayment = computed(() => isCreditGroupRepayment(p.event));
function transferLabel(e: Row) {
  const missing = unassignedEndpoints(e);
  const into = missing ? missing.in : e.postings?.[1];
  return isTopUpAccount(billAccount(into?.[0], e.book)) ? "充值" : "转账";
}
function billTime(e: Row, padded = false) {
  const [year, month, day] = e.date.split("-");
  const clock = typeof e.time === "string" && /^\d{2}:\d{2}(?:$|:)/.test(e.time) ? e.time.slice(0, 5) : "";
  return `${year}年${padded ? month : Number(month)}月${padded ? day : Number(day)}日${clock ? ` ${clock}` : ""}`;
}
function principalAmount(e: Row) {
  return unassignedEndpoints(e)?.principal ?? Math.abs(e.gross ?? e.postings?.[0]?.[1] ?? 0);
}
const originalFields = computed(() => {
  const e = p.benefitParent;
  return e ? [row("类型", transferLabel(e)), row("金额", money(principalAmount(e), e.currency)),
    row("时间", billTime(e, true)), row("备注", e.note?.trim())] : [];
});
const billActions = computed(() => generated.value || cardRepayment.value ? actions.slice(0, 2) : actions);
const imageCount = ref<number | null>();
const imageLabel = computed(() => imageCount.value === undefined ? "…" : imageCount.value === null ? "无法读取" : imageCount.value ? `${imageCount.value} 张` : none);
const groups = computed(() => {
  const e = p.event, legs = e.postings ?? [], endpoints = unassignedEndpoints(e);
  const transferKind = e.kind === "transfer" ? transferLabel(e) : undefined;
  const groupRepayment = cardRepayment.value;
  const kind = groupRepayment ? creditGroupRepaymentLabel : generated.value ? `${p.benefitParent ? transferLabel(p.benefitParent) : "转账"}优惠`
    : transferKind && (transferKind === "充值" || e.transferBenefit || e.canSetTransferBenefit) ? transferKind
    : e.operationLabel || (e.kind === "opening" ? eventSystemIcon(e) : "") || names[e.kind] || e.kind;
  const category = !generated.value && categoryOperation(e.kind) && eventCategoryLabel(e);
  const bookName = s.books.find(b => b.id === e.book)?.name || (s.books.length === 1 && s.books[0]?.id === e.book ? "默认账本" : "账本不可用");
  const time = billTime(e, generated.value || !!e.canSetTransferBenefit || !!e.transferBenefit);
  const location = e.location ? [e.location.label, `${e.location.lat} , ${e.location.lng}`, e.location.system].filter(Boolean).join(" · ") : none;
  const transfer = !!endpoints || ["transfer", "repayment"].includes(e.kind);
  const original = generated.value ? e.income : e.gross ?? (e.kind === "expense" ? e.expense : e.kind === "income" ? e.income : legs[0]?.[1] ?? 0);
  const amount = transfer ? principalAmount(e) : e.kind === "expense" ? Math.abs(original) : original;
  const amounts = [row("时间", time), row("金额", money(amount, e.currency)), row("货币", currencyName(e.currency), "货币", true)];
  if (transfer) {
    amounts.push(row("转出账户", accountName(endpoints ? endpoints.out?.[0] : legs[0]?.[0])),
      row("转入账户", groupRepayment ? creditGroupRepaymentLabel : accountName(endpoints ? endpoints.in?.[0] : legs[1]?.[0])));
    const incoming = endpoints ? endpoints.in : legs[1];
    if (incoming) {
      const code = s.accounts.find(a => a.id === incoming[0])?.currency || e.rateTarget || e.currency;
      if (!(e.canSetTransferBenefit || e.transferBenefit) || code !== e.currency || incoming[1] !== amount)
        amounts.push(row("转入金额", money(incoming[1], code), "实收"));
    }
    if (e.confirmedRate) amounts.push(row("汇率", p.masked ? "••••" : `1 ${e.currency} = ${e.confirmedRate} ${e.rateTarget}`, "汇率"));
  } else {
    amounts.push(row("账户", accountName(legs[0]?.[0])));
    for (const [id, amount] of legs.slice(1)) {
      const code = s.accounts.find(a => a.id === id)?.currency || e.currency;
      amounts.push(row("关联账户", accountName(id), "关联账户", true), row("关联金额", money(amount, code), "关联金额", true));
    }
  }
  const first = [row("类型", category ? `（${kind}）${category}` : kind), row("账本", bookName, "账本", true)];
  if (generated.value) return [first, amounts].map(fields => fields.map(field => ({...field, view: field.label === "账户"})));
  const benefit = transferKind ? e.transferBenefit : undefined;
  const benefitText = benefit && p.benefitAccount ? [benefit.mode === "instant" ? "净扣款立减" : "实际到账",
    money(benefit.amount, benefit.currency), accountLabel(p.benefitAccount, true)].join(" · ")
    : benefit ? "优惠不可查看" : none;
  return [
    first,
    amounts,
    [row("备注", p.note?.trim(), "备注", true), row("标签", e.tags?.join("、"), "标签", true),
      row("图片", imageLabel.value, "图片", true), row("位置", location, "位置", true)],
    [transferKind ? row("优惠", benefitText, "优惠", false)
      : row("优惠", e.discount ? money(e.discount, e.currency) : none, "优惠", !p.masked)],
  ];
});
const scrolled = ref(false);
const sheet = ref<HTMLDialogElement>();
const viewing = ref<{label: string; value: string}>();
let returnTo: HTMLElement | undefined;
type ReceiptHistory = {billReceipt?: string; accountTransaction?: string; categoryReport?: string; categoryReportReceipt?: boolean};
let fieldHistory: {key: string; hash: string; receipt: ReceiptHistory; returning?: boolean} | undefined;
async function openField(field: {label: string; control: string; value: string; view: boolean}, target: HTMLElement) {
  if (p.fieldEdits.includes(field.control)) { emit("field", field.control, target); return; }
  if (!field.view || fieldHistory) return;
  returnTo = target;
  const key = randomUUID();
  fieldHistory = {key, hash: location.hash, receipt: history.state ?? {}};
  history.pushState({...history.state, billField: key}, "");
  viewing.value = {...field, value: field.value === none ? `这笔账单没有${field.label}。` : field.value};
  await nextTick();
  if (!sheet.value?.open) sheet.value?.showModal();
}
function finishField(restore: boolean) {
  if (fieldHistory && history.state?.billField === fieldHistory.key) {
    const {billField: _field, ...state} = history.state;
    history.replaceState(state, "");
  }
  fieldHistory = undefined;
  if (sheet.value?.open) sheet.value.close();
  viewing.value = undefined;
  if (restore && returnTo?.isConnected) returnTo.focus({preventScroll: true});
  returnTo = undefined;
}
function closeField() {
  if (!fieldHistory || fieldHistory.returning) return;
  if (history.state?.billField !== fieldHistory.key) finishField(true);
  else { fieldHistory.returning = true; history.back(); }
}
function syncFieldHistory(event: PopStateEvent) {
  if (!fieldHistory || event.state?.billField === fieldHistory.key) return false;
  // Back one layer keeps the same receipt marker; multi-entry navigation can leave it.
  const s = event.state, prev = fieldHistory;
  const sameReceipt = location.hash === prev.hash && !!s && (
    !!s.billReceipt && s.billReceipt === prev.receipt.billReceipt ||
    !!s.accountTransaction && s.accountTransaction === prev.receipt.accountTransaction ||
    !!s.categoryReportReceipt && s.categoryReport === prev.receipt.categoryReport);
  finishField(sameReceipt);
  return sameReceipt;
}
onBeforeUnmount(() => finishField(false));
const scrollBody = ref<HTMLElement>();
const backButton = ref<HTMLButtonElement>();
const onScroll = (event: Event) => { scrolled.value = (event.currentTarget as HTMLElement).scrollTop > 0; };
const fieldOpen = computed(() => !!viewing.value);
defineExpose({ scrollBody, fieldOpen, syncFieldHistory, focusBack: () => backButton.value?.focus({preventScroll: true}) });
</script>

<template>
  <div class="bill-scroll" ref="scrollBody" @scroll.passive="onScroll">
    <header class="bill-navbar" :class="{'is-scrolled': scrolled}">
      <button ref="backButton" class="bill-back" type="button" aria-label="返回" autofocus @click="emit('close')"><Icon name="back" :size="21" /></button>
      <h2>账单详情</h2>
    </header>
    <div class="bill-content">
      <nav v-if="generated || !readOnly" class="bill-actions" :class="{'bill-benefit-actions': generated || cardRepayment}" aria-label="账单操作">
        <button v-for="[key, label, path] in billActions" :key="key" :data-bill-action="key" type="button"
          @click="emit('action', key, $event.currentTarget as HTMLElement)">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path :d="path" fill="currentColor" fill-rule="evenodd" /></svg>
          <span>{{ label }}</span>
        </button>
      </nav>
      <div v-for="(fields, index) in groups" :key="index" class="bill-card" :data-bill-group="index + 1">
        <component v-for="(field, n) in fields" :key="`${field.label}-${n}`" class="bill-row"
          :is="field.view || fieldEdits.includes(field.control) ? 'button' : 'div'"
          :type="field.view || fieldEdits.includes(field.control) ? 'button' : undefined"
          :data-bill-field="field.label"
          @click="openField(field, $event.currentTarget as HTMLElement)">
          <span>{{ field.label }}</span>
          <span class="bill-value" :class="{ 'bill-type': field.label === '类型' }" :title="field.value" :data-transfer-account="field.label === '转出账户' ? 'out' : field.label === '转入账户' ? 'in' : undefined">
            <TransactionTags v-if="field.label === '标签' && event.tags?.length" :event="event" />
            <template v-else-if="field.label === '类型'"><LedgerEventSymbol v-if="!generated && !event.canSetTransferBenefit && !event.transferBenefit" :event="event" />{{ field.value }}</template>
            <template v-else>{{ field.value }}</template>
          </span>
          <Icon v-if="field.view || fieldEdits.includes(field.control)" class="bill-chevron" name="right" :size="11" />
        </component>
      </div>
      <button v-if="generated && benefitParent" class="bill-original" type="button" aria-label="查看原始账单" @click="emit('benefitLink')">
        <span class="bill-original-title">原始账单</span>
        <span class="bill-card bill-original-fields">
          <span v-for="field in originalFields" :key="field.label" class="bill-row">
            <span>{{ field.label }}</span><span class="bill-value">{{ field.value }}</span>
          </span>
        </span>
      </button>
      <div v-if="!generated && !cardRepayment" class="bill-card" data-bill-group="5">
        <button type="button" class="bill-row bill-switch-row" data-bill-field="是否报销" role="switch" :aria-checked="claimed"
          :disabled="readOnly || pending" @click="emit('flag', 'claim')"><span>是否报销</span><i class="bill-switch" aria-hidden="true" /></button>
      </div>
      <div v-if="!generated && !cardRepayment" class="bill-card" data-bill-group="6">
        <button v-for="[flag, label] in ([['excludeStats', '不计收支'], ['excludeBudget', '不计预算']] as const)" :key="flag"
          type="button" class="bill-row bill-switch-row" :data-bill-field="label" role="switch" :aria-checked="event[flag] === true"
          :disabled="readOnly || pending" @click="emit('flag', flag)"><span>{{ label }}</span><i class="bill-switch" aria-hidden="true" /></button>
      </div>
      <div v-if="benefitIncome && !generated" class="bill-card"><button type="button" class="bill-row" @click="emit('benefitLink')"><span>查看关联收入</span><Icon class="bill-chevron bill-link-chevron" name="right" :size="11" /></button></div>
      <div v-if="linked && !generated" class="bill-card"><button type="button" class="bill-row" @click="emit('linked')">{{ linked }}<Icon class="bill-chevron" name="right" :size="11" /></button></div>
      <details v-if="!generated && (canCopy || canViewClaim)" class="bill-more">
        <summary tabindex="0">更多操作</summary>
        <button v-if="canCopy" type="button" @click="emit('action', 'copy', $event.currentTarget as HTMLElement)">复制账单</button>
        <button v-if="canViewClaim" type="button" @click="emit('viewClaim')">查看报销事项</button>
      </details>
    </div>
  </div>
  <p v-if="message" class="bill-message" :class="{'bill-benefit-message': generated}" role="alert"><i v-if="generated" aria-hidden="true">×</i>{{ message }}</p>
  <dialog v-if="!generated" ref="sheet" class="bill-field-sheet" :aria-label="viewing?.label"
    @cancel.stop.prevent="closeField" @keydown.stop="cycleFocus($event, sheet)">
    <header><h2>{{ viewing?.label }}</h2><button autofocus type="button" @click="closeField">关闭</button></header>
    <Attachments v-if="!generated" :key="event.id" :event="event.id" :read-only="readOnly || cardRepayment" @count="imageCount = $event" :visible="viewing?.label === '图片'" />
    <TransactionTags v-if="viewing?.label === '标签' && event.tags?.length" :event="event" />
    <p v-else-if="viewing && viewing.label !== '图片'" class="bill-full-value">{{ viewing.value }}</p>
  </dialog>
</template>

<style>
.bill-detail-dialog {
  position: fixed; inset: 0; margin: 0; width: 100%; max-width: none; height: 100%; height: 100dvh; max-height: none;
  padding: 0; border: 0; border-radius: 0; overflow: hidden; color: var(--text); background: light-dark(var(--bg), #111);
  --bill-card: light-dark(var(--card), #1c1c1e); --bill-value: light-dark(#616168, #828282);
  --bill-line: light-dark(#dedee2, #303033); --bill-content-width: 46rem; --bill-blue: light-dark(#0066c8, #0091ff);
}
.bill-detail-dialog .bill-scroll { height: 100%; overflow: auto; overscroll-behavior: contain; }
.bill-detail-dialog .bill-navbar {
  display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; gap: 8px;
  position: sticky; top: 0; z-index: 1; min-height: calc(54px + env(safe-area-inset-top));
  padding: env(safe-area-inset-top) max(16px, env(safe-area-inset-right), calc((100% - var(--bill-content-width)) / 2 + 16px))
    0 max(16px, env(safe-area-inset-left), calc((100% - var(--bill-content-width)) / 2 + 16px));
  border-bottom: 1px solid transparent; background: var(--bg);
}
.bill-detail-dialog .bill-navbar.is-scrolled { background: color-mix(in srgb, var(--bg) 82%, transparent); backdrop-filter: blur(20px); border-color: var(--bill-line); }
.bill-detail-dialog .bill-navbar h2 { margin: 0; text-align: center; font-size: 1.133rem; font-weight: 600; }
.bill-detail-dialog .bill-back { width: 44px; height: 44px; padding: 0; display: grid; place-items: center; border-radius: 50%; background: color-mix(in srgb, var(--text) 10%, transparent); }
.bill-detail-dialog .bill-content { box-sizing: border-box; width: 100%; max-width: var(--bill-content-width); margin-inline: auto; display: flex; flex-direction: column; gap: 15px; padding: 16px max(16px, env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); }
.bill-detail-dialog .bill-actions { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 3px; }
.bill-detail-dialog .bill-actions button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  min-height: 77px; min-width: 0; padding: 8px 2px; border-radius: 18px; background: var(--bill-card); color: var(--bill-blue);
  text-align: center; font-size: .867rem; line-height: 1.15; overflow-wrap: anywhere; }
.bill-detail-dialog .bill-actions svg { flex: none; }
.bill-detail-dialog .bill-actions [data-bill-action=deleteEntry] { color: light-dark(#b62836, #ff424d); }
.bill-detail-dialog .bill-actions [data-bill-action=saveTemplate] { color: light-dark(#965000, #ff912b); }
.bill-detail-dialog .bill-benefit-actions [data-bill-action=correct] { color: var(--bill-value); }
.bill-detail-dialog .bill-card { border-radius: 26px; background: var(--bill-card); padding-left: 20px; }
.bill-detail-dialog .bill-row { display: flex; width: 100%; align-items: center; gap: 10px; min-height: 55px; margin: 0;
  padding: 9px 17px 9px 0; font-size: 1rem; line-height: 1.3; border-radius: 0; background: none; text-align: start; }
.bill-detail-dialog .bill-row:first-child { border-start-end-radius: 26px; }
.bill-detail-dialog .bill-row:last-child { border-end-end-radius: 26px; }
.bill-detail-dialog .bill-row + .bill-row { border-top: 1px solid var(--bill-line); }
.bill-detail-dialog .bill-row > span:first-child { flex: 0 0 auto; max-width: 47%; overflow-wrap: anywhere; }
.bill-detail-dialog .bill-value { margin-inline-start: auto; min-width: 0; overflow-wrap: anywhere; text-align: end; color: var(--bill-value); }
.bill-detail-dialog .bill-value .transaction-tags { margin-top: 0; justify-content: end; }
.bill-detail-dialog .bill-chevron { color: light-dark(#75757c, #66666a); flex: none; }
.bill-detail-dialog .bill-link-chevron { margin-inline-start: auto; }
.bill-detail-dialog .bill-original { display: block; background: none; color: inherit; text-align: start; padding: 0; width: 100%; }
.bill-detail-dialog .bill-original-title { display: block; padding: 8px 10px 10px; font-size: .93rem; font-weight: 600; }
.bill-detail-dialog .bill-original-fields { display: block; }
.bill-detail-dialog .bill-switch-row { padding-inline-end: 13px; opacity: 1; }
.bill-detail-dialog .bill-switch { --bill-switch-width: 63px; --bill-thumb-width: 37px;
  margin-inline-start: auto; flex: none; width: var(--bill-switch-width); height: 29px; border-radius: 99px;
  background: light-dark(#8a8a8d, #59595e); display: grid; align-items: center; padding: 2px; }
.bill-detail-dialog .bill-switch::before { content: ''; width: var(--bill-thumb-width); height: 24px; border-radius: 99px;
  background: #fff; box-shadow: 0 1px 4px #0004; transition: transform .16s ease; }
.bill-detail-dialog [aria-checked=true] .bill-switch { background: light-dark(#237f42, #34c759); }
.bill-detail-dialog [aria-checked=true] .bill-switch::before { transform: translateX(calc(var(--bill-switch-width) - var(--bill-thumb-width) - 4px)); }
.bill-detail-dialog .bill-type { display: flex; align-items: center; justify-content: end; gap: 8px; }
.bill-detail-dialog .bill-more { align-self: start; color: var(--bill-value); }
.bill-detail-dialog .bill-more summary { padding: 8px 0; cursor: pointer; }
.bill-detail-dialog .bill-more button { margin-inline-end: 8px; }
.bill-detail-dialog .bill-row:focus-visible { outline-offset: -3px; }
.bill-detail-dialog .bill-actions button:active, .bill-detail-dialog button.bill-row:active { filter: brightness(.86); }
.bill-detail-dialog .bill-message { pointer-events: none; position: absolute; z-index: 2; bottom: calc(12px + env(safe-area-inset-bottom));
  inset-inline: max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); margin: 0 auto;
  max-width: calc(var(--bill-content-width) - 32px);
  padding: 10px 14px; border-radius: 14px; background: var(--bill-card); color: var(--text); box-shadow: 0 2px 14px #0004; overflow-wrap: anywhere; }
.bill-detail-dialog .bill-benefit-message { bottom: auto; top: calc(2px + env(safe-area-inset-top)); width: min(260px, calc(100% - 132px));
  min-height: 50px; margin: 0 auto; padding: 10px 30px; border-radius: 99px; text-align: center; font-size: .93rem;
  background: light-dark(#f4f4f4e6, #303030ed); backdrop-filter: blur(18px); box-shadow: inset 0 0 1px #fff6;
  display: grid; place-items: center; }
.bill-detail-dialog .bill-benefit-message i { position: absolute; left: 13px; color: #fb4347; font: 600 30px/1 system-ui; }
.bill-field-sheet { color: var(--text); background: var(--card); border: 0; width: min(28rem, calc(100% - 32px)); border-radius: 24px; padding: 16px; overflow-wrap: anywhere; }
.bill-field-sheet::backdrop { background: #0008; }
.bill-field-sheet header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bill-field-sheet h2 { margin: 0; }
.bill-full-value { white-space: pre-wrap; }
@media (prefers-reduced-motion: reduce) { .bill-detail-dialog .bill-switch::before { transition: none; } }
</style>