<script setup lang="ts">
import { useSurfacePlacement } from "./surfaces/placement";
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from "vue";
import {
  catalog,
  colors,
  sections,
  tagColor,
  tagStyle,
  type Group,
  type Tag,
  type TagChange,
} from "./tagCatalog";
import Icon from "./Icon.vue";
import ReorderHandle from "./surfaces/ReorderHandle.vue";
import { moveRow, useReorderPointer } from "./surfaces/reorder";
import { reload, write } from "./store";
const props = defineProps<{ owner: number; book: number }>();
const emit = defineEmits<{ back: []; changed: [change: TagChange] }>();
const c = computed(() => catalog(props.book));
const groups = computed(() =>
  sections({ ...c.value, enabled: true }).filter(
    (g) => g.id !== null || g.tags.length || !c.value.groups.length,
  ),
);
const mode = ref(""),
  page = ref(""),
  name = ref(""),
  color = ref(colors[0]),
  custom = ref(false),
  group = ref<number | null>(null),
  target = ref(""),
  version = ref(""),
  busy = ref(false),
  error = ref("");
const folded = ref<number[]>([]),
  order = ref<Group[]>([]),
  input = ref<HTMLInputElement>(),
  dialog = ref<HTMLDialogElement>(),
  inset = ref(0);
const forms = ["addTag", "editTag", "addGroup", "renameGroup"];
const titles: Record<string, string> = {
  addTag: "添加标签",
  editTag: "修改标签",
  addGroup: "创建新分组",
  renameGroup: "修改分组",
};
const groupName = computed(
  () => c.value.groups.find((g) => g.id === group.value)?.name,
);
const tagForm = computed(() => mode.value.endsWith("Tag"));
function viewport() {
  const v = window.visualViewport;
  inset.value = v
    ? Math.max(0, window.innerHeight - v.height - v.offsetTop)
    : 0;
}
useSurfacePlacement(viewport, "keyboard");
let mounted = true;
onBeforeUnmount(() => {
  mounted = false;
});
let depth = 0;
let returning = false;
const locationAtOpen = location.href;
function pushLayer() {
  history.pushState({ ...history.state, tagLayer: ++depth }, "");
}
function clearDialog() {
  dialog.value?.close();
  mode.value = "";
  error.value = "";
}
function popLayer(event: PopStateEvent) {
  if (!depth || location.href !== locationAtOpen) return;
  event.stopImmediatePropagation();
  returning = false;
  depth--;
  if (busy.value) {
    pushLayer();
    return;
  }
  if (mode.value) clearDialog();
  else {
    pointer.release();
    dragging.value = null;
    page.value = "";
    error.value = "";
  }
}
onMounted(() => window.addEventListener("popstate", popLayer, true));
onBeforeUnmount(() => window.removeEventListener("popstate", popLayer, true));
function close() {
  if (busy.value || returning) return;
  returning = true;
  history.back();
}
function back() {
  if (busy.value) return;
  if (depth) close();
  else emit("back");
}
function archivePage() {
  pushLayer();
  page.value = "archive";
}
async function open(m: string, g: number | null = null, t?: Tag) {
  if (busy.value) return;
  if (!mode.value) {
    pushLayer();
    version.value = c.value.version;
  }
  mode.value = m;
  group.value = g;
  error.value = "";
  if (t) {
    target.value = t.name;
    custom.value = !!t.color && t.colorSource !== "system";
    color.value = tagColor(props.book, t);
  }
  if (m === "addTag") {
    custom.value = false;
    color.value = colors[0];
  }
  name.value =
    m === "renameGroup"
      ? groupName.value || ""
      : m === "editTag"
        ? target.value
        : "";
  dialog.value?.showModal();
  await nextTick();
  input.value?.focus();
}
function sort() {
  clearDialog();
  order.value = [...c.value.groups];
  page.value = "sort";
}
function move(from: number, to: number) {
  order.value = moveRow(order.value, from, to);
}
const dragging = ref<number | null>(null);
const sortList = ref<HTMLElement>();
const pointer = useReorderPointer();
// A handle can move in the DOM before touchend. Suppress the native tap
// gesture on that handle so the next tap reaches the toolbar.
function guardReorderTouch(event: TouchEvent) {
  if (event.touches.length === 1 && matchMedia("(max-width: 600px)").matches)
    event.preventDefault();
}
function endDrag(event: PointerEvent) {
  if (!pointer.owns(event)) return;
  pointer.release();
  dragging.value = null;
}
function drag(e: PointerEvent) {
  if (!pointer.owns(e) || dragging.value === null) return;
  const el = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-sort]");
  if (el)
    move(
      order.value.findIndex((g) => g.id === dragging.value),
      Number(el.dataset.sort),
    );
}
async function save(op: string, extra: Record<string, unknown> = {}) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const before = op === "toggle" ? c.value.version : version.value;
    const result = await write("tag", {
      owner: props.owner,
      book: props.book,
      version: before,
      op,
      ...extra,
    });
    if (!mounted || location.href !== locationAtOpen) return;
    emit("changed", {
      before,
      after: result.version,
      ...(op === "editTag"
        ? { rename: { from: target.value, to: name.value.trim() } }
        : {}),
    });
    busy.value = false;
    if (depth) close();
  } catch (e) {
    error.value = String(e);
    await reload(false, props.owner).catch(() => {});
  } finally {
    busy.value = false;
  }
}
function submit() {
  if (!name.value.trim()) return;
  save(mode.value, {
    name: name.value.trim(),
    target: tagForm.value ? target.value : group.value,
    group: group.value,
    color: custom.value ? color.value : null,
  });
}
function fold(id: number) {
  folded.value = folded.value.includes(id)
    ? folded.value.filter((x) => x !== id)
    : [...folded.value, id];
}
</script>
<template>
  <div class="tag-management" @keydown.esc.stop.prevent="back">
    <header class="tm-bar" :class="{ overlay: !page }">
      <button aria-label="返回" @click="back"><Icon name="back" :size="25" stroke-width="2.2"/></button
      ><strong>{{
        page === "sort"
          ? "分组排序"
          : page === "archive"
            ? "已归档标签"
            : "标签管理"
      }}</strong
      ><button v-if="!page" @click="open('add')">添加</button
      ><button
        v-if="page === 'sort'"
        class="tm-check"
        aria-label="保存排序"
        :disabled="busy"
        @click="save('sort', { order: order.map((g) => g.id) })"
      >
        <Icon name="check" :size="26"/>
      </button>
    </header>
    <p v-if="error && !mode" role="alert">{{ error }}</p>
    <div v-if="page === 'sort'" ref="sortList" class="tm-sort"
      @pointermove="drag" @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag">
      <div v-for="(g, i) in order" :key="g.id" :data-sort="i">
        {{ g.name
        }}<ReorderHandle
          :label="'移动' + g.name"
          @keydown.up.prevent="move(i, i - 1)"
          @keydown.down.prevent="move(i, i + 1)"
          @touchstart="guardReorderTouch"
          @pointerdown="pointer.begin($event, sortList) && (dragging = g.id)"
        >
          ☰
        </ReorderHandle>
      </div>
    </div>
    <div v-else-if="page === 'archive'" class="tm-scroll">
      <div class="tm-pills">
        <button
          v-for="t in c.tags.filter((t) => t.archived)"
          :style="tagStyle(book, t)"
          @click="open('archived', t.group, t)"
        >
          {{ t.name }}</button><small v-if="!c.tags.some((t) => t.archived)"
          >暂无已归档标签</small
        >
      </div>
    </div>
    <template v-else
      ><div class="tm-scroll">
        <button
          class="tm-toggle"
          role="switch"
          :aria-checked="c.enabled"
          :disabled="busy"
          @click="save('toggle', { enabled: !c.enabled })"
        >
          开启标签<i />
        </button>
        <div v-for="g in groups" :key="g.id ?? 0">
          <div class="tm-group">
            <button
              :aria-expanded="!folded.includes(g.id ?? 0)"
              @click="fold(g.id ?? 0)"
            >
              <span>{{ g.name }} ({{ g.tags.length }})</span>
              <Icon :name="folded.includes(g.id ?? 0) ? 'right' : 'down'" :size="15"/></button
            ><button
              v-if="g.id !== null"
              :aria-label="g.name + '操作'"
              @click="open('group', g.id)"
            >
              •••
            </button>
          </div>
          <div v-if="!folded.includes(g.id ?? 0)" class="tm-pills">
            <button
              v-for="t in g.tags"
              :key="t.name"
              :style="tagStyle(book, t)"
              @click="open('tag', g.id, t)"
            >
              {{ t.name }}</button><button
              class="tm-plus"
              @click="open('addTag', g.id)"
            >
              + 添加
            </button>
          </div>
        </div>
      </div>
      <button class="tm-footer" @click="archivePage">
        已归档标签 ›
      </button></template
    >
    <dialog
      ref="dialog"
      :class="['tm-dialog', { 'tm-sheet': forms.includes(mode) }]"
      :aria-label="titles[mode] || groupName || '标签操作'"
      :style="{ '--ime': inset + 'px' }"
      @cancel.prevent="close"
      @click="$event.target === dialog && close()"
    >
      <form v-if="forms.includes(mode)" @submit.prevent="submit">
        <i class="tm-grip" />
        <div class="tm-formbar">
          <button type="button" aria-label="关闭" @click="close"><Icon name="close" :size="19"/></button
          ><strong>{{ titles[mode] }}</strong
          ><button :disabled="busy">完成</button>
        </div>
        <input
          ref="input"
          v-model="name"
          maxlength="120"
          :placeholder="tagForm ? '请输入标签名称' : '请输入分组名称'"
        />
        <div v-if="tagForm" class="tm-mode">
          标签颜色<span
            ><button
              v-for="(label, i) in ['系统配色', '自定义颜色']"
              type="button"
              :aria-pressed="custom === !!i"
              @mousedown.prevent
              @click="custom = !!i"
            >
              {{ label }}
            </button></span
          >
        </div>
        <div v-if="tagForm && custom" class="tm-colors">
          <label aria-label="选择颜色"
            ><input type="color" aria-label="选择颜色" v-model="color" /></label
          ><button
            v-for="hex in colors"
            type="button"
            :aria-label="hex"
            :aria-pressed="color === hex"
            :style="{ background: hex }"
            @mousedown.prevent
            @click="color = hex"
          />
        </div>
        <label v-if="mode === 'editTag'" class="tm-mode"
          >分组<select v-model="group">
            <option :value="null">未分组</option>
            <option v-for="g in c.groups" :key="g.id" :value="g.id">
              {{ g.name }}
            </option>
          </select></label
        >
      </form>
      <div v-else class="tm-menu">
        <strong v-if="mode === 'group' || mode === 'delete'">{{
          groupName
        }}</strong><strong v-if="['tag', 'archived'].includes(mode)">{{
          target
        }}</strong>
        <template v-if="mode === 'add'"
          ><button @click="open('addTag')">添加标签</button
          ><button @click="open('addGroup')">添加分组</button></template
        >
        <template v-if="mode === 'group'"
          ><button @click="open('renameGroup', group)">修改</button
          ><button @click="sort">排序</button
          ><button class="danger" @click="open('delete', group)">
            删除
          </button></template
        >
        <template v-if="mode === 'delete'"
          ><p>分组内的标签将移至未分组，已有流水会保留。</p>
          <button
            class="danger"
            :disabled="busy"
            @click="save('deleteGroup', { target: group })"
          >
            确认删除
          </button></template
        >
        <template v-if="mode === 'tag'"
          ><button @click="open('editTag', group)">修改</button
          ><button :disabled="busy" @click="save('archive', { target })">
            归档
          </button></template
        ><button
          v-if="mode === 'archived'"
          :disabled="busy"
          @click="save('restore', { target })"
        >
          恢复
        </button>
        <button @click="close">取消</button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </dialog>
  </div>
</template>
<style src="./tag-management.css"></style>
