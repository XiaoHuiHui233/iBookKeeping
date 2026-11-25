<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import CategorySymbol from "./CategorySymbol.vue";
import type { Category } from "./categoryCatalog";
import { reload, write } from "./store";

const props = defineProps<{
  title: string;
  siblings: [string, Category][];
  parent: string;
  owner: number;
  book: number;
  operation: string;
}>();
const emit = defineEmits(["close"]);
const dialog = ref<HTMLDialogElement>(),
  list = ref<HTMLOListElement>();
const original = ref<string[]>([]),
  preview = ref<string[]>([]);
const active = ref(""),
  saving = ref(false),
  error = ref("");
const rows = computed(() => new Map(props.siblings));
const order = computed(() =>
  active.value
    ? preview.value.filter((key) => rows.value.has(key))
    : [...rows.value.keys()],
);
let pointer: number | undefined,
  startY = 0,
  y = 0,
  frame = 0,
  moved = false;
function begin(key: string) {
  original.value = [...rows.value.keys()];
  preview.value = original.value.slice();
  active.value = key;
  error.value = "";
}
function stopPointer() {
  cancelAnimationFrame(frame);
  if (pointer !== undefined && list.value?.hasPointerCapture(pointer))
    list.value.releasePointerCapture(pointer);
  pointer = undefined;
}
function cancel() {
  stopPointer();
  active.value = "";
}
function moveTo(index: number) {
  const keys = preview.value,
    from = keys.indexOf(active.value);
  index = Math.max(0, Math.min(index, keys.length - 1));
  if (from < 0 || index === from) return;
  keys.splice(index, 0, keys.splice(from, 1)[0]);
}
async function drop() {
  stopPointer();
  if (!active.value || saving.value) return;
  if (preview.value.every((key, i) => key === original.value[i]))
    return cancel();
  saving.value = true;
  try {
    await write("category", {
      owner: props.owner,
      book: props.book,
      operation: props.operation,
      parent: props.parent,
      expectedOrder: original.value,
      siblingOrder: preview.value,
    });
  } catch (e) {
    error.value = String(e);
    try {
      await reload();
    } catch {
      /* Keep the last known catalog offline. */
    }
  } finally {
    cancel();
    saving.value = false;
  }
}
function position(scroll: boolean) {
  const el = list.value;
  if (!el || !moved) return;
  const bounds = el.getBoundingClientRect(),
    edge = 52;
  if (scroll) {
    const distance =
      y < bounds.top + edge
        ? y - bounds.top - edge
        : Math.max(0, y - bounds.bottom + edge);
    el.scrollTop += Math.max(-16, Math.min(16, distance / 3));
  }
  const rowHeight = el.firstElementChild?.getBoundingClientRect().height;
  if (rowHeight)
    moveTo(Math.floor((el.scrollTop + y - bounds.top) / rowHeight));
}
function tick() {
  position(true);
  frame = requestAnimationFrame(tick);
}
function down(e: PointerEvent, key: string) {
  if (active.value || saving.value || !e.isPrimary || e.button !== 0) return;
  begin(key);
  pointer = e.pointerId;
  startY = y = e.clientY;
  moved = false;
  list.value!.setPointerCapture(pointer);
}
function move(e: PointerEvent) {
  if (pointer !== e.pointerId) return;
  y = e.clientY;
  if (!moved && Math.abs(startY - y) >= 4) {
    moved = true;
    frame = requestAnimationFrame(tick);
  }
  position(false);
}
function keydown(e: KeyboardEvent, key: string) {
  if (saving.value || pointer !== undefined) return;
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    if (e.repeat) return;
    if (!active.value) begin(key);
    else if (active.value === key) void drop();
  } else if (
    active.value === key &&
    ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)
  ) {
    e.preventDefault();
    const index = preview.value.indexOf(key);
    moveTo(
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? preview.value.length - 1
          : index + (e.key === "ArrowUp" ? -1 : 1),
    );
    const handle = e.currentTarget as HTMLElement;
    nextTick(() => {
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: "nearest" });
    });
  } else if (e.key === "Tab" && active.value) cancel();
}
function back() {
  if (saving.value) return;
  if (active.value) cancel();
  else emit("close");
}
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(stopPointer);
</script>
<template>
  <dialog
    ref="dialog"
    class="child-sort"
    :aria-label="title"
    @cancel.prevent.stop="back"
    @keydown.esc.stop.prevent="back"
  >
    <header>
      <button aria-label="返回分类列表" :disabled="saving" @click="back">
        <span aria-hidden="true" class="chevron" />
      </button>
      <h2>{{ title }}</h2>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p id="sort-help" class="sr-help">
      按空格或回车开始排序，方向键移动，再按空格或回车确认，Esc 取消。
    </p>
    <span class="sr-help" aria-live="polite">{{
      active
        ? rows.get(active)?.name +
          "，第 " +
          (preview.indexOf(active) + 1) +
          " 项"
        : ""
    }}</span>
    <ol
      ref="list"
      @pointermove="move"
      @pointerup="
        (e) => {
          if (pointer === e.pointerId) {
            move(e);
            drop();
          }
        }
      "
      @pointercancel="
        (e) => {
          if (pointer === e.pointerId) cancel();
        }
      "
      @lostpointercapture="
        (e) => {
          if (pointer === e.pointerId) cancel();
        }
      "
    >
      <li v-for="key in order" :key="key" :class="{ moving: active === key }">
        <CategorySymbol :path="key" :row="rows.get(key)" /><span>{{
          rows.get(key)?.name
        }}</span>
        <button
          :aria-label="'排序 ' + rows.get(key)?.name"
          aria-describedby="sort-help"
          :aria-pressed="active === key"
          :aria-disabled="saving"
          @pointerdown="down($event, key)"
          @keydown="keydown($event, key)"
        >
          <i aria-hidden="true" />
        </button>
      </li>
    </ol>
  </dialog>
</template>
<style scoped>
dialog.child-sort {
  position: fixed;
  inset: 0;
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: 0;
  width: min(100%, 520px);
  max-width: 100%;
  height: 100dvh;
  max-height: none;
  box-sizing: border-box;
  background: light-dark(var(--bg), #111);
  color: inherit;
  color-scheme: inherit;
}
.child-sort[open] {
  display: flex;
  flex-direction: column;
}
.child-sort header {
  position: relative;
  display: grid;
  justify-content: stretch;
  place-items: center;
  flex: none;
  padding: env(safe-area-inset-top) 52px 0;
  min-height: 56px;
}
.chevron {
  width: 10px;
  height: 10px;
  border-left: 2px solid;
  border-bottom: 2px solid;
  transform: rotate(45deg);
}
.child-sort h2 {
  font-size: 18px;
  text-align: center;
  margin: 0;
}
.child-sort header button {
  position: absolute;
  left: 8px;
  bottom: 6px;
  display: grid;
  place-items: center;
  padding: 0;
}
.child-sort button {
  width: 44px;
  height: 44px;
  background: transparent;
  color: inherit;
  border: 0;
  cursor: pointer;
}
.child-sort ol {
  overflow: auto;
  overscroll-behavior: contain;
  overflow-anchor: none;
  list-style: none;
  margin: 0;
  padding: 0 0 env(safe-area-inset-bottom);
  min-height: 0;
  flex: 1;
}
.child-sort li {
  position: relative;
  box-sizing: border-box;
  height: 60px;
  padding: 0 12px 0 25px;
  display: flex;
  align-items: center;
  gap: 10px;
  background: light-dark(var(--card), #1c1c1c);
  --symbol-size: 35px;
}
.child-sort li:not(:last-child)::after {
  content: "";
  position: absolute;
  bottom: 0;
  left: 16px;
  right: 16px;
  height: 1px;
  background: light-dark(#dedede, #353535);
}
.child-sort li > span:nth-child(2) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.child-sort li button {
  flex: none;
  margin-left: auto;
  display: grid;
  place-items: center;
  touch-action: none;
  user-select: none;
  cursor: grab;
}
.child-sort li.moving {
  background: light-dark(#e6e9ed, #343434);
}
.child-sort li i {
  width: 22px;
  height: 14px;
  box-sizing: border-box;
  border-block: 2px solid;
  display: grid;
  align-items: center;
  color: #909095;
}
.child-sort li i::after {
  content: "";
  border-top: 2px solid;
}
.sr-help {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
}
</style>
