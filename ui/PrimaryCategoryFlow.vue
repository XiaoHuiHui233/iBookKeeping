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
const billDetails = inject<(row: Row) => void>("categoryBillDetails")!;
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
              />{{ snapshot[id].name }}</span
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
                  : 'light-dark(#888,#333)',
            }"
            :path="id"
            :has-children="!!family(id).length"
          />{{ snapshot[id].name }}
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
  padding: 0 0 12px;
}
.bar button,
.bar :deep(.round) {
  border-radius: 30px;
  min-height: 44px;
  min-width: 44px;
}
.bar button:first-child,
.sheet-bar button:first-child {
  font-size: 29px;
}
.bar .count,
.sheet-bar button,
.tile-grid button {
  background: none;
}
.family-card {
  background: light-dark(#fff, #1e1e1f);
  border-radius: 23px;
  margin: 8px 0 12px;
  padding: 9px;
}
.family-head {
  padding: 5px 8px 10px;
  min-height: 49px;
}
.family-head button {
  background: none;
  padding: 0;
  color: var(--muted);
}
.family-head > input {
  margin-left: auto;
}
.family-head label,
.children-grid span {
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
  background: light-dark(#f6f6f7, #171718);
  border-radius: 16px;
  padding: 15px 4px;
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
  min-height: 65px;
  margin: 0;
}
.family-head label {
  margin: 0;
}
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
.sheet-bar {
  padding: 0 0 12px;
}
.sheet-bar button {
  color: #008aff;
  min-height: 34px;
}
.sheet-bar button:first-child {
  color: var(--muted);
}
.targets {
  padding: 12px 0 28px;
  gap: 13px 0;
  --symbol-size: 40px;
}
.targets button {
  font-size: 13px;
  gap: 3px;
}
.targets button:disabled {
  opacity: 0.85;
}
.swatches {
  gap: 15px;
  padding: 12px 10px 6px;
  overflow-x: auto;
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
  background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red);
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
  min-height: 47px;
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
  padding: 5px 14px 16px;
}
.message p {
  font-size: 15px;
  color: var(--muted);
  margin: 6px 0 2px;
}
.message [role="alert"] {
  color: var(--text);
}

.bar > button:first-child {
  width: 44px;
  height: 44px;
  padding: 0;
  line-height: 1;
}
.sheet-bar button:first-child {
  padding: 0;
  width: 38px;
  height: 38px;
  line-height: 1;
}
.bar .count {
  font-size: 16px;
  font-weight: 600;
}
.family-head button {
  min-width: 20px;
}
.family-head input:indeterminate {
  accent-color: #1685ef;
}
</style>
