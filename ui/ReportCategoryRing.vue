<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps<{
  sectors: {id: string; label: string; amount: number; color: string}[];
  metric: "expense" | "income";
  total: string;
  currency?: string;
}>();
const emit = defineEmits<{ toggle: [] }>();
const container = ref<HTMLElement>();
const measure = ref<HTMLElement>();
const width = ref(0);
const fontVersion = ref(0);
let canvas: CanvasRenderingContext2D | null = null;
let observer: ResizeObserver | undefined;
let mounted = false;
function measureFont() {
  if (!mounted || !canvas || !measure.value) return;
  const style = window.getComputedStyle(measure.value);
  canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  fontVersion.value++;
}
onMounted(() => {
  mounted = true;
  canvas = document.createElement?.("canvas").getContext("2d") ?? null;
  measureFont();
  void document.fonts?.ready.then(measureFont);
  if (!container.value) return;
  width.value = container.value.getBoundingClientRect().width || 0;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width; });
    observer.observe(container.value);
  }
});
onBeforeUnmount(() => { mounted = false; observer?.disconnect(); });

const label = computed(() => props.metric === "expense" ? "支出" : "收入");
const other = computed(() => props.metric === "expense" ? "收入" : "支出");
const slices = computed(() => {
  const positive = props.sectors.filter(row => row.amount > 0);
  const sum = positive.reduce((total, row) => total + row.amount, 0);
  let offset = 0;
  return positive.map((row, index) => {
    const start = offset / sum;
    offset += row.amount;
    const end = index === positive.length - 1 ? 1 : offset / sum;
    const mid = Math.PI * (start + end);
    return {...row, start, end, sin: Math.sin(mid), cos: Math.cos(mid), percent: `${(100 * row.amount / sum).toFixed(2)}%`};
  });
});
const fill = computed(() => slices.value.length
  ? `conic-gradient(${slices.value.map(s => `${s.color} ${100*s.start}% ${100*s.end}%`).join(",")})`
  : "var(--cell, #232323)");

const lineHeight = 11, labelHeight = 2 * lineHeight, pitch = labelHeight + 4;
const sideInset = 4, measureGap = 3, rail = 8, run = 9, tail = 5;
const measuredSlices = computed(() => {
  if (!fontVersion.value || !canvas) return [];
  const ctx = canvas;
  function textWidth(text: string) {
    const m = ctx.measureText(text);
    return Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0));
  }
  return slices.value.map(s => ({...s, width: Math.ceil(Math.max(textWidth(s.label), textWidth(s.percent))) + 2}));
});
const layout = computed(() => {
  const w = width.value || 320;
  const h = Math.round(Math.min(320, Math.max(182, w * .68)));
  const cx = w / 2, cy = h / 2;
  const preferred = Math.min(92, Math.round(w * .24));
  const minimum = Math.min(preferred, 51);
  const minY = sideInset + labelHeight / 2, maxY = h - minY;
  const capacity = Math.floor((maxY - minY) / pitch) + 1;
  const side = (sin: number) => sin < -1e-9 ? -1 : 1;
  const onSide = [-1, 1].map(dir => measuredSlices.value.filter(s => side(s.sin) === dir));
  function candidates(radius: number) {
    const space = cx - radius - rail - run - tail - measureGap - sideInset;
    // Slices are in rank order. Skip labels that don't fit, not their sectors.
    return onSide.map(list => list.filter(s => s.width <= space).slice(0, capacity));
  }
  let radius = preferred, groups = candidates(radius);
  for (let r = Math.max(minimum, preferred - 4); r < preferred; r = Math.max(minimum, r - 4)) {
    const next = candidates(r);
    if (next[0].length + next[1].length > groups[0].length + groups[1].length) {
      radius = r;
      groups = next;
    }
    if (r === minimum) break;
  }
  const labels = groups.flatMap((group, i) => {
    const dir = i === 0 ? -1 : 1, inner = cx + dir * (radius + rail);
    const outer = inner + dir * run, end = outer + dir * tail;
    const labelX = end + dir * measureGap;
    // Radial line then a horizontal run to a common rail. The elbow lanes on
    // each side preserve anchor order even when labels need vertical separation.
    const rows = group.map(s => ({...s, desired: cy - s.cos * (radius + 5), y: 0})).sort((a,b) => a.desired - b.desired);
    for (let j = 0; j < rows.length; j++) rows[j].y = Math.max(rows[j].desired, j ? rows[j-1].y + pitch : minY);
    for (let j = rows.length - 1; j >= 0; j--) rows[j].y = Math.min(rows[j].y, j + 1 < rows.length ? rows[j+1].y - pitch : maxY);
    return rows.map(s => ({...s, x: labelX, top: s.y - labelHeight / 2, side: dir < 0 ? "left" : "right", points: [
      [cx + s.sin * radius, cy - s.cos * radius], [cx + s.sin * (radius + 5), s.desired],
      [inner, s.desired], [outer, s.y], [end, s.y],
    ].map(([x,y]) => `${x},${y}`).join(" ")}));
  });
  return { w, h, diameter: 2 * radius, labels };
});
</script>

<template>
  <div ref="container" class="ring-wrap" :style="{height: layout.h + 'px', '--diameter': layout.diameter + 'px'}">
    <span ref="measure" class="ring-measure" aria-hidden="true"></span>
    <div class="donut" :style="{background: fill}">
      <button type="button" class="ring-center" :aria-label="`总${label} ${total}${currency ? ' ' + currency : ''}，切换为${other}`" @click="emit('toggle')">
        <span>总{{ label }} ⇄</span><b :key="metric">{{ total }}</b><small v-if="currency">{{ currency }}</small>
      </button>
    </div>
    <svg v-if="layout.labels.length" class="ring-leaders" :viewBox="`0 0 ${layout.w} ${layout.h}`" aria-hidden="true">
      <polyline v-for="row in layout.labels" :key="row.id" :points="row.points" fill="none" :stroke="row.color" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <div v-for="row in layout.labels" :key="row.id" class="ring-annotation" :data-side="row.side"
      :style="{left: row.x + 'px', top: row.top + 'px'}" aria-hidden="true"><span>{{ row.percent }}</span><span>{{ row.label }}</span></div>
  </div>
</template>

<style scoped>
.ring-wrap { position: relative; margin-block: 6px; min-width: 0; }
.donut {
  position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
  width: min(100%, var(--diameter)); aspect-ratio: 1; box-sizing: border-box;
  border-radius: 50%;
}
button.ring-center {
  position: absolute; inset: 11.5%; width: 77%; height: 77%; min-width: 0; min-height: 0; padding: 3px; box-sizing: border-box;
  border: 0; border-radius: 50%; display: flex; flex-direction: column; justify-content: center; align-items: center;
  color: var(--text); background: light-dark(var(--card), #191919);
  box-shadow: 0 0 0 2px light-dark(#0001, #0004); font-family: inherit; cursor: pointer;
}
.ring-center span, .ring-center small { color: var(--muted); font-size: 10px; }
.ring-center b { max-width: 94%; font-size: clamp(13px, calc(var(--diameter) * .141), 24px); overflow-wrap: anywhere; line-height: 1.12; }
.ring-center:focus-visible { outline: 2px solid var(--blue, #55b0f9); outline-offset: -3px; }
.ring-leaders { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.ring-annotation, .ring-measure { font-size: 11px; font-weight: 400; font-variant-numeric: normal; line-height: 11px; white-space: nowrap; }
.ring-annotation { position: absolute; text-align: start; color: var(--text); pointer-events: none; }
.ring-annotation[data-side="left"] { transform: translateX(-100%); text-align: end; }
.ring-annotation span { display: block; }
.ring-measure { position: absolute; visibility: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .ring-center b { animation: ring-total-in 140ms ease-out; }
  @keyframes ring-total-in { from { opacity: .45; transform: translateY(2px); } }
}
</style>
