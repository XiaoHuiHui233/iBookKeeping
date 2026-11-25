<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import {
  catalog as bookCatalog,
  sections,
  tagColor,
  type TagChange,
} from "./tagCatalog";
import { useRulePicker } from "./useRulePicker";
import TagManagement from "./TagManagement.vue";

const props = defineProps<{
  tags: string[];
  created: string[];
  owner: number;
  book: number;
}>();
const emit = defineEmits<{
  close: [];
  changed: [change: TagChange];
  confirm: [tags: string[], created: string[]];
}>();
const selected = ref([...props.tags]),
  created = ref([...props.created]);
const query = ref(""),
  folded = ref<number[]>([]),
  managing = ref(false);
const manageButton = ref<HTMLButtonElement>(),
  manager = ref<InstanceType<typeof TagManagement>>();
const { panel, dismiss, backdrop } = useRulePicker(
  () => emit("close"),
  () => {
    if (!managing.value) return false;
    managing.value = false;
    nextTick(() => manageButton.value?.focus({ preventScroll: true }));
    return true;
  },
);
async function manage() {
  history.pushState({ ...history.state }, "");
  managing.value = true;
  await nextTick();
  manager.value?.$el.querySelector("button")?.focus();
}
const term = computed(() => query.value.trim());
const current = computed(() => bookCatalog(props.book));
const catalog = computed(() => [
  ...current.value.tags.map((t) => t.name),
  ...props.tags,
  ...created.value,
]);
const groups = computed(() =>
  sections(current.value, [...props.tags, ...created.value]).map((g) => ({
    ...g,
    tags: g.tags.filter((t) =>
      t.name.toLowerCase().includes(term.value.toLowerCase()),
    ),
  })),
);
function changed(change: TagChange) {
  const rename = change.rename;
  if (rename) {
    for (const list of [selected, created])
      list.value = list.value.map((t) => (t === rename.from ? rename.to : t));
  }
  emit("changed", change);
}
function toggle(tag: string) {
  selected.value = selected.value.includes(tag)
    ? selected.value.filter((t) => t !== tag)
    : [...selected.value, tag];
}
function create() {
  if (!term.value || catalog.value.includes(term.value)) return;
  created.value.push(term.value);
  selected.value.push(term.value);
  query.value = "";
  folded.value = folded.value.filter((id) => id !== 0);
}
function confirm() {
  emit(
    "confirm",
    selected.value,
    created.value.filter((tag) => selected.value.includes(tag)),
  );
  dismiss();
}
</script>
<template>
  <dialog
    ref="panel"
    class="rule-tag-sheet"
    :aria-label="managing ? '标签管理' : '选择标签'"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <div class="grabber" aria-hidden="true"></div>
    <div v-show="!managing" class="tag-picker">
      <div class="tag-bar">
        <button autofocus aria-label="关闭" @click="dismiss">×</button>
        <strong>选择标签</strong
        ><button class="done" @click="confirm">完成</button>
      </div>
      <input
        v-model="query"
        class="search"
        aria-label="搜索或创建标签"
        placeholder="搜索或创建标签"
      />
      <div class="tag-scroll">
        <button
          v-if="current.enabled && term && !catalog.includes(term)"
          class="create"
          @click="create"
        >
          创建「{{ term }}」
        </button>
        <div v-for="g in groups" :key="g.id ?? 0">
          <button
            class="group"
            :aria-expanded="!folded.includes(g.id ?? 0)"
            @click="
              folded = folded.includes(g.id ?? 0)
                ? folded.filter((id) => id !== (g.id ?? 0))
                : [...folded, g.id ?? 0]
            "
          >
            {{ g.name }} ({{ g.tags.length }})
          </button>
          <div v-if="!folded.includes(g.id ?? 0)" class="chips">
            <button
              v-for="t in g.tags"
              :key="t.name"
              :aria-pressed="selected.includes(t.name)"
              :style="{ color: tagColor(t) }"
              @click="toggle(t.name)"
            >
              {{ t.name }}
            </button>
          </div>
        </div>
      </div>
      <button ref="manageButton" class="manage" @click="manage">
        标签管理 <span aria-hidden="true">›</span>
      </button>
    </div>
    <template v-if="managing">
      <TagManagement
        ref="manager"
        @changed="changed"
        :owner="owner"
        :book="book"
        @back="dismiss"
      />
    </template>
  </dialog>
</template>
<style scoped>
dialog.rule-tag-sheet {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-width: 100%;
  height: min(70.8dvh, 640px);
  max-height: 100dvh;
  box-sizing: border-box;
  padding: 8px 16px max(12px, env(safe-area-inset-bottom));
  border: 0;
  border-radius: 20px 20px 0 0;
  background: var(--card);
  color: var(--text);
  overflow: hidden;
}
.rule-tag-sheet[open],
.tag-picker {
  display: flex;
  flex-direction: column;
}
.tag-picker {
  flex: 1;
  min-height: 0;
}
.rule-tag-sheet::backdrop {
  background: rgba(0, 0, 0, 0.55);
}
.grabber {
  width: 36px;
  height: 5px;
  flex: none;
  border-radius: 5px;
  background: var(--muted);
  opacity: 0.6;
  margin: 0 auto 4px;
}
.tag-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: 46px;
}
.tag-bar strong {
  font-size: 18px;
}
.tag-bar button,
.group,
.manage {
  background: transparent;
}
.tag-bar button {
  justify-self: start;
  font-size: 24px;
  padding: 4px 8px;
}
.tag-bar .done {
  justify-self: end;
  color: var(--blue);
  font-size: 16px;
  font-weight: 600;
}
.search {
  width: 100%;
  box-sizing: border-box;
  background: var(--cell);
  border: 0;
  border-radius: 10px;
  padding: 10px 12px;
  color: inherit;
}
.tag-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}
.group,
.manage {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  text-align: start;
  padding: 12px 0;
}
.manage {
  border-radius: 0;
  border-top: 1px solid var(--line);
  min-height: 48px;
}
.group span,
.manage span,
small {
  color: var(--muted);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 0 12px;
}
.chips button,
.create {
  background: var(--cell);
  color: var(--text);
  min-height: 32px;
  padding: 5px 11px;
  border-radius: 9px;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.chips button[aria-pressed="true"] {
  box-shadow: inset 0 0 0 1px currentColor;
}
.chips button[aria-pressed="true"]::before {
  content: "✓ " / "";
}
.rule-tag-sheet :deep(*) {
  -webkit-tap-highlight-color: transparent;
}
.rule-tag-sheet :deep(:focus-visible) {
  outline: 2px solid var(--blue);
  outline-offset: -2px;
}
</style>
