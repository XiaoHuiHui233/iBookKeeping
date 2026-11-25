<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { s, type Row } from "./store";
const systems = ["WGS84", "GCJ02", "BD09"];
const props = defineProps<{ value: Row | null }>();
const emit = defineEmits<{ change: [Row | null] }>();
const lat = ref(String(props.value?.lat ?? "")),
  lng = ref(String(props.value?.lng ?? ""));
const system = ref(props.value?.system || "WGS84"),
  label = ref(props.value?.label || "");
const search = ref(""),
  zoom = ref(2),
  tiles = ref(false),
  notice = ref("");
const scale = computed(() => 256 * 2 ** zoom.value);
const x = computed(
  () =>
    ((Math.max(-180, Math.min(180, Number(lng.value) || 0)) + 180) / 360) *
    scale.value,
);
const y = computed(
  () =>
    ((1 -
      Math.asinh(
        Math.tan(
          (Math.max(-85.0511, Math.min(85.0511, Number(lat.value) || 0)) *
            Math.PI) /
            180,
        ),
      ) /
        Math.PI) /
      2) *
    scale.value,
);
const places = computed(() => {
  const found = new Map<string, Row>();
  for (const e of s.events) {
    const p = e.location;
    if (p && [p.label, p.lat, p.lng].join(" ").includes(search.value.trim()))
      found.set(JSON.stringify([p.lat, p.lng, p.system, p.label]), p);
  }
  return [...found.values()];
});
const tileList = computed(() => {
  const n = 2 ** zoom.value,
    list = [];
  for (
    let col = Math.floor(x.value / 256) - 2;
    col <= Math.floor(x.value / 256) + 2;
    col++
  )
    for (
      let row = Math.max(0, Math.floor(y.value / 256) - 4);
      row <= Math.min(n - 1, Math.floor(y.value / 256) + 4);
      row++
    )
      list.push({
        url:
          "https://tile.openstreetmap.org/" +
          zoom.value +
          "/" +
          (((col % n) + n) % n) +
          "/" +
          row +
          ".png",
        left: col * 256 - x.value,
        top: row * 256 - y.value,
      });
  return list;
});
let request = 0,
  drag: { x: number; y: number } | null = null;
onBeforeUnmount(() => request++);
function update() {
  request++;
  const a = Number(lat.value),
    b = Number(lng.value);
  emit(
    "change",
    lat.value.trim() &&
      lng.value.trim() &&
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a) <= 90 &&
      Math.abs(b) <= 180
      ? {
          lat: a,
          lng: b,
          system: system.value,
          ...(label.value ? { label: label.value } : {}),
        }
      : null,
  );
}
function pan(dx: number, dy: number) {
  lng.value = (
    ((((((x.value + dx) / scale.value) * 360) % 360) + 360) % 360) -
    180
  ).toFixed(6);
  lat.value = (
    (Math.atan(
      Math.sinh(
        Math.PI *
          (1 -
            (2 * Math.min(scale.value, Math.max(0, y.value + dy))) /
              scale.value),
      ),
    ) *
      180) /
    Math.PI
  ).toFixed(6);
  label.value = "";
  update();
}
function move(e: PointerEvent) {
  if (drag) {
    pan(drag.x - e.clientX, drag.y - e.clientY);
    drag = { x: e.clientX, y: e.clientY };
  }
}
function locate() {
  const id = ++request;
  if (!window.isSecureContext || !navigator.geolocation) {
    notice.value = "此环境无法定位，请手动输入经纬度";
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (p) => {
      if (id !== request) return;
      pick({
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        system: "WGS84",
      });
    },
    () => {
      if (id === request) notice.value = "无法定位，请手动输入经纬度";
    },
    { timeout: 10000 },
  );
}
function pick(p: Row) {
  tiles.value = false;
  lat.value = String(p.lat);
  lng.value = String(p.lng);
  label.value = p.label || "";
  system.value = p.system;
  update();
}
</script>
<template>
  <div
    class="map"
    tabindex="0"
    role="region"
    aria-label="地图，方向键平移"
    :style="{
      backgroundSize: scale + 'px ' + scale + 'px',
      backgroundPosition:
        'calc(50% + ' +
        (scale / 2 - x) +
        'px) calc(50% + ' +
        (scale / 2 - y) +
        'px)',
    }"
    @pointerdown="
      ($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId);
      drag = { x: $event.clientX, y: $event.clientY };
    "
    @pointermove="move"
    @lostpointercapture="drag = null"
    @keydown.left.prevent="pan(-40, 0)"
    @keydown.right.prevent="pan(40, 0)"
    @keydown.up.prevent="pan(0, -40)"
    @keydown.down.prevent="pan(0, 40)"
  >
    <template v-if="tiles && system === 'WGS84'"
      ><img
        v-for="t in tileList"
        :key="t.url + t.left"
        alt=""
        referrerpolicy="no-referrer"
        @error="($event.currentTarget as HTMLImageElement).hidden=true"
        :src="t.url"
        :style="{
          left: 'calc(50% + ' + t.left + 'px)',
          top: 'calc(50% + ' + t.top + 'px)',
        }" /></template
    ><b aria-hidden="true">📍</b>
  </div>
  <div class="map-controls">
    <button aria-label="放大" :disabled="zoom >= 18" @click="zoom++">＋</button
    ><button aria-label="缩小" :disabled="zoom <= 1" @click="zoom--">−</button
    ><button @click="locate">定位</button>
  </div>
  <small>{{
    tiles && system === "WGS84"
      ? "© OpenStreetMap contributors"
      : "离线海岸线 · Natural Earth"
  }}</small>
  <label>搜索历史地点<input type="search" v-model="search" /></label>
  <div v-if="places.length" class="place-results">
    <button v-for="p in places" class="place" @click="pick(p)">
      {{ p.label || "坐标位置" }} · {{ p.lat }}, {{ p.lng }} {{ p.system }}
      {{
        +lat === p.lat &&
        +lng === p.lng &&
        p.system === system &&
        (p.label || "") === label
          ? "✓"
          : ""
      }}
    </button>
  </div>
  <details><summary>手动输入与地图选项</summary>
  <label v-if="system === 'WGS84'"
    ><input type="checkbox" v-model="tiles" /> 向 OpenStreetMap
    请求当前区域底图</label
  >
  <div class="coords">
    <label
      >纬度<input v-model="lat" @input="tiles=false;update()" inputmode="decimal" /></label
    ><label
      >经度<input v-model="lng" @input="tiles=false;update()" inputmode="decimal"
    /></label>
  </div>
  <label
    >地点名称 · {{ system }}<input v-model="label" @input="update"
  /></label>
  <label
    >坐标系<select
      v-model="system"
      @change="
        tiles = false;
        update();
      "
    >
      <option v-for="item in new Set([...systems, system])">{{ item }}</option>
    </select></label
  >
  </details>
  <p role="status">{{ notice }}</p>
</template>
<style scoped>
.map {
  height: clamp(180px, 40dvh, 520px);
  position: relative;
  overflow: hidden;
  background-image: url("./world-land.svg");
  background-repeat: repeat-x;
  background-color: #193344;
  touch-action: none;
  cursor: grab;
}
.map img {
  position: absolute;
  width: 256px;
  height: 256px;
  pointer-events: none;
  max-width: none;
}
.map b {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -95%);
  font-size: 30px;
}
.coords,
.map-controls {
  display: flex;
  gap: 8px;
}
.coords label {
  min-width: 0;
  flex: 1;
}
.place-results {
  max-height: 24dvh;
  overflow: auto;
}
.place {
  display: block;
  width: 100%;
}
</style>
