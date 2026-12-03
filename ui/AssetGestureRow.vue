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
      <button type="button" class="asset-swipe-delete" @click="action('delete', $event)">删除</button>
      <button type="button" class="asset-swipe-visibility" @click="action(hidden ? 'unhide' : 'hide', $event)">{{ hidden ? '取消隐藏' : '隐藏' }}</button>
      <button type="button" class="asset-swipe-edit" @click="action('edit', $event)">编辑</button>
    </div>
  </component>
</template>

<style scoped>
.asset-swipe-row { position: relative; overflow: hidden; touch-action: pan-y pinch-zoom; }
.asset-swipe-front { position: relative; z-index: 1; background: var(--card); transition: transform .16s ease-out; }
.asset-swipe-front, .asset-swipe-front :deep(*) { user-select: none; -webkit-touch-callout: none; }
.asset-swipe-front.asset-row-swiping { transition: none; }
.asset-row-lifted { z-index: 2; box-shadow: 0 3px 12px #0003; }
.asset-swipe-actions { position: absolute; inset: 0 0 0 auto; display: grid; grid-template-columns: 1fr 1.45fr 1fr; }
.asset-swipe-actions button { border: 0; border-radius: 0; padding: 4px; color: #fff; font-size: 13px; }
.asset-swipe-delete { background: #c43b38; }
.asset-swipe-visibility { background: #2268c8; }
.asset-swipe-edit { background: #595e66; }
@media (prefers-reduced-motion: reduce) { .asset-swipe-front { transition: none; } }
</style>
