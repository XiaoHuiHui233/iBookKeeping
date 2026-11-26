<script setup lang="ts">
import { ref } from "vue";
import { profileId, timePrefs, write } from "./store";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: number }>();
defineEmits<{ back: [] }>();
const week = ref<HTMLDialogElement>(),
  month = ref<HTMLDialogElement>();
const draft = ref(1),
  error = ref("");
type Key = keyof typeof timePrefs.value;
const pending = ref(new Set<Key>());
let queue = Promise.resolve();
async function save(
  key: Key,
  value: boolean | number,
  dialog?: HTMLDialogElement,
) {
  if (pending.value.has(key)) return;
  if (timePrefs.value[key] === value) {
    dialog?.close();
    return;
  }
  const owner = props.owner;
  pending.value.add(key);
  error.value = "";
  queue = queue.then(async () => {
    try {
      if (profileId.value !== owner) return;
      await write("settings", { owner, timePreferences: { [key]: value } });
      dialog?.close();
    } catch (e) {
      error.value = String(e);
    } finally {
      pending.value.delete(key);
    }
  });
  await queue;
}
function show(dialog?: HTMLDialogElement) {
  error.value = "";
  draft.value = timePrefs.value.monthStart;
  dialog?.showModal();
}
function select(value: number) {
  draft.value = Math.max(1, Math.min(31, value));
}
let drag: { y: number; day: number; id: number } | undefined;
function start(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return;
  drag = { y: e.clientY, day: draft.value, id: e.pointerId };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  if (drag?.id === e.pointerId)
    select(drag.day + Math.round((drag.y - e.clientY) / 34));
}
function keyboard(e: KeyboardEvent) {
  const keys: Record<string, number> = {
    Home: 1,
    End: 31,
    ArrowUp: draft.value - 1,
    ArrowDown: draft.value + 1,
    PageUp: draft.value - 5,
    PageDown: draft.value + 5,
  };
  if (e.key in keys) {
    e.preventDefault();
    select(keys[e.key]);
  }
}
function backdrop(e: MouseEvent) {
  const d = e.currentTarget as HTMLDialogElement;
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX >= r.right ||
    e.clientY < r.top ||
    e.clientY >= r.bottom
  )
    d.close();
}
const switches = [
  ["billTime", "账单时间"],
  ["hour24", "24 小时制"],
] as const;
</script>
<template>
  <main class="time-settings">
    <header>
      <button aria-label="返回" @click="$emit('back')">
        <Icon name="back" :size="22" />
      </button>
      <h1>时间设置</h1>
    </header>
    <section>
      <div v-for="[key, label] in switches" :key="key" class="row">
        <span
          >{{ label
          }}<small v-if="key === 'billTime'"
            >开启后，账单时间显示会精确到分钟</small
          ></span
        >
        <button
          role="switch"
          :aria-label="label"
          :aria-checked="timePrefs[key]"
          :disabled="pending.has(key)"
          @click="save(key, !timePrefs[key])"
        ></button>
      </div>
    </section>
    <section>
      <button class="row" @click="show(week)">
        周开始日<span
          >{{ timePrefs.weekStart ? "星期一" : "星期日" }}
          <Icon name="right" :size="14"
        /></span>
      </button>
      <button class="row" @click="show(month)">
        月开始日<span
          >每月{{ timePrefs.monthStart }}日 <Icon name="right" :size="14"
        /></span>
      </button>
    </section>
    <p v-if="error && !week?.open && !month?.open" role="alert">{{ error }}</p>
    <dialog ref="week" class="week" aria-label="周开始日" @click="backdrop">
      <button
        v-for="(label, i) in ['星期日', '星期一']"
        :disabled="pending.has('weekStart')"
        @click="save('weekStart', i, week)"
      >
        {{ label }}
      </button>
      <button @click="week?.close()">取消</button>
      <p v-if="error" role="alert">{{ error }}</p>
    </dialog>
    <dialog
      ref="month"
      class="sheet"
      aria-labelledby="time-picker-title"
      @click="backdrop"
    >
      <div class="handle"></div>
      <div class="sheet-head">
        <button aria-label="关闭" @click="month?.close()">×</button
        ><b id="time-picker-title">选择时间</b
        ><button
          :disabled="pending.has('monthStart')"
          @click="save('monthStart', draft, month)"
        >
          完成
        </button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div
        class="wheel"
        role="spinbutton"
        aria-label="月开始日"
        tabindex="0"
        :aria-valuenow="draft"
        aria-valuemin="1"
        aria-valuemax="31"
        @keydown="keyboard"
        @wheel.prevent="select(draft + Math.sign($event.deltaY))"
        @pointerdown="start"
        @pointermove="move"
        @lostpointercapture="drag = undefined"
      >
        <div class="selection"></div>
        <template v-for="delta in [-4, -3, -2, -1, 0, 1, 2, 3, 4]" :key="delta">
          <span
            v-if="draft + delta >= 1 && draft + delta <= 31"
            aria-hidden="true"
            :style="{
              transform:
                'translateY(' +
                Math.sign(delta) *
                  (Math.abs(delta) * 35 - delta * delta * 1.35) +
                'px) scale(' +
                (1 - Math.abs(delta) * 0.105) +
                ')',
              opacity: 1 - Math.abs(delta) * 0.2,
            }"
            >{{ draft + delta }}</span
          >
        </template>
      </div>
    </dialog>
  </main>
</template>
<style scoped>
.time-settings {
  --bg: #111;
  --card: #1c1c1c;
  --back: #303030;
  --ink: #fff;
  --muted: #a1a1a6;
  --line: #2b2b2b;
  --panel: #262626;
  --option: #424242;
  --selection: #2c2c2e;
  background: var(--bg);
  color: var(--ink);
  min-height: 100dvh;
  padding: max(59px, env(safe-area-inset-top)) 16px 20px;
  font-family: system-ui, sans-serif;
}
:global(html[data-theme="light"] .time-settings) {
  --bg: #f4f4f4;
  --card: white;
  --back: white;
  --ink: #191919;
  --muted: #666;
  --line: #ddd;
  --panel: #fff;
  --option: #eee;
  --selection: #e9e9eb;
}
header,
section {
  max-width: 680px;
  margin-inline: auto;
}
header {
  position: relative;
  display: grid;
  place-items: center;
  justify-content: center;
  height: 44px;
  margin-bottom: 20px;
}
h1 {
  font-size: 18px;
  margin: 0;
}
button {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  box-shadow: none;
}
header button {
  position: absolute;
  left: 0;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--back);
  padding: 0;
}
section {
  padding: 0;
  background: var(--card);
  border-radius: 26px;
  overflow: hidden;
  margin-bottom: 15px;
}
.row {
  width: 100%;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  margin: 0;
  font-size: 17px;
  border-radius: 0;
  color: inherit;
}
.row + .row {
  border-top: 0;
}
.row:first-child {
  position: relative;
}
.row:first-child::after {
  content: "";
  position: absolute;
  inset: auto 18px 0;
  height: 1px;
  background: var(--line);
}
div.row:first-child {
  height: 65px;
}
small,
.row button + span,
button.row span {
  color: var(--muted);
}
small {
  display: block;
  font-size: 12px;
  margin-top: 2px;
}
[role="switch"] {
  width: 63px;
  height: 28px;
  min-height: 28px;
  margin-right: -1px;
  border-radius: 20px;
  padding: 2px;
  background: #555;
  display: flex;
  align-items: center;
}
[role="switch"]::before {
  content: "";
  width: 37px;
  height: 24px;
  border-radius: 20px;
  background: white;
}
[aria-checked="true"] {
  background: #2fd159;
  justify-content: flex-end;
}
dialog {
  color: var(--ink);
  border: 0;
  box-shadow: none;
}
.week {
  transform: translateY(min(12.5px, 2dvh));
  inset: 0;
  margin: auto;
  width: min(319px, calc(100vw - 48px));
  border-radius: 24px;
  background: var(--panel);
  padding: 16px;
}
.week[open] {
  display: grid;
  gap: 9px;
}
.week::backdrop {
  background: rgb(0 0 0 / 47%);
}
.week button {
  background: var(--option);
  height: 47px;
  border-radius: 99px;
}
.sheet {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: 100%;
  max-width: 100%;
  max-height: 90dvh;
  height: 295px;
  padding: 8px 14px 0;
  border-radius: 36px 36px 0 0;
  background: var(--card);
  overflow: hidden;
}
.sheet::backdrop {
  background: rgb(0 0 0 / 28%);
}
.handle {
  width: 35px;
  height: 5px;
  border-radius: 4px;
  background: #c2c4c1;
  margin: auto;
}
.sheet-head {
  height: 70px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sheet-head b {
  font-size: 17px;
  font-weight: 600;
}
.sheet-head button {
  width: 60px;
  font-size: 22px;
}
.sheet-head button:last-child {
  font-size: 17px;
  color: #408fff;
}
.wheel {
  position: absolute;
  inset: 82px 19px 0 14px;
  touch-action: none;
  user-select: none;
  cursor: ns-resize;
  overflow: hidden;
}
.selection,
.wheel span {
  position: absolute;
  top: 71px;
  left: 0;
  right: 0;
  height: 34px;
}
.selection {
  border-radius: 12px;
  background: var(--selection);
}
.wheel span {
  text-align: center;
  line-height: 34px;
  font-size: 22px;
  pointer-events: none;
}
.sheet p {
  position: absolute;
  z-index: 1;
  top: 62px;
  margin: 0;
}
@media (max-height: 480px) {
  .time-settings {
    padding-top: max(8px, env(safe-area-inset-top));
  }
}
</style>
