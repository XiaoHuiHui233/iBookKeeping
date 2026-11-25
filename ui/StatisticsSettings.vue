<script setup lang="ts">
import { nextTick, ref } from "vue";
import Icon from "./Icon.vue";
import {
  charts,
  defaultOrder,
  chartOrder,
  statistics,
  type Chart,
} from "./statistics";
import { write } from "./store";

const props = defineProps<{ owner: number; route: string }>();
defineEmits<{ navigate: [route: string]; back: [] }>();
const titles: Record<string, string> = {
  statistics: "统计设置",
  chartOrder: "图表排序",
  chartVisibility: "图表显示设置",
};
const visibilityOrder: Chart[] = [
  "balance",
  "claims",
  "flow",
  "spending",
  "assets",
  "category",
  "summary",
];
const busy = ref(false),
  message = ref("");
async function save(patch: Record<string, unknown>) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await write("settings", { owner: props.owner, statistics: patch });
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
async function move(chart: Chart, to: number, handle?: HTMLElement) {
  if (busy.value) return;
  const order = [...chartOrder.value],
    from = order.indexOf(chart);
  if (from === to || to < 0 || to >= order.length) return;
  order.splice(from, 1);
  order.splice(to, 0, chart);
  await save({ order });
  await nextTick();
  if (handle?.isConnected) handle.focus();
}
function drop(event: PointerEvent, chart: Chart) {
  const handle = event.currentTarget as HTMLElement;
  if (!handle.hasPointerCapture(event.pointerId)) return;
  const row = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>("[data-chart]");
  if (row) move(chart, chartOrder.value.indexOf(row.dataset.chart as Chart));
}
</script>
<template>
  <main class="statistics-settings">
    <header>
      <button aria-label="返回" @click="$emit('back')">
        <svg class="back-glyph" viewBox="0 0 12 20" aria-hidden="true">
          <path d="M10.5 1.5 2 10l8.5 8.5" fill="none" stroke="currentColor"
            stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <h1>{{ titles[route] }}</h1>
      <button
        v-if="route === 'chartOrder'"
        :disabled="busy"
        @click="save({ order: defaultOrder })"
      >
        重置
      </button>
    </header>
    <section class="preferences" v-if="route === 'statistics'">
      <label
        >自定义时间范围<input
          role="switch"
          type="checkbox"
          :checked="statistics.customRange"
          :disabled="busy"
          @click.prevent="save({ customRange: !statistics.customRange })"
      /></label>
      <button @click="$emit('navigate', 'chartOrder')">
        图表排序 <Icon name="right" />
      </button>
      <label
        >显示非消费日明细<input
          role="switch"
          type="checkbox"
          :checked="statistics.showEmpty"
          :disabled="busy"
          @click.prevent="save({ showEmpty: !statistics.showEmpty })"
      /></label>
      <button @click="$emit('navigate', 'chartVisibility')">
        图表显示设置 <Icon name="right" />
      </button>
    </section>
    <section class="order" v-else-if="route === 'chartOrder'">
      <div v-for="(key, index) in chartOrder" :key="key" :data-chart="key">
        {{ charts[key] }}
        <button
          class="sort-handle"
          :aria-label="'移动' + charts[key] + '，使用上下方向键'"
          :aria-disabled="busy"
          @pointerdown="
            ($event.currentTarget as HTMLElement).setPointerCapture(
              $event.pointerId,
            )
          "
          @pointerup="drop($event, key)"
          @keydown.up.prevent="
            move(key, index - 1, $event.currentTarget as HTMLElement)
          "
          @keydown.down.prevent="
            move(key, index + 1, $event.currentTarget as HTMLElement)
          "
        >
          <span aria-hidden="true"></span>
        </button>
      </div>
    </section>
    <section v-else>
      <label v-for="key in visibilityOrder" :key="key"
        >显示{{ charts[key]
        }}<input
          role="switch"
          type="checkbox"
          :disabled="busy"
          :checked="statistics.visible?.[key] !== false"
          @click.prevent="
            save({ visible: { [key]: statistics.visible?.[key] === false } })
          "
      /></label>
    </section>
    <p v-if="message" role="alert">{{ message }}</p>
  </main>
</template>
<style scoped>
.statistics-settings {
  --surface: #111;
  --capsule: #1c1c1c;
  --control: #303030;
  --sort-row: #000;
  --divider: #151515;
  --ink: #fff;
  max-width: 720px;
  min-height: 100dvh;
  padding: calc(12px + env(safe-area-inset-top)) 0
    max(16px, env(safe-area-inset-bottom));
  background: var(--surface);
  color: var(--ink);
}
:global(html[data-theme="light"] .statistics-settings) {
  --surface: #f4f4f4;
  --capsule: #fff;
  --control: #fff;
  --sort-row: #fff;
  --divider: #ddd;
  --ink: #191919;
}
.statistics-settings header {
  position: static;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  margin: 0 16px;
  padding: 0;
  background: transparent;
}
header h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
header button {
  display: grid;
  place-items: center;
  height: 44px;
  width: 66px;
  justify-self: end;
  padding: 0;
  border-radius: 22px;
  background: var(--control);
  box-shadow: inset 0 1px 1px #ffffff24, inset 0 -1px 1px #ffffff16;
  color: inherit;
  font-size: 17px;
}
.statistics-settings .back-glyph {
  width: 12px;
  height: 20px;
}
header button:first-child {
  justify-self: start;
  width: 44px;
}
section {
  padding: 0;
  border-radius: 0;
  background: transparent;
  display: grid;
  margin: 20px 16px 0;
  gap: 20px;
}
.preferences {
  margin-top: 27px;
  gap: 22.6667px;
}
section > * {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 55px;
  padding: 0 18px 0 20px;
  border-radius: 27.5px;
  background: var(--capsule);
  font-size: 16px;
  font-weight: 400;
}
.preferences > * {
  min-height: 52px;
  border-radius: 26px;
}
.preferences svg {
  width: 16px;
  height: 18px;
  margin-right: -6px;
  color: #656565;
}
.order {
  gap: 0;
  margin-inline: 0;
}
.order > div {
  font-size: 15px;
  position: relative;
  padding: 0 8px 0 18px;
  border-radius: 0;
  background: var(--sort-row);
}
.order > div::after {
  content: "";
  position: absolute;
  inset: auto 43px 0 20px;
  height: 0.6667px;
  background: var(--divider);
}
.sort-handle {
  display: grid;
  place-items: center;
  touch-action: none;
  cursor: grab;
  background: transparent;
  width: 44px;
  height: 44px;
  padding: 0;
}
.sort-handle span {
  width: 21px;
  height: 2px;
  border-radius: 1px;
  background: #46454a;
  box-shadow:
    0 -5px #46454a,
    0 5px #46454a;
}
input[role="switch"] {
  appearance: none;
  flex: none;
  margin: 0;
  width: 63px;
  height: 28px;
  min-height: 28px;
  padding: 2px;
  border: 0;
  border-radius: 14px;
  background: #59585d;
}
input[role="switch"]:checked {
  background: #2fd159;
}
input::before {
  content: "";
  display: block;
  width: 37px;
  height: 24px;
  border-radius: 12px;
  background: white;
}
input:checked::before {
  transform: translateX(22px);
}
</style>
