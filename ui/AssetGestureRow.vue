<script setup lang="ts">
import { computed } from "vue";
import type { Row } from "./store";
import { assetTrayWidth, type AssetRowGestures, type AssetRowOperation } from "./useAssetRowGestures";

const props = defineProps<{
  as: "div" | "li";
  group: string;
  members: Row[];
  gestures: AssetRowGestures;
  hidden?: boolean;
  inactive?: boolean;
}>();
const emit = defineEmits<{action: [operation: AssetRowOperation, members: Row[], trigger?: HTMLElement]}>();
const id = computed(() => props.members[0].id);
const opened = computed(() => props.gestures.opened.value === id.value);
const swiping = computed(() => props.gestures.swiping(id.value));
const raised = computed(() => props.gestures.lift.value?.id === id.value);
const y = computed(() => props.gestures.lift.value?.offsets.get(id.value));
function activate(callback: () => void) {
  if (props.inactive || props.gestures.lift.value) return;
  if (opened.value) props.gestures.reveal(id.value, false);
  else callback();
}
function closeFromKey(event: KeyboardEvent, escape = false) {
  if (!opened.value) return;
  if (escape) event.stopPropagation();
  event.preventDefault();
  props.gestures.reveal(id.value, false);
  (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-asset-detail]")?.focus({preventScroll:true});
}
function action(operation: AssetRowOperation, event: MouseEvent) {
  if (props.inactive || !opened.value || swiping.value) return;
  props.gestures.reveal(id.value, false);
  const trigger = (event.currentTarget as HTMLElement).closest("[data-asset-row]")?.querySelector<HTMLElement>("[data-asset-detail]");
  emit("action", operation, props.members, trigger ?? undefined);
}
</script>

<template>
  <component :is="as" class="asset-swipe-row" :class="{'asset-row-lifted':raised}"
    :data-asset-row="id" :data-account-ids="members.map(a=>a.id).join(',')"
    :style="y === undefined ? undefined : {transform:`translateY(${y}px)`}"
    @pointerdown="gestures.down($event, id, group)" @pointermove="gestures.move($event, id)"
    @pointerup="gestures.end($event, id)" @pointercancel="gestures.end($event, id)"
    @lostpointercapture.self="gestures.end($event, id)" @pointerleave="gestures.leave($event, id)"
    @touchmove="gestures.touchMove($event, id)" @contextmenu.prevent
    @click.capture="gestures.captureClick($event, id)"
    @keydown.left.prevent="!inactive && !gestures.lift.value && gestures.reveal(id, true)" @keydown.right="closeFromKey($event)"
    @keydown.esc="closeFromKey($event, true)">
    <div class="asset-swipe-front" :class="{'asset-row-swiping':swiping}"
      :style="{transform:`translateX(${gestures.offset(id)}px)`}">
      <slot :opened="opened" :activate="activate" />
    </div>
    <div class="asset-swipe-actions" :style="{width:`${assetTrayWidth}px`}"
      :inert="!opened || swiping" :aria-hidden="!opened || swiping">
      <button type="button" class="asset-swipe-delete" @click="action('delete', $event)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V4q0-1 1-1h4q1 0 1 1v2M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14M10 9v9m4-9v9" /></svg><span>删除</span>
      </button>
      <button type="button" class="asset-swipe-visibility" @click="action(hidden ? 'unhide' : 'hide', $event)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12Q12-3 23 12 12 27 1 12Z" /><circle cx="12" cy="12" r="4" /><path d="M3 3l18 18" /></svg><span>{{ hidden ? '取消隐藏' : '隐藏' }}</span>
      </button>
      <button type="button" class="asset-swipe-edit" @click="action('edit', $event)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5H6q-3 0-3 3v10q0 3 3 3h10q3 0 3-3v-7m-10 4 1-3L20 2l2 2-10 10Z" /></svg><span>编辑</span>
      </button>
    </div>
  </component>
</template>

<style scoped>
.asset-swipe-row { position: relative; overflow: hidden; touch-action: pan-y pinch-zoom; }
.asset-swipe-front { position: relative; z-index: 1; background: var(--card); transition: transform .16s ease-out; }
.asset-swipe-front, .asset-swipe-front :deep(*) { user-select: none; -webkit-touch-callout: none; }
.asset-swipe-front.asset-row-swiping { transition: none; }
.asset-row-lifted { z-index: 2; box-shadow: 0 3px 12px #0003; }
.asset-swipe-actions {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  background: var(--bg);
}
.asset-swipe-actions button {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 3px;
  padding: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.asset-swipe-actions svg {
  width: 60px;
  height: 37px;
  padding: 6px;
  border-radius: 20px;
  fill: none;
  stroke: white;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.asset-swipe-actions button:active svg { opacity: .72; }
.asset-swipe-delete svg { background: #ff454c; }
.asset-swipe-visibility svg { background: #477ea9; }
.asset-swipe-edit svg { background: #474747; }
@media (prefers-reduced-motion: reduce) { .asset-swipe-front { transition: none; } }
</style>
