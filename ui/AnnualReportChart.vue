<script setup lang="ts">
import { computed, useId } from "vue";
import Icon from "./Icon.vue";
import type { Row } from "./store";

const props = defineProps<{
  kind: "spending" | "assets";
  months: readonly Row[];
  year: string;
  asOf: string;
  money: (amount: number) => string;
  axisMoney: (amount: number) => string;
  line?: boolean;
  exchange?: boolean;
}>();
const metric = defineModel<string>("metric", {required:true});
const month = defineModel<string>("month", {required:true});
const emit = defineEmits<{ toggleLine: []; toggleExchange: [] }>();

const labels = { expense:"支出", income:"收入", surplus:"结余", net:"净资产", assets:"总资产", debt:"总负债" };
const isStock = computed(() => props.kind === "assets");
const keys = computed(() => isStock.value ? ["net", "assets", "debt"] as const : ["expense", "income", "surplus"] as const);
const metricLabel = computed(() => labels[metric.value as keyof typeof labels]);
const title = computed(() => metricLabel.value + (isStock.value ? "趋势图" : "统计图"));
const gradient = `${useId()}-annual-asset-fill`;
const width = 325, height = 162, barWidth = 14;
const slots = computed(() => {
  const byMonth = new Map(props.months.map(row => [row.month, row]));
  return Array.from({length:12}, (_, index) => {
    const key = `${props.year}-${String(index + 1).padStart(2, "0")}`;
    const future = key > props.asOf.slice(0, 7);
    // Future posted flows may be in scope, but a future stock cannot be observed yet.
    const row = isStock.value && future ? undefined : byMonth.get(key);
    const value = row?.[metric.value];
    return { key, future, number:index+1, label:`${props.year}年${index+1}月`, x:(index+.5)*width/12,
      value: Number.isFinite(value) ? Number(value) : null, row };
  });
});
type Slot = (typeof slots.value)[number];
const available = computed(() => slots.value.filter(slot => slot.row));
const selected = computed(() => available.value.find(slot => slot.key === month.value)
  ?? available.value.filter(slot => !slot.future).at(-1) ?? available.value[0]);
function select(key: string) {
  if (available.value.some(slot => slot.key === key)) month.value = key;
}
function valueLabel(slot?: Slot) {
  if (!slot?.row) return "—";
  if (slot.value !== null) return props.money(slot.value);
  const missing = slot.row?.missing;
  if (isStock.value && Array.isArray(missing) && missing.length) return `缺少 ${missing.join("、")} 汇率`;
  return isStock.value ? "无有效快照" : "—";
}

const values = computed(() => slots.value.flatMap(slot => slot.value === null ? [] : [slot.value]));
const average = computed(() => values.value.length ? values.value.reduce((total,v) => total + v,0) / values.value.length : null);
const flowScale = computed(() => {
  const min = Math.min(0, ...values.value), max = Math.max(0, ...values.value);
  // The zero line stays at the signed scale's true origin, including all-positive/negative years.
  const scale = (height - 2) / (max - min || 1);
  const zero = max === min ? height/2 : 1 + max*scale;
  return { scale, zero };
});
const bars = computed(() => {
  const { scale, zero } = flowScale.value;
  return slots.value.flatMap(({key,x,value}) => value === null || value === 0 ? [] : [{key,x:x-barWidth/2,
    y: value > 0 ? zero-value*scale : zero, height: Math.abs(value)*scale, positive: value > 0 }]);
});
const averageY = computed(() => average.value === null ? null : flowScale.value.zero - average.value*flowScale.value.scale);
const stockRange = computed(() => {
  if (!values.value.length) return {y: (_:number) => height/2, ticks: []};
  const min = Math.min(...values.value), max = Math.max(...values.value);
  const y = (v:number) => max === min ? height/2 : 10 + (max-v)*(height-20)/(max-min);
  const ticks = max === min ? [min] : [max, Math.round(min+(max-min)/2), min];
  return {y, ticks:[...new Set(ticks)].map(value => ({value,y:y(value),label:
    Math.abs(value) >= 1e6 ? `${(value/1e6).toFixed(2)}w` : props.axisMoney(value)}))};
});
const points = computed(() => slots.value.map(slot => slot.value === null ? null : ({ x:slot.x, key:slot.key,
  y:isStock.value ? stockRange.value.y(slot.value) : flowScale.value.zero-slot.value*flowScale.value.scale })));
const paths = computed(() => {
  const lines: string[] = [], areas: string[] = [];
  let segment = "", first = 0;
  for (const [i, point] of points.value.entries()) {
    if (!point) continue;
    const prev = points.value[i-1];
    if (!prev) {
      first = point.x;
      segment = `M${point.x},${point.y}`;
    } else {
      const mid = (prev.x+point.x)/2;
      segment += ` C${mid},${prev.y} ${mid},${point.y} ${point.x},${point.y}`;
    }
    if (!points.value[i+1]) {
      lines.push(segment);
      if (point.x !== first) areas.push(`${segment} L${point.x},${height} H${first} Z`);
    }
  }
  return { line:lines.join(" "), area:areas.join(" ") };
});
</script>

<template>
  <section class="annual-chart" :data-annual-chart="kind">
    <header class="annual-heading">
      <h2><Icon name="trend" :size="16" />{{ title }}</h2>
      <small v-if="!isStock" data-annual-mean>平均值: {{ average === null ? '—' : money(Math.abs(average) < .5 ? 0 : average) }}</small>
      <button v-if="!isStock" type="button" class="chart-tool" aria-label="切换图表类型" :aria-pressed="line" @click="emit('toggleLine')">
        <Icon :name="line ? 'trend' : 'bars'" :size="17" />
      </button>
      <button v-else type="button" class="chart-tool" aria-label="汇率折算设置" :aria-expanded="exchange" @click="emit('toggleExchange')">
        <Icon :name="exchange ? 'up' : 'down'" :size="16" />
      </button>
    </header>
    <label class="annual-picker" :class="{ inactive: !selected }">
      <span data-annual-selection aria-live="polite">{{ selected?.label ?? `${year}年` }} <b>{{ valueLabel(selected) }}</b></span>
      <Icon name="right" :size="13" />
      <select :value="selected?.key ?? ''" :aria-label="isStock ? '查看资产月份' : '查看收支月份'" :disabled="!selected"
        @change="select(($event.target as HTMLSelectElement).value)">
        <option v-if="!selected" value="">无可查看月份</option>
        <option v-for="slot in slots" :key="slot.key" :value="slot.key" :disabled="!slot.row">{{ slot.label }}</option>
      </select>
    </label>

    <div class="annual-layout" :class="{ 'has-values-axis': isStock }">
      <div v-if="isStock" class="annual-values-axis" aria-hidden="true">
        <span v-for="tick in stockRange.ticks" :key="tick.value" :style="{top:tick.y/height*100+'%'}">{{ tick.label }}</span>
      </div>
      <div class="annual-plot">
        <svg :viewBox="`0 0 ${width} ${height}`" preserveAspectRatio="none" aria-hidden="true" data-annual-plot>
          <template v-if="isStock">
            <defs>
              <linearGradient :id="gradient" x1="0%" x2="0%" y1="0%" y2="100%">
                <stop offset="0%" stop-color="#ffbf22" stop-opacity=".34" />
                <stop offset="100%" stop-color="#ffbf22" stop-opacity=".07" />
              </linearGradient>
            </defs>
            <g class="plot-grid">
              <line v-for="tick in stockRange.ticks" :key="tick.value" x1="0" :x2="width" :y1="tick.y" :y2="tick.y" />
              <line v-for="slot in slots" :key="slot.key" :x1="slot.x" :x2="slot.x" y1="0" :y2="height" />
            </g>
            <path v-if="paths.area" data-annual-area :d="paths.area" :fill="`url(#${gradient})`" />
          </template>
          <template v-else>
            <rect v-for="slot in (line ? [] : slots)" :key="slot.key" class="bar-track" :data-annual-track="slot.key"
              :x="slot.x-barWidth/2" y="0" :width="barWidth" :height="height" rx="5" :class="{ future:slot.future && !slot.row }" />
            <line v-if="values.length" class="zero-line" data-annual-zero x1="0" :x2="width" :y1="flowScale.zero" :y2="flowScale.zero" />
            <rect v-for="bar in (line ? [] : bars)" :key="bar.key" :data-annual-bar="bar.key"
              :data-annual-sign="bar.positive ? 'positive' : 'negative'" :x="bar.x" :y="bar.y" :width="barWidth" :height="bar.height"
              :rx="Math.min(4,bar.height/2)" :class="metric==='surplus' ? (bar.positive ? 'positive' : 'negative') : metric" />
            <line v-if="averageY !== null" class="mean-line" data-annual-mean-line x1="0" :x2="width" :y1="averageY" :y2="averageY" />
          </template>
          <path v-if="isStock || line" class="annual-line" data-annual-line :d="paths.line" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" />
        </svg>
        <div v-if="isStock || line" class="annual-dots" aria-hidden="true">
          <i v-for="point in points.filter(p=>p!==null)" :key="point.key" :class="{ selected:point.key===selected?.key }"
            :style="{left:point.x/width*100+'%',top:point.y/height*100+'%'}" />
        </div>
        <div class="annual-grid plot-targets" aria-hidden="true">
          <span v-for="slot in slots" :key="slot.key" :data-annual-hit="slot.key" :class="{ selectable:slot.row }" @click="select(slot.key)" />
        </div>
      </div>
      <div class="annual-grid month-axis" :aria-label="isStock ? '资产月份' : '收支月份'" role="group">
        <button v-for="slot in slots" :key="slot.key" type="button" :data-annual-month="slot.key" :disabled="!slot.row"
          :aria-label="`${slot.label} ${valueLabel(slot)}`" :aria-pressed="selected?.key === slot.key" @click="select(slot.key)">
          {{ slot.number }}月
        </button>
      </div>
    </div>
    <div class="annual-segments" :aria-label="isStock ? '资产图指标' : '收支图指标'" role="group">
      <button v-for="key in keys" :key="key" type="button" :aria-pressed="metric === key" @click="metric = key">{{ labels[key] }}</button>
    </div>
    <slot />
  </section>
</template>

<style scoped>
.annual-chart { min-width:0; --plot-height:162px; --annual-gold:light-dark(#a1690b,#ffbf22); }
.annual-heading { display:flex; align-items:center; flex-wrap:wrap; gap:5px; min-height:28px; }
.annual-heading h2 { display:flex; align-items:center; gap:7px; margin:0; color:var(--text); font-size:15px; font-weight:500; }
.annual-heading h2 svg { flex:none; padding:2px; border-radius:5px; background:#ffce34; color:#fff; box-sizing:border-box; }
.annual-heading small { flex:1; min-width:8em; color:var(--muted); font-size:11px; overflow-wrap:anywhere; }
.annual-heading .chart-tool { margin-inline-start:auto; min-height:28px; width:32px; padding:3px; border-radius:8px; display:grid; place-items:center; color:var(--muted); background:var(--cell); }
.annual-heading .chart-tool[aria-pressed=true] { color:var(--text); }
.annual-picker { position:relative; display:flex; align-items:center; width:fit-content; max-width:100%; gap:3px; margin:7px auto 10px; padding:4px 7px; border-radius:11px; font-size:12px; color:var(--muted); background:var(--cell); }
.annual-picker span { min-width:0; overflow-wrap:anywhere; }
.annual-picker b { color:var(--text); font-weight:500; }
.annual-picker svg { flex:none; }
.annual-picker select { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; }
.annual-picker.inactive select { cursor:default; }
.annual-picker:focus-within { outline:2px solid var(--blue); }
.annual-layout { display:grid; grid-template-columns:minmax(0,1fr); }
.annual-layout.has-values-axis { grid-template-columns:43px minmax(0,1fr); column-gap:4px; }
.annual-values-axis { position:relative; color:var(--muted); font-size:10px; text-align:right; }
.annual-values-axis span { position:absolute; right:0; width:100%; transform:translateY(-50%); overflow-wrap:anywhere; line-height:1.1; }
.annual-plot { position:relative; height:var(--plot-height); }
.annual-plot svg { display:block; width:100%; height:100%; overflow:visible; }
.annual-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); }
.plot-targets, .annual-dots { position:absolute; inset:0; }
.plot-targets span { border-radius:3px; }
.plot-targets span.selectable { cursor:pointer; }
.plot-targets span.selectable:hover { background:color-mix(in srgb, var(--muted) 9%, transparent); }
.has-values-axis .month-axis { grid-column:2; }
.month-axis button { color:var(--muted); background:transparent; padding:0; min-width:0; min-height:31px; white-space:nowrap; border-radius:5px; font-size:clamp(8px, 2.65vw, 11px); }
.month-axis button[aria-pressed=true] { color:var(--text); font-weight:600; }
.month-axis button:disabled { opacity:.58; }
.annual-chart :is(button,select):focus-visible { outline:2px solid var(--blue); outline-offset:-2px; }
.annual-segments { display:flex; justify-content:center; width:fit-content; max-width:100%; gap:2px; margin:3px auto 0; padding:2px; border-radius:16px; background:var(--cell); }
.annual-segments button { color:var(--muted); background:transparent; min-width:0; min-height:29px; padding:4px 9px; border-radius:14px; font:inherit; font-size:12px; }
.annual-segments button[aria-pressed=true] { color:var(--text); background:light-dark(#fff,#414143); font-weight:600; }
.bar-track { fill:currentColor; opacity:.15; }
.bar-track.future { opacity:.08; }
.positive { fill:var(--mint,#53cf9e); }
.negative { fill:var(--coral,#f47778); }
.expense { fill:var(--expense-ink,#f47778); }
.income { fill:var(--income-ink,#53cf9e); }
.zero-line, .mean-line, .plot-grid { stroke:var(--muted); stroke-width:1; }
.zero-line { opacity:.32; }
.mean-line { stroke-dasharray:3 3; opacity:.85; }
.plot-grid { stroke-dasharray:2 3; opacity:.3; }
.annual-line { stroke:var(--blue); }
.has-values-axis .annual-line { stroke:var(--annual-gold); }
.annual-dots { pointer-events:none; color:var(--blue); }
.has-values-axis .annual-dots { color:var(--annual-gold); }
.annual-dots i { position:absolute; width:4px; height:4px; transform:translate(-50%,-50%); border-radius:50%; background:var(--card); border:1px solid currentColor; box-sizing:border-box; transition:width .16s,height .16s; }
.annual-dots i.selected { width:10px; height:10px; border-width:2px; }
@media(prefers-reduced-motion:reduce) { .annual-dots i { transition:none; } }
</style>
