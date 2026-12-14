<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { cycleFocus, outsideDialog } from "./dialog";
import { useSurfacePlacement } from "./placement";

const props = defineProps<{ anchor: HTMLElement; label: string; placement?: "trigger"; archiveBubble?: boolean }>();
const emit = defineEmits<{ dismiss: [] }>();
const panel = ref<HTMLDialogElement>();
const position = ref<Record<string, string>>({});
const below = ref(false);
let observer: ResizeObserver | undefined;

function place() {
  if (!panel.value?.open) return;
  const {left, right, top, bottom} = props.anchor.getBoundingClientRect();
  if (props.placement === "trigger") {
    const width = Math.min(248, Math.max(0, window.innerWidth - 16));
    const x = Math.max(8, Math.min(right - width, window.innerWidth - width - 8));
    const y = Math.max(8, Math.min(top, window.innerHeight - panel.value.offsetHeight - 8));
    position.value = {left: `${x}px`, top: `${y}px`, width: `${width}px`};
    return;
  }
  const edge = Math.max(13, Math.min(window.innerWidth - 12, left - 10));
  const maxWidth = Math.min(240, Math.max(0, window.innerWidth - 24));
  const safeTop = Math.max(8, parseFloat(window.getComputedStyle?.(panel.value).getPropertyValue?.("--action-safe-top")) || 0);
  below.value = !!props.archiveBubble && edge - 12 < Math.min(180, maxWidth);
  if (below.value) {
    const width = maxWidth;
    const height = panel.value.offsetHeight;
    const x = Math.min(Math.max(12, right - width), window.innerWidth - width - 12);
    const y = Math.max(safeTop, Math.min(bottom + 8, window.innerHeight - height - 8));
    position.value = {left:`${x}px`, top:`${y}px`, width:`${width}px`};
    return;
  }
  const width = Math.min(240, edge - 12);
  const height = panel.value.offsetHeight;
  const center = (top + bottom) / 2;
  const y = Math.max(8, Math.min(Math.max(safeTop, center - height / 2), window.innerHeight - height - 8));
  const tip = Math.max(16, Math.min(height - 16, center - y));
  position.value = {left: `${edge - width}px`, top: `${y}px`, width: `${width}px`, "--tip-y": `${tip}px`};
}
function dismiss() { emit("dismiss"); }
function outside(event: MouseEvent) {
  if (outsideDialog(event)) dismiss();
}
function keydown(event: KeyboardEvent) {
  // The enclosing hidden-assets dialog owns a different focus loop and Escape action.
  event.stopPropagation();
  if (event.key === "Escape") {
    event.preventDefault();
    dismiss();
  } else cycleFocus(event, panel.value);
}
function close() {
  if (panel.value?.open) panel.value.close();
}
defineExpose({ close });

onMounted(() => {
  // Keep the dialog under its owning view in the DOM. showModal lifts it above
  // that view, even when the view itself is in the browser's top layer.
  if (!panel.value) return;
  props.anchor.focus({ preventScroll: true });
  panel.value.showModal();
  if (props.archiveBubble) panel.value.querySelector<HTMLButtonElement>("button")?.focus({preventScroll:true});
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(place);
    observer.observe(panel.value);
  }
});
useSurfacePlacement(place, "anchor");
onBeforeUnmount(() => {
  observer?.disconnect();
  close();
});
</script>

<template>
  <dialog ref="panel" class="anchored-action-menu" :class="{ 'anchored-action-trigger': placement === 'trigger', 'archive-action-bubble': archiveBubble, 'archive-action-below': below }" :aria-label="label" :style="position"
    @click="outside" @cancel.stop.prevent="dismiss" @keydown="keydown">
    <div class="anchored-action-rows"><slot /></div>
  </dialog>
</template>

<style scoped>
.anchored-action-menu {
  --action-menu-glass: light-dark(rgb(245 245 248 / 94%), rgb(52 52 55 / 94%));
  --action-safe-top: env(safe-area-inset-top, 0px);
  position: fixed;
  inset: auto;
  box-sizing: border-box;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  overflow: visible;
  border-radius: 32px;
  background: transparent;
  color: light-dark(var(--text), #fff);
  box-shadow: 0 8px 30px rgb(0 0 0 / 32%);
  /* The panel and tip share a glass layer; the scroll box only clips the rows. */
}
.anchored-action-menu::backdrop { background: transparent; }
.anchored-action-rows, .anchored-action-menu::after { background: var(--action-menu-glass); }
.anchored-action-rows {
  box-sizing: border-box;
  max-height: calc(100dvh - 16px);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 16px;
  box-shadow: inset 0 0 1px 1px rgb(127 127 127 / 20%);
  border-radius: inherit;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.anchored-action-menu::after {
  content: "";
  position: absolute;
  top: var(--tip-y);
  left: calc(100% - 1px);
  width: 10px;
  height: 19px;
  transform: translateY(-50%);
  clip-path: polygon(0 0, 100% 50%, 0 100%);
  pointer-events: none;
}
.archive-action-below::after, .anchored-action-trigger::after { content: none; }
.archive-action-bubble.archive-action-bubble { --action-menu-glass: rgb(52 52 52 / 88%); border-radius: 31px; color: #fff; }
@media (prefers-reduced-motion: no-preference) {
  .archive-action-bubble[open] { animation: archive-action-enter 130ms ease-out; }
}
@keyframes archive-action-enter { from { opacity: 0; translate: 4px 0; } to { opacity: 1; translate: 0 0; } }
.anchored-action-trigger > .anchored-action-rows { gap: 0; padding: 8px 14px; }
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .anchored-action-menu {
    --action-menu-glass: light-dark(rgb(245 245 248 / 78%), rgb(52 52 52 / 78%));
  }
  .anchored-action-rows, .anchored-action-menu::after {
    -webkit-backdrop-filter: blur(22px) saturate(135%);
    backdrop-filter: blur(22px) saturate(135%);
  }
}
</style>
