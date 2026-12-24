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
const amountNode = ref<HTMLElement>();
const width = ref(0);
const fontVersion = ref(0);
let canvas: CanvasRenderingContext2D | null = null;
let labelFont = "", amountFont = "";
let observer: ResizeObserver | undefined;
let mounted = false;
function measureFont() {
  if (!mounted || !canvas || !measure.value || !amountNode.value) return;
  const style = window.getComputedStyle(measure.value);
  const amountStyle = window.getComputedStyle(amountNode.value);
  labelFont = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  amountFont = `${amountStyle.fontWeight} 24px ${amountStyle.fontFamily}`;
  fontVersion.value++;
}
function textWidth(ctx: CanvasRenderingContext2D, text: string) {
  const m = ctx.measureText(text);
  return Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0));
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
  const positive = props.sectors.filter(row => row.amount > 0 && Number.isFinite(row.amount))
    .sort((a, b) => b.amount - a.amount);
  const sum = positive.reduce((total, row) => total + row.amount, 0);
  let offset = 0;
  return positive.map((row, index) => {
    const start = offset / sum;
    offset += row.amount;
    const end = index === positive.length - 1 ? 1 : offset / sum;
    const mid = Math.PI * (start + end);
    const share = 100 * row.amount / sum;
    return {...row, start, end, sin: Math.sin(mid), cos: Math.cos(mid), share, percent: `${Number(share.toFixed(2))}%`};
  });
});
const fill = computed(() => slices.value.length
  ? `conic-gradient(${slices.value.map(s => `${s.color} ${100*s.start}% ${100*s.end}%`).join(",")})`
  : "var(--cell, #232323)");

const lineHeight = 11, sideInset = 3, gap = 3, tail = 6, radialLength = 6;
type Point = [number, number];
type Box = [number, number, number, number];
const bounds = (a: Point, b: Point): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
const overlaps = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const pad = ([l,t,r,b]: Box): Box => [l - 1, t - 1, r + 1, b + 1];
const edges = (points: Point[]) => points.slice(1).map((p, i): [Point, Point] => [points[i], p]);
const turn = ([ax, ay]: Point, [bx, by]: Point, [x, y]: Point) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
function crosses([a,b]: [Point,Point], [c,d]: [Point,Point]) {
  return overlaps(bounds(a,b), bounds(c,d)) &&
    turn(a,b,c) * turn(a,b,d) <= 0 && turn(c,d,a) * turn(c,d,b) <= 0;
}
function meetsBox([a,b]: [Point,Point], box: Box) {
  if (!overlaps(bounds(a,b), box)) return false;
  const [l,t,r,bt] = box;
  return [a,b].some(([x,y]) => l <= x && x <= r && t <= y && y <= bt) ||
    edges([[l,t], [r,t], [r,bt], [l,bt], [l,t]]).some(edge => crosses([a,b], edge));
}
function distanceToSegment([cx,cy]: Point, [x,y]: Point, [endX,endY]: Point) {
  const dx = endX - x, dy = endY - y;
  const t = Math.max(0, Math.min(1, ((cx - x) * dx + (cy - y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(cx - (x + t * dx), cy - (y + t * dy));
}
// Nearest-first alternatives allow dense wedges to fan out without a common rail.
const nudges = [0, ...Array.from({length: 22}, (_, i) => [2*(i + 1), -2*(i + 1)]).flat()];
const measuredSlices = computed(() => {
  if (!fontVersion.value || !canvas) return [];
  const ctx = canvas;
  ctx.font = labelFont;
  const measureLines = (lines: string[]) => ({lines, width: Math.ceil(Math.max(...lines.map(text => textWidth(ctx, text)))) + 2});
  return slices.value.map(s => {
    const compact = measureLines([`${s.label} ${s.percent}`]);
    return {...s, forms: s.share >= 10 ? [measureLines([s.percent, s.label]), compact] : [compact]};
  });
});
const chartWidth = computed(() => width.value || 320);
const radius = computed(() => Math.min(92.5, chartWidth.value * .29));
const layout = computed(() => {
  const w = chartWidth.value, r = radius.value;
  const h = Math.round(2 * r + 78);
  const cx = w / 2, cy = h / 2;
  const labels: { id: string; color: string; lines: string[]; width: number; x: number; y: number; top: number;
    side: "left" | "right"; anchorY: number; box: Box; path: Point[]; segments: [Point,Point][] }[] = [];
  // Rank order is placement priority. A rejected label never changes the slices.
  for (const s of measuredSlices.value) {
    const dir = s.sin < 0 ? -1 : 1, side = dir < 0 ? "left" : "right";
    const anchor: Point = [cx + r * s.sin, cy - r * s.cos];
    const outer: Point = [cx + (r + radialLength) * s.sin, cy - (r + radialLength) * s.cos];
    place: for (const form of s.forms) {
      const half = form.lines.length * lineHeight / 2;
      if (form.width + tail + gap + sideInset > cx) continue;
      for (const nudge of nudges) {
        const y = outer[1] + nudge, top = y - half, bottom = y + half;
        if (top < sideInset || bottom > h - sideInset) continue;
        if (labels.some(p => p.side === side && (p.anchorY - anchor[1]) * (p.y - y) < 0)) continue;
        const dy = Math.max(top - cy, cy - bottom, 0);
        const discReach = Math.sqrt(Math.max(0, (r + 2)**2 - dy**2));
        const minRun = Math.max(2, discReach - Math.abs(outer[0] - cx) - tail - gap);
        for (const extra of [0, 5, 10, 16]) {
          const elbowX = outer[0] + dir * (minRun + extra);
          const endX = elbowX + dir * tail, x = endX + dir * gap;
          const edge = x + dir * form.width;
          if (edge < sideInset || edge > w - sideInset) break;
          const elbow: Point = [elbowX, y];
          if (distanceToSegment([cx,cy], outer, elbow) < r + 1 || Math.hypot(endX - anchor[0], y - anchor[1]) > 58) continue;
          const path: Point[] = [anchor, outer, elbow, [endX, y]];
          const box: Box = [Math.min(x, edge), top, Math.max(x, edge), bottom];
          const segments = edges(path);
          if (labels.some(p => overlaps(pad(box), p.box) ||
            segments.some(seg => meetsBox(seg, pad(p.box)) || p.segments.some(line => crosses(seg, line))) ||
            p.segments.some(seg => meetsBox(seg, pad(box))))) continue;
          labels.push({...form, id:s.id, color:s.color, x, y, top, side, anchorY:anchor[1], box, path, segments});
          break place;
        }
      }
    }
  }
  return { w, h, labels };
});
const amount = computed(() => props.currency ? `${props.total} ${props.currency}` : props.total);
const amountSize = computed(() => {
  const diameter = 2 * radius.value;
  let ems = Array.from(amount.value).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? .7 : 1), 0);
  if (fontVersion.value && canvas) {
    canvas.font = amountFont;
    ems = (textWidth(canvas, amount.value) + 1) / 24;
  }
  // Fit within the chord at the bottom of the two centered lines, not the full inner diameter.
  return Math.min(24, diameter * .13, diameter * .6 * .87 / Math.max(1, ems));
});
</script>

<template>
  <div ref="container" class="ring-wrap" :style="{height: layout.h + 'px', '--ring-diameter': (2 * radius) + 'px'}">
    <span ref="measure" class="ring-measure" aria-hidden="true"></span>
    <div class="donut" :style="{background: fill}">
      <button type="button" class="ring-center" :aria-label="`总${label} ${amount}，切换为${other}`" @click="emit('toggle')">
        <span>总{{ label }} ⇄</span><b ref="amountNode" :key="metric" :style="{fontSize: amountSize + 'px'}">{{ amount }}</b>
      </button>
    </div>
    <svg v-if="layout.labels.length" class="ring-leaders" :viewBox="`0 0 ${layout.w} ${layout.h}`" aria-hidden="true">
      <polyline v-for="row in layout.labels" :key="row.id" :points="row.path.join(' ')" fill="none" :stroke="row.color" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <div v-for="row in layout.labels" :key="row.id" class="ring-annotation" :data-side="row.side"
      :style="{left: row.x + 'px', top: row.top + 'px', width: row.width + 'px'}" aria-hidden="true"><span v-for="(line, i) in row.lines" :key="i">{{ line }}</span></div>
  </div>
</template>

<style scoped>
.ring-wrap { position: relative; margin-block: 6px; min-width: 0; }
.ring-wrap > div.donut {
  position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
  width: min(100%, var(--ring-diameter)); aspect-ratio: 1; box-sizing: border-box;
  margin: 0; padding: 0; /* Phone home and tablet chart rules must not resize this measured disc. */
  border-radius: 50%;
}
button.ring-center {
  position: absolute; inset: 20%; width: 60%; height: 60%; min-width: 0; min-height: 0; padding: 3px; box-sizing: border-box;
  border: 0; border-radius: 50%; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 3px;
  color: var(--text); background: light-dark(var(--card), #191919);
  box-shadow: 0 0 0 5px light-dark(#0002, #0005); font-family: inherit; cursor: pointer;
}
.ring-center span { color: var(--muted); font-size: min(10px, calc(var(--ring-diameter) * .08)); line-height: 1; white-space: nowrap; }
.ring-center b { line-height: 1.12; font-variant-numeric: normal; white-space: nowrap; }
.ring-center:focus-visible { outline: 2px solid var(--blue, #55b0f9); outline-offset: -3px; }
.ring-leaders { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.ring-annotation, .ring-measure { font-size: 10px; font-weight: 400; font-variant-numeric: normal; line-height: 11px; white-space: nowrap; }
.ring-annotation { position: absolute; text-align: left; color: var(--text); pointer-events: none; }
.ring-annotation[data-side="left"] { transform: translateX(-100%); text-align: right; }
.ring-annotation span { display: block; }
.ring-measure { position: absolute; visibility: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .ring-center b { animation: ring-total-in 140ms ease-out; }
  @keyframes ring-total-in { from { opacity: .45; transform: translateY(2px); } }
}
</style>
