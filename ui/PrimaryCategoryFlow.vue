<script setup lang="ts">
import { computed, inject, onMounted, onBeforeUnmount, ref } from "vue";
import Dialog from "./CategoryFlowDialog.vue";
import CategorySymbol from "./CategorySymbol.vue";
import RuleBills from "./RuleBills.vue";
import { categoryLabel, type Catalog } from "./categoryCatalog";
import { api, write, type Row } from "./store";
import { randomUUID } from "./uuid";
const props = defineProps<{
  initial: string;
  source: string;
  rows: Catalog;
  owner: number;
  book: number;
  operation: string;
}>();
const emit = defineEmits(["close"]);
const scope = {
  owner: props.owner,
  book: props.book,
  operation: props.operation,
  path: props.source,
  scope: "root",
};
let mounted = true;
onBeforeUnmount(() => (mounted = false));
const bulk = props.initial === "batch";
const snapshot: Catalog = JSON.parse(JSON.stringify(props.rows));
const entries = Object.entries(snapshot)
  .filter(([, r]) => !r.hidden)
  .sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0));
const family = (parent: string) =>
  entries.filter(([, row]) => row.parent === parent).map(([k]) => k);
const roots = family("");
const selected = ref(new Set([props.source, ...family(props.source)]));
const folded = ref(new Set<string>());
const whole = (k: string) =>
  [k, ...family(k)].every((id) => selected.value.has(id));
function toggleGroup(k: string) {
  const remove = whole(k);
  for (const id of [k, ...family(k)])
    remove ? selected.value.delete(id) : selected.value.add(id);
}
function toggle(k: string) {
  if (!selected.value.delete(k)) selected.value.add(k);
}
const panel = ref(bulk ? "" : props.initial);
const action = ref(props.initial);
const controls = ref(false),
  busy = ref(false),
  error = ref("");
const target = ref(""),
  branch = ref(""),
  color = ref(snapshot[props.source].color);
const preview = ref<Row>();
const tools = ref<HTMLElement>();
const billDetails = inject<(row: Row, trigger?: HTMLElement) => void>("categoryBillDetails")!;
const billAction =
  inject<(action: "refund" | "correct" | "deleteEntry", row: Row) => void>(
    "categoryBillAction",
  )!;
const palette = [
  "#f16554",
  "#ffa238",
  "#ffcc44",
  "#52b1ed",
  "#0088ff",
  "#705ada",
  "#47b891",
];
const systemColor = props.operation === "income" ? "#47b891" : "#f16554";
const tasks = [
  ["bills", "查看账单"],
  ["migrate", "迁移数据"],
  ["color", "批量修改颜色"],
  ["archive", "批量归档"],
  ["delete", "批量删除"],
];
function payload(): Row {
  return {
    ...scope,
    task: action.value,
    ...(action.value === "demote"
      ? {}
      : { workflow: bulk ? "selection" : "family" }),
    ...(bulk ? { selection: [...selected.value] } : {}),
    ...(["migrate", "demote"].includes(action.value)
      ? { target: target.value }
      : {}),
    ...(action.value === "color" ? { color: color.value } : {}),
  };
}
function back() {
  if (busy.value) return;
  if (bulk && panel.value) {
    panel.value = "";
    error.value = "";
    preview.value = undefined;
  } else emit("close");
}
let key = "";
async function inspect(save = false) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  preview.value = undefined;
  try {
    preview.value = await api("category-preview", {
      ...payload(),
      expectedCatalog: snapshot,
    });
    key = randomUUID();
    if (!mounted) return;
    if (save) await persist();
    else if (action.value !== "bills") panel.value = "confirm";
  } catch (e) {
    error.value = String(e);
  } finally {
    busy.value = false;
  }
}
async function persist() {
  await write(
    "category",
    { ...payload(), confirmation: preview.value?.token },
    key,
  );
  emit("close");
}
async function confirm() {
  if (busy.value) return;
  busy.value = true;
  try {
    await persist();
  } catch (e) {
    error.value = String(e);
    preview.value = undefined;
  } finally {
    busy.value = false;
  }
}
async function start(task: string) {
  action.value = task;
  panel.value = task;
  controls.value = false;
  error.value = "";
  preview.value = undefined;
  branch.value = "";
  target.value = "";
  if (["archive", "delete", "bills"].includes(task)) await inspect();
}
onMounted(() => {
  if (!bulk) void start(props.initial);
});
const forbidden = (k: string) =>
  bulk
    ? selected.value.has(k)
    : k === props.source || snapshot[k].parent === props.source;
function choose(k: string) {
  target.value = forbidden(k) ? "" : k;
  if (action.value === "migrate" && !snapshot[k].parent && family(k).length)
    branch.value = k;
}
const label = (k: string) => categoryLabel(snapshot, k);
const confirmTitle = computed(() =>
  action.value === "archive"
    ? bulk
      ? "确定批量归档吗？"
      : "确定归档此分类吗？"
    : action.value === "delete"
      ? "确定删除所选分类吗？"
      : action.value === "demote"
        ? "确定调整为二级分类吗？"
        : "确定迁移数据吗？",
);
</script>
<template>
  <Dialog v-if="bulk" kind="full" title="批量编辑" @back="back">
    <div class="bulk-page">
      <header class="bar">
        <button aria-label="返回分类列表" @click="back">‹</button
        ><button
          class="count"
          :aria-expanded="controls"
          @click="controls = !controls"
        >
          已选中 {{ selected.size }} 个分类 ▾</button
        ><button
          :disabled="!selected.size"
          @click="
            panel = 'actions';
            controls = false;
          "
        >
          操作
        </button>
      </header>
      <div v-if="controls" class="controls">
        <button
          @click="
            selected = new Set(entries.map(([k]) => k));
            controls = false;
          "
        >
          全选</button
        ><button
          @click="
            selected.clear();
            controls = false;
          "
        >
          取消全选
        </button>
      </div>
      <div v-for="k in roots" :key="k" class="family-card">
        <div class="family-head">
          <button
            :aria-label="'展开或收起' + label(k)"
            :aria-expanded="!folded.has(k)"
            @click="folded.has(k) ? folded.delete(k) : folded.add(k)"
          >
            {{ folded.has(k) ? "▸" : "▾" }}</button><CategorySymbol
            :row="snapshot[k]"
            :path="k"
            :has-children="!!family(k).length"
          /><label
            ><input
              type="checkbox"
              :checked="selected.has(k)"
              @change="toggle(k)"
            />{{ snapshot[k].name }}</label
          ><input
            type="checkbox"
            :aria-label="'整组' + label(k)"
            :checked="whole(k)"
            :indeterminate="
              !whole(k) && [k, ...family(k)].some((id) => selected.has(id))
            "
            @change="toggleGroup(k)"
          />
        </div>
        <div
          v-if="family(k).length && !folded.has(k)"
          class="tile-grid children-grid"
        >
          <label v-for="id in family(k)" :key="id"
            ><CategorySymbol :row="snapshot[id]" :path="id" /><span
              ><input
                type="checkbox"
                :checked="selected.has(id)"
                @change="toggle(id)"
              /><span class="label-name">{{ snapshot[id].name }}</span></span
            ></label
          >
        </div>
      </div>
    </div>
  </Dialog>
  <Dialog v-if="panel === 'actions'" kind="center" title="操作" @back="back"
    ><div class="actions">
      <button
        v-for="[key, title] in tasks"
        :key="key"
        :class="{ danger: key === 'delete' }"
        @click="start(key)"
      >
        {{ title }}</button><button @click="back">取消</button>
    </div></Dialog
  >
  <Dialog v-if="panel === 'bills'" kind="full" title="分类账单" @back="back">
    <header class="bar">
      <button aria-label="返回分类列表" @click="back">‹</button
      ><strong>{{ bulk ? "所选分类账单" : label(source) }}</strong
      ><span ref="tools" />
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <RuleBills
      v-if="tools && preview"
      :tools="tools"
      :category-events="preview.bills"
      @details="billDetails"
      @action="billAction"
    />
  </Dialog>
  <Dialog
    v-if="['migrate', 'demote', 'color'].includes(panel)"
    kind="bottom"
    :title="
      panel === 'color'
        ? '批量修改颜色'
        : panel === 'demote'
          ? '选择一级分类'
          : '选择迁移分类'
    "
    @back="back"
  >
    <header class="sheet-bar">
      <button aria-label="关闭" :disabled="busy" @click="back">×</button
      ><strong>{{
        panel === "color"
          ? "批量修改颜色"
          : panel === "demote"
            ? "选择一级分类"
            : "选择迁移分类"
      }}</strong
      ><button
        :disabled="busy || (panel !== 'color' && !target)"
        @click="inspect(panel === 'color')"
      >
        完成
      </button>
    </header>
    <div v-if="panel === 'color'" class="swatches">
      <label class="rainbow" :class="{ custom: !palette.includes(color) }"
        ><input
          v-model="color"
          :disabled="busy"
          aria-label="自定义颜色"
          type="color" /></label
      ><button
        v-for="c in palette"
        :key="c"
        :style="{ background: c }"
        :aria-label="c"
        :aria-pressed="color === c"
        :disabled="busy"
        @click="color = c"
      >
        <small v-if="c === systemColor">系统配色</small>
      </button>
    </div>
    <div v-else>
      <button v-if="branch" :disabled="busy" @click="branch = ''">
        ‹ 一级分类
      </button>
      <div class="tile-grid targets">
        <button
          v-for="id in branch ? [branch, ...family(branch)] : roots"
          :key="id"
          :aria-pressed="target === id"
          :disabled="
            busy ||
            (forbidden(id) &&
              (panel === 'demote' ||
                !!branch ||
                !family(id).some((k) => !forbidden(k))))
          "
          @click="choose(id)"
        >
          <CategorySymbol
            :row="{
              ...snapshot[id],
              color:
                target === id || (!target && id === source)
                  ? '#f16554'
                  : 'light-dark(#888,#2a2a2a)',
            }"
            :path="id"
            :has-children="!!family(id).length"
          /><span class="label-name">{{ snapshot[id].name }}</span>
        </button>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </Dialog>
  <Dialog
    v-if="['confirm', 'archive', 'delete'].includes(panel)"
    kind="center"
    :title="confirmTitle"
    @back="back"
  >
    <div class="message">
      <strong>{{ confirmTitle }}</strong>
      <p v-if="action === 'archive' && !bulk">
        如果该分类下有二级分类，将同时归档所包含的二级分类
      </p>
      <p v-else-if="action === 'archive' && preview">
        归档 {{ preview.count }} 个分类<span v-if="preview.implicit.length"
          >，同时归档：{{ preview.implicit.map(label).join("、") }}</span
        >
      </p>
      <p v-else-if="action === 'migrate' && preview">
        {{ preview.count }} 笔账单 → {{ label(target) }}
      </p>
      <p v-else-if="action === 'demote'">
        {{ label(source) }} → {{ label(target) }}
      </p>
      <p v-else-if="preview">删除 {{ preview.count }} 个分类</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
    <div class="actions pair">
      <button :disabled="busy" @click="back">取消</button
      ><button class="danger" :disabled="busy || !preview" @click="confirm">
        确定
      </button>
    </div>
  </Dialog>
</template>
<style scoped>
.bar,
.sheet-bar,
.family-head,
.swatches,
.controls {
  display: flex;
  align-items: center;
  gap: 6px;
}
.bar,
.sheet-bar {
  justify-content: space-between;
}
.bar {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--bg);
  padding: max(6px, env(safe-area-inset-top)) 0 8px;
  font-size: 17px;
}
.bar > strong,
.bar .count {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 134px);
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  font-weight: 600;
}
.bar > button:not(.count),
.bar :deep(.round) {
  border-radius: 30px;
  min-height: 44px;
  min-width: 44px;
  background: light-dark(var(--card), #303030);
  box-shadow: inset 0 0 0 1px #8883;
}
.bar > button:first-child {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0;
  padding: 0;
}
.bar > button:first-child::before {
  content: '';
  width: 11px;
  height: 11px;
  border-left: 2.5px solid;
  border-bottom: 2.5px solid;
  transform: translateX(2px) rotate(45deg);
}
.bar > button:last-child { padding: 0 16px; }
.bar .count,
.sheet-bar button,
.tile-grid button { background: none; }
.bar .count { padding-inline: 0; }
.bar ~ :deep(.category-day) { margin: 0 0 14px; }
.bar ~ :deep(.category-day .date-heading) { font-size: 12px; min-height: 38px; font-weight: 500; }
.bar ~ :deep(.category-day .transaction-list) { padding-inline: 3px; overflow: hidden; }
.family-card {
  background: light-dark(#fff, #1c1c1c);
  border-radius: 24px;
  margin: 10px 2px;
  padding: 0 10px;
}
.family-card:first-of-type { margin-top: 12px; }
.family-card:has(.children-grid) { padding-bottom: 10px; }
.family-head {
  gap: 8px;
  padding-right: 10px;
  min-height: 65px;
  --symbol-size: 35px;
  font-size: 16px;
}
.family-head button {
  background: none;
  padding: 0;
  color: var(--muted);
  min-width: 19px;
}
.family-head label,
.children-grid label > span:last-child {
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: #1685ef;
}
.tile-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 14px 0;
  text-align: center;
}
.children-grid {
  background: light-dark(#f6f6f7, #161616);
  border-radius: 18px;
  gap: 23.667px 0;
  padding: 15.5px 6px;
  font-size: 12px;
  --symbol-size: 30px;
}
.tile-grid label,
.tile-grid button {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 8px;
  padding: 0;
  overflow-wrap: anywhere;
}
.children-grid label {
  min-width: 0;
  min-height: 56.333px;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
}
.family-head label {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.label-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.children-grid input[type="checkbox"] { width: 14px; height: 14px; }
.family-head > input[type="checkbox"] {
  margin-left: auto;
}
.tile-grid input[type="checkbox"],
.family-head input[type="checkbox"] {
  padding: 0;
  flex: none;
}
.rainbow {
  margin: 0;
}
.sheet-bar { position: relative; font-size: 17px; }
.sheet-bar strong {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-weight: 500;
  white-space: nowrap;
}
.sheet-bar button {
  color: light-dark(#0068bc, #009aff);
  min-height: 38px;
  padding: 0 8px;
}
.sheet-bar button:disabled { opacity: .8; }
.sheet-bar button:first-child {
  color: var(--text);
  font-size: 26px;
  width: 38px;
  line-height: 1;
}
.targets {
  padding: 16px 0 43px;
  gap: 14px 0;
  --symbol-size: 40px;
}
.targets button {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  font-size: 12px;
  line-height: 14px;
  gap: 2px;
}
.targets button:disabled { opacity: 1; }
.swatches {
  gap: 15px;
  padding: 16px 18px 13px;
  overflow-x: auto;
  scrollbar-width: none;
}
.swatches button,
.rainbow {
  position: relative;
  border-radius: 50%;
  width: 40px;
  height: 40px;
  flex: none;
  padding: 0;
}
.rainbow.custom,
.swatches button[aria-pressed="true"] {
  outline: 3px solid white;
  outline-offset: -7px;
}
.swatches small {
  position: absolute;
  top: -7px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 8px;
  white-space: nowrap;
  color: #ddd;
  background: #555;
  border-radius: 4px;
  padding: 1px 4px;
}
.rainbow {
  background: conic-gradient(#ffce00, #ff8000, #ff2424, #ea28b9, #6535ff, #008de6, #20c853, #9ada19, #ffce00);
}
.rainbow input {
  opacity: 0;
  width: 100%;
  height: 100%;
}
.rainbow:focus-within {
  outline: 2px solid var(--accent);
}
.actions {
  display: grid;
  gap: 8px;
}
.actions button {
  min-height: 48px;
  border: 0;
  border-radius: 28px;
  background: light-dark(#fff9, #ffffff20);
  font-size: 17px;
}
.actions .danger {
  color: light-dark(#ae2028, #ff6268);
}
.pair {
  grid-template-columns: 1fr 1fr;
}
.message {
  padding: 4px 14px 14px;
  font-size: 17px;
}
.message p {
  font-size: 15px;
  color: var(--muted);
  margin: 6px 0 2px;
}
.message [role="alert"] {
  color: var(--text);
}

@media (forced-colors: none) {
  input[type="checkbox"] {
    appearance: none;
    display: inline-grid;
    place-items: center;
    background: transparent;
    border: 1.5px solid var(--muted);
    border-radius: 4px;
    cursor: pointer;
  }
  input[type="checkbox"]:is(:checked, :indeterminate) {
    background: #147cf5;
    border-color: transparent;
    border-radius: 3px;
  }
  input[type="checkbox"]:is(:checked, :indeterminate)::after {
    content: '';
    background: white;
    width: 75%;
    height: 75%;
    clip-path: polygon(0 53%, 16% 37%, 40% 62%, 84% 4%, 100% 18%, 43% 96%);
  }
  input[type="checkbox"]:indeterminate::after {
    clip-path: none;
    height: 2px;
  }
}
</style>