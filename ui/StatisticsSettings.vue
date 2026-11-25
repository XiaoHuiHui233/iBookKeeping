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
        <Icon name="back" />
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
    <section v-if="route === 'statistics'">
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
    <section v-else-if="route === 'chartOrder'">
      <div v-for="(key, index) in chartOrder" :key="key" :data-chart="key">
        {{ charts[key] }}
        <button
          class="handle"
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
          ☰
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
  background: var(--bg);
  color: var(--text);
  min-height: 100dvh;
  padding: 12px 16px;
}
header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
}
header h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  text-align: center;
}
header button {
  display: grid;
  place-items: center;
  height: 44px;
  padding: 0 16px;
  border-radius: 999px;
  background: var(--card);
  color: var(--text);
}
header button:first-child {
  justify-self: start;
  width: 44px;
  padding: 0;
}
header button:last-child {
  justify-self: end;
}
section {
  margin: 20px auto;
}
section > button,
section > label,
section > [data-chart] {
  display: flex;
  width: 100%;
  justify-content: space-between;
  align-items: center;
  min-height: 53px;
  padding: 0 20px;
  background: var(--card);
}
section > button,
section > label {
  border-radius: 999px;
}
section > button + *,
section > label + * {
  margin-top: 20px;
}
section > [data-chart] + [data-chart] {
  border-top: 1px solid var(--line);
}
.handle {
  touch-action: none;
  cursor: grab;
  color: var(--muted);
  background: transparent;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  text-align: right;
}
input[role="switch"] {
  appearance: none;
  margin: 0;
  flex-shrink: 0;
  width: 44px;
  height: 26px;
  min-height: 26px;
  border: 0;
  border-radius: 20px;
  background: #777;
  padding: 3px;
}
input[role="switch"]:checked {
  background: #32c759;
}
input:before {
  content: "";
  display: block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: white;
}
input:checked:before {
  transform: translateX(18px);
}
html[data-theme="dark"] .statistics-settings {
  --bg: #111;
  --card: #242424;
}
</style>
