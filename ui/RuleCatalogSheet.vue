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
          <i aria-hidden="true"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.7" stroke-linecap="round">
            <path d="M10 21h4m-5-3h6m0-2c0-3 3-3 3-8a6 6 0 0 0-12 0c0 5 3 5 3 8zM12 16v-5m-2-2 2 2 2-2"/>
          </svg></i>{{ b.name }}<span>›</span>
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
  border-radius: 29px 29px 0 0;
  padding: 0 16px max(18px, env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: var(--card);
  color: var(--text);
}
.rule-catalog[open] {
  display: flex;
  flex-direction: column;
}
.rule-catalog::backdrop {
  background: #0005;
}
.rule-catalog[data-mode="category"] {
  height: min(48dvh, 460px);
}
.sheet-handle {
  width: 36px;
  height: 3px;
  flex: none;
  margin: 7px auto 0;
  background: light-dark(#888, #c3c3c3);
  border-radius: 4px;
}
.sheet-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: 44px;
  font-size: 16px;
}
.sheet-bar button {
  justify-self: start;
  background: transparent;
  color: inherit;
  min-height: 44px;
  min-width: 44px;
  font-size: 22px;
  text-align: left;
  padding: 0;
}
.sheet-bar button:last-child {
  justify-self: end;
  color: var(--blue);
  text-align: right;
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
  min-height: 51px;
  padding-inline: 4px;
  font-weight: 600;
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
  row-gap: 5px;
  --symbol-size: 43px;
}
</style>
