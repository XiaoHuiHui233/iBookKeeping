<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import CategorySymbol from "./CategorySymbol.vue";
import { describe } from "./currencyCatalog";
import Icon from "./Icon.vue";
import { timePrefs, currency, fmt, names, type Row } from "./store";
import { eventCategoryLabel, categoryOperation, catalog } from "./categoryCatalog";
import {
  bounds,
  includesType,
  ranges,
  types,
  type Range,
  type DataType,
} from "./ledgerRange";

const props = defineProps<{ anchor: HTMLButtonElement; date: string; events: Row[] }>();
const range = defineModel<Range>("range", { required: true });
const dataType = defineModel<DataType>("dataType", { required: true });
const emit = defineEmits<{ close: []; choose: [] }>();
const dialog = ref<HTMLDialogElement>();
const state = ref<"root" | "time" | "data" | "receipt">("root");
const rect = props.anchor.getBoundingClientRect();
const rail = props.anchor.closest(".ipad-rail");
const x = Math.max(8, Math.min(innerWidth - 258, rail ? rect.right + 8 : rect.right - 244));
const y = Math.max(8, Math.min(innerHeight - (rail ? 190 : 378), rail ? rect.bottom - 182 : rect.top));
onMounted(() => dialog.value?.querySelector("button")?.focus());
function close() { emit("close"); }
const timeButton = ref<HTMLButtonElement>(),
  dataButton = ref<HTMLButtonElement>();
async function parent() {
  const previous = state.value;
  state.value = "root";
  await nextTick();
  (previous === "time" ? timeButton : dataButton).value?.focus();
}
async function child(target: "time" | "data") {
  state.value = target;
  await nextTick();
  dialog.value
    ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
    ?.focus();
}
function choose(choice: Range | DataType) {
  if (state.value === "time") range.value = choice as Range;
  else dataType.value = choice as DataType;
  emit("choose");
  close();
}
const ticketDate = ref(""),
  tagline = ref("不止记账，更是生活方式"),
  ticket = ref("");
const receiptType = ref<DataType>("显示收支"),
  category = ref("");
async function receipt() {
  ticketDate.value = props.date;
  receiptType.value =
    dataType.value === "显示全部" ? "显示收支" : dataType.value;
  category.value = "";
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  ticket.value =
    props.date.replaceAll("-", "") + String(random).padStart(10, "0");
  state.value = "receipt";
  await nextTick();
  dialog.value?.close();
  dialog.value?.showModal();
  dialog.value?.querySelector<HTMLSelectElement>("select")?.focus();
}
const receiptRows = computed(() => {
  if (!ticketDate.value) return [];
  const [start, end] = bounds(ticketDate.value, range.value, timePrefs.value);
  return props.events.filter(
    (e) =>
      e.date >= start &&
      e.date <= end &&
      !e.excludeStats &&
      includesType(e, receiptType.value),
  );
});
function label(e: Row) {
  return eventCategoryLabel(e) || names[e.kind] || e.kind;
}
function identity(e: Row) {
  return JSON.stringify([e.book, categoryOperation(e.kind), e.categoryPath ?? e.category ?? e.kind]);
}
const categories = computed(() => {
  const choices = new Map<string, { label: string; book: number; operation: string; order: number }>();
  for (const event of receiptRows.value) {
    const operation = categoryOperation(event.kind);
    const row = catalog(event.book, operation)[event.categoryPath ?? event.category];
    choices.set(identity(event), {label: label(event), book: event.book, operation, order: row?.order ?? Infinity});
  }
  return [...choices].sort(([,a],[,b]) => a.book-b.book || a.operation.localeCompare(b.operation) || a.order-b.order);
});
watch(categories, (list) => {
  if (!list.some(([id]) => id === category.value)) category.value = "";
});
const totals = computed(() => {
  let expense = 0,
    income = 0,
    count = 0;
  const groups = new Map<string, { count: number; amount: number; label: string; path: string; row: ReturnType<typeof catalog>[string] }>();
  for (const e of receiptRows.value) {
    const key = identity(e);
    if (category.value && category.value !== key) continue;
    expense += e.expense;
    income += e.income;
    count++;
    const path = e.categoryPath ?? e.category ?? "";
    const group = groups.get(key) || { count: 0, amount: 0, label: label(e), path, row: catalog(e.book, categoryOperation(e.kind))[path] };
    group.count++;
    group.amount += e.income - e.expense;
    groups.set(key, group);
  }
  return { expense, income, count, groups: categories.value.flatMap(([id]) => groups.has(id) ? [groups.get(id)!] : []) };
});
const lines = computed(() => [
  ["记账笔数", totals.value.count],
  ["支出合计", fmt(totals.value.expense)],
  ["收入合计", fmt(totals.value.income)],
  ["结余", fmt(totals.value.income - totals.value.expense)],
]);
// Interleaved 2 of 5 interleaves each digit pair as bars and spaces.
const barcode = computed(() => {
  const patterns = [
    "11331",
    "31113",
    "13113",
    "33111",
    "11313",
    "31311",
    "13311",
    "11133",
    "31131",
    "13131",
  ];
  let widths = "1111";
  for (let i = 0; i < ticket.value.length; i += 2) {
    const a = patterns[Number(ticket.value[i])],
      b = patterns[Number(ticket.value[i + 1])];
    for (let j = 0; j < 5; j++) widths += a[j] + b[j];
  }
  let offset = 10,
    path = "";
  for (const [i, w] of [...(widths + "311")].entries()) {
    if (i % 2 === 0) path += "M" + offset + " 0h" + w + "v28h-" + w + "z";
    offset += Number(w);
  }
  return { path, width: offset + 10 };
});
async function share() {
  const text = [
    "iBookKeeping",
    tagline.value,
    ticketDate.value + " · " + range.value + " · " + currency.value,
    "票号 " + ticket.value,
    receiptType.value + " · " + (categories.value.find(([id]) => id === category.value)?.[1].label || "全部分类"),
    "分类\t笔数\t金额",
    ...Array.from(totals.value.groups, g =>
      [g.label, g.count, fmt(g.amount)].join("\t"),
    ),
    ...(!totals.value.count ? ["暂无数据"] : []),
    ...lines.value.map((line) => line.join("\t")),
  ].join("\n");
  if (navigator.share) {
    try {
      await navigator.share({ title: "iBookKeeping 记账小票", text });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "iBookKeeping-" + ticket.value + ".txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>
<template>
  <Teleport to="body"
    ><dialog
      ref="dialog"
      class="ledger-overlay"
      :class="{ ticketing: state === 'receipt' }"
      open
      :aria-label="state === 'receipt' ? '记账小票' : '账本菜单'"
      :style="{ '--menu-x': x + 'px', '--menu-y': y + 'px' }"
      @click.self="close"
      @keydown.esc.stop.prevent="close"
    >
      <div
        v-if="state !== 'receipt'"
        class="ledger-panel root-panel"
        :inert="state !== 'root'"
        :class="{ dim: state !== 'root' }"
      >
        <button @click="receipt"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M8 9H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-2M12 15V2m-4 4 4-4 4 4" />
        </svg>记账小票</button>
        <button aria-label="选择时间范围" ref="timeButton" @click="child('time')">
          <Icon name="calendar" /><span
            >选择时间范围<small>{{ range }}</small></span
          ><Icon name="right" :size="15" />
        </button>
        <button aria-label="选择数据类型" ref="dataButton" @click="child('data')">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M8 10h8m-6 4h4" />
          </svg><span
            >选择数据类型<small>{{ dataType }}</small></span
          ><Icon name="right" :size="15" />
        </button>
      </div>
      <div
        v-if="state === 'time' || state === 'data'"
        class="ledger-panel child-panel"
        :class="state"
      >
        <button class="child-heading" @click="parent">
          <Icon v-if="state === 'time'" name="calendar" />
          <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M8 10h8m-6 4h4" />
          </svg><span
            >{{ state === "time" ? "选择时间范围" : "选择数据类型"
            }}<small>{{ state === "time" ? range : dataType }}</small></span
          ><Icon name="down" :size="15" />
        </button>
        <div
          role="radiogroup"
          :aria-label="state === 'time' ? '时间范围' : '数据类型'"
        >
          <button
            v-for="choice in state === 'time' ? ranges : types"
            :key="choice"
            role="radio"
            :aria-checked="choice === (state === 'time' ? range : dataType)"
            @click="choose(choice)"
          >
            <span class="tick">{{
              choice === (state === "time" ? range : dataType) ? "✓" : ""
            }}</span>{{ choice }}
          </button>
        </div>
      </div>
      <div v-if="state === 'receipt'" class="ticket-wrap">
        <article class="ledger-ticket">
          <div class="ticket-controls">
            <select v-model="receiptType" aria-label="小票收支类型">
              <option v-for="t in types.slice(0, 3)">{{ t }}</option>
            </select>
            <select v-model="category" aria-label="小票分类">
              <option value="">全部分类</option>
              <option v-for="[id, c] in categories" :value="id">{{ c.label }}</option>
            </select>
            <small>{{ range }} · {{ currency }}</small>
          </div>
          <h2>iBookKeeping</h2>
          <input v-model="tagline" class="tagline" aria-label="小票标语" />
          <div class="ticket-meta">
            <label
              >小票日期：<input
                v-model="ticketDate"
                type="date"
                aria-label="小票日期"
                @change="ticketDate ||= props.date"
            /></label>
            <div>
              小票单号：<span>No.{{ ticket }}</span>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>分类</th>
                <th>笔数</th>
                <th>金额</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in totals.groups">
                <td><CategorySymbol v-if="g.row" :row="g.row" :path="g.path" style="--symbol-size: 20px" /> {{ g.label }}</td>
                <td>{{ g.count }}</td>
                <td>{{ fmt(g.amount) }}</td>
              </tr>
              <tr v-if="!totals.count">
                <td colspan="3">暂无数据</td>
              </tr>
            </tbody>
          </table>
          <dl>
            <div v-for="[key, value] in lines" :key="key">
              <dt>{{ key }}：</dt>
              <dd>{{ key === '记账笔数' ? '' : describe(currency).symbol }}{{ value }}</dd>
            </div>
          </dl>
          <div class="ticket-code">
            <svg
              :viewBox="'0 0 ' + barcode.width + ' 28'" preserveAspectRatio="none"
              role="img"
              :aria-label="'条码 ' + ticket"
            >
              <path :d="barcode.path" /></svg
            ><small>*{{ ticket }}*</small>
          </div>
        </article>
        <button class="ticket-share" @click="share">分享</button>
      </div>
    </dialog></Teleport
  >
</template>
<style src="./ledger-menu.css"></style>
