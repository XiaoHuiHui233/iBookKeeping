<script setup lang="ts">
import {
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from "vue";
import gl from "maplibre-gl/dist/maplibre-gl-csp.js";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import { unassignedTransferRoute } from "./transferProjection";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  billAmount,
  isMovement,
  cluster,
  coordinate,
  interval,
  totals,
  type Period,
  type Point,
} from "./billMap";
import { acct, fmt, names, type Row } from "./store";
import CategorySymbol from "./CategorySymbol.vue";
import TransactionTags from "./TransactionTags.vue";
import { describe } from "./currencyCatalog";
import {
  catalog,
  categoryOperation,
  eventCategoryLabel,
} from "./categoryCatalog";
const props = defineProps<{ rows: Row[]; masked?: boolean }>();
const emit = defineEmits<{ back: []; transaction: [event: Row, trigger: HTMLElement] }>();
const labels = {
  week: "本周账单",
  month: "本月账单",
  year: "今年账单",
  all: "全部账单",
};
const period = ref<Period>("month"),
  choice = ref(false),
  sheet = ref(false),
  selected = ref<number>();
const container = ref<HTMLDivElement>(),
  notice = ref(""),
  offline = ref(false);
const points = computed(() => {
  const [start, end] = interval(period.value);
  const points: Point[] = [];
  for (const row of props.rows) {
    if (row.date < start || row.date > end) continue;
    const coord = coordinate(row.location);
    if (coord) points.push({ row, coord });
  }
  return points.sort((a, b) => a.row.id - b.row.id);
});
let map: gl.Map | undefined,
  frame = 0,
  disposed = false;
const groups = shallowRef<ReturnType<typeof cluster>>([]);
function draw() {
  frame = 0;
  if (sheet.value || !map || !container.value) return;
  groups.value = cluster(
    points.value,
    (c) => map!.project(c),
    container.value.clientWidth,
    container.value.clientHeight,
  );
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw);
}
function fit() {
  if (!map || sheet.value) return;
  const bounds = new gl.LngLatBounds();
  for (const p of points.value) bounds.extend(p.coord);
  if (bounds.isEmpty()) map.jumpTo({ center: [105, 34], zoom: 3 });
  else
    map.fitBounds(bounds, {
      padding: Math.min(
        72,
        container.value!.clientWidth / 4,
        container.value!.clientHeight / 4,
      ),
      maxZoom: 15,
      duration: 0,
    });
  schedule();
}
const fallback = computed(() => {
  const groups = new Map<string, Row[]>();
  for (const p of points.value) {
    const key = p.coord.join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p.row);
  }
  return [...groups.values()].map((rows) => ({ x: 0, y: 0, rows }));
});
const visible = computed(() => (offline.value ? fallback.value : groups.value));
const sheetRows = shallowRef<Row[]>([]);
const authorizedRows = computed(() => new Map(props.rows.map(row => [row.id, row])));
function openBill(row: Row, event: MouseEvent) {
  if (authorizedRows.value.get(row.id) === row) emit("transaction", row, event.currentTarget as HTMLElement);
}
function openSheet(rows: Row[]) {
  map?.stop();
  sheetRows.value = [...rows];
  sheet.value = true;
}
const days = computed(() => {
  const grouped = new Map<string, Row[]>();
  for (const r of sheetRows.value.flatMap(row => {
    const current = authorizedRows.value.get(row.id);
    return current && current.book === row.book ? [current] : [];
  }).sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.time || "").localeCompare(a.time || "") ||
      b.id - a.id,
  )) {
    if (!grouped.has(r.date)) grouped.set(r.date, []);
    grouped.get(r.date)!.push(r);
  }
  return [...grouped].map(([date, rows]) => ({
    date,
    rows,
    sums: totals(rows),
  }));
});
const weekday = new Intl.DateTimeFormat("zh-CN", {
  weekday: "long",
  timeZone: "UTC",
});
function change(value: Period) {
  period.value = value;
  choice.value = false;
}
watch(points, () => {
  sheet.value = false;
  selected.value = undefined;
  fit();
});
function locate() {
  const fallback = () => {
    if (!disposed) {
      notice.value = "无法定位，已显示账单范围";
      fit();
    }
  };
  if (!window.isSecureContext || !navigator.geolocation || !map)
    return fallback();
  navigator.geolocation.getCurrentPosition(
    (p) => {
      if (!disposed && !sheet.value)
        map?.easeTo({
          center: [p.coords.longitude, p.coords.latitude],
          zoom: 14,
        });
    },
    fallback,
    { timeout: 8000 },
  );
}
const provider = "https://tiles.openfreemap.org";
function resource(url: string) {
  const parsed = new URL(url);
  if (
    parsed.origin !== provider ||
    parsed.username ||
    parsed.password ||
    parsed.search
  )
    throw Error("无效底图资源");
  return parsed.href;
}
const controller = new AbortController();
function fetchTile(url: string, signal: AbortSignal) {
  return fetch(resource(url), {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal,
  });
}
onMounted(async () => {
  gl.setWorkerUrl(workerUrl);
  gl.addProtocol("billtiles", async (req, abort) => {
    const response = await fetchTile(
      req.url.replace(/^billtiles:/, "https:"),
      abort.signal,
    );
    if (!response.ok) throw Error("底图加载失败");
    return {
      data:
        req.type === "json"
          ? await response.json()
          : await response.arrayBuffer(),
    };
  });
  try {
    map = new gl.Map({
      container: container.value!,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#293749" },
          },
        ],
      },
      canvasContextAttributes: { antialias: false },
      attributionControl: false,
      renderWorldCopies: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
      transformRequest: (url) => ({
        url: resource(url).replace(/^https:/, "billtiles:"),
      }),
    });
    map.touchZoomRotate.disableRotation();
    map.on("move", schedule);
    map.on("resize", schedule);
    map.on("error", () => {
      notice.value = "底图暂不可用，仍可查看账单";
    });
    fit();
  } catch {
    offline.value = true;
    notice.value = "此浏览器无法显示底图，可选择下方地点查看账单";
    return;
  }
  try {
    const response = await fetchTile(
      provider + "/styles/dark",
      controller.signal,
    );
    if (!response.ok) throw Error();
    const style = await response.json();
    if (disposed) return;
    for (const layer of style.layers) {
      const source = layer["source-layer"];
      const id = String(layer.id);
      const paint = (layer.paint ??= {});
      if (layer.type === "background") paint["background-color"] = "#283442";
      if (layer.type === "fill") {
        if (source === "water") paint["fill-color"] = "#1e354c";
        else if (id === "landuse_residential") paint["fill-color"] = "#303d49";
        else if (id === "building") {
          paint["fill-color"] = "#34404d";
          paint["fill-outline-color"] = "#3b4956";
        } else if (/park|wood|grass|forest/i.test(id))
          paint["fill-color"] = "#334b43";
      }
      if (layer.type === "line" && source === "waterway")
        paint["line-color"] = "#1e354c";
      if (id === "highway_minor" || id === "highway_path")
        paint["line-color"] = "#52606b";
      if (
        layer.type === "line" &&
        source === "transportation" &&
        /motorway|trunk|primary|major/i.test(id)
      )
        paint["line-color"] = /casing|case/i.test(id) ? "#485565" : "#9aa6af";
      if (layer.type === "symbol" && layer.layout?.["text-field"]) {
        paint["text-color"] = "#c3ccd5";
        paint["text-halo-color"] = "#293543";
      }
      const field = layer.layout?.["text-field"];
      if (
        layer.type === "symbol" &&
        field &&
        JSON.stringify(field).includes("name")
      )
        layer.layout["text-field"] = [
          "coalesce",
          ["get", "name:zh"],
          ["get", "name"],
          ["get", "name:latin"],
          "",
        ];
    }
    map.setStyle(style);
  } catch {
    if (!disposed) notice.value = "底图暂不可用，仍可查看账单";
  }
});
onBeforeUnmount(() => {
  disposed = true;
  controller.abort();
  map?.remove();
  cancelAnimationFrame(frame);
  gl.removeProtocol("billtiles");
});
function money(n: number, code: string, signed = false) {
  if (props.masked) return "••••";
  const sign = n < 0 ? "−" : signed && n > 0 ? "+" : "";
  return sign + describe(code).symbol + fmt(Math.abs(n), code);
}
function accounts(r: Row) {
  const unassigned = unassignedTransferRoute(r, acct);
  if (unassigned !== undefined) return unassigned;
  const legs = [...r.postings];
  if (isMovement(r)) legs.sort((a, b) => a[1] - b[1]);
  return legs.map(([id]) => acct(id)).join(" → ");
}
</script>
<template>
  <div
    class="bill-map"
    :class="{ 'bm-panel-open': sheet }"
    aria-label="记账地图"
  >
    <div ref="container" class="bm-canvas" :inert="sheet || choice"></div>
    <div
      class="bm-markers"
      v-show="!sheet"
      :class="{ 'bm-fallback': offline }"
      :inert="choice || sheet"
    >
      <div
        v-for="g in visible"
        :key="g.rows[0].id"
        class="bm-marker"
        :class="{
          'bm-selected': g.rows[0].id === selected,
          'bm-below': !offline && g.y < 120,
        }"
        :style="
          offline
            ? {}
            : {
                left: g.x + 'px',
                top: g.y + 'px',
                '--tip-shift':
                  Math.max(0, 65 - g.x) -
                  Math.max(0, g.x + 65 - (container?.clientWidth || 0)) +
                  'px',
              }
        "
      >
        <button
          class="bm-count"
          :aria-label="g.rows.length + '条账单'"
          @click="selected = g.rows[0].id"
        >
          {{ g.rows.length }}
        </button>
        <button
          v-if="selected === g.rows[0].id"
          class="bm-callout"
          @click="openSheet(g.rows)"
        >
          查看账单 ▸
        </button>
        <small v-if="g.rows.length > 1" class="bm-more"
          >+还有{{ g.rows.length - 1 }}条</small
        >
      </div>
    </div>
    <div v-if="!sheet" :inert="choice">
      <button
        class="bm-exit bm-glass"
        aria-label="关闭地图"
        @click="emit('back')"
      >
        ×
      </button>
      <button class="bm-period bm-glass" @click="choice = true">
        {{ labels[period] }} <span aria-hidden="true">⇄</span>
      </button>
      <button class="bm-locate bm-glass" aria-label="定位" @click="locate">
        <svg viewBox="0 0 24 24" width="23">
          <path fill="currentColor" d="M21 3 13 22l-2-9-9-2z" />
        </svg>
      </button>
      <p v-if="notice || !points.length" role="status">
        {{ notice }} {{ !points.length ? "当前范围没有带位置的账单" : "" }}
      </p>
    </div>
    <aside
      class="bm-credits"
      :class="{ 'bm-inset-credits': sheet }"
      :inert="choice"
    >
      <a href="https://openfreemap.org/" rel="noreferrer" target="_blank"
        >OpenFreeMap</a
      >
      ·
      <a href="https://openmaptiles.org/" rel="noreferrer" target="_blank"
        >OpenMapTiles</a
      >
      ·
      <a
        href="https://www.openstreetmap.org/copyright"
        rel="noreferrer"
        target="_blank"
        >© OpenStreetMap</a
      >
    </aside>
    <div v-if="choice" class="bm-shade" @click.self="choice = false">
      <div role="dialog" aria-label="账单范围" class="bm-choices">
        <button v-for="(label, key) in labels" :key="key" @click="change(key)">
          {{ label }}</button><button @click="choice = false">取消</button>
      </div>
    </div>
    <div v-if="sheet" class="bm-sheet" role="dialog" aria-label="账单">
      <div class="bm-heading">
        <button aria-label="关闭账单" @click="sheet = false">×</button
        ><strong>账单</strong>
      </div>
      <div class="bm-days">
        <article v-for="d in days" :key="d.date">
          <div class="bm-summary">
            <span
              >{{ d.date.slice(5).replace("-", "/") }}
              {{ weekday.format(new Date(d.date + "T00:00:00Z")) }}</span
            >
            <span class="bm-sums"
              ><template
                v-for="([income, expense], code) in d.sums"
                :key="code"
              >
                <span v-if="expense"
                  >支出 {{ money(expense, String(code)) }}</span
                >
                <span v-if="income"
                  >收入 {{ money(income, String(code)) }}</span
                >
              </template></span
            >
          </div>
          <div class="bm-cards">
            <button
              v-for="r in d.rows"
              :key="r.id"
              type="button" class="bm-bill" aria-haspopup="dialog"
              :data-event-id="r.id" @click="openBill(r, $event)"
            >
              <i v-if="isMovement(r)" class="bm-flow">{{
                r.kind === "repayment" ? "↩" : "⇄"
              }}</i>
              <CategorySymbol
                v-else
                :row="
                  catalog(r.book, categoryOperation(r.kind))[
                    r.categoryPath ?? r.category
                  ]
                "
                :path="r.categoryPath ?? r.category ?? ''"
              />
              <span class="bm-description">
                {{
                  r.operationLabel ||
                  (isMovement(r)
                    ? names[r.kind]
                    : eventCategoryLabel(r) || names[r.kind])
                }}
                <small>{{
                  [r.time, r.note].filter(Boolean).join(" · ")
                }}</small>
                <TransactionTags :event="r" />
              </span>
              <span class="bm-value">
                <b>{{ money(billAmount(r), r.currency, !isMovement(r)) }}</b>
                <small>{{ accounts(r) }}</small>
              </span>
            </button>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>
<style scoped>
.bill-map {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: #293749;
  color: #fff;
  overflow: hidden;
  color-scheme: dark;
}
.bm-canvas,
.bm-markers,
.bm-shade {
  position: absolute;
  inset: 0;
}
.bm-markers {
  pointer-events: none;
}
.bill-map button {
  border: 0;
  color: inherit;
  padding: 0;
  cursor: pointer;
  min-height: 0;
  max-width: none;
}
.bill-map .bm-glass,
.bm-choices {
  background: #536279c9;
  backdrop-filter: blur(18px);
  box-shadow:
    inset 0 1px 1px #ffffff30,
    0 2px 9px #0003;
}
.bm-glass {
  position: absolute;
  border-radius: 30px;
  height: 44px;
}
.bm-exit,
.bm-period {
  top: calc(env(safe-area-inset-top) + 10px);
}
.bm-exit {
  left: max(14px, env(safe-area-inset-left));
  width: 44px;
  font-size: 32px;
}
.bill-map .bm-period,
.bill-map .bm-locate {
  color: #56c9ff;
}
.bm-period,
.bm-locate {
  right: max(14px, env(safe-area-inset-right));
}
.bm-period {
  min-width: 105px;
  font-weight: 650;
}
.bm-locate {
  bottom: calc(env(safe-area-inset-bottom) + 22px);
  width: 42px;
  height: 42px;
}
.bm-credits {
  position: absolute;
  bottom: env(safe-area-inset-bottom);
  left: env(safe-area-inset-left);
  background: #17202bdd;
  font: 10px/16px sans-serif;
  padding: 0 4px;
}
.bm-credits a {
  color: #e1e8ef;
}
.bm-marker {
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: auto;
}
.bm-marker.bm-selected {
  z-index: 1;
}
.bill-map .bm-count {
  background: linear-gradient(155deg, #e4a1af, #cd798c);
  color: #38232b;
  border: 1px solid #efb0bd;
  font-size: 15px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-weight: bold;
  box-shadow: 0 2px 6px #0005;
}
.bill-map .bm-selected .bm-count {
  width: 61px;
  height: 61px;
  font-size: 24px;
}
.bill-map .bm-callout {
  position: absolute;
  bottom: calc(100% + 5px);
  left: 50%;
  transform: translateX(-50%);
  background: #101013;
  color: #57bcff;
  border-radius: 12px;
  white-space: nowrap;
  padding: 7px 12px;
}
.bm-marker .bm-callout {
  margin-left: var(--tip-shift, 0px);
}
.bm-marker.bm-below .bm-callout {
  bottom: auto;
  top: calc(100% + 20px);
}
.bm-fallback {
  inset: 145px 15px 65px;
  overflow: auto;
  display: flex;
  align-content: flex-start;
  align-items: center;
  flex-wrap: wrap;
  gap: 18px;
  padding: 60px 25px;
}
.bm-fallback .bm-marker {
  position: relative;
  transform: none;
}
.bill-map p {
  position: absolute;
  top: calc(env(safe-area-inset-top) + 61px);
  left: 50%;
  transform: translateX(-50%);
  max-width: 92%;
  width: max-content;
  background: #1c2738de;
  border-radius: 12px;
  padding: 7px 12px;
  font-size: 13px;
  pointer-events: none;
}
.bm-shade {
  display: grid;
  place-items: center;
  background: #0005;
}
.bm-choices {
  display: grid;
  gap: 8px;
  width: min(81vw, 390px);
  padding: 20px;
  box-sizing: border-box;
  border-radius: 32px;
}
.bm-choices button {
  height: 48px;
  border-radius: 24px;
  background: #34465ed9;
  font-size: 17px;
}
.bm-sheet {
  position: absolute;
  inset: calc(env(safe-area-inset-top) + 57px) 0 0;
  background: #111;
  color: #eee;
  border-radius: 32px 32px 0 0;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}
.bm-sheet .bm-heading {
  position: relative;
  text-align: center;
  flex: 0 0 68px;
  padding: 0;
  background: #111;
  font-size: 18px;
}
.bm-sheet .bm-heading button {
  position: absolute;
  left: 16px;
  top: 12px;
  background: #333;
  border-radius: 50%;
  width: 44px;
  height: 44px;
  font-size: 26px;
}
.bm-days {
  padding: 0 16px max(16px, env(safe-area-inset-bottom));
  overflow: auto;
}
.bm-cards {
  margin: 10px 0 18px;
  background: #222;
  border-radius: 18px;
  overflow: hidden;
}
.bm-bill {
  width: 100%; text-align: start; color: inherit; background: transparent; border-radius: 0;
  padding: 13px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.bm-bill + .bm-bill {
  border-top: 1px solid #373737;
}

.bill-map {
  isolation: isolate;
}
.bm-canvas {
  z-index: 0;
}
.bm-panel-open {
  background: #090a0b;
}
.bm-panel-open .bm-canvas {
  clip-path: inset(0 0 calc(100% - 57px - env(safe-area-inset-top)) 0);
}
.bm-markers {
  z-index: 1;
}
.bm-glass,
.bm-credits,
.bill-map p {
  z-index: 2;
}
.bm-shade {
  z-index: 3;
}
.bm-sheet {
  z-index: 4;
}
.bm-inset-credits {
  bottom: auto;
  top: calc(env(safe-area-inset-top) + 40px);
}
.bm-glass,
.bm-sheet .bm-heading {
  display: grid;
  place-items: center;
}
.bill-map .bm-period {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  font-size: 16px;
  text-align: center;
}
.bm-more {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  font: 600 12px/18px sans-serif;
  color: white;
  text-shadow:
    0 1px 3px #222,
    0 0 5px #38424e;
  pointer-events: none;
}
.bm-callout {
  font-size: 15px;
}
.bm-summary,
.bm-sums {
  display: flex;
  gap: 8px;
  align-items: baseline;
}
.bm-summary {
  justify-content: space-between;
  margin-top: 12px;
  color: #aaa;
  font-size: 12px;
}
.bm-sums {
  flex-wrap: wrap;
  justify-content: flex-end;
}
.bm-description {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 16px;
}
.bm-value {
  text-align: right;
  font-size: 15px;
}
.bm-bill small {
  display: block;
  color: #aaa;
  font-size: 12px;
  margin-top: 4px;
}
.bm-flow {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #ebb84d;
  color: #483418;
  font: bold 20px sans-serif;
}
</style>
