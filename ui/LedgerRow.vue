<script setup lang="ts">
import { eventCategoryLabel } from "./categoryCatalog";
import { billFlow } from "./appearanceOptions";
import { prefs as devicePrefs } from "./deviceAppearance";
import { tablet } from "./appearance";
import LedgerCategory from "./LedgerCategory.vue";
import PostingBadges from "./PostingBadges.vue";
import TransactionTags from "./TransactionTags.vue";
import { acct, billClock, book, ledgerFmt as fmt, locationPreferences, profileId, s, type Row } from "./store";
import { appBase } from "./appBase";
import { computed } from "vue";
import { displayAmount } from "./personalLedger";
import { describe } from "./currencyCatalog";
import { displayPostingAmount, unassignedTransferRoute } from "./transferProjection";
import { accountInBook, billVisible } from "./assetPreferences";
import { transferBenefitTitle, transferLegs } from "./topUpAccount";
import { benefitParentId, transferBenefit } from "./transferBenefitPosting";
import {usePersonalization} from "./personalization";
import {useRowSwipe} from "./useRowSwipe";
import { creditGroupRepaymentLabel, isCreditGroupRepayment } from "./creditGroupDetail";
const {prefs}=usePersonalization(()=>profileId.value);
const props = defineProps<{
  event: Row;
  currencyMark?: boolean;
  showDateAndCurrency?: boolean;
  showCurrency?: boolean;
  active: boolean;
}>();
const emit = defineEmits<{
  reveal: [boolean];
  details: [HTMLElement?];
  action: ["refund" | "correct" | "deleteEntry"];
}>();
const benefit = computed(() => transferBenefit(props.event));
const parentId = computed(() => benefitParentId(props.event));
const readOnlyBenefit = computed(() => parentId.value !== undefined);
const cardRepayment = computed(() => isCreditGroupRepayment(props.event));
const deleteOnly = computed(() => cardRepayment.value || props.event.isReimbursementReceipt || props.event.kind === "receipt");
const mayResolveNames = computed(() => props.event.book === book.value && billVisible(props.event));
const scopedAccount = (id: number) => mayResolveNames.value
  ? s.accounts.find(account => account.id === id && accountInBook(book.value, account)) : undefined;
const shownEvent = computed(() => {
  const event = props.event;
  const parent = !readOnlyBenefit.value || !mayResolveNames.value ? undefined
    : s.events.find(candidate => candidate.id === parentId.value && candidate.book === event.book && billVisible(candidate));
  const title = cardRepayment.value ? creditGroupRepaymentLabel : transferBenefitTitle(event, scopedAccount, parent);
  return title ? {...event, operationLabel: title} : event;
});
const nativeContext = computed(() => {
  if (!benefit.value || !mayResolveNames.value) return;
  const legs = transferLegs(props.event);
  if (!legs) return;
  const source = scopedAccount(legs.source[0])?.name, target = scopedAccount(legs.target[0])?.name;
  return source && target ? `${source} ➜ ${target}` : undefined;
});
const accountLabel = computed(() => benefit.value || readOnlyBenefit.value
  ? (nativeContext.value ? undefined : scopedAccount(props.event.postings[0]?.[0])?.name)
  : unassignedTransferRoute(props.event, acct) ?? (props.event.postings.length ? acct(props.event.postings[0][0]) : "无账户"));
const benefitText = computed(() => {
  const value = benefit.value;
  return value && describe(value.currency).symbol + fmt(value.amount, value.currency);
});
const width = computed(() => deleteOnly.value ? 60 : tablet.value ? 156 : 180);
const swipe = useRowSwipe(() => width.value, (_, open) => emit("reveal", open));
const drag = computed(() => swipe.drag.value?.offset);
const offset = computed(() => readOnlyBenefit.value ? 0 : drag.value ?? (props.active ? -width.value : 0));
function click(event?: MouseEvent) {
  if (props.active && !readOnlyBenefit.value) emit("reveal", false);
  else emit("details", event?.currentTarget as HTMLElement | undefined);
}
function swipeKey(event: KeyboardEvent) {
  if (readOnlyBenefit.value || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
  event.preventDefault();
  emit("reveal", event.key === "ArrowLeft");
}
const amountText = computed(() => {
  const event = props.event;
  const legs = benefit.value && transferLegs(event);
  const amount = legs ? (event.gross == null ? legs.source[1] : -event.gross) : displayPostingAmount(event);
  const unsignedExpense = !prefs.value.showSigns && event.kind === "expense";
  const value = unsignedExpense ? Math.abs(amount) : amount;
  const sign = prefs.value.showSigns && amount > 0 && event.missingTransferSide !== "both" ? "+" : "";
  return sign + (props.currencyMark ? displayAmount(value, prefs.value, event.currency) : fmt(value, event.currency));
});
const actions = [
  {
    key: "refund",
    label: "退款",
    guard: "canRefund",
    path: "M10 4 2 11l8 7v-4c5 0 8 1 12 6-1-7-4-11-12-12z",
  },
  {
    key: "correct",
    label: "编辑",
    guard: "canEdit",
    path: "M13 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-7M10 14l.5-3L20 2l2 2-9 9.5z",
  },
  {
    key: "deleteEntry",
    label: "删除",
    guard: "canDelete",
    path: "M3 6h18 M9 6V3h6v3 M6 7l1 14h10l1-14 M10 10v7 M14 10v7",
  },
] as const;
</script>
<template>
  <div
    class="swipe-row"
    :data-event-id="event.id"
    @pointerdown="!readOnlyBenefit && swipe.down($event, event.id, active)"
    @pointermove="!readOnlyBenefit && swipe.move($event, event.id)"
    @pointerup="swipe.end($event, event.id)"
    @pointercancel="swipe.end($event, event.id)"
    @lostpointercapture.self="swipe.end($event, event.id)"
    @pointerleave="swipe.leave(event.id)"
    @click.capture="swipe.captureClick($event, event.id)"
  >
    <button
      type="button"
      class="row"
      :aria-expanded="readOnlyBenefit ? undefined : active"
      :aria-keyshortcuts="readOnlyBenefit ? undefined : 'ArrowLeft ArrowRight'"
      :title="readOnlyBenefit ? undefined : '向左滑动或按左方向键显示操作'"
      :class="{ dragging: drag !== undefined, revealed: offset < 0 }"
      :style="{ transform: 'translateX(' + offset + 'px)' }"
      @keydown="swipeKey"
      @click="click"
    >
      <LedgerCategory :event="shownEvent" :note-first="shownEvent === event && prefs.notesFirst && !!event.note?.trim()" v-slot="{title}">
        <small>{{
          [showDateAndCurrency && event.date, billClock(event.time), readOnlyBenefit ? '转账' : nativeContext,
            event.isReimbursementReceipt && eventCategoryLabel(event), shownEvent === event && prefs.notesFirst && event.note?.trim() ? title : event.note]
            .filter(Boolean)
            .join(" · ")
        }}</small>
        <small v-if="locationPreferences.enabled && locationPreferences.display && event.location">{{ event.location.label || "坐标位置" }}</small>
        <TransactionTags :event="event" />
        <PostingBadges :event="event" />
        <small v-if="benefitText" class="ledger-transfer-discount">优惠 {{ benefitText }}</small>
      </LedgerCategory>
      <img v-if="s.settings.showBillImages === true && event.imageReceipt" class="bill-thumbnail"
        :src="`${appBase}api/v1/receipts/${event.id}/${event.imageReceipt}?owner=${profileId}&thumbnail=1`"
        alt="账单图片" loading="lazy" width="38" height="38"
        @error="(e) => (e.target as HTMLImageElement).hidden = true" />
      <span class="amount">
        <span :data-flow="billFlow(event, devicePrefs.bills)">{{ amountText }}<template v-if="showDateAndCurrency || showCurrency"> {{ event.currency }}</template></span>
        <small v-if="accountLabel">{{ accountLabel }}</small>
      </span>
    </button>
    <div v-if="!readOnlyBenefit" class="swipe-actions" :class="{'receipt-actions':deleteOnly}" :style="{width:width+'px'}" :inert="!active || drag !== undefined">
      <button
        v-for="a in (deleteOnly ? [actions[2]] : actions)"
        :key="a.key"
        type="button"
        :class="a.key"
        :disabled="!event[a.guard]"
        @click="emit('action', a.key)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="a.path" /></svg
        >{{ a.label }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.bill-thumbnail { flex: none; object-fit: cover; border-radius: 6px; }
.swipe-row {
  position: relative;
  overflow: hidden;
  touch-action: pan-y pinch-zoom;
}
.swipe-row + .swipe-row .row::before {
  content: "";
  position: absolute;
  inset: 0 14px auto;
  height: 1px;
  background: var(--line);
}
.swipe-row > .row {
  padding-inline: 14px;
  position: relative;
  z-index: 1;
  background: var(--card);
  user-select: none;
  min-height: 61px;
}
.row {
  transition: transform 160ms ease-out;
}
.swipe-row > .row.revealed {
  border-radius: 0 20px 20px 0;
}
.row:focus-visible {
  outline-offset: -2px;
}
.row.dragging {
  transition: none;
}
.amount {
  flex-shrink: 0;
}
.ledger-transfer-discount { display: inline-block; padding: 2px 6px; border-radius: 99px; background: var(--cell); color: var(--muted); }
.swipe-actions {
  position: absolute;
  inset: 0 0 0 auto;
  width: 156px;
  display: flex;
  align-items: center;
}
.swipe-actions button {
  flex: 1;
  padding: 2px;
  background: transparent;
  display: grid;
  justify-items: center;
  gap: 2px;
  font-size: 12px;
}
.swipe-actions svg {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  padding: 7px;
  fill: none;
  stroke: white;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.refund svg {
  background: #2586df;
}
.correct svg {
  background: #707780;
}
.deleteEntry svg {
  background: #db4249;
}
@media (max-width:959px), (orientation:portrait) {
  .swipe-actions { width:180px }
  .swipe-actions svg { width:49px; height:49px; padding:12px }
  .swipe-actions button { line-height:14px; min-width:0; padding:0 }
  .swipe-row > .row { min-height:66px }
  main.books .swipe-actions button { color:var(--muted); gap:5px }
  main.books .swipe-actions:not(.receipt-actions) svg { stroke-width:1.55; width:50px; height:50px; padding:14px }
  main.books .day-group .swipe-row > .row {
    align-items:flex-start;
    padding:12px 16px 15px;
    gap:9px;
    font-size:15px;
    line-height:21px;
    min-height:70px;
  }
  main.books .day-group .row > :deep(.grow) { font-weight:600 }
  main.books .day-group .row > :deep(:is(.category-symbol, .system-symbol, .badge)) { margin-top:2px }
  main.books .day-group .amount { font-weight:400; font-size:16px }
  main.books .day-group .row :deep(small) { font-size:11px; line-height:16px; margin-top:2px }
  main.books .day-group .row :deep(.grow > small:first-of-type) {
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  }
  main.books .day-group .row :deep(.posting-labels) { margin-top:4px; line-height:17px }
  main.books .day-group .row :deep(.posting-label) {
    border:none;
    font-size:10px;
    color:light-dark(var(--muted), #aaa);
    background:light-dark(var(--cell), #282828);
  }
  main.books .day-group .swipe-row + .swipe-row .row::before { inset-inline:62px 16px }
  .refund svg { background:#5480af }
  .correct svg { background:#444 }
  .deleteEntry svg { background:#eb544d }
}
.receipt-actions button {color:var(--muted)}
.receipt-actions .deleteEntry svg {width:52px;height:36px;border-radius:22px;padding:8px;background:#eb544d}
@media (max-width: 600px) {
  .swipe-row > .row {
    flex-wrap: wrap;
  }
  .row > :deep(.grow) {
    flex-basis: 6em;
  }
  .row > .amount {
    max-width: 100%;
    margin-inline-start: auto;
  }
}
@media (prefers-reduced-motion: reduce) {
  .row {
    transition: none;
  }
}
</style>
