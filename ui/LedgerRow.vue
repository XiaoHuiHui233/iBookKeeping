<script setup lang="ts">
import { eventCategoryLabel } from "./categoryCatalog";
import { billFlow } from "./appearanceOptions";
import { prefs as devicePrefs } from "./deviceAppearance";
import { tablet } from "./appearance";
import LedgerCategory from "./LedgerCategory.vue";
import { acct, billClock, ledgerFmt as fmt, locationPreferences, profileId, s, type Row } from "./store";
import { appBase } from "./appBase";
import { computed, ref } from "vue";
import {usePersonalization} from "./personalization";
const {prefs}=usePersonalization(()=>profileId.value);
const props = defineProps<{
  event: Row;
  showDateAndCurrency?: boolean;
  showTags?: boolean;
  active: boolean;
}>();
const emit = defineEmits<{
  reveal: [boolean];
  details: [];
  action: ["refund" | "correct" | "deleteEntry"];
}>();
const width = computed(() => props.event.isReimbursementReceipt || props.event.kind === "receipt" ? 60 : tablet.value ? 156 : 180);
const drag = ref<number>();
const offset = computed(() => drag.value ?? (props.active ? -width.value : 0));
let start: { id: number; x: number; y: number; open: boolean } | undefined;
let suppressClick = false;
function down(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return;
  suppressClick = false;
  start = { id: e.pointerId, x: e.clientX, y: e.clientY, open: props.active };
}
function move(e: PointerEvent) {
  if (!start || start.id !== e.pointerId) return;
  const dx = e.clientX - start.x,
    dy = e.clientY - start.y;
  if (drag.value === undefined) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
    if (Math.abs(dx) <= Math.abs(dy) * 1.25) {
      suppressClick = true;
      start = undefined;
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    suppressClick = true;
  }
  drag.value = Math.max(-width.value, Math.min(0, (start.open ? -width.value : 0) + dx));
}
function end(e: PointerEvent) {
  if (!start || start.id !== e.pointerId) return;
  if (drag.value !== undefined && e.type === "pointerup")
    emit("reveal", start.open ? drag.value < -width.value + 24 : drag.value < -24);
  drag.value = undefined;
  start = undefined;
}
function click() {
  if (props.active) emit("reveal", false);
  else emit("details");
}
const amountText = computed(() => {
  const event = props.event;
  const amount = event.postings[0]?.[1] ?? event.income - event.expense;
  if (prefs.value.showSigns && amount > 0) return "+" + fmt(amount, event.currency);
  const unsignedExpense = !prefs.value.showSigns && event.kind === "expense";
  return fmt(unsignedExpense ? Math.abs(amount) : amount, event.currency);
});
const actions = [
  {
    key: "refund",
    label: "退款",
    guard: "canRefund",
    path: "M9 4 3 10l6 6 M4 10h9a7 7 0 0 1 7 7v2",
  },
  {
    key: "correct",
    label: "编辑",
    guard: "canEdit",
    path: "m4 16 12-12 4 4L8 20l-5 1z M14 6l4 4",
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
    @pointerdown="down"
    @pointermove="move"
    @pointerup="end"
    @pointercancel="end"
    @lostpointercapture.self="end"
    @pointerleave="drag === undefined && (start = undefined)"
    @click.capture="suppressClick && $event.detail && $event.stopPropagation()"
  >
    <button
      type="button"
      class="row"
      :aria-expanded="active"
      aria-keyshortcuts="ArrowLeft ArrowRight"
      title="向左滑动或按左方向键显示操作"
      :class="{ dragging: drag !== undefined, revealed: offset < 0 }"
      :style="{ transform: 'translateX(' + offset + 'px)' }"
      @keydown.left.prevent="emit('reveal', true)"
      @keydown.right.prevent="emit('reveal', false)"
      @click="click"
    >
      <LedgerCategory :event="event" :note-first="prefs.notesFirst && !!event.note?.trim()" v-slot="{title}">
        <small>{{
          [showDateAndCurrency && event.date, billClock(event.time), event.isReimbursementReceipt && eventCategoryLabel(event), prefs.notesFirst && event.note?.trim() ? title : event.note]
            .filter(Boolean)
            .join(" · ")
        }}</small>
        <small v-if="locationPreferences.enabled && locationPreferences.display && event.location">{{ event.location.label || "坐标位置" }}</small>
        <small v-if="showTags && event.tags?.length">{{ event.tags.join(" · ") }}</small>
        <small v-if="event.postingLabels?.length" class="posting-labels">
          <span
            v-for="label in event.postingLabels"
            :key="label"
            class="posting-label"
            >{{ label }}</span
          >
        </small>
      </LedgerCategory>
      <img v-if="s.settings.showBillImages === true && event.imageReceipt" class="bill-thumbnail"
        :src="`${appBase}api/v1/receipts/${event.id}/${event.imageReceipt}?owner=${profileId}&thumbnail=1`"
        alt="账单图片" loading="lazy" width="38" height="38"
        @error="(e) => (e.target as HTMLImageElement).hidden = true" />
      <span class="amount">
        <span :data-flow="billFlow(event, devicePrefs.bills)">{{ amountText }}<template v-if="showDateAndCurrency || showTags"> {{ event.currency }}</template></span>
        <small>{{ event.postings.length ? acct(event.postings[0][0]) : "无账户" }}</small>
      </span>
    </button>
    <div class="swipe-actions" :class="{'receipt-actions':event.isReimbursementReceipt || event.kind==='receipt'}" :style="{width:width+'px'}" :inert="!active || drag !== undefined">
      <button
        v-for="a in (event.isReimbursementReceipt || event.kind === 'receipt' ? [actions[2]] : actions)"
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
