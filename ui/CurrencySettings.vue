<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import {
  api,
  book,
  s,
  currencies,
  fxPrefs as prefs,
  reload,
  today,
  write,
} from "./store";
import { currencyRows, ledgerCurrency, useQuotes } from "./currencyCatalog";
import { randomUUID } from "./uuid";
import CurrencyFlag from "./CurrencyFlag.vue";
defineEmits(["back"]);
const props = defineProps<{ owner: number }>();
const { rows: quotes, error } = useQuotes(
  () => props.owner,
  () => prefs.value.base,
  today,
);
const rows = currencyRows(() => prefs.value.order, quotes);
const search = ref(""),
  editing = ref(""),
  value = ref(""),
  originalRate = ref(""),
  precision = ref(8),
  busy = ref(false),
  message = ref("");
const sheet = ref<HTMLDialogElement>(),
  moving = ref("");
type Row = (typeof rows.value)[number];
const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  return rows.value.filter((r) =>
    term
      ? [r.code, r.name, r.symbol]
          .join(" ")
          .toLowerCase()
          .includes(term)
      : r.code !== prefs.value.base,
  );
});
const modes = ["优先账户货币", "跟随账本货币", "跟随本位币", "设置默认货币"];
type Panel = "base" | "default" | "book" | "mode" | "edit";
const panel = ref<Panel>("base"),
  field = ref<HTMLInputElement>();
const isPicker = computed(() =>
  ["base", "book", "default"].includes(panel.value),
);
const pickerRows = computed(() =>
  rows.value.filter(
    (r) =>
      panel.value === "base" ? r.code !== prefs.value.base :
      currencies.value.includes(r.code) ||
      (panel.value === "book" && r.code === ledgerCurrency(book.value)),
  ),
);
const settings = computed(() => {
  const list: { panel: Panel; label: string; value: string }[] = [
    { panel: "base", label: "本位币", value: prefs.value.base },
    { panel: "mode", label: "记账时货币选择", value: prefs.value.mode },
  ];
  if (prefs.value.mode === modes[1] && book.value)
    list.push({
      panel: "book",
      label: "当前账本货币",
      value: ledgerCurrency(book.value),
    });
  if (prefs.value.mode === modes[3])
    list.push({
      panel: "default",
      label: "默认货币",
      value: prefs.value.default,
    });
  return list.map((item) => {
    const r = rows.value.find((r) => r.code === item.value);
    return { ...item, value: r ? r.name : item.value };
  });
});
const precisionMenu = ref<HTMLDialogElement>();
const keyboardInset = ref(0);
function viewportChanged() {
  if (sheet.value?.open && panel.value === "mode") positionMode();
  const v = window.visualViewport;
  keyboardInset.value = v
    ? Math.max(0, window.innerHeight - v.height - v.offsetTop)
    : 0;
}
onMounted(() => {
  viewportChanged();
  for (const event of ["resize", "scroll"])
    window.visualViewport?.addEventListener(event, viewportChanged);
  window.addEventListener("resize", viewportChanged);
});
onBeforeUnmount(() => {
  for (const event of ["resize", "scroll"])
    window.visualViewport?.removeEventListener(event, viewportChanged);
  window.removeEventListener("resize", viewportChanged);
});
let opener: HTMLElement | null;
function restoreFocus() {
  nextTick(() => opener?.focus({ preventScroll: true }));
}
let modeAnchor: HTMLElement | null = null;
const modePosition = ref<Record<string, string>>({});
function positionMode() {
  if (!modeAnchor) return;
  const row = modeAnchor.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
  const panelWidth = Math.min(239, width - 28), panelHeight = Math.min(248, height - 16);
  const center = row.top + row.height / 2;
  const top = Math.max(y + 8, Math.min(center - panelHeight / 2, y + height - panelHeight - 8));
  const left = Math.max(x + 8, Math.min(row.right - 40 - panelWidth, x + width - panelWidth - 20));
  modePosition.value = {
    left: left + "px", top: top + "px", width: panelWidth + "px",
    "--mode-height": panelHeight + "px",
    "--tip": Math.max(20, Math.min(center - top, panelHeight - 20)) + "px",
  };
}
function open(which: Panel, event?: MouseEvent) {
  if (busy.value) return;
  if (!sheet.value?.open) opener = document.activeElement as HTMLElement;
  if (which === "mode" && event?.currentTarget instanceof HTMLElement) {
    modeAnchor = event.currentTarget;
    positionMode();
  }
  message.value = "";
  panel.value = which;
  nextTick(() => {
    if (!sheet.value?.open) sheet.value?.showModal();
    if (which === "edit") field.value?.focus({ preventScroll: true });
    else
      sheet.value
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus({ preventScroll: true });
  });
}
function dismiss() {
  if (busy.value) return;
  sheet.value?.close();
}
function choose(choice: string) {
  const data =
    panel.value === "book"
      ? { book: book.value, bookCurrency: choice }
      : { [panel.value]: choice };
  run(async () => {
    await write("currencyPrefs", { owner: props.owner, ...data });
    sheet.value?.close();
  });
}
function metadata(r: Row) {
  const source = quotes.value[r.code]?.source;
  return [
    s.currencyUnits?.quoteOnly.includes(r.code) ? "仅参考汇率" : "",
    r.provenance,
    source === "ECB" && r.date && today() > r.date ? "往期参考" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
async function run(fn: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await fn();
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
const save = (data: Record<string, unknown>) =>
  run(() => write("currencyPrefs", { owner: props.owner, ...data }));
function toggle(code: string) {
  const enabled = new Set(prefs.value.enabled);
  if (enabled.has(code)) enabled.delete(code);
  else enabled.add(code);
  save({ enabled: [...enabled] });
}
function edit(code: string) {
  message.value = "";
  editing.value = code;
  value.value =
    code === prefs.value.base ? "1" : quotes.value[code]?.rate || "";
  originalRate.value = value.value;
  precision.value = prefs.value.precision;
  open("edit");
}
async function done() {
  await run(async () => {
    if (
      editing.value !== prefs.value.base &&
      value.value !== originalRate.value
    )
      await write("exchangeRate", {
        owner: props.owner,
        currency: editing.value,
        target: prefs.value.base,
        rate: value.value,
        date: today(),
        precision: precision.value,
      });
    else if (precision.value !== prefs.value.precision)
      await write("currencyPrefs", {
        owner: props.owner,
        precision: precision.value,
      });
    sheet.value?.close();
  });
}
function refresh() {
  run(async () => {
    const result = await api("fx-refresh", {
      owner: props.owner,
      key: randomUUID(),
    });
    await reload(false, props.owner);
    message.value = "欧洲央行参考汇率日期 · " + result.date;
  });
}
let timer: ReturnType<typeof setTimeout>;
function stop() {
  clearTimeout(timer);
}
function hold(code: string) {
  stop();
  timer = setTimeout(() => {
    moving.value = code;
  }, 500);
}
onBeforeUnmount(stop);
function move(code: string, offset: number) {
  const order = [...prefs.value.order],
    i = order.indexOf(code),
    j = i + offset;
  if (j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  save({ order });
}
</script>
<template>
  <main class="fx-page">
    <header class="fx-header">
      <button aria-label="返回" @click="$emit('back')">
        <i class="arrow back" />
      </button>
      <h1>货币和汇率</h1>
      <button :disabled="busy" @click="refresh">更新汇率</button>
    </header>
    <div class="fx-settings">
      <button
        v-for="item in settings"
        :key="item.panel"
        :aria-label="item.label"
        :aria-description="item.value"
        :disabled="busy"
        @click="open(item.panel, $event)"
      >
        {{ item.label }}<span>{{ item.value }} <i class="arrow" /></span>
      </button>
    </div>
    <div class="fx-list-title">
      <h2>货币列表（长按可排序）</h2>
      <button
        :disabled="busy"
        @click="save({ enabled: prefs.enabled.length ? [] : prefs.order })"
      >
        {{ prefs.enabled.length ? "取消选择全部" : "全选" }}
      </button>
    </div>
    <label class="fx-search"
      ><svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="m15 15 6 6" /></svg
      ><input
        type="search"
        v-model="search"
        placeholder="搜索货币"
        aria-label="搜索货币"
    /></label>
    <p v-if="message || error" role="status">{{ message || error }}</p>
    <div class="fx-list">
      <div v-for="r in filtered" :key="r.code" class="fx-row">
        <label class="check"
          ><input
            type="checkbox"
            :aria-label="'启用 ' + r.code"
            :checked="prefs.enabled.includes(r.code)"
            :disabled="busy"
            @change="toggle(r.code)"
        /></label>
        <button
          class="fx-item"
          :title="metadata(r)"
          :aria-description="metadata(r)"
          @pointerdown="hold(r.code)"
          @pointerup="stop"
          @pointerleave="stop"
          @pointercancel="stop"
          @contextmenu.prevent="moving = r.code"
          @click="moving !== r.code && edit(r.code)"
        >
          <CurrencyFlag :code="r.code" /><span class="identity"
            ><span>{{ r.name }} <b v-if="r.custom">自定义</b></span
            ><small>{{ r.code }}({{ r.symbol }})</small></span
          ><span class="quote">{{ r.rate }}</span
          ><i class="arrow" />
        </button>
        <div v-if="moving === r.code" class="reorder">
          <button :disabled="busy" @click="move(r.code, -1)">上移</button
          ><button :disabled="busy" @click="move(r.code, 1)">下移</button
          ><button @click="moving = ''">完成</button>
        </div>
      </div>
    </div>
    <dialog
      ref="sheet"
      :class="['fx-dialog', isPicker ? 'picker' : panel]"
      :aria-label="
        isPicker ? '选择货币' : panel === 'edit' ? '设置汇率' : '记账时货币选择'
      "
      :style="[{ '--keyboard': keyboardInset + 'px' }, panel === 'mode' && modePosition]"
      @close="restoreFocus"
      @cancel.prevent="dismiss"
      @click="$event.target === sheet && dismiss()"
    >
      <div v-if="isPicker" class="sheet-body">
        <i class="grab" />
        <header class="sheet-head">
          <button aria-label="取消" class="close" @click="dismiss">×</button>
          <h2>选择货币</h2>
        </header>
        <p class="subtitle">汇率根据本位币显示</p>
        <div class="choices">
          <button
            v-for="r in pickerRows"
            :key="r.code"
            :title="metadata(r)"
            :aria-label="r.code"
            :aria-description="[r.name, r.rate, metadata(r)].join(' · ')"
            :disabled="busy"
            @click="choose(r.code)"
          >
            <CurrencyFlag :code="r.code" /><span class="identity"
              >{{ r.name }} <b v-if="r.custom">自定义</b><small>{{ r.code }}({{ r.symbol }})</small></span
            ><span class="quote">{{ r.rate }}</span>
          </button>
        </div>
      </div>
      <form
        v-else-if="panel === 'edit'"
        class="sheet-body"
        @submit.prevent="done"
      >
        <i class="grab" />
        <header class="sheet-head">
          <button
            type="button"
            class="close"
            aria-label="取消"
            @click="dismiss"
          >
            ×
          </button>
          <div>
            <h2>设置汇率</h2>
            <button
              type="button"
              class="precision-trigger"
              @click="precisionMenu?.showModal()"
            >
              精度调整（{{ precision }}位）
            </button>
          </div>
          <button class="done" :disabled="busy">完成</button>
        </header>
        <input
          ref="field"
          v-model="value"
          aria-label="汇率"
          inputmode="decimal"
          required
          :readonly="editing === prefs.base"
        /><AmountCalculator v-model="value" rate="fx" :disabled="editing === prefs.base"/>
      </form>
      <div v-else class="actions">
        <button
          v-for="m in modes"
          :aria-pressed="m === prefs.mode"
          :disabled="busy"
          @click="choose(m)"
        >
          {{ m }}
        </button>
      </div>
      <p v-if="message" class="failure" role="alert">{{ message }}</p>
    </dialog>
    <dialog
      ref="precisionMenu"
      class="fx-dialog precision"
      aria-label="精度调整"
      @click="$event.target === precisionMenu && precisionMenu?.close()"
      @close="field?.focus({ preventScroll: true })"
    >
      <div class="actions">
        <button
          v-for="n in [6, 7, 8, 9, 10]"
          :key="n"
          :aria-pressed="n === precision"
          @click="
            precision = n;
            precisionMenu?.close();
          "
        >
          小数点后 {{ n }} 位
        </button>
        <button @click="precisionMenu?.close()">取消</button>
      </div>
    </dialog>
  </main>
</template>
<style scoped>
.fx-page {
  --fx-card: #1d1d1d;
  --fx-sheet: #1e1e1e;
  --fx-control: #292929;
  --fx-muted: #99999e;
  --fx-blue: #53aaf9;
  --fx-line: #343434;
  max-width: 760px;
  min-height: 100dvh;
  padding: 0 max(16px, env(safe-area-inset-right))
    max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  font-size: 16px;
}
:global(html[data-theme="light"] .fx-page) {
  --fx-card: #fff;
  --fx-sheet: #fafafa;
  --fx-control: #e8e8eb;
  --fx-muted: #68686d;
  --fx-blue: #0874d4;
  --fx-line: #dedee2;
}
.fx-header {
  position: sticky;
  top: 0;
  z-index: 2;
  height: calc(60px + env(safe-area-inset-top));
  padding: env(safe-area-inset-top) 16px 0;
  margin: 0 -16px;
  background: color-mix(in srgb, var(--bg) 84%, transparent);
  backdrop-filter: blur(16px);
}
.fx-header h1 {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
.fx-header button {
  height: 44px;
  border-radius: 24px;
  background: color-mix(in srgb, var(--fx-control) 88%, transparent);
}
.fx-header button:first-child {
  width: 44px;
  display: grid;
  place-items: center;
}
.fx-header button:last-child {
  width: 100px;
}
.arrow {
  display: inline-block;
  width: 8px;
  height: 8px;
  border: solid var(--fx-muted);
  border-width: 1.6px 1.6px 0 0;
  transform: rotate(45deg);
  flex: none;
}
.arrow.back {
  width: 12px;
  height: 12px;
  border-color: currentColor;
  border-width: 2px 2px 0 0;
  transform: translateX(2px) rotate(-135deg);
}
.fx-settings {
  display: grid;
  gap: 11px;
  margin: 10px 0;
}
.fx-settings button {
  height: 53px;
  border-radius: 25px;
  background: var(--fx-card);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
}
.fx-settings span {
  color: var(--fx-muted);
  display: flex;
  align-items: center;
  gap: 10px;
}
.fx-list-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 29px;
  padding: 0 4px;
  color: var(--fx-muted);
}
.fx-list-title h2,
.fx-list-title button {
  font-size: 14px;
  font-weight: 400;
  margin: 0;
}
.fx-list-title button,
.precision-trigger,
.done {
  padding: 0;
  background: transparent;
  color: var(--fx-blue);
  min-height: 0;
}
.fx-search {
  margin: 0 2px 7px;
  display: flex;
  gap: 8px;
  align-items: center;
  height: 44px;
  border-radius: 24px;
  background: var(--fx-card);
  padding: 0 16px;
  color: var(--fx-muted);
}
.fx-search input {
  margin: 0;
  width: 100%;
  min-width: 0;
  padding: 0;
  background: none;
  color: var(--text);
}
.fx-list {
  overflow: hidden;
  border-radius: 25px;
  background: var(--fx-card);
}
.fx-row {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  padding-left: 6px;
}
.fx-row + .fx-row:before,
.choices button + button:before {
  content: "";
  position: absolute;
  top: 0;
  left: 20px;
  right: 0;
  height: 1px;
  background: var(--fx-line);
  transform: scaleY(0.5);
}
.check {
  margin: 0;
  width: 44px;
  height: 60px;
  display: grid;
  place-items: center;
}
.check input {
  appearance: none;
  margin: 0;
  width: 20px;
  height: 20px;
  min-height: 0;
  padding: 0;
  border: 1.5px solid var(--fx-muted);
  border-radius: 5px;
  background: none;
}
.check input:checked {
  background: #268ff2;
  border-color: #268ff2;
}
.check input:checked:after {
  content: "";
  display: block;
  width: 10px;
  height: 5px;
  border: solid white;
  border-width: 0 0 2px 2px;
  transform: translate(3px, 4px) rotate(-45deg);
}
.fx-item,
.choices button {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  text-align: left;
  background: none;
}
.fx-item {
  height: 60px;
  flex: 1;
  padding: 0 18px 0 6px;
}
.identity {
  min-width: 0;
  flex: 1;
  line-height: 1.3;
}
.identity small {
  font-size: 13px;
  color: var(--fx-muted);
}
.identity b {
  display: inline-block;
  font-size: 11px;
  font-weight: 400;
  background: var(--fx-control);
  color: var(--fx-muted);
  border-radius: 4px;
  padding: 1px 4px;
}
.quote {
  font-variant-numeric: tabular-nums;
  color: var(--fx-muted);
  text-align: right;
}
.reorder {
  width: 100%;
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding: 0 12px 8px;
}
.fx-dialog {
  position: fixed;
  inset: auto 0 max(var(--keyboard), env(safe-area-inset-bottom), 10px);
  margin: 0 auto;
  border: 0;
  padding: 0;
  max-height: calc(100dvh - var(--keyboard) - 24px);
  width: min(560px, calc(100% - 20px));
  max-width: none;
  border-radius: 28px;
  background: var(--fx-sheet);
  color: var(--text);
  overscroll-behavior: contain;
}
.fx-dialog::backdrop {
  background: #0009;
}
:global(html:has(.fx-dialog[open])) {
  overflow: hidden;
}
.fx-dialog.precision {
  inset: 50% 0 auto;
  transform: translateY(-50%);
  margin: 0 auto;
  width: min(317px, calc(100% - 40px));
  height: fit-content;
  background: #262626;
  border-radius: 30px;
  max-height: 94dvh;
}
.fx-dialog.precision {
  top: 52%;
  width: min(319px, calc(100% - 32px));
}
.precision::backdrop {
  background: #0004;
}
.actions {
  padding: 15px;
  display: grid;
  gap: 8px;
}
.actions button {
  height: 48px;
  border-radius: 28px;
  background: #414141;
  color: white;
  font-size: 17px;
}
.fx-dialog.mode {
  inset: auto;
  margin: 0;
  border-radius: 34px;
  background: rgba(43, 43, 45, .96);
  overflow: visible;
  max-height: none;
}
.mode::backdrop { background: rgb(0 0 0 / 18%); }
.mode::after {
  content: "";
  position: absolute;
  left: 100%;
  top: var(--tip);
  transform: translateY(-50%);
  border-block: 9px solid transparent;
  border-left: 11px solid rgba(43, 43, 45, .96);
}
.mode .actions {
  box-sizing: border-box;
  padding: 16px;
  max-height: var(--mode-height);
  overflow: auto;
  border-radius: inherit;
}
.mode .actions button { text-align: center; background: #454547; }
.sheet-body {
  padding: 8px 16px 16px;
}
.grab {
  flex: none;
  display: block;
  width: 36px;
  height: 5px;
  border-radius: 4px;
  background: var(--fx-muted);
  opacity: 0.5;
  margin: 0 auto 8px;
}
.sheet-head {
  position: relative;
  min-height: 46px;
  justify-content: center;
  text-align: center;
}
.sheet-head h2 {
  font-size: 18px;
  margin: 0;
}
.close,
.done {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}
.close {
  left: 0;
  background: var(--fx-control);
  width: 34px;
  height: 34px;
  min-height: 0;
  border-radius: 50%;
  padding: 0;
  font-size: 24px;
  line-height: 1;
}
.done {
  right: 4px;
  font-weight: 600;
}
.precision-trigger {
  font-size: 13px;
}
.sheet-body > input {
  width: 100%;
  margin-top: 12px;
  height: 52px;
  border-radius: 16px;
  background: var(--fx-control);
  font-size: 20px;
  padding: 0 16px;
}
.fx-dialog.picker {
  bottom: 0;
  border-radius: 28px 28px 0 0;
  width: min(600px, 100%);
  height: min(82dvh, 820px);
}
.picker .sheet-body {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding-bottom: env(safe-area-inset-bottom);
}
.subtitle {
  text-align: center;
  margin: 0 0 12px;
  color: var(--fx-muted);
  font-size: 14px;
}
.choices {
  overflow: auto;
  overscroll-behavior: contain;
}
.choices button {
  width: 100%;
  height: 65px;
  position: relative;
  padding: 0 10px;
}
.failure {
  margin: 8px 16px;
  color: var(--coral);
}
@media (max-width: 360px) {
  .fx-item {
    gap: 6px;
    padding-right: 10px;
  }
  .quote {
    font-size: 14px;
  }
}
</style>
