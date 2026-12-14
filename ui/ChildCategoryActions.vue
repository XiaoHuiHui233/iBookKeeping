<script setup lang="ts">
import TransactionTags from "./TransactionTags.vue";
import { outsideDialog } from "./surfaces/dialog";
import { useSurfacePlacement } from "./surfaces/placement";
import { computed, nextTick, onMounted, ref } from "vue";
import { api, write, fmt, type Row } from "./store";
import { categoryLabel, type Catalog } from "./categoryCatalog";
import { randomUUID } from "./uuid";
const props = defineProps<{
  primary?: boolean;
  owner: number;
  book: number;
  operation: string;
  source: string;
  rows: Catalog;
  anchor: HTMLElement;
}>();
const emit = defineEmits(["edit", "close", "sort", "workflow"]);
const actions = computed(() => [
  ["edit", "修改"],
  ["sort", "排序"],
  ["archive", "归档"],
  ["bills", "查看账单"],
  ["migrate", "迁移数据"],
  ...(props.primary
    ? [
        ["demote", "调整为二级分类"],
        ["color", "批量修改颜色"],
      ]
    : [
        ["promote", "调整为一级分类"],
        ["reparent", "归属到其他分类"],
      ]),
  ["batch", "批量编辑"],
  ["delete", "删除分类"],
]);
const sheet = ref<HTMLDialogElement>(),
  task = ref(""),
  target = ref(""),
  selected = ref<string[]>([props.source]);
const preview = ref<Row>(),
  error = ref(""),
  busy = ref(false);
const siblings = computed(() =>
  Object.entries(props.rows)
    .filter(
      ([, r]) => !r.hidden && r.parent === props.rows[props.source]?.parent,
    )
    .sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0)),
);
const choices = computed(() =>
  Object.entries(props.rows).filter(
    ([k, r]) =>
      !r.hidden &&
      k !== props.source &&
      (task.value !== "reparent" ||
        (!r.parent && k !== props.rows[props.source]?.parent)),
  ),
);
const label = (key: string) => categoryLabel(props.rows, key);
const payload = () => ({
  owner: props.owner,
  book: props.book,
  operation: props.operation,
  path: props.source,
  task: task.value,
  ...(target.value ? { target: target.value } : {}),
  ...(task.value === "batch" ? { selection: selected.value } : {}),
});
let requestKey = "";
async function inspect() {
  busy.value = true;
  error.value = "";
  preview.value = undefined;
  try {
    preview.value = await api("category-preview", payload());
    requestKey = randomUUID();
  } catch (e) {
    error.value = String(e);
  } finally {
    busy.value = false;
  }
}
async function choose(action: string) {
  if (action === "edit" || action === "sort") {
    emit(action);
    return;
  }
  if (props.primary) {
    emit("workflow", action);
    return;
  }
  task.value = action;
  if (!["migrate", "reparent", "batch"].includes(action)) await inspect();
  await nextTick();
  sheet.value
    ?.querySelector<HTMLElement>("select, input, button:not(:disabled)")
    ?.focus();
}
async function commit() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await write(
      "category",
      { ...payload(), confirmation: preview.value?.token },
      requestKey,
    );
    if (sheet.value?.isConnected) emit("close");
  } catch (e) {
    error.value = String(e);
    preview.value = undefined;
  } finally {
    busy.value = false;
  }
}

const position = ref<Record<string, string>>({}),
  above = ref(false),
  side = ref<"left" | "right" | "">("");
function place() {
  const r = props.anchor.getBoundingClientRect(),
    w = Math.min(240, innerWidth - 16);
  const center = (r.left + r.right) / 2;
  // Prefer a side arrow for edge tiles so even a long menu leaves its source visible.
  side.value = !props.primary && innerWidth <= 600
    ? center + 25 + w <= innerWidth - 8 ? "right" : center - 25 - w >= 8 ? "left" : ""
    : "";
  above.value = false;
  if (side.value) {
    const anchor = r.bottom - 10;
    position.value = {
      left: (side.value === "right" ? center + 25 : center - w - 25) + "px",
      width: w + "px",
      "--anchor": anchor + "px",
    };
    return;
  }
  const x = Math.max(
    8,
    Math.min(
      innerWidth - w - 8,
      props.primary
        ? (r.left + r.right) / 2 + 36 - w
        : (r.left + r.right - w) / 2,
    ),
  );
  const offset = props.primary ? 4 - r.height / 2 : 10;
  const below = innerHeight - r.bottom - offset - 8,
    top = r.top - offset - 8;
  above.value = below < 528 && top > below;
  position.value = {
    left: x + "px",
    width: w + "px",
    "--tip": Math.max(15, Math.min(w - 15, (r.left + r.right) / 2 - x)) + "px",
    "--room": Math.max(64, above.value ? top : below) + "px",
    ...(above.value
      ? { bottom: innerHeight - r.top + offset + "px" }
      : { top: r.bottom + offset + "px" }),
  };
}
function dismiss() {
  if (!busy.value) emit("close");
}
function outside(e: MouseEvent) {
  if (outsideDialog(e)) dismiss();
}
useSurfacePlacement(place, "anchor");
onMounted(() => sheet.value?.showModal());
</script>
<template>
  <dialog
    ref="sheet"
    :aria-label="primary ? '一级分类操作' : '子分类操作'"
    :style="position"
    :class="[side, { above, primary }]"
    @cancel.prevent="dismiss"
    @click="outside"
  >
    <div class="pills">
      <template v-if="!task"
        ><button
          v-for="[key, title] in actions"
          :key="key"
          :class="{ danger: key === 'delete' }"
          @click="choose(key)"
        >
          {{ title }}
        </button></template
      >
      <template v-else>
        <strong>{{ actions.find((a) => a[0] === task)?.[1] }}</strong><span>{{
          preview?.source ?? label(source)
        }}</span>
        <template v-if="task === 'bills'"
          ><p v-if="preview">{{ preview.count }} 笔账单</p>
          <article v-for="bill in preview?.bills" :key="bill.id">
            {{ bill.date }} · {{ bill.currency }}
            {{ fmt(bill.expense || bill.income, bill.currency) }}
            {{ bill.note }}
            <TransactionTags :event="bill" />
          </article></template
        >
        <template v-else>
          <select
            v-if="['migrate', 'reparent'].includes(task)"
            aria-label="目标分类"
            v-model="target"
            :disabled="busy"
            @change="preview = undefined"
          >
            <option value="">请选择目标分类</option>
            <option v-for="[key] in choices" :value="key">
              {{ label(key) }}
            </option>
          </select>
          <template v-if="task === 'batch'"
            ><label v-for="[key, row] in siblings"
              ><input
                type="checkbox"
                v-model="selected"
                :value="key"
                :disabled="busy || key === source"
                @change="preview = undefined"
              />{{ row.name }}</label
            ></template
          >
          <p v-if="preview">
            <template v-if="task === 'migrate'"
              >{{ preview.source }} → {{ preview.target }} ·
              {{ preview.count }} 笔账单</template
            >
            <template v-else-if="task === 'batch'"
              >归档 {{ preview.selected.join("、") }}（{{
                preview.count
              }}
              项）</template
            >
            <template v-else-if="task === 'delete'"
              >确认删除此未使用的分类？</template
            >
            <template v-else-if="task === 'archive'"
              >归档后保留历史账单</template
            >
            <template v-else-if="task === 'reparent'"
              >归属到 {{ preview.target }}</template
            >
            <template v-else>将此分类调整为一级分类</template>
          </p>
          <button
            v-if="preview"
            :class="{ danger: task === 'delete' }"
            :disabled="busy"
            @click="commit()"
          >
            {{
              task === "delete"
                ? "确认删除"
                : task === "batch"
                  ? "确认归档"
                  : "确认"
            }}
          </button>
          <button
            v-else
            :disabled="
              busy ||
              (task === 'batch' && !selected.length) ||
              (['migrate', 'reparent'].includes(task) && !target)
            "
            @click="inspect"
          >
            预览
          </button>
        </template>
        <p role="alert" v-if="error">{{ error }}</p>
        <button :disabled="busy" @click="dismiss">取消</button>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
dialog {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 0;
  border: 0;
  overflow: visible;
  max-height: none;
  max-width: none;
  border-radius: 36px;
  background: light-dark(#f5f5f8d9, #41414188);
  color: light-dark(#19191c, #fff);
  backdrop-filter: blur(8px);
  box-shadow: inset 0 0 0 1px #8884, 0 6px 32px #0003;
}
dialog::backdrop {
  background: transparent;
}
dialog::before {
  content: "";
  position: absolute;
  width: 22px;
  height: 11px;
  left: var(--tip);
  top: 0;
  transform: translate(-50%, -100%);
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  background: inherit;
}
dialog.above::before {
  top: 100%;
  transform: translateX(-50%) rotate(180deg);
}
dialog:is(.right, .left) {
  --start: max(8px, env(safe-area-inset-top));
  --room: calc(100dvh - var(--start) - max(8px, env(safe-area-inset-bottom)));
  --top: clamp(var(--start), calc(var(--anchor) - 264px), calc(var(--start) + var(--room) - 528px));
  top: var(--top);
}
dialog:is(.right, .left)::before {
  top: clamp(34px, calc(var(--anchor) - var(--top)), 100% - 34px);
  left: 0;
  width: 14px;
  height: 30px;
  clip-path: polygon(100% 0, 0 50%, 100% 100%);
  transform: translate(-96%, -50%);
}
dialog.left::before { left: 100%; transform: translate(-4%, -50%) rotate(180deg); }
.pills {
  position: relative;
  display: grid;
  gap: 8px;
  max-height: var(--room);
  box-sizing: border-box;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 16px;
}
.pills button,
.pills select {
  border: 0;
  border-radius: 24px;
  min-height: 48px;
  font: inherit;
  font-size: 17px;
  background: light-dark(#fff, #ffffff24);
  color: inherit;
  width: 100%;
}
.pills button.danger {
  color: light-dark(#bd2029, #ff777d);
}
.pills p {
  margin: 4px 0;
}
.pills label {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 36px;
}
dialog.primary::before { left: clamp(44px, var(--tip), 100% - 44px); }
@media (prefers-reduced-motion: reduce) {
  dialog,
  .pills {
    animation: none;
    transition: none;
    scroll-behavior: auto;
  }
}
</style>