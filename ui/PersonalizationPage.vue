<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  usePersonalization,
  choices,
  type Personalization,
  type Tab,
} from "./personalization";
import { translate as t } from "./settingsMenu";
import Icon from "./Icon.vue";
const props = defineProps<{ owner: number; sorting?: boolean }>();
const emit = defineEmits(["back", "sort"]);
const { prefs, set } = usePersonalization(() => props.owner);
const scrolled = ref(false);
function onScroll(event: Event) {
  scrolled.value = (event.currentTarget as HTMLElement).scrollTop > 0;
}
type Key = keyof Personalization;
const groups: [Key, string, string?][][] = [
  [
    ["minimumDecimals", "小数点位数", "金额显示的小数位数"],
    ["groupThousands", "千分位符号"],
    ["showSigns", "显示金额正负号"],
  ],
  [
    ["recommendNotes", "自动推荐备注", "记账时自动推荐常用备注"],
    ["notesFirst", "优先展示备注", "账单列表中将优先显示备注信息"],
  ],
  [
    [
      "rememberEntryType",
      "记住上一次记账属性",
      "使用上一次记录的账单属性（收入 / 支出 / 转账）",
    ],
  ],
  [
    [
      "copyCurrentTime",
      "使用当前时间复制账单",
      "复制账单时，将使用当前时间替换所复制账单的时间",
    ],
  ],
  [
    [
      "copyCurrentLocation",
      "使用当前位置复制账单",
      "复制账单时，将使用当前位置替换所复制账单的位置",
    ],
  ],
  [
    ["billFlags", "账单标记", "记账时可将账单标记为不计入收支和预算"],
    ["expenseDiscount", "账单支出优惠", "允许记录支出的优惠信息"],
  ],
  [["hideRootCategories", "隐藏一级分类", "开启后记账时可隐藏一级分类"]],
  [
    ["entryTimeStyle", "记账时间样式", "记账时时间选择器的样式"],
    ["categoryStyle", "记账分类选择样式", "可自定义分类选择样式"],
  ],
  [["homeButtonStyle", "首页按钮风格"]],
  [["tabOrder", "首页底部按钮排序"]],
  [
    [
      "entryOptionsStyle",
      "记账选项样式",
      "记账位置 / 报销 / 手续费 / 优惠等选项的样式",
    ],
  ],
  [
    ["fuzzyAmount", "金额支持模糊搜索"],
    [
      "retainSearchFilters",
      "保留搜索筛选条件",
      "开启后，再次进入搜索将自动沿用上次的筛选条件",
    ],
  ],
];
const styleLabels = {
  entryTimeStyle: { compact: "时间轴样式", calendar: "日历样式" },
  categoryStyle: { popup: "弹窗样式", inline: "原地展开" },
};
function isStyle(key: Key) {
  return key === "entryTimeStyle" || key === "categoryStyle";
}
const labels: Record<Exclude<keyof typeof choices, keyof typeof styleLabels>, string[]> = {
  minimumDecimals: ["不显示", "1位", "2位", "3位", "4位", "5位"],
  homeButtonStyle: ["浮动按钮", "放置底栏", "底栏独立按钮（iOS26）"],
  entryOptionsStyle: ["简洁样式", "标准样式"],
};
const names = {
  books: "账本",
  assets: "资产",
  savings: "存钱",
  reports: "统计",
};
const icons: Record<Tab, string> = {
  books: "ledgerBook",
  assets: "assetStack",
  savings: "savingsDrop",
  reports: "bars",
};
const picker = ref<HTMLDialogElement>();
const active = ref<keyof typeof choices>("homeButtonStyle");
const glassPicker = computed(() => active.value === "homeButtonStyle" || active.value === "entryOptionsStyle");
const sortTrigger = ref<HTMLButtonElement>();
const sortBack = ref<HTMLButtonElement>();
let opener: HTMLButtonElement | undefined;
let scrollBeforeSort = 0;
const settings = ref<HTMLElement>();
let restoreSortFocus = false;
async function open(key: Key, event?: MouseEvent) {
  if (typeof prefs.value[key] === "boolean") {
    set(key, !prefs.value[key]);
    return;
  }
  if (key === "tabOrder") {
    scrollBeforeSort = settings.value?.scrollTop ?? 0;
    restoreSortFocus = true;
    emit("sort");
    return;
  }
  opener = event?.currentTarget as HTMLButtonElement | undefined;
  active.value = key as keyof typeof choices;
  await nextTick();
  picker.value?.showModal();
}
function restoreFocus() {
  opener?.focus({ preventScroll: true });
  opener = undefined;
}
function optionLabel(key: keyof typeof choices, value: string | number) {
  if (key === "entryTimeStyle") return styleLabels[key][value as Personalization["entryTimeStyle"]];
  if (key === "categoryStyle") return styleLabels[key][value as Personalization["categoryStyle"]];
  return labels[key][(choices[key] as readonly unknown[]).indexOf(value)];
}
function current(key: Key) {
  if (!(key in choices)) return "";
  const k = key as keyof typeof choices;
  return optionLabel(k, prefs.value[k]);
}
const sortList = ref<HTMLUListElement>();
const drag = ref<{ pointer: number; tab: Tab; order: Tab[] }>();
const order = computed(() => drag.value?.order ?? prefs.value.tabOrder);
function moved(tabs: Tab[], tab: Tab, to: number) {
  const from = tabs.indexOf(tab);
  if (to < 0 || to >= tabs.length || from === to) return tabs;
  const next = [...tabs];
  next.splice(from, 1);
  next.splice(to, 0, tab);
  return next;
}
function startSort(event: PointerEvent, tab: Tab) {
  if (drag.value || !event.isPrimary || event.button !== 0 || !sortList.value) return;
  event.preventDefault();
  sortList.value.setPointerCapture(event.pointerId);
  drag.value = { pointer: event.pointerId, tab, order: [...prefs.value.tabOrder] };
}
function moveSort(event: PointerEvent) {
  if (drag.value?.pointer !== event.pointerId || !sortList.value) return;
  const rows = Array.from(sortList.value.children);
  const to = rows.findIndex((row) => event.clientY < row.getBoundingClientRect().bottom);
  drag.value.order = moved(drag.value.order, drag.value.tab, to < 0 ? rows.length - 1 : to);
}
function endSort(event?: PointerEvent) {
  const current = drag.value;
  if (!current || (event && event.pointerId !== current.pointer)) return;
  drag.value = undefined;
  if (event?.type === "pointerup" && current.order.some((tab, i) => tab !== prefs.value.tabOrder[i]))
    set("tabOrder", current.order);
  if (sortList.value?.hasPointerCapture(current.pointer))
    sortList.value.releasePointerCapture(current.pointer);
}
async function sortKey(event: KeyboardEvent, tab: Tab) {
  if (drag.value || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
  event.preventDefault();
  const list = prefs.value.tabOrder;
  const next = moved(list, tab, list.indexOf(tab) + (event.key === "ArrowUp" ? -1 : 1));
  if (next === list) return;
  const grip = event.currentTarget as HTMLButtonElement;
  set("tabOrder", next);
  await nextTick();
  grip.focus({ preventScroll: true });
}
watch(() => props.sorting, async (sorting) => {
  endSort();
  if (sorting) picker.value?.close();
  await nextTick();
  if (sorting) sortBack.value?.focus({ preventScroll: true });
  else if (restoreSortFocus && settings.value) {
    settings.value.scrollTop = scrollBeforeSort;
    sortTrigger.value?.focus({ preventScroll: true });
    restoreSortFocus = false;
  }
}, { immediate: true });
</script>
<template>
  <main :hidden="!!sorting" ref="settings" class="personalization-page" @scroll.passive="onScroll">
    <header :class="{ scrolled }">
      <button
        class="personal-back"
        :aria-label="t('返回')"
        @click="$emit('back')"
      >
        <Icon name="back" :size="25" stroke-width="2" />
      </button>
      <h1>{{ t("个性化") }}</h1>
    </header>
    <section
      v-for="group in groups"
      :key="group[0][0]"
      class="personalization-group"
    >
      <button
        v-for="[key, title, sub] in group"
        :key="key"
        :ref="key === 'tabOrder' ? (el) => { sortTrigger = el as HTMLButtonElement } : undefined"
        :class="{ two: sub, 'style-opener': isStyle(key) || key === 'homeButtonStyle' || key === 'entryOptionsStyle' }"
        :role="typeof prefs[key] === 'boolean' ? 'switch' : undefined"
        :aria-checked="
          typeof prefs[key] === 'boolean' ? !!prefs[key] : undefined
        "
        @click="open(key, $event)"
      >
        <span
          >{{ title }}<small v-if="sub">{{ sub }}</small></span
        ><i
          v-if="typeof prefs[key] === 'boolean'"
          class="personal-switch"
          :class="{ on: prefs[key] }"
        ></i
        ><span v-else class="personal-value">
          {{ current(key) }}
          <svg width="8" height="13" viewBox="0 0 8 13" fill="none" aria-hidden="true" focusable="false">
            <path d="m1 1 6 5.5L1 12" stroke="#666" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          </svg>
        </span>
      </button>
    </section>
    <dialog
      ref="picker"
      :class="{ 'decimal-dialog': active === 'minimumDecimals', 'language-dialog': glassPicker || isStyle(active), 'personal-glass-picker': glassPicker }"
      :aria-label="groups.flat().find((row) => row[0] === active)?.[1]"
      @keydown.esc.stop
      @close="restoreFocus"
      @click.self="picker?.close()"
    >
      <button
        v-for="v in choices[active]"
        :key="v"
        :aria-pressed="prefs[active] === v"
        @click="set(active, v); picker?.close()"
      >{{ optionLabel(active, v) }}</button>
      <button @click="picker?.close()">{{ t("取消") }}</button>
    </dialog>
  </main>
  <main v-if="sorting" class="personalization-page personal-tab-order"
    @keydown.esc="drag && ($event.stopPropagation(), endSort())">
    <header>
      <button ref="sortBack" class="personal-back" :aria-label="t('返回')" @click="emit('back')">
        <Icon name="back" :size="25" stroke-width="2" />
      </button>
      <h1>首页底部按钮排序</h1>
    </header>
    <ul ref="sortList" class="personal-tab-list" role="list"
      @pointermove="moveSort" @pointerup="endSort" @pointercancel="endSort" @lostpointercapture="endSort">
      <li v-for="(tab, index) in order" :key="tab" class="personal-tab-row" :class="{ dragging: drag?.tab === tab }">
        <span class="personal-tab-icon" :class="{ solid: tab !== 'books' }"><Icon :name="icons[tab]" :size="20" /></span>
        <span class="personal-tab-name">{{ t(names[tab]) }}</span>
        <button class="personal-tab-grip" type="button" :aria-label="`调整${t(names[tab])}，第${index + 1}项`"
          aria-keyshortcuts="ArrowUp ArrowDown" @pointerdown="startSort($event, tab)" @keydown="sortKey($event, tab)">
          <svg width="22" height="14" viewBox="0 0 22 14" fill="none" aria-hidden="true">
            <path d="M1 2h20M1 7h20M1 12h20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </button>
      </li>
    </ul>
  </main>
</template>
<style scoped>
.personalization-page {
  --top: max(59px, env(safe-area-inset-top));
  position: fixed;
  inset: 0;
  max-width: none;
  overflow: auto;
  background: var(--bg);
  padding: calc(var(--top) + 74px) 16px max(59px, env(safe-area-inset-bottom));
  color: var(--text);
}
header {
  position: fixed;
  inset: 0 0 auto;
  height: calc(var(--top) + 54px);
  padding: var(--top) 16px 10px;
  display: grid;
  grid-template-columns: 1fr;
  place-items: center;
  z-index: 1;
  background: color-mix(in srgb, var(--bg) 74%, transparent);
  -webkit-backdrop-filter: blur(18px);
  backdrop-filter: blur(18px);
}
header.scrolled {
  box-shadow: 0 1px 1px color-mix(in srgb, var(--line) 65%, transparent);
}
h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
.personal-back {
  position: absolute;
  bottom: 10px;
  left: 16px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  padding: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--cell) 80%, transparent);
  border: 1px solid var(--line);
}
:global(:root:not([data-theme="light"]) .personalization-page .personal-back) {
  background: #2b2b2b;
  border-color: transparent;
}
.personalization-group {
  margin: 0 auto 25px;
  max-width: 680px;
  border-radius: 26px;
  overflow: hidden;
  background: var(--card);
  padding: 0 0 0 20px;
}
.personalization-group:last-of-type {
  margin-bottom: 0;
}
.personalization-group button {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  text-align: left;
  background: none;
  border: 0;
  border-radius: 0;
  padding: 0 18px 0 0;
  min-height: 52px;
  font-size: 16px;
}
.personalization-group button + button {
  border-top: 1px solid var(--line);
}
.personalization-group button.two {
  min-height: 65px;
}
.personalization-group small {
  display: block;
  font-size: 11px;
  color: var(--muted);
}
.personal-value {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 15px;
  color: var(--muted);
}
.personal-switch {
  flex: none;
  width: 63px;
  height: 28px;
  border-radius: 18px;
  background: #57565b;
  padding: 2px;
}
.personal-switch.on {
  background: #2fd159;
}
.personal-switch:before {
  content: "";
  display: block;
  width: 37px;
  height: 24px;
  border-radius: 16px;
  background: white;
}
.on:before {
  transform: translateX(22px);
}
@media (prefers-reduced-motion: no-preference) {
  .personal-switch:before {
    transition: transform 0.15s;
  }
}
dialog:where(:not(.language-dialog)) {
  width: min(319px, calc(100vw - 48px));
  border: 0;
  border-radius: 20px;
  background: var(--card);
  color: var(--text);
  padding: 16px;
}
dialog:where(:not(.language-dialog))::backdrop { background: rgb(0 0 0 / 47%); }
dialog:where(:not(.language-dialog)) > button {
  display: block;
  width: 100%;
  margin: 5px 0;
  border-radius: 99px;
  min-height: 47px;
}
.personalization-page:has(.language-dialog[open]) { overflow: hidden; }
.style-opener { -webkit-tap-highlight-color: transparent; }
.style-opener:focus-visible { outline: 2px solid var(--blue); outline-offset: -3px; }
.personal-glass-picker {
  --safe-top: max(59px, env(safe-area-inset-top));
  --safe-bottom: max(34px, env(safe-area-inset-bottom));
}
.personal-tab-order {
  padding: calc(var(--top) + 64px) 0 max(34px, env(safe-area-inset-bottom));
}
.personal-tab-list {
  list-style: none;
  margin: 0;
  padding: 0;
  background: var(--card);
  user-select: none;
}
.personal-tab-row {
  min-height: 65px;
  padding: 0 8px 0 20px;
  display: flex;
  align-items: center;
  gap: 10px;
  position: relative;
  font-size: 17px;
}
.personal-tab-row + .personal-tab-row::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 20px;
  height: 1px;
  background: color-mix(in srgb, var(--line) 44%, transparent);
}
.personal-tab-row.dragging { background: var(--cell); }
.personal-tab-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--cell) 73%, var(--card));
  color: #0098f5;
}
.personal-tab-icon.solid :deep(svg path) {
  fill: currentColor;
  fill-rule: evenodd;
  stroke-width: .65;
}
.personal-tab-grip {
  margin-left: auto;
  width: 44px;
  height: 48px;
  padding: 0;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: #626166;
  touch-action: none;
  cursor: grab;
  -webkit-tap-highlight-color: transparent;
}
.decimal-dialog {
  --safe-top: max(25px, env(safe-area-inset-top));
  --safe-bottom: env(safe-area-inset-bottom);
  inset: var(--safe-top) env(safe-area-inset-right) var(--safe-bottom) env(safe-area-inset-left);
  margin: auto;
  width: min(320px, calc(100% - 32px));
  max-height: calc(100dvh - var(--safe-top) - var(--safe-bottom) - 16px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 36px;
  background: color-mix(in srgb, var(--card) 80%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 16%, transparent);
  -webkit-backdrop-filter: blur(20px);
  backdrop-filter: blur(20px);
}
.decimal-dialog[open] { display: grid; gap: 8px; }
.decimal-dialog::backdrop { background: rgb(0 0 0 / 50%); }
.decimal-dialog > button {
  height: 48px;
  margin: 0;
  border: 0;
  color: inherit;
  background: color-mix(in srgb, var(--text) 14%, transparent);
  font-size: 17px;
  font-weight: 500;
}
.dragging .personal-tab-grip { cursor: grabbing; }
@media (min-width: 960px) and (orientation: landscape) {
  .personalization-page {
    --top: max(16px, env(safe-area-inset-top));
  }
  .personal-glass-picker {
    --safe-top: env(safe-area-inset-top);
    --safe-bottom: env(safe-area-inset-bottom);
  }
  .personal-tab-list { max-width: 680px; margin-inline: auto; }
}
</style>
