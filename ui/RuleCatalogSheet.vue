<script setup lang="ts">
import { ref, watch } from "vue";
import { selectableBooks, s, type Row } from "./store";
import EntryCategories from "./EntryCategories.vue";
import { useRulePicker } from "./useRulePicker";
const props = defineProps<{ mode: "book" | "category"; draft: Row; retained?: string }>();
const emit = defineEmits<{
  close: [];
  select: [key: string, value: string | number];
}>();
const selected = ref(props.draft.category);
watch(() => props.draft.category, value => { selected.value = value; });
const categories = ref<InstanceType<typeof EntryCategories>>();
let childOpen = false;
let consumingChild = false;
const { panel, dismiss, backdrop } = useRulePicker(
  () => emit("close"),
  () => {
    if (consumingChild) {
      consumingChild = false;
      return true;
    }
    if (!childOpen) return false;
    childOpen = false;
    categories.value?.dismiss();
    return true;
  },
);
function childModal(open: boolean) {
  if (open) history.pushState({ ...history.state }, "");
  else if (childOpen) {
    consumingChild = true;
    history.back();
  }
  childOpen = open;
}
function apply(value: string | number) {
  emit("select", props.mode, value);
  dismiss();
}
</script>
<template>
  <dialog
    ref="panel"
    class="rule-catalog"
    :data-mode="mode"
    :aria-label="mode === 'book' ? '我的账本' : '选择分类'"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <i class="sheet-handle"></i>
    <div class="sheet-bar">
      <button autofocus aria-label="关闭" @click="dismiss">×</button>
      <strong>{{ mode === "book" ? "我的账本" : "选择分类" }}</strong>
      <button v-if="mode === 'category'" @click="apply(selected)">完成</button>
    </div>
    <div class="sheet-choices">
      <template v-if="mode === 'book'">
        <button
          v-for="b in selectableBooks"
          :key="b.id"
          class="book-choice"
          :aria-pressed="draft.book === b.id"
          @click="apply(b.id)"
        >
          <i aria-hidden="true">💡</i>{{ b.name }}<span>›</span>
        </button>
      </template>
      <EntryCategories
        v-else
        ref="categories"
        :book="draft.book"
        :operation="draft.operation"
        :category="selected"
        :retained="retained"
        hide-manage
        @select="selected = $event"
        @modal="childModal"
      />
    </div>
  </dialog>
</template>
<style scoped>
.rule-catalog {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-width: 100%;
  max-height: 82dvh;
  border: 0;
  border-radius: 22px 22px 0 0;
  padding: 0 14px max(18px, env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: light-dark(var(--card), #222225);
  color: var(--text);
}
.rule-catalog[open] {
  display: flex;
  flex-direction: column;
}
.rule-catalog::backdrop {
  background: #0008;
}
.rule-catalog[data-mode="category"] {
  height: min(48dvh, 460px);
}
.sheet-handle {
  width: 36px;
  height: 4px;
  flex: none;
  margin: 8px auto;
  background: #8888;
  border-radius: 4px;
}
.sheet-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: 48px;
}
.sheet-bar button {
  justify-self: start;
  background: transparent;
  color: inherit;
  min-height: 44px;
  min-width: 44px;
  font-size: 24px;
}
.sheet-bar button:last-child {
  justify-self: end;
  color: #368cfa;
  font-size: 16px;
}
.sheet-choices {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 5px 0;
}
.book-choice {
  display: flex;
  gap: 12px;
  align-items: center;
  width: 100%;
  min-height: 52px;
  background: transparent;
  color: inherit;
}
.book-choice i {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #ffca35;
  font-style: normal;
}
.book-choice span {
  margin-left: auto;
  color: var(--muted);
}
.rule-catalog :deep(.category-grid) {
  row-gap: 14px;
}
</style>
