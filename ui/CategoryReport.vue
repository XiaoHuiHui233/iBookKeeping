<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { acct, api, billClock, s, type Row } from "./store";
import Icon from "./Icon.vue";
import LedgerCategory from "./LedgerCategory.vue";
import PostingBadges from "./PostingBadges.vue";
import TransactionTags from "./TransactionTags.vue";
import { categoryDays, categoryMeans, categoryPeriodTitle, dayOfWeek, shiftCategoryPeriod,
  type CategoryReportData, type CategoryReportSelection } from "./categoryReport";

const props = defineProps<{ selection: CategoryReportSelection; blocked: boolean; billScope?: string }>();
const emit = defineEmits<{ back: []; bills: [scope: string]; transaction: [row: Row, trigger: HTMLButtonElement] }>();
const query = shallowRef(props.selection.request);
const result = shallowRef<CategoryReportData>();
const pending = ref(false), failed = ref(""), retry = ref(0), selected = ref("");
const collapsed = ref(new Set<string>());
const billCollapsed = ref(new Set<string>());
const bills = computed(() => props.billScope);
const collapsedDays = computed(() => bills.value ? billCollapsed.value : collapsed.value);
const page = ref<HTMLElement>(), backButton = ref<HTMLButtonElement>(), rail = ref<HTMLElement>();
let billsOrigin: { trigger: HTMLButtonElement; scroll: number } | undefined;

watch([query, () => s.events, retry], async ([request], [previous], onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  pending.value = true;
  failed.value = "";
  result.value = undefined;
  if (request !== previous) collapsed.value.clear();
  try {
    const data: CategoryReportData = await api("report-category", request, "POST", controller.signal);
    if (controller.signal.aborted) return;
    if (data.currency !== request.currency || data.rows.some(row =>
      row.event.book !== request.category.book || row.event.currency !== request.currency))
      throw Error("返回的账本或币种与分类筛选不一致");
    result.value = data;
    if (request !== previous || selected.value < data.start || selected.value > data.end) {
      const recent = [...(data.unlinkedDays ?? []).map(day => day.date), data.rows[0]?.event.date ?? ""].sort().at(-1);
      selected.value = data.today >= data.start && data.today <= data.end ? data.today
        : recent || (data.today < data.start ? data.start : data.end);
    }
  } catch (error) {
    if (!controller.signal.aborted) failed.value = error instanceof Error ? error.message : "无法读取分类统计";
  } finally {
    if (!controller.signal.aborted) pending.value = false;
  }
}, { immediate: true });

const metric = props.selection.request.category.metric;
const direction = metric === "expense" ? "支出" : "收入";
const moneyFormat = new Intl.NumberFormat("zh-CN", { style: "currency", currency: query.value.currency });
const money = (n: number) => moneyFormat.format(n === 0 ? 0 : n / 100);
const signedMoney = (amount: number) => {
  const value = metric === "expense" ? -amount : amount;
  return (value > 0 ? "+" : "") + money(value);
};
const days = computed(() => result.value ? categoryDays(result.value) : []);
const activeDay = computed(() => days.value.find(day => day.date === selected.value));
const means = computed(() => result.value ? categoryMeans(result.value, days.value) : undefined);
const cards = computed(() => [
  { label: "总金额", value: money(result.value?.amount ?? 0) },
  { label: result.value?.unlinkedDays?.length ? "统计笔数" : "账单数", value: String(means.value?.count ?? 0) },
  { label: "平均每笔", value: money(means.value?.perBill ?? 0) },
  { label: "平均每日", value: money(means.value?.activeDay ?? 0) },
]);
const bounds = computed(() => result.value && categoryPeriodTitle(result.value.start, result.value.end, query.value.period));
const groups = computed(() => days.value.filter(day => (day.rows.length || day.unlinked) &&
  (!bills.value || bills.value === "all" || day.date === bills.value)).reverse());
const plot = computed(() => {
  const extents = days.value.map(day => day.amount);
  const max = Math.max(0, ...extents), min = Math.min(0, ...extents), span = max - min || 1;
  return { base: 100 * (max - 0) / span, y: (amount: number) => 100 * (max - amount) / span };
});
const systemCategory = query.value.category.operation === "" ?
  ({ "手续费": "手续费", "房贷利息": "利息支出" } as Record<string, string>)[query.value.category.path] : undefined;
const dayTitle = (date: string) => `${date.slice(5).replace("-", "/")} 星期${dayOfWeek(date)}`;
const tickLabel = (date: string) => query.value.period === "week" ? `周${dayOfWeek(date)}` : date.slice(5).replace("-", "/");
const prev = computed(() => result.value && shiftCategoryPeriod(query.value, result.value.start, result.value.end, -1));
const next = computed(() => result.value && shiftCategoryPeriod(query.value, result.value.start, result.value.end, 1));
function move(direction: -1 | 1) {
  const target = direction < 0 ? prev.value : next.value;
  if (!target || pending.value) return;
  pending.value = true;
  query.value = target;
}
function toggleDay(date: string) {
  if (collapsedDays.value.has(date)) collapsedDays.value.delete(date);
  else collapsedDays.value.add(date);
}
function openBills(scope: string, trigger: HTMLButtonElement) {
  if (!result.value || bills.value !== undefined || pending.value || props.blocked) return;
  billsOrigin = { trigger, scroll: page.value?.scrollTop ?? 0 };
  billCollapsed.value.clear();
  emit("bills", scope);
}
watch(bills, scope => {
  if (scope) {
    if (page.value) page.value.scrollTop = 0;
    backButton.value?.focus({ preventScroll: true });
    return;
  }
  const origin = billsOrigin;
  billsOrigin = undefined;
  if (page.value && origin) page.value.scrollTop = origin.scroll;
  // If the source was invalidated by a refresh, fall back to a live control.
  if (origin?.trigger.isConnected) origin.trigger.focus({ preventScroll: true });
  else (page.value?.querySelector<HTMLButtonElement>(".category-selected") ?? backButton.value)?.focus({ preventScroll: true });
}, { flush: "post" });
function back() {
  if (!props.blocked) emit("back");
}
onMounted(() => backButton.value?.focus({ preventScroll: true }));
watch([selected, days, bills], () => {
  const element = rail.value;
  const button = element?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
  if (element && button && element.scrollWidth > element.clientWidth)
    element.scrollLeft = button.offsetLeft - (element.clientWidth - button.offsetWidth) / 2;
}, { flush: "post" });
</script>

<template>
  <main id="category-report-page" ref="page" class="category-report" aria-labelledby="category-report-title"
    :inert="blocked" :data-metric="metric" @keydown.esc.prevent="back">
    <div class="category-content">
      <header class="category-top">
        <button ref="backButton" type="button" class="category-back" aria-label="返回" @click="back"><Icon name="back" /></button>
        <h1 id="category-report-title" :title="selection.label">{{ bills ? '分类账单' : selection.label }}</h1>
        <button v-show="!bills" type="button" class="category-bills" :disabled="!result || pending"
          @click="openBills('all', $event.currentTarget as HTMLButtonElement)">账单</button>
      </header>
      <div v-if="!bills" class="category-period">
        <button type="button" aria-label="上一统计周期" :disabled="!prev || pending" @click="move(-1)"><Icon name="back" :size="17" /></button>
        <strong aria-live="polite">{{ bounds ?? '—' }}</strong>
        <button type="button" aria-label="下一统计周期" :disabled="!next || pending" @click="move(1)"><Icon name="right" :size="17" /></button>
      </div>
      <p v-else class="category-list-caption">{{ selection.label }} · {{ bills === 'all' ? bounds : dayTitle(bills) }}</p>
      <p v-if="pending" class="category-status" role="status">正在读取分类统计…</p>
      <p v-else-if="failed" class="category-status" role="alert">{{ failed }} <button type="button" @click="retry++">重试</button></p>
      <template v-else-if="result && means">
        <div v-show="!bills">
          <dl class="category-metrics">
            <div v-for="card in cards" :key="card.label" :data-category-stat="card.label">
              <dt>{{ card.label }}</dt><dd>{{ card.value }}</dd>
            </div>
          </dl>
          <section class="category-trend" aria-label="收支趋势">
            <header><h2>收支趋势</h2><small data-category-trend-mean>平均值 {{ money(means.trend) }}</small></header>
            <button v-if="activeDay" type="button" class="category-selected" :aria-label="`查看 ${activeDay.date} 账单`"
              @click="openBills(activeDay.date, $event.currentTarget as HTMLButtonElement)">
              <span>{{ activeDay.date.slice(5).replace('-', '/') }}</span><b>{{ money(activeDay.amount) }}</b><Icon name="right" :size="13" />
            </button>
            <div ref="rail" class="category-bars" role="group" aria-label="每日账单金额">
              <div class="category-bars-track">
                <div class="category-guide" aria-hidden="true"><i :style="{ top: `${Math.min(99, plot.y(means.trend))}%` }" /></div>
                <button v-for="entry in days" :key="entry.date" type="button" class="category-day"
                  :data-category-date="entry.date" :aria-pressed="selected === entry.date"
                  :aria-label="`${entry.date} ${money(entry.amount)}`" @click="selected = entry.date">
                  <span class="category-bar" aria-hidden="true"><i :class="{ empty: !entry.amount }"
                    :style="{ top: `${Math.min(plot.base, plot.y(entry.amount))}%`, height: `${Math.abs(plot.base - plot.y(entry.amount))}%` }" /></span>
                  <small>{{ tickLabel(entry.date) }}</small>
                </button>
              </div>
            </div>
          </section>
        </div>
        <section class="category-ledger" :aria-label="bills ? '分类账单' : '每日流水'">
          <p v-if="!groups.length" class="category-status">此范围没有账单</p>
          <section v-for="group in groups" :key="group.date" class="category-day-group"
            :class="{ 'is-current': group.date === selected }" :data-category-ledger-day="group.date">
            <button class="category-day-heading" type="button" :aria-expanded="!collapsedDays.has(group.date)"
              :aria-controls="`category-bills-${group.date}`" @click="toggleDay(group.date)">
              <b>{{ dayTitle(group.date) }}</b><small>{{ direction }} {{ money(group.amount) }}</small>
              <Icon name="right" :size="13" />
            </button>
            <div v-show="!collapsedDays.has(group.date)" :id="`category-bills-${group.date}`" class="category-ledger-card">
              <button v-for="row in group.rows" :key="row.event.id" type="button" class="category-posting"
                :data-event-id="row.event.id" aria-haspopup="dialog"
                @click="emit('transaction', row.event, $event.currentTarget as HTMLButtonElement)">
                <LedgerCategory :event="row.event" :system-icon="systemCategory">
                  <template v-if="systemCategory" #heading>{{ selection.label }}</template>
                  <small class="category-posting-note">{{ [billClock(row.event.time), row.event.note].filter(Boolean).join(' · ') }}</small>
                  <TransactionTags :event="row.event" /><PostingBadges :event="row.event" />
                </LedgerCategory>
                <span class="category-posting-amount"><b>{{ signedMoney(row.amount) }}</b>
                  <small>{{ row.event.postings.length ? acct(row.event.postings[0][0]) : '无账户' }}</small></span>
              </button>
              <div v-if="group.unlinked" class="category-unlinked" :data-category-unlinked-day="group.date">
                <span>仅有汇总 · {{ group.unlinked.count }} 项</span><b>{{ money(group.unlinked.amount) }}</b>
              </div>
            </div>
          </section>
        </section>
      </template>
    </div>
  </main>
</template>

<style scoped>
.category-report {
  --category-color: var(--coral);
  position: fixed; z-index: 50; inset: 0; max-width: none; margin: 0;
  padding: 0; overflow: auto; overscroll-behavior: contain; background: var(--bg); color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', system-ui, sans-serif;
  font-variant-numeric: tabular-nums; animation: category-arrive .16s ease-out;
}
.category-report[data-metric=income] { --category-color: var(--mint); }
@keyframes category-arrive { from { opacity: 0; transform: translateY(5px); } }
.category-content { max-width: 680px; margin: auto; padding: calc(8px + env(safe-area-inset-top)) 18px calc(22px + env(safe-area-inset-bottom)); }
.category-top, .category-period { display: grid; align-items: center; grid-template-columns: minmax(44px, 1fr) minmax(0, 5fr) minmax(44px, 1fr); text-align: center; gap: 8px; }
.category-top { min-height: 52px; }
.category-top h1 { font-size: 18px; margin: 0; line-height: 1.25; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.category-top button, .category-period button { display: inline-grid; place-items: center; padding: 0; }
.category-back { border-radius: 50%; width: 44px; height: 44px; background: var(--cell); }
.category-bills { justify-self: end; border-radius: 22px; height: 40px; min-width: 54px; background: var(--cell); }
.category-period { margin: 10px 0 12px; }
.category-period button { justify-self: start; min-width: 44px; min-height: 40px; background: none; color: var(--blue); }
.category-period button:last-child { justify-self: end; }
.category-period button :deep(svg) { box-sizing: content-box; padding: 5px; border: 1px solid currentColor; border-radius: 50%; }
.category-period strong { min-height: 1lh; font-size: 14px; }
.category-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 15px; margin: 0 0 12px; }
.category-metrics > div { min-height: 65px; padding: 8px 11px; display: grid; align-content: center; gap: 2px; border-radius: 14px; background: var(--card); }
.category-metrics dt { color: var(--muted); font-size: 12px; }
.category-metrics dd { margin: 0; font-size: clamp(16px, 4.8vw, 22px); font-weight: 650; overflow-wrap: anywhere; }
.category-trend { min-height: 260px; padding: 13px 12px 8px; margin: 0 0 15px; border-radius: 16px; background: var(--card); }
.category-trend header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.category-trend h2 { font-size: 16px; margin: 0; }
.category-trend header small { text-align: right; }
.category-selected { display: flex; align-items: center; gap: 6px; min-height: 36px; margin: 8px 0 6px; padding: 4px 9px; border-radius: 20px; background: var(--cell); font-size: 12px; }
.category-selected span { color: var(--muted); }
.category-bars { overflow-x: auto; overscroll-behavior-x: contain; }
.category-bars-track { position: relative; display: flex; width: max-content; min-width: 100%; align-items: stretch; }
.category-guide { position: absolute; z-index: 1; inset: 5px 0 27px; pointer-events: none; }
.category-guide i { position: absolute; inset-inline: 0; border-top: 1px dashed var(--muted); opacity: .55; }
.category-day { z-index: 0; display: grid; align-content: stretch; grid-template-rows: minmax(0, 1fr) 22px; flex: 1 0 35px; height: 166px; padding: 5px 2px; background: none; border-radius: 8px; }
.category-bar { position: relative; width: min(64%, 30px); margin: 0 auto; border-radius: 15px; background: var(--cell); }
.category-bar i { position: absolute; inset-inline: 0; border-radius: 15px; background: var(--category-color); opacity: .66; }
.category-bar i.empty { display: none; }
.category-day small { align-self: end; font-size: 11px; white-space: nowrap; }
.category-day[aria-pressed=true] small { color: var(--text); font-weight: 650; }
.category-day[aria-pressed=true] .category-bar { outline: 1px solid var(--category-color); }
.category-day[aria-pressed=true] .category-bar i { opacity: 1; }
.category-report button:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.category-list-caption, .category-status { color: var(--muted); text-align: center; margin: 14px 0; }
.category-day-group { margin: 0 0 10px; }
.category-day-heading { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px; text-align: start; width: 100%; min-height: 36px; background: none; padding: 3px 2px; }
.category-day-heading small { justify-self: end; text-align: right; }
.category-day-heading svg { transition: transform .16s ease; }
.category-day-heading[aria-expanded=true] svg { transform: rotate(90deg); }
.is-current .category-day-heading b { color: var(--category-color); }
.category-ledger-card { border-radius: 15px; background: var(--card); overflow: hidden; }
.category-posting { display: grid; grid-template-columns: 35px minmax(0, 1fr) minmax(0, auto); gap: 9px; align-items: start; width: 100%; min-height: 64px; text-align: start; padding: 10px 11px; background: none; border-radius: 0; }
.category-posting + .category-posting { border-top: 1px solid var(--line); }
.category-posting + .category-unlinked { border-top: 1px solid var(--line); }
.category-unlinked { display: flex; justify-content: space-between; gap: 8px; padding: 10px 11px; font-size: 13px; }
.category-unlinked span { color: var(--muted); }
.category-posting :deep(:is(.category-symbol, .system-symbol, .badge)) { width: 35px; height: 35px; }
.category-posting :deep(.grow) { min-width: 0; overflow-wrap: anywhere; }
.category-posting-note { text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.category-posting-amount { min-width: 0; max-width: 42vw; text-align: right; justify-self: end; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.category-posting-amount b { font-weight: 600; }
@media (max-width: 360px) {
  .category-top, .category-period { gap: 4px; }
  .category-content { padding-inline: 12px; }
  .category-metrics { gap: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .category-report { animation: none; }
  .category-day-heading svg { transition: none; }
}
</style>
