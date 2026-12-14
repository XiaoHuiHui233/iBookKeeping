<script setup lang="ts">
import { computed, ref } from "vue";
import { phone } from "./appearance";
const props = defineProps<{
  compact?: boolean;
  installment?: boolean;
  templateRow?: boolean;
  history?: boolean;
  links?: boolean;
  linksOnly?: boolean;
  hideEditDelete?: boolean;
  disableRemove?: boolean;
  finish?: boolean;
  readonly?: boolean;
  disableToggle?: boolean;
  disableEditDelete?: boolean;
  active: boolean;
  paused: boolean;
  pending: boolean;
}>();
const emit = defineEmits<{
  select: [];
  links: [];
  reveal: [boolean];
  edit: [];
  bills: [];
  toggle: [];
  remove: [];
}>();
const front = ref<HTMLButtonElement>();
const directional = computed(() => props.installment || props.templateRow);
const distance = computed(() => {
  if (props.templateRow) return 132;
  if (!props.installment) return props.compact ? 112 : 224;
  if (!phone.value) return 180;
  const standardActions = props.linksOnly ? 0 : props.hideEditDelete ? 1 : 3;
  return standardActions * 60 + (props.links ? 80 : 0);
});
const offset = ref<number>();
let gesture: { id: number; x: number; y: number; open: boolean } | undefined;
let swallow = false;
function down(e: PointerEvent) {
  if (props.readonly || !e.isPrimary || e.button !== 0) return;
  swallow = false;
  if (directional.value) front.value?.setPointerCapture(e.pointerId);
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, open: props.active };
}
function move(e: PointerEvent) {
  if (!gesture || gesture.id !== e.pointerId) return;
  const dx = e.clientX - gesture.x,
    dy = e.clientY - gesture.y;
  if (offset.value === undefined) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
    swallow = true;
    if (
      Math.abs(dx) <= 1.25 * Math.abs(dy) ||
      (directional.value && (gesture.open ? dx < 0 : dx > 0))
    ) {
      gesture = undefined;
      return;
    }
    if (!directional.value) front.value?.setPointerCapture(e.pointerId);
    emit("reveal", true);
  }
  offset.value = Math.min(
    distance.value,
    Math.max(
      0,
      gesture.open ? distance.value - dx : directional.value ? -dx : Math.abs(dx),
    ),
  );
}
function end(e: PointerEvent) {
  if (!gesture || gesture.id !== e.pointerId) return;
  if (props.templateRow && gesture.open && offset.value === undefined && e.type === "pointerup") {
    swallow = true;
    close();
  } else if (offset.value !== undefined)
    emit(
      "reveal",
      e.type !== "pointerup"
        ? gesture.open
        : offset.value > (gesture.open ? distance.value - 24 : 24),
    );
  gesture = undefined;
  offset.value = undefined;
}
function click(e: MouseEvent) {
  if (swallow && e.detail) return;
  if (props.active) close();
  else if (!props.installment) {
    if (props.compact) emit("select");
    else emit("edit");
  }
}
function close() {
  emit("reveal", false);
  front.value?.focus();
}
</script>
<template>
  <div
    class="rule-shell"
    :class="{ installment, 'template-swipe': templateRow }"
    @keydown.esc.stop.prevent="close"
  >
    <button
      ref="front"
      :class="[
        history ? 'history-card' : 'rule-item',
        { dragging: offset !== undefined },
      ]"
      :aria-expanded="readonly ? undefined : active"
      :aria-keyshortcuts="readonly ? undefined : 'ArrowLeft ArrowRight Escape'"
      :title="
        readonly
          ? undefined
          : directional
            ? '向左滑动或按左方向键显示操作'
            : '向左或向右滑动，或按方向键显示操作'
      "
      :style="{
        transform: 'translateX(-' + (offset ?? (active ? distance : 0)) + 'px)',
      }"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="end"
      @pointercancel="end"
      @lostpointercapture.self="end"
      @pointerleave="
        !directional && offset === undefined && (gesture = undefined)
      "
      @keydown.left.prevent="!readonly && emit('reveal', true)"
      @keydown.right.prevent="
        !readonly && emit('reveal', directional ? false : !active)
      "
      @click="click"
    >
      <slot />
    </button>
    <div
      v-if="!readonly"
      class="rule-tray"
      :style="{ width: distance + 'px' }"
      :inert="!active || offset !== undefined"
      :aria-hidden="!active || offset !== undefined"
    >
      <button
        v-if="installment && !linksOnly"
        :disabled="pending || disableToggle"
        @click="emit('toggle')"
      >
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path d="M3 4h18v5H3z M5 9v11h14V9 M9 13h6" /></svg></span
        >{{ finish ? "完结" : "归档" }}
      </button>
      <button v-else-if="!compact && !installment" @click="emit('bills')">
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path d="M10 20H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4M8 7h6M8 10h3M19 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 4 4" /></svg></span
        >查看账单
      </button>
      <button
        v-if="!compact && !installment"
        :disabled="pending"
        @click="emit('toggle')"
      >
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path
              :d="paused ? 'M8 4l12 8-12 8z' : 'M8 4v16 M16 4v16'"
            /></svg></span
        >{{ paused ? "继续执行" : "暂停执行" }}
      </button>
      <button v-if="links" class="linked" @click="emit('links')">
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5" /></svg
        ></span>
        查看关联流水
      </button>
      <button
        v-if="!linksOnly && !hideEditDelete"
        :disabled="disableEditDelete"
        @click="emit('edit')"
      >
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path :d="compact ? 'm4 16 12-12 4 4L8 20l-5 1z M14 6l4 4' : 'M14 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-7M10 14l1-3 8-8 2 2-8 8z'" /></svg></span
        >编辑
      </button>
      <button
        v-if="!linksOnly && !hideEditDelete"
        :disabled="pending || disableEditDelete || disableRemove"
        @click="emit('remove')"
      >
        <span aria-hidden="true"
          ><svg viewBox="0 0 24 24">
            <path
              d="M3 6h18 M9 6V3h6v3 M6 7l1 14h10l1-14 M10 10v7 M14 10v7"
            /></svg></span
        >删除
      </button>
    </div>
  </div>
</template>
<style scoped>
.rule-shell {
  position: relative;
  overflow: hidden;
  background: black;
  border-radius: 16px;
}
.rule-item,
.history-card {
  position: relative;
  z-index: 1;
  background: var(--card);
  border-radius: 16px;
  touch-action: pan-y pinch-zoom;
  user-select: none;
  transition: transform 0.16s ease-out;
}
.rule-item.dragging,
.history-card.dragging {
  transition: none;
}
.rule-tray {
  position: absolute;
  inset: 0 0 0 auto;
  width: 224px;
  display: flex;
  align-items: center;
}
.rule-tray button {
  background: transparent;
  color: white;
  width: 56px;
  padding: 0;
  display: grid;
  justify-items: center;
  gap: 4px;
  font-size: 12px;
}
.rule-tray span {
  border-radius: 50%;
  width: 40px;
  height: 40px;
  background: #477ca4;
  display: grid;
  place-items: center;
  font-size: 22px;
}
.rule-tray button:nth-child(2) span {
  background: #ae7229;
}
.rule-tray button:nth-child(3) span {
  background: #555;
}
.rule-tray button:nth-child(4) span {
  background: #c74340;
}
.rule-tray svg {
  width: 20px;
  fill: none;
  stroke: white;
  stroke-width: 2;
}
.installment .rule-tray button:nth-child(2) span {
  background: #555;
}
.installment .rule-tray button:last-child span {
  background: #ef3843;
}
@media (prefers-reduced-motion: reduce) {
  .rule-item,
  .history-card {
    transition: none;
  }
}
</style>
