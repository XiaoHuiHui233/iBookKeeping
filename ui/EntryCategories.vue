<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { groupCategories, catalog, categoryLabel } from "./categoryCatalog";
import CategorySymbol from "./CategorySymbol.vue";
import Icon from "./Icon.vue";

const props = defineProps<{
  book: number;
  operation: string;
  category: string;
  inline?: boolean;
  hideRoots?: boolean;
  retained?: string;
  allowManage?: boolean;
  hideManage?: boolean;
}>();
const emit = defineEmits<{ select: [string]; manage: []; modal: [boolean] }>();
const grouped = computed(() => groupCategories(props.book, props.operation));
const rows = computed(() => catalog(props.book, props.operation));
const children = (parent: string) => grouped.value.get(parent) ?? [];
const tiles = computed(() => {
  let visible = children("").map(([key, parent]) => {
    const child = rows.value[props.category];
    const selectedChild = child?.parent === key && !child.hidden;
    return {
      key,
      path: selectedChild ? props.category : key,
      label: selectedChild ? parent.name + "-" + child.name : parent.name,
      row: selectedChild ? child : parent,
      branch: children(key).length > 0,
    };
  });
  if(props.hideRoots){
    visible=visible.flatMap(tile=>tile.branch ? children(tile.key).map(([key,row])=>({
      key,path:key,row,label:categoryLabel(rows.value,key),branch:false
    })) : [tile]);
  }
  const systemPath = props.category?.split("/").some(part => ["转账", "还款"].includes(part.trim()));
  if (!systemPath && props.category && props.category === props.retained && !visible.some(tile => tile.path === props.category)) {
    visible.push({key: props.category, path: props.category, label: categoryLabel(rows.value, props.category),
      row: rows.value[props.category], branch: false});
  }
  return visible;
});
const dialog = ref<HTMLDialogElement>();
const opened = ref("");
const listView = ref(false);
const closing = ref(false);
let opener: HTMLElement | null;
let choice: string | undefined;

async function open(key: string, event: MouseEvent) {
  if (props.inline) {
    opened.value = opened.value === key ? "" : key;
    return;
  }
  opener = event.currentTarget as HTMLElement;
  opened.value = key;
  emit("modal", true);
  await nextTick();
  dialog.value?.showModal();
  (
    dialog.value?.querySelector<HTMLElement>('.picker-grid [aria-pressed="true"]') ??
    dialog.value?.querySelector<HTMLElement>(".picker-grid button")
  )?.focus();
}
function finish() {
  dialog.value?.close();
  if (choice !== undefined) emit("select", choice);
  choice = undefined;
  opened.value = "";
  closing.value = false;
  emit("modal", false);
  opener?.focus({ preventScroll: true });
}
async function dismiss(key?: string) {
  if (closing.value) return;
  choice = key;
  closing.value = true;
  await nextTick();
  const animations = dialog.value?.getAnimations() ?? [];
  await Promise.allSettled(animations.map((animation) => animation.finished));
  finish();
}
defineExpose({ dismiss });
function keys(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    dismiss();
  } else if (event.key === "Tab") {
    const buttons = dialog.value!.querySelectorAll("button");
    const first = buttons[0],
      last = buttons[buttons.length - 1];
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
}
</script>
<template>
  <section class="categories" aria-label="分类">
    <div class="category-grid">
      <button
        v-for="tile in tiles"
        :key="tile.key"
        :aria-label="tile.label"
        :aria-expanded="tile.branch ? opened === tile.key : undefined"
        :aria-haspopup="tile.branch && !inline ? 'dialog' : undefined"
        :class="{ active: category === tile.path }"
        :aria-pressed="category === tile.path"
        @click="tile.branch ? open(tile.key, $event) : emit('select', tile.key)"
      >
        <Transition name="symbol">
          <span class="tile-face" :key="tile.path">
            <CategorySymbol
              :row="tile.row"
              :path="tile.path"
              :has-children="tile.branch"
            />
            <span class="tile-label">{{ tile.label }}</span>
          </span>
        </Transition>
      </button>
      <button v-if="!hideManage" aria-label="设置" :disabled="allowManage === false" @click="emit('manage')">
        <Icon name="settings" />设置
      </button>
    </div>
    <div v-if="inline && opened && !hideRoots" class="category-grid">
      <button v-for="key in [opened,...children(opened).map(([path])=>path)]" :key="key" :aria-pressed="category===key" @click="emit('select',key);opened=''">{{categoryLabel(rows,key)}}</button>
    </div>
    <dialog
      ref="dialog"
      class="category-picker"
      :class="{ closing }"
      aria-labelledby="picker-title"
      @keydown.stop="keys"
      @cancel.prevent="dismiss()"
      @click="$event.target === dialog && dismiss()"
    >
      <section v-if="opened" class="picker-content">
        <header>
          <button aria-label="关闭分类选择" @click="dismiss()">
            <Icon name="close" :size="19" />
          </button>
          <h3 id="picker-title">{{ rows[opened]?.name }}</h3>
          <button aria-label="列表显示" :aria-pressed="listView" @click="listView = !listView">
            <Icon :name="listView ? 'grid' : 'list'" :size="20" />
          </button>
        </header>
        <div class="picker-grid" :class="{ 'as-list': listView }">
          <button
            v-for="key in [opened, ...children(opened).map(([path]) => path)]"
            :key="key"
            :aria-label="
              rows[key].name + (key === opened ? '（一级分类）' : '')
            "
            :aria-pressed="category === key"
            @click="dismiss(key)"
          >
            <CategorySymbol :row="rows[key]" :path="key" :has-children="key === opened" />
            <span class="tile-label">{{ rows[key].name }}</span>
          </button>
        </div>
      </section>
    </dialog>
  </section>
</template>
<style scoped>
.category-grid,
.picker-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px 2px;
}
.categories button,
.tile-face {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 4px;
  min-width: 0;
}
.categories button {
  background: transparent;
  color: inherit;
  border: 0;
  padding: 3px;
  font-size: 12px;
}
.tile-face {
  grid-area: 1/1;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
}
.tile-label {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 17px;
}
.category-grid .active {
  color: light-dark(var(--text), white);
}
.active .category-symbol,
[aria-pressed="true"] .category-symbol {
  outline: 2px solid white;
  outline-offset: 1px;
}
.category-picker {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  box-sizing: border-box;
  width: min(100%, 560px);
  max-width: 100%;
  height: min(50dvh, 460px);
  max-height: 100dvh;
  padding: 0;
  border: 0;
  border-radius: 20px 20px 0 0;
  background: light-dark(var(--card), #232325);
  color: light-dark(var(--text), white);
  overflow: hidden;
}
.category-picker[open] {
  animation: picker-in 180ms ease-out both;
}
.category-picker[open].closing {
  animation: picker-out 155ms ease-in both;
}
.category-picker::backdrop {
  background: rgba(0, 0, 0, 0.48);
  animation: shade-in 180ms ease-out both;
}
.category-picker.closing::backdrop {
  animation: shade-out 155ms ease-in both;
}
.picker-content {
  margin: 0;
  padding: 0;
  background: transparent;
  height: 100%;
  display: flex;
  flex-direction: column;
}
.picker-content::before {
  content: "";
  flex: none;
  width: 36px;
  height: 3px;
  border-radius: 4px;
  margin: 7px auto 0;
  background: light-dark(#999, #bfbfbf);
}
.picker-content header {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  text-align: center;
  padding: 0 1px 0 10px;
  flex: none;
  height: 40px;
}
.picker-content h3 {
  margin: 0 9px 0 0;
  font-size: 15px;
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.picker-content header button {
  width: 44px;
  height: 40px;
  place-content: center;
  color: light-dark(var(--text), #ccc);
}
.picker-grid {
  align-content: start;
  padding: 15px 7px max(12px, env(safe-area-inset-bottom));
  overflow: auto;
  overscroll-behavior: contain;
}
.picker-content header button:last-child { color: var(--muted); }
.picker-grid.as-list { grid-template-columns: minmax(0, 1fr); gap: 0; }
.picker-grid.as-list button {
  grid-template-columns: 50px minmax(0, 1fr);
  align-items: center;
  align-content: center;
  justify-items: start;
  padding: 6px 12px;
  font-size: 15px;
  border-bottom: 1px solid var(--line);
}
.symbol-enter-active {
  animation: symbol-in 170ms ease-out both;
}
.symbol-leave-active {
  animation: symbol-out 130ms ease-in both;
}
@keyframes picker-in {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
}
@keyframes picker-out {
  to {
    opacity: 0;
    transform: translateY(14px);
  }
}
@keyframes shade-in {
  from {
    opacity: 0;
  }
}
@keyframes shade-out {
  to {
    opacity: 0;
  }
}
@keyframes symbol-in {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
}
@keyframes symbol-out {
  to {
    opacity: 0;
    transform: scale(0.97);
  }
}
@media (max-width: 600px) {
  .active .category-symbol,
  [aria-pressed="true"] .category-symbol {
    outline: none;
  }
  .active .category-symbol::before,
  [aria-pressed="true"] .category-symbol::before {
    content: "";
    position: absolute;
    inset: -5px;
    border-radius: inherit;
    background-color: inherit;
    z-index: -1;
  }
  .category-symbol {
    isolation: isolate;
  }
  .category-picker {
    height: 48dvh;
    border-radius: 34px 34px 0 0;
    background: var(--card);
  }
  .picker-grid {
    --symbol-size: 40px;
    gap: 9px 0;
  }
  .picker-grid:not(.as-list) button { padding: 0; gap: 4px; grid-template-columns: minmax(0, 1fr); }
  .picker-grid .category-symbol {
    background-color: light-dark(#707074, #292929) !important;
  }
  .picker-grid [aria-pressed="true"] .category-symbol::before { display: none; }
  .picker-grid [aria-pressed="true"] .tile-label { font-weight: 600; color: var(--text); }
  .category-picker::backdrop {
    background: rgb(0 0 0 / 28%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .category-picker[open],
  .category-picker[open].closing,
  .category-picker::backdrop,
  .category-picker.closing::backdrop,
  .symbol-enter-active,
  .symbol-leave-active {
    animation: none;
  }
}
</style>
