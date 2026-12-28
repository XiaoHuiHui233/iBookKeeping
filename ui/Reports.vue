<script setup lang="ts">
import { monthAnchor } from "./ledgerRange";
import { billClock, timePrefs } from "./store";
import { billVisible } from "./assetPreferences";
import { catalog as tagCatalog, sections as tagSections, tagStyle, type Tag } from "./tagCatalog";
import { eventsInReport, metricTotal, metricEventRows, balanceLabels, claimLabels, flowLabels,
  type MetricContribution } from "./reportMetrics";
import type { OpenCategoryRank } from "./categoryReport";
import {catalog, categoryLabel, type Category, type Catalog} from "./categoryCatalog";
import AccountBadge from "./AccountBadge.vue";
import SystemSymbol from "./SystemSymbol.vue";
import { prefs as devicePrefs } from "./deviceAppearance";
import CategorySymbol from "./CategorySymbol.vue";
import LedgerCategory from "./LedgerCategory.vue";
import TransactionTags from "./TransactionTags.vue";
import ReportCategoryRing from "./ReportCategoryRing.vue";
import AnnualReportSummary from "./AnnualReportSummary.vue";
import AnnualReportChart from "./AnnualReportChart.vue";
import { annualMonths, summarizeAnnualMonths } from "./reportPeriods";
import ReportMetricGroup from "./ReportMetricGroup.vue";
import Icon from "./Icon.vue";
import { ref, computed, watch } from "vue";
import {
  selectableBooks,
  s,
  api,
  today, month, book,

  error,
  currency, fmt as formatAmount,
  download,
  type Row,
} from "./store";
import { charts, statistics, chartOrder, defaultOrder, type Chart } from "./statistics";
import { tablet } from "./appearance";
type CategoryMetric = "expense" | "income";
const props = defineProps<{home?: boolean; openCategory?: OpenCategoryRank;
  openReceipt?: (row: Row, trigger: HTMLElement, parent: {dialog: HTMLDialogElement; suspend: () => void; resume: (restore: boolean) => void}) => void }>();
const selectedAnchor = monthAnchor(month.value, timePrefs.value.monthStart);
const date = ref(month.value === today().slice(0,7) && today() >= selectedAnchor ? today() : selectedAnchor),
  period = ref("month"),
  filters = ref<Record<string, any[]>>({ books: book.value ? [book.value] : [], accounts: [], tags: [] }),
  draft = ref<typeof filters.value | null>(null),
  r = ref<Row>(),
  metric = ref("expense"),
  stock = ref("net"),
  selected = ref(""),
  assetDate = ref(""),
  share = ref(false),
  color = ref(true),
  convert = ref(false);
const labels: Record<string, string> = {
  expense: "支出",
  income: "收入",
  surplus: "结余",
  assets: "总资产",
  net: "净资产",
  debt: "总负债",
  books: "账本",
  accounts: "账户",
  tags: "任一标签",
};
watch(book, value => { filters.value = {...filters.value, books:value ? [value] : []}; });
const hasFilters = computed(() => {
  const { tags, accounts, books } = filters.value;
  const changedBooks = books.length ? books.length !== 1 || books[0] !== book.value : selectableBooks.value.length > 1;
  return tags.length > 0 || accounts.length > 0 || changedBooks;
});
const range = ref({start: date.value, end: date.value});
const rangeDraft = ref({...range.value});
const rangeError = ref("");
function applyRange() {
  const {start, end} = rangeDraft.value;
  const length = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  if (!(length >= 1 && length <= 366) || ![start,end].every(v => /^\d{4}-\d{2}-\d{2}$/.test(v))) {
    rangeError.value = "请选择连续 1 至 366 天";
    return;
  }
  rangeError.value = "";
  range.value = {start,end};
}
watch(() => statistics.value.customRange, enabled => {
  if (!enabled && period.value === "custom") period.value = "month";
});
const visibleCharts = computed(() => chartOrder.value.filter(key => statistics.value.visible?.[key] !== false));
const columns = computed<Chart[][]>(() => {
  if (props.home) return [["spending","assets"],["category"]];
  const visible = visibleCharts.value;
  if (!tablet.value) return [visible];
  if (chartOrder.value.length === defaultOrder.length &&
      chartOrder.value.every((key, index) => key === defaultOrder[index])) {
    const lanes: Chart[][] = [["category", "summary"], ["balance", "spending"], ["claims", "flow", "assets"]];
    return lanes.map(lane => lane.filter(key => visible.includes(key)));
  }
  return Array.from({length:3}, (_, i) => visible.slice(Math.ceil(i*visible.length/3), Math.ceil((i+1)*visible.length/3)));
});
const detailDays = computed(() => (r.value?.days ?? []).filter((d:Row) =>
  statistics.value.showEmpty || d.activity || d.expense || d.income));
let version = 0;
watch(
  [period, range, date, () => props.home && month.value, () => props.home && book.value, currency, filters, convert, timePrefs, () => s.events],
  async () => {
    const id = ++version;
    try {
      r.value = undefined;
      if (!book.value) return;
      const data = await api("report", {
        date: props.home ? monthAnchor(month.value,timePrefs.value.monthStart) : date.value,
        period: period.value,
        ...(period.value === "custom" ? range.value : {}),
        convert: convert.value,
        currency: currency.value,
        ...filters.value,
        books: props.home ? [book.value] : filters.value.books,
      });
      if (id === version) {
        r.value = data;
        if (selected.value < data.start || selected.value > data.end)
          selected.value = data.start;
        if (assetDate.value < data.start || assetDate.value > data.end)
          assetDate.value = today() >= data.start && today() <= data.end ? today() : data.end;
      }
    } catch (e) {
      if (id === version) error.value = String(e);
    }
  },
  { immediate: true },
);
function selectMonth(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  if (value) date.value = monthAnchor(value,timePrefs.value.monthStart);
}
function move(direction: number) {
  if (!r.value) return;
  const d = new Date(
    (direction === 1 ? r.value.end : r.value.start) + "T12:00:00Z",
  );
  d.setUTCDate(d.getUTCDate() + direction);
  date.value = d.toISOString().slice(0, 10);
}
const visibleBills = computed(() => s.events.filter(billVisible));
const scopedEvents = computed(() => r.value ? eventsInReport(visibleBills.value,r.value) : []);
const moneyFormat = computed(() => new Intl.NumberFormat("zh-CN", {style:"currency",currency:currency.value}));
const fmt = (n: number) => formatAmount(n, currency.value);
const money = (cents: number | null) => cents === null ? "—" : moneyFormat.value.format(cents / 100);
const formatReport = (n: number) => tablet.value ? fmt(n) : money(n);
const periodTitle = computed(() => {
  const {start, end} = r.value!;
  const [year, month, day] = start.split("-").map(Number);
  if (period.value === "month" && day === 1) return `${year}年${month}月`;
  if (period.value === "year") return `${year}年`;
  const [y, m, d] = end.split("-").map(Number);
  return `${year}年${month}月${day}日 ~ ${y !== year ? y + "年" : ""}${m !== month || y !== year ? m + "月" : ""}${d}日`;
});
function shortDate(date: string) {
  return date ? `${Number(date.slice(5,7))}月${Number(date.slice(8))}日` : "—";
}
function dayLabel(date: string) {
  return period.value === "week" ? "周" + "日一二三四五六"[new Date(date + "T00:00:00Z").getUTCDay()] : date.slice(5);
}
const tableDays = computed(() => tablet.value ? detailDays.value : [...detailDays.value].reverse());
const annualColor = ref(false);
const annualCutoff = computed(() => r.value?.today ?? today());
const annualReportMonths = computed(() => period.value === "year" && r.value
  ? annualMonths(r.value.days ?? [], annualCutoff.value) : []);
const annualSummary = computed(() => period.value === "year" && r.value
  ? summarizeAnnualMonths(annualReportMonths.value, statistics.value.showEmpty !== false)
  : undefined);
const expand = ref({ exchange: false });
type MetricGroup = "balance" | "claims" | "flow";
const metricGroups = { balance: "coins", claims: "coins", flow: "transfer" };
const groupState = ref<Partial<Record<MetricGroup, boolean>>>({});
const metricGroupOpen = (group: MetricGroup) => groupState.value[group] ?? (period.value === "year" || group !== "flow" || tablet.value);
const metricFormat = computed(() => new Intl.NumberFormat("zh-CN", {
  style: "currency", currency: r.value?.currency ?? currency.value, minimumFractionDigits: 2, maximumFractionDigits: 2,
}));
const metricMoney = (amount: number | null) => amount === null ? "—" : metricFormat.value.format(amount / 100);
const flowWarning = computed(() => {
  const missing: unknown = r.value?.flowMissing;
  if (!Array.isArray(missing)) return "";
  const currencies = [...new Set(missing.filter((code): code is string => typeof code === "string" && /^[A-Z]{3}$/.test(code)))];
  return currencies.length ? `${currencies.join("、")} 部分流水缺少交易日折算凭据，收支相关图表和汇总只统计已核实金额。` : "";
});
const detailEvents = computed(() => {
  const books = new Set(selectableBooks.value.map(b => b.id));
  return new Map(visibleBills.value.filter(e => books.has(e.book) &&
    (e.kind !== "refund" || s.settings.showRefundReceipts !== false) &&
    ((e.kind !== "receipt" && e.isReimbursementReceipt !== true) || s.settings.showReceipts !== false))
    .map(e => [e.id as number, e] as const));
});
const metricDetails = computed<Map<string, { amount: number | null; rows: MetricContribution[] }>>(() => {
  const report = r.value;
  if (!report || props.home) return new Map();
  const year = period.value === "year";
  const labels = [...balanceLabels(year), ...claimLabels, ...flowLabels];
  const periods = year ? annualReportMonths.value.length : report.days?.length ?? 0;
  return new Map(labels.map(label => [label, {
    amount: metricTotal(report, label, periods),
    rows: metricEventRows(report, label, detailEvents.value),
  }]));
});
const isMonthSummary = (label: string) => label === "月均支出" && annualReportMonths.value.length > 0 &&
  metricDetails.value.get(label)?.amount != null;
const canDrillMetric = (label: string) => isMonthSummary(label) || !!metricDetails.value.get(label)?.rows.length;
function metricTiles(group: MetricGroup) {
  const labels = group === "balance" ? balanceLabels(period.value === "year") : group === "claims" ? claimLabels : flowLabels;
  return labels.map(label => {
    const detail = metricDetails.value.get(label);
    return { label, amount: metricMoney(detail?.amount ?? null), drillable: canDrillMetric(label) };
  });
}
const drill = ref<HTMLDialogElement>();
const drillLabel = ref("");
const currentMetric = computed(() => metricDetails.value.get(drillLabel.value));
let metricTrigger: HTMLElement | undefined;
let receiptSuspended = false;
function openMetricReceipt(row: Row, target: HTMLElement) {
  const dialog = drill.value;
  if (!dialog?.open || !currentMetric.value?.rows.some(item => item.event === row)) return;
  props.openReceipt?.(row, target, {
    dialog,
    suspend: () => { receiptSuspended = true; dialog.close(); },
    resume: restore => {
      receiptSuspended = false;
      if (restore && dialog.isConnected && !dialog.open && canDrillMetric(drillLabel.value)) dialog.showModal();
      else resetMetricDrill();
    },
  });
}
function showRows(label: string, trigger: HTMLElement) {
  if (!canDrillMetric(label) || !drill.value || drill.value.open) return;
  drillLabel.value = label;
  metricTrigger = trigger;
  drill.value.showModal();
  drill.value.scrollTop = 0;
}
function resetMetricDrill() {
  if (drill.value?.open || receiptSuspended) return;
  drillLabel.value = "";
  if (metricTrigger?.isConnected) metricTrigger.focus({ preventScroll: true });
  metricTrigger = undefined;
}
function closeMetricDrill() {
  drill.value?.close();
  resetMetricDrill();
}
watch(r, () => { if (drill.value?.open) closeMetricDrill(); });
watch(currentMetric, () => { if (drill.value?.open && !canDrillMetric(drillLabel.value)) closeMetricDrill(); });
const lineChart = ref(false);
const annualMetric = ref("surplus"), annualLine = ref(false);
const annualFlowMonth = ref(""), annualAssetMonth = ref("");
const comparePreference = ref<boolean>();
const compareRanks = computed(() => comparePreference.value ?? (!props.home && period.value === "year"));
const previous = ref<Row>();
const rankChartVisible = computed(() => columns.value.some(lane => lane.includes("category")));
const comparableScope = (current: Row, prior: Row) =>
  current.currency === prior.currency && Boolean(current.converted) === Boolean(prior.converted) &&
  ["books", "accounts", "tags"].every(key => {
    const a = current.scope?.[key], b = prior.scope?.[key];
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]);
  });
watch([r, compareRanks, rankChartVisible], async ([report, enabled, visible], _, onCleanup) => {
  previous.value = undefined;
  if (!enabled || !visible || !report || !/^\d{4}-\d{2}-\d{2}$/.test(report.previousStart) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(report.previousEnd) || report.previousStart > report.previousEnd) return;
  const preceding = new Date(report.start+"T12:00:00Z");
  preceding.setUTCDate(preceding.getUTCDate()-1);
  if (!Number.isFinite(preceding.getTime()) || preceding.toISOString().slice(0,10) !== report.previousEnd) return;
  let active = true;
  onCleanup(() => { active = false; });
  try {
    const result = await api("report",{...report.scope,period:period.value,start:report.previousStart,end:report.previousEnd,date:report.previousEnd,currency:currency.value,convert:convert.value});
    if (active && r.value === report && result?.start === report.previousStart && result.end === report.previousEnd &&
        comparableScope(report, result)) previous.value = result;
  } catch {
    // Comparison is optional; keep the current report visible when its prior read fails.
  }
});
const categoryMetric = ref<CategoryMetric>("expense");
const categoryMetrics = ["expense", "income"] as const;
const allCategories = ref(false);
const categoryLevel = computed(() => allCategories.value ? "全部分类" : "一级分类");
const nextCategoryLevel = computed(() => allCategories.value ? "一级分类" : "全部分类");
type Rank = { book: number; operation: string; label: string; path: string; rootPath: string; row?: Category; systemIcon?: string; amount: number; count?: number };
const rankId = (book: number, operation: string, path: string) => JSON.stringify([book, operation, path]);
function rankPath(rows: Catalog, fullPath: string, root: boolean) {
  if (!root || !fullPath) return fullPath;
  return rows[fullPath] ? rows[fullPath].parent || fullPath : fullPath.split("/")[0];
}
// The old response lacks per-book identities, so its totals stay aggregated.
const legacyBook = (report: Row) => report.scope?.books?.length === 1 ? report.scope.books[0] : 0;
function* eventCategories(events: Row[], metric: string) {
  for (const event of events) {
    if (!event[metric]) continue;
    if (metric === "expense" && ["transfer", "repayment", "principal"].includes(event.kind)) {
      if (event.fee) yield {book: event.book, operation: "", path: "手续费", amount: event.fee};
      if (event.interest) yield {book: event.book, operation: "", path: "房贷利息", amount: event.interest};
    } else {
      yield {book: event.book, operation: event.kind === "income" ? "income" : "expense",
        path: event.categoryPath ?? event.category ?? "", amount: event[metric]};
    }
  }
}
function scopedRanks(report: Row | undefined, root: boolean) {
  const result = new Map<string, Rank>();
  if (!report) return result;
  function add(bookId: number, operation: string, fullPath: string, amount: number, count?: number, rollUp = root, canonicalRoot?: string) {
    const rows = catalog(bookId, operation);
    const rootPath = canonicalRoot ?? rankPath(rows, fullPath, true);
    const path = rollUp ? rootPath : fullPath;
    const id = rankId(bookId, operation, path);
    const systemIcon = operation === "" ? ({"手续费":"手续费","房贷利息":"利息支出"} as Record<string,string>)[path] : undefined;
    const rank = result.get(id) ?? {book: bookId, operation, label: path ? categoryLabel(rows, path) : "其他",
      path, rootPath, row: rows[path], systemIcon, amount: 0, count: 0};
    rank.amount += amount;
    rank.count = rank.count !== undefined && count !== undefined ? rank.count + count : undefined;
    result.set(id, rank);
  }
  if (report.categoryTotals) {
    for (const item of report.categoryTotals) {
      if (item.metric === categoryMetric.value) add(item.book, item.operation, item.path, item.amount, item.count, root, item.root);
    }
  } else if (categoryMetric.value === "income") {
    for (const item of eventCategories(eventsInReport(visibleBills.value, report), "income")) {
      add(item.book, item.operation, item.path, item.amount, 1);
    }
  } else {
    const alreadyRolledUp = root && report.rootRanks != null;
    const totals: Record<string, number> = (alreadyRolledUp ? report.rootRanks : report.ranks) ?? {};
    for (const [path, amount] of Object.entries(totals)) {
      add(legacyBook(report), "expense", path, amount, undefined, root && !alreadyRolledUp);
    }
  }
  return result;
}
const exactRankRows = computed(() => scopedRanks(r.value, false));
const rankRows = computed(() => allCategories.value ? exactRankRows.value : scopedRanks(r.value, true));
function hasExpenseRanks(report: Row, root: boolean) {
  const totals = report.categoryTotals;
  if (totals != null) return Array.isArray(totals) && totals.every(row => row &&
    (row.metric === "income" || row.metric === "expense" && Number.isSafeInteger(row.book) &&
      typeof row.operation === "string" && typeof row.path === "string" && Number.isSafeInteger(row.amount)));
  const ranks = (root ? report.rootRanks : undefined) ?? report.ranks;
  return ranks != null && typeof ranks === "object" && !Array.isArray(ranks) &&
    Object.values(ranks).every(Number.isSafeInteger);
}
const rankComparison = computed(() => {
  const changes = new Map<string, {text: string; direction: string; title: string}>();
  const current = r.value, prior = previous.value, root = !allCategories.value;
  // A legacy aggregate cannot be compared to a single book's modern row.
  if (!compareRanks.value || categoryMetric.value !== "expense" || !current || !prior ||
      Array.isArray(current.categoryTotals) !== Array.isArray(prior.categoryTotals) ||
      !hasExpenseRanks(current, root) || !hasExpenseRanks(prior, root)) return changes;
  const before = scopedRanks(prior, root);
  const format = new Intl.NumberFormat("zh-CN", {
    style: "currency", currency: currency.value, minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  for (const [id, rank] of rankRows.value) {
    const beforeAmount = before.get(id)?.amount ?? 0;
    if (!Number.isSafeInteger(rank.amount) || !Number.isSafeInteger(beforeAmount)) continue;
    const delta = rank.amount - beforeAmount;
    if (!Number.isSafeInteger(delta) || delta === 0) continue;
    const absolute = Math.abs(delta);
    const large = absolute >= 1_000_000;
    changes.set(id, {
      text: `${delta > 0 ? "▲" : "▼"}${format.format(absolute / (large ? 1_000_000 : 100))}${large ? "万" : ""}`,
      direction: delta > 0 ? "up" : "down",
      title: `较上期${delta > 0 ? "增加" : "减少"}${format.format(absolute / 100)}`,
    });
  }
  return changes;
});
const ranks = computed(() => [...rankRows.value].sort(([, a], [, b]) => b.amount - a.amount));
const parentPaths = computed(() => {
  const parents = new Set<string>();
  for (const b of s.books) {
    for (const row of Object.values(catalog(b.id, categoryMetric.value))) {
      if (row.parent) parents.add(rankId(b.id, categoryMetric.value, row.parent));
    }
  }
  return parents;
});
function countsFor(rows: Map<string, Rank>, root: boolean) {
  const counts = new Map<string, number>();
  const missing = new Set<string>();
  for (const [id, rank] of rows) {
    if (rank.count === undefined) missing.add(id);
    else counts.set(id, rank.count);
  }
  if (missing.size && r.value) {
    // Older servers did not send counts. Only show a local count when the
    // loaded events reconcile to the server's rank (the home state may be scoped).
    const fallback = new Map<string, {amount: number; count: number}>();
    const legacy = !r.value.categoryTotals;
    for (const item of eventCategories(scopedEvents.value, categoryMetric.value)) {
      const exact = exactRankRows.value.get(rankId(item.book, item.operation, item.path));
      const path = root ? exact?.rootPath ?? rankPath(catalog(item.book, item.operation), item.path, true) : item.path;
      const id = legacy ? rankId(legacyBook(r.value), "expense", path) : rankId(item.book, item.operation, path);
      if (!missing.has(id)) continue;
      const total = fallback.get(id) ?? {amount: 0, count: 0};
      total.amount += item.amount;
      total.count++;
      fallback.set(id, total);
    }
    for (const [id, total] of fallback) if (total.amount === rows.get(id)?.amount) counts.set(id, total.count);
  }
  return counts;
}
const exactCounts = computed(() => countsFor(exactRankRows.value, false));
const categoryCounts = computed(() => allCategories.value ? exactCounts.value : countsFor(rankRows.value, true));
const groupedDetails = computed(() => {
  const groups = new Map<string, [string, Rank][]>();
  if (allCategories.value) return groups;
  for (const [key, rank] of exactRankRows.value) {
    const id = rankId(rank.book, rank.operation, rank.rootPath);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push([key, rank]);
  }
  for (const [id, rows] of groups) {
    // Legacy aggregates may not identify all the original posting paths.
    if (rows.reduce((sum, [, row]) => sum + row.amount, 0) !== rankRows.value.get(id)?.amount) groups.delete(id);
    else rows.sort(([, a], [, b]) => b.amount - a.amount);
  }
  return groups;
});
const expandedRanks = ref(new Set<string>());
const expansionKey = (id: string) => `${categoryMetric.value}:${id}`;
const rankExpanded = (id: string) => expandedRanks.value.has(expansionKey(id));
function toggleRank(id: string) {
  const key = expansionKey(id);
  if (!expandedRanks.value.delete(key)) expandedRanks.value.add(key);
}
// A same-scope background refresh must not discard the source page's expansion.
watch([period, range, date, () => props.home && month.value, book, currency, filters, convert, timePrefs],
  () => expandedRanks.value.clear());
function selectRank(id: string, rank: Rank, root: boolean, event: MouseEvent) {
  const report = r.value;
  if (!props.openCategory || !report || !rank.book) return;
  const { books, accounts, tags } = report.scope;
  props.openCategory(id, root, event, { metric: categoryMetric.value, label: root ? rank.label : rank.row?.name ?? rank.label,
    date: props.home ? monthAnchor(month.value, timePrefs.value.monthStart) : date.value,
    period: period.value, start: report.start, end: report.end, currency: report.currency, convert: report.converted ?? convert.value,
    books: [...books], accounts: [...accounts], tags: [...tags] });
}
const detailShare = (id: string, amount: number, parent: number) =>
  `[${exactCounts.value.get(id) ?? "—"}笔/${parent ? (100 * amount / parent).toFixed(2) + "%" : "—"}]`;
function pick(e: MouseEvent, assets: boolean) {
  const el = e.currentTarget as SVGSVGElement,
    rect = el.getBoundingClientRect();
  const fraction = (e.clientX - rect.left) / rect.width;
  const n = r.value!.days.length;
  if (!n) return;
  const line = assets || lineChart.value;
  const i = line ? Math.round(fraction * (n - 1)) : Math.floor(fraction * n);
  const selection = assets && !tablet.value ? assetDate : selected;
  // In dense year views a CSS pixel may span multiple days. Click coordinates
  // can be rounded or truncated, so prefer the labeled day within that pixel.
  const tick = !tablet.value && n > rect.width && axisTicks.value.find(t =>
    Math.abs((line ? t.x : t.barX) - fraction) * rect.width < 1);
  selection.value = tick ? tick.date : r.value!.days[Math.max(0, Math.min(i, n - 1))].date;
}
const colors = ["#F26E6F", "#F4974F", "#F9C449", "#3FB4DB", "#6994F7", "#6B72F6", "#CF75F1", "#F27FAB"];
const segmentColors = computed(() => new Map(
  ranks.value.filter(([, rank]) => rank.amount > 0)
    .map(([id], index) => [id, colors[index % colors.length]]),
));
const rankColor = (id: string) => segmentColors.value.get(id) ?? "var(--muted)";
const rankIconColor = (id: string) => devicePrefs.value.icons === "跟随饼图颜色" ? {backgroundColor:rankColor(id)} : undefined;
const positiveTotal = computed(() => ranks.value.reduce((sum, [, rank]) => sum + Math.max(0, rank.amount), 0));
const rankShare = (amount: number) => positiveTotal.value ? 100 * amount / positiveTotal.value : 0;
const ringSectors = computed(() => ranks.value.map(([id, rank]) => ({ id, label: rank.label, amount: rank.amount, color: rankColor(id) })));
function lineX(index: number, length: number) {
  return length === 1 ? 0.5 : index / (length - 1);
}
function chartPath(key: string) {
  const values: (number | null)[] = r.value!.days.map((d: Row) => d[key]);
  const numbers = values.filter((n): n is number => n !== null);
  const min = Math.min(0, ...numbers),
    max = Math.max(min + 1, ...numbers);
  return values
    .map((n, i) =>
      n === null
        ? ""
        : (i === 0 || values[i - 1] === null ? "M" : "L") +
          lineX(i, values.length) * 300 +
          "," +
          (70 - (65 * (n - min)) / (max - min)),
    )
    .join(" ");
}
function selectedValue(key: string, date = selected.value) {
  const day = r.value?.days.find((d: Row) => d.date === date);
  if (!day) return "—";
  return day[key] === null
    ? "缺少 " + day.missing.join("、") + " 汇率"
    : formatReport(day[key]);
}
function scopeNames(k: string) {
  const ids = r.value!.scope[k];
  if (!ids.length) return "全部";
  if (k === "tags") return ids.join("、");
  const choices = k === "books" ? s.books : s.accounts;
  return ids
    .map((id: number) => choices.find((x) => x.id === id)?.name)
    .join("、");
}
const dialog = ref<HTMLDialogElement>();
function openSheet(kind: "filters" | "share") {
  collapsed.value.clear();
  share.value = kind === "share";
  draft.value =
    kind === "filters" ? JSON.parse(JSON.stringify(filters.value)) : null;
  dialog.value?.showModal();
}
function closeSheet() {
  dialog.value?.close();
}
function saveSharedReport() {
  if (!r.value) return;
  if (annualSummary.value) {
    const data: Row = { ...r.value, annualSummary: annualSummary.value };
    // Drill-down IDs are internal to the report, not a part of the shared annual summary.
    delete data.metricRows;
    download(data, "期间报表.json");
  } else {
    download(r.value, "期间报表.json");
  }
  closeSheet();
}
function applyFilters() {
  if (draft.value) filters.value = draft.value;
  closeSheet();
}
const collapsed = ref(new Set<string>());
function toggleSection(key: string) {
  if (collapsed.value.has(key)) collapsed.value.delete(key);
  else collapsed.value.add(key);
}
const tagGroups = computed(() => {
  const books = draft.value?.books || [];
  const selected = draft.value?.tags || [];
  const scope = s.books.filter(b => !books.length || books.includes(b.id));
  type Chip = {name: string; colors: {id: number; book: string; style: ReturnType<typeof tagStyle>}[]};
  const seen = new Map<string, Chip>();
  const groups = new Map<string, Chip[]>();
  function add(b: Row, group: string, tag: Pick<Tag, "name" | "color">) {
    let chip = seen.get(tag.name);
    if (!chip) {
      chip = {name: tag.name, colors: []};
      seen.set(tag.name, chip);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(chip);
    }
    chip.colors.push({id: b.id, book: b.name, style: tagStyle(b.id, tag)});
  }
  for (const b of scope) {
    const c = tagCatalog(b.id);
    const names = new Set(c.tags.map(tag => tag.name));
    for (const group of tagSections(c, selected.filter(name => names.has(name)))) {
      for (const tag of group.tags) {
        add(b, group.name, tag);
      }
    }
  }
  // A filter value stays a name, even when the same name belongs to multiple
  // books. Show each owning color instead of treating the first book as global.
  if (scope.length) for (const name of selected) {
    if (!seen.has(name)) add(scope[0], "未分组", {name, color: null});
  }
  return groups;
});
function choices(k: string) {
  if (k==="accounts") {
    const books=draft.value?.books ?? [];
    return s.accounts.filter(a=>!a.placeholder && (a.assetBook==null || !books.length || books.includes(a.assetBook)));
  }
  return selectableBooks.value;
}
const bars = computed(() => {
  const values: number[] = (r.value?.days || []).map(
    (day: Row) => day[metric.value],
  );
  const lo = Math.min(0, ...values),
    hi = Math.max(0, ...values);
  const scale = 62 / (hi - lo || 1);
  const base = 5 + hi * scale;
  return values.map((v, i) => ({
    x: ((i + 0.12) * 300) / values.length,
    y: base - Math.max(0, v) * scale,
    width: (0.76 * 300) / values.length,
    height: Math.abs(v) * scale,
  }));
});
// A bar occupies a full day slot; lines run from the first to the last day.
const axisTicks = computed(() => {
  const days: Row[] = r.value?.days || [];
  // Short custom ranges can round neighboring labels onto consecutive days.
  // Leave at least 1/7 of the line width between them on narrow screens.
  const intervals = days.length - 1;
  const stride = period.value === "custom" ? Math.max(1, Math.ceil(intervals / 7)) : 1;
  const count = Math.min(7, 1 + Math.floor(intervals / stride));
  return Array.from({ length: count }, (_, i) => {
    const index = Math.round(i * intervals / Math.max(1, count - 1));
    const date = days[index].date;
    return { date, label: dayLabel(date), x: lineX(index, days.length), barX: (index + 0.5) / days.length };
  });
});
const average = computed(() => {
  const days: Row[] = r.value?.days || [];
  const values = days.map(d => d[metric.value]);
  const value = values.reduce((a, b) => a + b, 0) / (days.length || 1);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  return { value, y: 5 + 62 * (hi - value) / (hi - lo || 1) };
});
const assetSeries = computed(() => {
  const days: Row[] = r.value?.days || [];
  const values: number[] = days.map(d => d[stock.value]).filter(Number.isFinite);
  if (!values.length) return { path: "", ticks: [], point: undefined };
  const hi = Math.max(...values), lo = Math.min(...values);
  const spread = hi - lo || Math.max(100, Math.abs(hi) / 50);
  const y = (value:number) => 40 + ((hi + lo) / 2 - value) / spread * 52;
  const ticks = [lo, (hi + lo) / 2, hi].filter((v,i,arr) => i === arr.indexOf(v))
    .map(value => ({ y: y(value), label: Math.abs(value) >= 1e6 ? (value / 1e6).toFixed(2) + "w" : fmt(value) }));
  const points = days.map((d, i) => Number.isFinite(d[stock.value])
    ? { x: lineX(i, days.length) * 300, y: y(d[stock.value]), date: d.date } : null);
  // Start a fresh subpath after each missing quote, never bridge unknown balances.
  const path = points.map((pt, i) => {
    if (!pt) return "";
    const prev = points[i - 1];
    if (!prev) return `M${pt.x},${pt.y}`;
    const mid = (prev.x + pt.x) / 2;
    return `C${mid},${prev.y} ${mid},${pt.y} ${pt.x},${pt.y}`;
  }).join(" ");
  return { path, ticks, point: points.find(pt => pt?.date === assetDate.value) };
});
const area = computed(() =>
  (tablet.value ? chartPath(stock.value) : assetSeries.value.path)
    .split(/(?=M)/)
    .map((segment) => {
      const points = Array.from(segment.matchAll(/(?:[ML]| )([\d.]+),/g));
      return points.length
        ? segment +
            " L" +
            points[points.length - 1][1] +
            (tablet.value ? ",75 L" : ",80 L") +
            points[0][1] +
            (tablet.value ? ",75 Z" : ",80 Z")
        : "";
    })
    .join(" "),
);
</script>
<template>
  <div class="reports" :class="{'home-report':home}">
    <div v-if="!home" class="controls">
      <select v-if="tablet" v-model="period" aria-label="统计周期"><option value="month">按月统计</option><option value="week">按周统计</option><option value="year">按年统计</option><option v-if="statistics.customRange" value="custom">自定义</option></select>
      <div v-else class="segments" aria-label="统计周期">
        <button
          v-for="(label, key) in { week: '周', month: '月', year: '年' }"
          :key="key"
          :aria-pressed="period === key"
          @click="period = key"
        >
          {{ label }}
        </button>
        <button v-if="statistics.customRange" :aria-pressed="period==='custom'" @click="period='custom'">自定义</button>
      </div>
      <Teleport defer to="#report-header-filter" :disabled="tablet">
        <button class="filter" @click="openSheet('filters')">
          <Icon v-if="tablet" name="filter" :size="17" />
          筛选<span v-if="hasFilters" class="indicator"></span>
        </button>
      </Teleport>
    </div>
    <form v-if="!home && period==='custom'" class="range-fields" @submit.prevent="applyRange">
      <label>开始日期<input type="date" required v-model="rangeDraft.start"></label>
      <label>结束日期<input type="date" required v-model="rangeDraft.end"></label>
      <button>应用</button><span role="alert">{{ rangeError }}</span>
    </form>
    <template v-if="r">
      <div v-if="!home" class="period">
        
        <button v-if="period!=='custom'" aria-label="上期" @click="move(-1)">
          <Icon v-if="tablet" name="back" :size="16" /><svg v-else viewBox="0 0 24 24"><path d="M17 12H7m4-4-4 4 4 4"/></svg></button
        ><b>{{ tablet && period==="month" ? r.start.slice(0,4)+"年"+Number(r.start.slice(5,7))+"月" : tablet ? r.start+" 至 "+r.end : periodTitle }}</b
        ><button v-if="period!=='custom'" aria-label="下期" @click="move(1)">
          <Icon v-if="tablet" name="back" style="transform: rotate(180deg)" :size="16" /><svg v-else viewBox="0 0 24 24"><path d="M7 12h10m-4-4 4 4-4 4"/></svg>
        </button>
      </div>
      <p v-if="flowWarning" role="status" data-report-flow-warning>{{ flowWarning }}</p>
      <p v-if="!home && !visibleCharts.length">所有图表已隐藏，可在统计设置中开启。</p>
      <div class="report-columns"><div class="report-column" v-for="(column,index) in columns" :key="index">
      <template v-for="chart in column" :key="chart">
      <ReportMetricGroup v-if="chart==='balance' || chart==='claims' || chart==='flow'"
        :group="chart" :title="charts[chart]" :icon="metricGroups[chart]" :tiles="metricTiles(chart)"
        :expanded="metricGroupOpen(chart)" @toggle="groupState[chart]=!metricGroupOpen(chart)" @open="showRows" />
      <p v-if="chart==='balance' && !r.matched">当前期间和筛选条件无匹配流水</p>
      <section v-if="chart==='category'">
        <div class="heading category-heading">
          <h2><Icon name="pie"/>{{ labels[categoryMetric] }}分类详情</h2>
          <div class="category-actions">
            <button v-if="categoryMetric==='expense'" type="button" class="category-compare" :aria-pressed="compareRanks" @click="comparePreference=!compareRanks">显示环比金额 ⇄</button>
            <button type="button" class="category-level" :aria-label="`分类层级：${categoryLevel}，切换为${nextCategoryLevel}`" @click="allCategories=!allCategories">
              <span :key="categoryLevel">{{ categoryLevel }} ⇄</span>
            </button>
          </div>
        </div>
        <ReportCategoryRing :sectors="ringSectors" :metric="categoryMetric" :total="formatReport(r[categoryMetric])"
          :currency="tablet ? currency : undefined" @toggle="categoryMetric = categoryMetric === 'expense' ? 'income' : 'expense'" />
        <div class="segments category-tabs" role="group" aria-label="分类统计收支"><button v-for="k in categoryMetrics" :key="k" type="button" :aria-pressed="categoryMetric===k" @click="categoryMetric=k">{{ labels[k] }}</button></div>
        <div v-for="[name, rank] in ranks" :key="name" class="rank-item">
          <div class="rank" :style="{'--rank': rankColor(name)}">
            <component :is="openCategory && rank.book ? 'button' : 'div'" :type="openCategory && rank.book ? 'button' : undefined"
              class="rank-main" :data-category-rank="name" :data-category-scope="allCategories ? 'exact' : 'root'"
              @click="selectRank(name, rank, !allCategories, $event)">
              <SystemSymbol v-if="rank.systemIcon" :name="rank.systemIcon" :style="rankIconColor(name)" />
              <CategorySymbol v-else :has-children="!allCategories && (parentPaths.has(name) || groupedDetails.get(name)?.some(([id]) => id !== name))"
                :style="rankIconColor(name)" :row="rank.row" :path="rank.path" />
              <span class="rank-body">
                <span class="rank-head">
                  <span class="ranklabel">
                    <b>{{ rank.label }}</b>
                    <span class="rank-share">{{ rankShare(rank.amount).toFixed(2) }}%</span>
                  </span>
                  <span class="rank-amount">
                    <small v-if="rankComparison.has(name)" class="rank-delta" :data-direction="rankComparison.get(name)?.direction" :title="rankComparison.get(name)?.title">
                      {{ rankComparison.get(name)?.text }}
                    </small>
                    <b class="rank-money">{{ formatReport(rank.amount) }}</b>
                  </span>
                </span>
                <span class="rank-under">
                  <span class="track" aria-hidden="true"><i :style="{width: Math.max(0, rankShare(rank.amount)) + '%'}"></i></span>
                  <small v-if="categoryCounts.has(name)" class="rank-count">{{ categoryCounts.get(name) }} 笔</small>
                </span>
              </span>
              <Icon v-if="openCategory && rank.book && !groupedDetails.has(name)" name="right" :size="16" class="rank-link-icon" />
            </component>
            <button v-if="groupedDetails.has(name)" type="button" class="rank-expand" :data-category-expand="name" :aria-expanded="rankExpanded(name)"
              :aria-label="`${rankExpanded(name) ? '收起' : '展开'}${rank.label}分类明细`" @click.stop="toggleRank(name)"><Icon name="right" :size="16" /></button>
          </div>
          <div v-if="groupedDetails.has(name) && rankExpanded(name)" class="rank-details">
            <component v-for="[leafId, leaf] in groupedDetails.get(name)" :key="leafId"
              :is="openCategory && leaf.book ? 'button' : 'div'" :type="openCategory && leaf.book ? 'button' : undefined"
              class="rank-detail" :data-category-rank="leafId" data-category-scope="exact" @click="selectRank(leafId, leaf, false, $event)">
              <CategorySymbol v-if="leaf.row" :row="leaf.row" :path="leaf.path" />
              <SystemSymbol v-else-if="leaf.systemIcon" :name="leaf.systemIcon" />
              <i v-else class="rank-detail-dot" aria-hidden="true"></i>
              <span class="rank-detail-name">{{ leaf.row?.name ?? leaf.label }}</span>
              <span class="rank-detail-value"><b>{{ formatReport(leaf.amount) }}</b><small class="rank-detail-share">{{ detailShare(leafId, leaf.amount, rank.amount) }}</small></span>
            </component>
          </div>
        </div>
        <p v-if="!ranks.length">所选范围没有分类{{ labels[categoryMetric] }}</p>
      </section>
      <AnnualReportChart v-if="period==='year' && chart==='spending'"
        kind="spending" :months="annualReportMonths" :year="r.start.slice(0,4)" :as-of="annualCutoff"
        :money="money" :axis-money="fmt" v-model:metric="annualMetric" v-model:month="annualFlowMonth"
        :line="annualLine" @toggle-line="annualLine=!annualLine" />
      <AnnualReportChart v-else-if="period==='year' && chart==='assets'"
        kind="assets" :months="annualReportMonths" :year="r.start.slice(0,4)" :as-of="annualCutoff"
        :money="money" :axis-money="fmt" v-model:metric="stock" v-model:month="annualAssetMonth"
        :exchange="expand.exchange" @toggle-exchange="expand.exchange=!expand.exchange">
        <template v-if="expand.exchange">
          <label class="switch">按各日有效汇率折算为 {{ currency }}<input type="checkbox" v-model="convert" /></label>
          <p>资产按所选账本、账户及币种统计，包含期初余额。标签筛选仅作用于收支。</p>
        </template>
      </AnnualReportChart>
      <section v-else-if="chart==='spending' || chart==='assets'" :class="{ 'asset-trend': chart==='assets' }">
        <div class="heading">
          <h2><Icon name="trend"/>{{ chart==='assets' ? labels[stock]+'趋势图' : labels[metric]+'统计图' }}</h2>
          <small v-if="!tablet && chart==='spending'">平均值: {{ money(average.value) }}</small>
          <button v-if="chart==='spending'" aria-label="切换图表类型" :aria-pressed="lineChart" @click="lineChart=!lineChart"><Icon :name="lineChart?'trend':'bars'"/></button>
          <input v-if="tablet" type="date" aria-label="查看日期" v-model="selected" :min="r.start" :max="r.end" />
          <button v-else-if="chart==='assets'" aria-label="汇率折算设置" :aria-expanded="expand.exchange" @click="expand.exchange=!expand.exchange"><Icon name="down" :size="16"/></button>
        </div>
        <div class="chart">
          <label v-if="!tablet" class="date-value">
            <template v-if="chart==='assets'">
              {{ shortDate(assetDate) }} {{ selectedValue(stock,assetDate) }}
              <input type="date" aria-label="查看资产日期" v-model="assetDate" :min="r.start" :max="r.end"/>
            </template>
            <template v-else>
              {{ shortDate(selected) }} {{ selectedValue(metric) }}
              <input type="date" aria-label="查看日期" v-model="selected" :min="r.start" :max="r.end"/>
            </template>
            <Icon name="right" :size="13"/>
          </label>
          <div class="segments">
            <button
              v-for="k in chart==='assets'
                ? ['net', 'assets', 'debt']
                : ['expense', 'income', 'surplus']"
              :key="k"
              :aria-pressed="(chart==='assets' ? stock : metric) === k"
              @click="chart==='assets' ? (stock = k) : (metric = k)"
            >
              {{ labels[k] }}
            </button>
          </div>
          <div v-if="!tablet && chart==='assets'" class="y-axis">
            <span v-for="tick in assetSeries.ticks" :key="tick.y" :style="{top:tick.y/80*100+'%'}">{{ tick.label }}</span>
          </div>
          <svg viewBox="0 0 300 80" preserveAspectRatio="none" role="img"
            :aria-label="labels[chart==='assets' ? stock : metric] + '每日趋势'" @click="pick($event,chart==='assets')">
            <path v-if="tablet" d="M0 5H300 M0 39H300 M0 74H300" fill="none" stroke="var(--line)" stroke-dasharray="2 3" />
            <template v-if="chart==='assets'">
              <template v-if="!tablet">
                <defs>
                  <linearGradient id="balance-fill" x2="0" y2="1">
                    <stop stop-color="#ffbf22" stop-opacity=".35"/><stop offset="1" stop-color="#ffbf22" stop-opacity=".12"/>
                  </linearGradient>
                </defs>
                <g stroke="currentColor" opacity=".22" stroke-width=".5" stroke-dasharray="2 2">
                  <line v-for="tick in assetSeries.ticks" :y1="tick.y" :y2="tick.y" x2="300"/>
                  <line v-for="tick in axisTicks" :x1="tick.x*300" :x2="tick.x*300" y2="80"/>
                </g>
              </template>
              <path :d="area" :fill="tablet ? '#f6bf4821' : 'url(#balance-fill)'" />
              <path :d="tablet ? chartPath(stock) : assetSeries.path" fill="none" stroke="#ffbf22" stroke-width="2" vector-effect="non-scaling-stroke" />
            </template>
            <path v-else-if="lineChart" :d="chartPath(metric)" fill="none" stroke="var(--blue)" stroke-width="2" vector-effect="non-scaling-stroke"/>
            <template v-else>
              <template v-if="!tablet">
                <rect v-for="(bar,i) in bars" :key="i" :x="bar.x" y="5" :width="bar.width" height="62" rx="3" fill="currentColor" opacity=".17" />
              </template>
              <rect v-for="(bar, i) in bars" :key="i" v-bind="bar" :rx="tablet ? 0 : 2"
                :fill="metric==='expense' ? 'var(--expense-ink)' : metric==='income' ? 'var(--income-ink)' : tablet ? '#55b0f9' : r.days[i].surplus < 0 ? 'var(--coral)' : 'var(--mint)'"/>
              <line v-if="!tablet" :y1="average.y" :y2="average.y" x2="300" stroke="var(--coral)" stroke-width=".45" stroke-dasharray="3 2"/>
            </template>
            <!-- Endpoints lie on the SVG boundary; include taps just outside either edge. -->
            <rect v-if="!tablet && (chart==='assets' || lineChart)" x="-4" width="308" height="80" fill="transparent"/>
          </svg>
          <i v-if="!tablet && chart==='assets' && assetSeries.point" class="point" :style="{left:assetSeries.point.x/3+'%',top:`calc(${assetSeries.point.y/80} * var(--plot-height))`}"/>
          <div v-if="tablet" class="axis">
            <span>{{ r.start }}</span><span>{{ r.end }}</span>
          </div>
          <div v-else class="axis">
            <button v-for="tick in axisTicks" :key="tick.date"
              :style="{ left: (chart==='assets' || lineChart ? tick.x : tick.barX) * 100 + '%' }"
              @click="chart==='assets' ? (assetDate = tick.date) : (selected = tick.date)">
              <span>{{ tick.label }}</span>
            </button>
          </div>
          <div v-if="tablet" class="value">
            {{ selected }} · {{ labels[chart==='assets' ? stock : metric] }}
            <b>{{ selectedValue(chart==='assets' ? stock : metric) }}</b>
          </div>
        </div>
        <label v-if="chart==='assets' && (tablet || expand.exchange)" class="switch"
          >按各日有效汇率折算为 {{ currency
          }}<input type="checkbox" v-model="convert"
        /></label>
        <p v-if="chart==='assets' && (tablet || expand.exchange)">
          资产按所选账本、账户及币种统计，包含期初余额。标签筛选仅作用于收支。
        </p>
      </section>
      <section v-if="chart==='summary' && annualSummary" class="annual-summary-card">
        <AnnualReportSummary :summary="annualSummary" :currency="r.currency" :color="annualColor"
          @toggle-color="annualColor = !annualColor" @share="openSheet('share')" />
      </section>
      <section v-else-if="chart==='summary'">
        <div class="heading">
          <h2><Icon name="layers"/>{{ {month:"月",week:"周",year:"年",custom:"自定义"}[period] }}账单汇总 ({{ currency }})</h2>
          <button :aria-pressed="color" @click="color=!color">{{ tablet || color ? '显示结余颜色' : '不显示结余颜色' }} ⇄</button>
        </div>
        <div class="tablebox">
          <table>
            <thead>
              <tr>
                <th>日期</th>
                <th>支出</th>
                <th>收入</th>
                <th>结余</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in tableDays" :key="d.date">
                <td>{{ tablet ? d.date.slice(5) : dayLabel(d.date) }}</td>
                <td :data-flow="tablet ? 'expense' : undefined">{{ formatReport(d.expense) }}</td>
                <td :data-flow="tablet ? 'income' : undefined">{{ formatReport(d.income) }}</td>
                <td :class="{ loss: color && d.surplus < 0 }">
                  {{ formatReport(d.surplus) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr v-for="avg in [false, true]" :key="String(avg)">
                <th>{{ avg ? "日均" : tablet ? "合计" : "总计" }}</th>
                <td
                  v-for="(v, i) in [r.expense, r.income, r.income - r.expense]"
                  :key="i"
                >
                  {{ formatReport(v / (avg ? r.days.length || 1 : 1)) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div><button v-if="tablet" @click="openSheet('share')">分享预览</button>
        <p :class="{'sr-only':!tablet}">日均按区间全部 {{ r.days.length }} 天计算</p>
      </section>
      <button v-if="chart==='summary' && !annualSummary && !tablet" class="share-report" @click="openSheet('share')">分享当前页面 <Icon name="right" :size="14"/></button>
      </template></div></div>
    </template>
    <dialog v-if="!home" class="metric-drill" ref="drill" :aria-label="drillLabel" @close="resetMetricDrill">
      <div class="heading"><h2>{{ drillLabel }}</h2><button type="button" autofocus @click="closeMetricDrill">返回</button></div>
      <template v-if="currentMetric && r">
        <p>{{ r.start }} 至 {{ r.end }} · {{ r.currency }}</p>
        <p class="metric-drill-total">{{ isMonthSummary(drillLabel) ? '月均支出' : '期间汇总' }} <b>{{ metricMoney(currentMetric.amount) }}</b></p>
        <p v-if="flowWarning" data-report-flow-warning>{{ flowWarning }}</p>
        <template v-if="isMonthSummary(drillLabel)">
          <p>按 {{ annualReportMonths.length }} 个有效月份计算，含已到期的无流水月份。</p>
          <dl class="metric-months">
            <div class="row" v-for="row in annualReportMonths" :key="row.month" :data-report-metric-month="row.month">
              <dt>{{ row.month }}</dt><dd>{{ metricMoney(row.expense) }}</dd>
            </div>
          </dl>
        </template>
        <template v-else>
          <p>明细仅列此范围内可查看、可核实的原流水。</p>
          <component :is="openReceipt ? 'button' : 'div'" :type="openReceipt ? 'button' : undefined" class="row"
            v-for="row in currentMetric.rows" :key="row.event.id" :data-report-metric-event="row.event.id"
            :aria-haspopup="openReceipt ? 'dialog' : undefined" @click="openMetricReceipt(row.event, $event.currentTarget as HTMLElement)">
            <LedgerCategory :event="row.event">
              <small>{{ row.event.date }} {{ billClock(row.event.time) }}</small>
              <TransactionTags :event="row.event" />
            </LedgerCategory><b>{{ metricMoney(row.amount) }}</b>
          </component>
        </template>
      </template>
    </dialog>
    <dialog
      ref="dialog"
      :class="{ 'report-filter': draft }"
      aria-labelledby="report-sheet-title"
      @close="
        draft = null;
        share = false;
      "
      @click="$event.target === dialog && closeSheet()"
    >
      <div class="panel">
        <div class="grab"></div>
        <div class="sheethead">
          <button aria-label="关闭" @click="closeSheet()">
            <Icon name="close" :size="17" />
          </button>
          <h2 id="report-sheet-title" :aria-label="share ? '分享预览' : '统计筛选'">{{ share ? '分享预览' : '筛选' }}</h2>
          <button v-if="draft" @click="applyFilters">完成</button>
        </div>
        <div class="sheetbody" v-if="draft">
          <fieldset v-for="k in ['tags', 'books', 'accounts']" :key="k" :data-filter="k">
            <legend class="sr-only">{{ labels[k] }}</legend>
            <div class="filter-title">
              <button :aria-expanded="!collapsed.has(k)" @click="toggleSection(k)">
                筛选{{ k==='tags' ? '标签' : labels[k] }}<Icon :name="collapsed.has(k)?'right':'down'" :size="16"/>
              </button>
              <span v-if="k==='tags'">匹配规则：任一标签</span>
              <span v-if="k==='books' && selectableBooks.length > 1 && !draft.books.length">全部账本</span>
              <button @click="draft[k]=[]">重置筛选</button>
            </div>
            <template v-if="!collapsed.has(k)">
              <template v-if="k==='tags'">
                <div class="tag-group" v-for="[name,tags] in tagGroups" :key="name">
                  <button :aria-expanded="!collapsed.has('tag:'+name)" @click="toggleSection('tag:'+name)">
                    {{ name }}<Icon :name="collapsed.has('tag:'+name)?'right':'down'" :size="16"/>
                  </button>
                  <div v-if="!collapsed.has('tag:'+name)" class="chips">
                    <label v-for="tag in tags" :key="tag.name">
                      <input type="checkbox" v-model="draft.tags" :value="tag.name"/>
                      <span class="report-tag" :style="tag.colors[0].style">
                        {{ tag.name }}<template v-if="tag.colors.some(c => c.style['--tag-color'] !== tag.colors[0].style['--tag-color'])">
                          <i v-for="c in tag.colors" :key="c.id" class="report-tag-swatch" :title="c.book" :style="c.style" aria-hidden="true"/>
                        </template>
                      </span>
                    </label>
                  </div>
                </div>
                <p v-if="!tagGroups.size">暂无标签</p>
              </template>
              <div v-else class="choices">
                <label v-for="x in choices(k)" :key="x.id">
                  <input type="checkbox" v-model="draft[k]" :value="x.id" :aria-label="x.name"/>
                  <AccountBadge v-if="k==='accounts'" :account="x"/>
                  <i v-else class="book-icon"><Icon name="book" :size="19"/></i>
                  <span>{{ x.name }}<small v-if="k==='accounts'">{{ x.subtype || x.kind }}</small></span>
                </label>
              </div>
            </template>
          </fieldset>
        </div>
        <div class="sheetbody" v-if="share && r">
          <p v-for="k in ['books', 'accounts', 'tags']" :key="k">
            {{ labels[k] }} · {{ scopeNames(k) }}
          </p>
          <p>{{ tablet && period==="month" ? r.start.slice(0,4)+"年"+Number(r.start.slice(5,7))+"月" : r.start+" 至 "+r.end }} · {{ currency }}</p>
          <p v-if="flowWarning" data-report-flow-warning>{{ flowWarning }}</p>
          <AnnualReportSummary v-if="annualSummary" class="annual-preview" preview
            :summary="annualSummary" :currency="r.currency" :color="annualColor" />
          <p v-else>支出 {{ fmt(r.expense) }}　收入 {{ fmt(r.income) }}</p>
          <p>导出内容含当前筛选的{{ annualSummary ? '月度汇总、' : '' }}每日汇总、资产趋势及分类排行。</p>
          <button @click="saveSharedReport">保存报表</button>
        </div>
      </div>
    </dialog>
  </div>
</template>
<style scoped>
.reports {
  font-family:
    -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif;
  color: var(--text, #f4f4f4);
  color-scheme: inherit;
  font-variant-numeric: tabular-nums;
}
.reports [data-report-flow-warning] { color: var(--muted); font-size: 13px; line-height: 1.5; }
.reports section:not(.report-metric-group),
.totals article,
.balance {
  background: var(--card, #1c1c1c);
  border: 0;
  border-radius: 20px;
  padding: 16px;
  margin: 12px 0;
}
.reports button,
.reports select,
.reports input[type="date"] {
  border: 0;
  border-radius: 20px;
  color: var(--blue, #55b0f9);
  background: var(--cell, #232323);
  font: inherit;
  font-size: 14px;
  min-height: 36px;
  padding: 6px 12px;
}
.reports :focus-visible {
  outline: 2px solid var(--blue, #55b0f9);
  outline-offset: 2px;
}
.controls,
.heading,
.period,
.segments,
.sheethead,
.balance,
.axis,
.switch,
.filter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.controls {
  margin: 12px 0;
}
.segments {
  background: var(--cell, #232323);
  border-radius: 12px;
  padding: 3px;
  gap: 2px;
}
.segments button {
  flex: 1;
  min-width: 46px;
  border-radius: 9px;
  min-height: 30px;
  background: transparent;
  color: var(--muted, #999);
}
.segments button[aria-pressed="true"] {
  background: light-dark(var(--blue), #414143);
  color: light-dark(white, var(--text));
  font-weight: 600;
}
.filter svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  fill: none;
}
.indicator {
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
}
.period {
  justify-content: center;
  margin: 12px 0;
  font-size: 14px;
}
.period button,
.sheethead button:first-child {
  width: 36px;
  padding: 0;
  font-size: 23px;
}
.totals,
.details {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.totals article,
.balance {
  margin: 0;
}
.totals span,
.details span,
.axis,
.value,
.reports p,
.balance span,
.reports legend {
  color: var(--muted, #999);
  font-size: 13px;
}
.totals strong {
  display: block;
  font-size: clamp(22px, 6vw, 32px);
  overflow-wrap: anywhere;
  margin-top: 6px;
}
.expense strong { color:var(--expense-ink) }

.loss {
  color: var(--coral, #de6d5b);
}
.income strong {
  color: var(--income-ink);
}
.balance {
  margin-top: 8px;
  padding: 10px 16px;
}
.reports h2 {
  font-size: 18px;
  margin: 0;
  letter-spacing: 0;
}
.heading {
  flex-wrap: wrap;
}
.category-level span { display: inline-block; }
@media (prefers-reduced-motion: no-preference) {
  .category-level span { animation: category-level-in 140ms ease-out; }
  .rank-expand svg { transition: transform 140ms ease-out; }
  @keyframes category-level-in { from { opacity: .45; transform: translateY(2px); } }
}
.rank {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  --rank-chevron: 36px;
  align-items: center;
}
.rank .rank-main {
  --symbol-size: 36px;
  display: grid;
  grid-template-columns: var(--symbol-size) minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  padding: 8px 0;
  background: transparent;
  color: inherit;
  text-align: start;
  border-radius: 8px;
}
.rank-main:has(> .rank-link-icon) { grid-template-columns: var(--symbol-size) minmax(0, 1fr) var(--rank-chevron); column-gap: 0; }
.rank-main:has(> .rank-link-icon) .rank-body { margin-inline-start: 10px; }
.rank-link-icon { color: var(--muted); justify-self: center; }
.rank-expand, .rank-main:is(button), .rank-detail:is(button) { cursor: pointer; }
.rank button.rank-expand { border-radius: 8px; color: var(--muted); padding: 0; width: var(--rank-chevron); min-height: 44px; display: grid; place-items: center; background: transparent; }
.rank-expand[aria-expanded="true"] svg { transform: rotate(90deg); }
.rank-details { margin: 0 0 8px min(30px, 5vw); display: grid; gap: 4px; }
.rank-item .rank-detail {
  --symbol-size: 24px;
  display: grid;
  grid-template-columns: var(--symbol-size) minmax(0,1fr) auto;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 10px;
  background: light-dark(var(--cell), #292929);
  color: var(--text);
  text-align: start;
  font-size: 12px;
}
.rank-detail-dot { justify-self: center; width: 5px; height: 5px; border-radius: 50%; background: var(--muted); }
.rank-detail-name { overflow-wrap: anywhere; }
.rank-detail-value { display: flex; flex-wrap: wrap; justify-content: end; align-items: baseline; column-gap: 5px; max-width: min(42vw, 160px); overflow-wrap: anywhere; }
.rank-detail-share { color: var(--muted); font-size: 10px; }
.rank-body { display: grid; gap: 4px; min-width: 0; }
.rank-head, .rank-under { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ranklabel {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: baseline;
  gap: 4px;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.ranklabel b { min-width: 0; }
.rank-share { color: var(--muted); font-size: 12px; white-space: nowrap; }
.rank-amount { display: flex; align-items: baseline; justify-content: flex-end; flex-wrap: wrap; gap: 4px; min-width: 0; max-width: 65%; text-align: end; }
.rank-money { font-family: var(--amount-font, inherit); font-weight: 500; line-height: 1.25; overflow-wrap: anywhere; }
.rank-count { margin-inline-start: auto; font-size: 11px; line-height: 16px; color: var(--muted); white-space: nowrap; }
.rank-delta {
  box-sizing: border-box;
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  color: light-dark(#8d272c, #ff9396);
  background: light-dark(#e847511c, #fc60632b);
  padding: 1px 4px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.rank-delta[data-direction="down"] {
  color: light-dark(#1d6844, #88d8aa);
  background: light-dark(#3eaa6d20, #54b9842c);
}
.track {
  display: block;
  flex: 1;
  min-width: 0;
  background: var(--cell, #232323);
  border-radius: 99px;
  height: 4px;
  overflow: hidden;
}
.track i {
  display: block;
  border-radius: inherit;
  height: 100%;
  background: var(--rank);
}
.details {
  margin-top: 12px;
}
.details div {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--cell, #232323);
}
.details b {
  display: block;
  font-size: 16px;
}
.chart {
  margin: 16px 0;
}
.chart > svg {
  width: 100%;
  height: auto;
  display: block;
  margin-top: 12px;
  cursor: crosshair;
}
.axis {
  font-size: 11px;
}
.value {
  text-align: center;
  margin-top: 6px;
}
.value b {
  color: var(--text, #eee);
}
.switch {
  padding: 10px 0;
  font-size: 14px;
}
.switch input {
  appearance: none;
  width: 40px;
  height: 24px;
  min-height: 0;
  padding: 2px;
  border: 0;
  background: light-dark(var(--line), #444);
  border-radius: 20px;
}
.switch input:checked {
  background: var(--switch, #67cd67);
}
.switch input:before {
  content: "";
  display: block;
  background: white;
  border-radius: 50%;
  width: 20px;
  height: 20px;
}
.switch input:checked:before {
  transform: translateX(16px);
}
.reports p {
  margin: 10px 0 0;
}
.tablebox {
  overflow-x: auto;
}
.reports table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.reports td,
.reports th {
  text-align: right;
  padding: 8px 3px;
  border: 0;
  border-bottom: 1px solid var(--line, #292929);
  white-space: nowrap;
}
.reports th {
  color: var(--muted, #999);
}
.reports tr > :first-child {
  text-align: left;
}
.reports dialog {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 560px);
  max-width: 100%;
  margin: 0 auto;
  max-height: 88dvh;
  border: 0;
  border-radius: 24px 24px 0 0;
  padding: 0;
  color: inherit;
  background: var(--card, #1c1c1c);
  overflow: hidden;
}
.reports .metric-drill {
  padding: 16px;
  overflow-y: auto;
}
.metric-drill .heading {
  position: sticky;
  top: -16px;
  background: var(--card);
}
.metric-drill-total b { color: var(--text); }
.metric-drill button.row { width: 100%; text-align: start; background: transparent; }
.metric-drill button.row:active { background: var(--cell); }
.metric-months dd { margin-inline-start: 0; }
.reports dialog::backdrop {
  background: #000a;
}
.panel {
  display: flex;
  flex-direction: column;
  max-height: 88dvh;
}
.grab {
  width: 36px;
  height: 5px;
  background: light-dark(var(--line), #565656);
  border-radius: 4px;
  margin: 8px auto;
}
.sheethead {
  display: grid;
  grid-template-columns: 48px 1fr 48px;
  text-align: center;
  padding: 0 16px 12px;
}
.sheethead button:last-child {
  padding: 0;
  background: transparent;
}
.sheetbody {
  overflow: auto;
  padding: 4px 16px max(24px, env(safe-area-inset-bottom));
}
.annual-preview { margin-block: 15px 12px; }
.reports fieldset {
  min-width: 0;
  border: 0;
  margin: 0 0 14px;
  padding: 0;
}
.reports .report-filter, .report-filter .panel {
  height: min(81dvh, calc(100dvh - env(safe-area-inset-top)));
  background: var(--bg);
  border-radius: 32px 32px 0 0;
}
.reports .report-filter::backdrop { background: #0005; }
.report-filter .grab { flex: none; height: 3px; margin: 7px auto 1px; background: light-dark(#666, #ccc); }
.report-filter .sheethead { padding: 0 12px; flex: none; }
.report-filter .sheethead h2, .report-filter .sheethead button { font-size: 16px; font-weight: 500; }
.report-filter .sheethead button { min-height: 40px; width: auto; background: transparent; }
.report-filter .sheethead button:first-child { color: var(--text); display: grid; place-items: center; width: 40px; }
.report-filter .sheetbody { padding: 0 12px max(24px,env(safe-area-inset-bottom)); overscroll-behavior: contain; }
.report-filter fieldset { margin: 0 0 8px; }
.filter-title, .tag-group > button, .filter-title button:first-child { display: flex; align-items: center; }
.filter-title { min-height: 40px; gap: 8px; color: var(--muted); margin-bottom: 1px; }
.filter-title > span, .filter-title button:last-child {
  font-size: 13px; color: inherit; background: var(--cell); padding: 4px 6px; border-radius: 10px; min-height: 26px;
}
.filter-title button:first-child, .tag-group > button {
  color: inherit; background: none; font-size: 16px; margin-right: auto; padding: 0 3px;
}
.tag-group, .choices { border-radius: 19px; background: var(--card); }
.tag-group { padding: 0 10px 10px; }
.tag-group + .tag-group { margin-top: 10px; }
.tag-group > button { width: 100%; justify-content: space-between; padding-left: 8px; font-size: 13px; }
.tag-group > button svg { color: var(--muted); }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sheetbody label { position: relative; display: flex; align-items: center; cursor: pointer; margin: 0; max-width: 100%; }
.sheetbody label input { position: absolute; opacity: 0; width: 1px; height: 1px; min-height: 0; padding: 0; }
.sheetbody label:has(:focus-visible) { outline: 2px solid var(--blue); outline-offset: -2px; }
.chips span {
  padding: 6px 10px; border-radius: 10px; background: var(--cell); font-size: 14px;
  overflow-wrap: anywhere; line-height: 20px; color: var(--tag-ink);
}
.chips :checked + span { outline: 2px solid currentColor; outline-offset: -2px; }
.report-tag-swatch { display: inline-block; margin-inline-start: 4px; width: 7px; height: 7px; border-radius: 50%; background: var(--tag-ink); }
.choices label { min-height: 60px; padding: 6px 16px; gap: 10px; }
.choices label + label::before { content:""; position:absolute; inset:0 0 auto 16px; border-top:1px solid var(--line); }
.choices .account-badge, .book-icon { width: 35px; height: 35px; flex: none; }
.book-icon { display: grid; place-items: center; border-radius: 50%; background: #ffc433; color: white; }
.choices label > span:last-child { overflow-wrap:anywhere; }
.choices label::after {
  content:""; margin-left:auto; flex:none; box-sizing:border-box; width:19px; height:19px;
  border:1px solid var(--muted); border-radius:50%;
}
.choices label:has(:checked)::after {
  content:"✓"; text-align:center; line-height:17px; color:white; font-size:13px; background:var(--blue); border-color:transparent;
}
@media (max-width: 360px) {
  .filter-title { gap: 4px; flex-wrap: wrap; }
  .filter-title button:first-child { font-size: 14px; }
  .filter-title > span, .filter-title button:last-child { padding-inline: 4px; font-size: 11px; }
}
.range-fields{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:10px 0}
.range-fields label{display:grid;gap:4px}
@media not all and (min-width: 960px) and (orientation: landscape) {
  .controls .segments, .controls .segments button { border-radius: 20px; }
  .period { gap: 4px; margin: 12px -2px; }
  .period b { flex: 1; text-align: center; font-size: 15px; font-weight: 400; color: var(--muted); }
  .period button { display: grid; place-items: center; background: transparent; }
  .period button svg { width: 24px; height: 24px; background: #3478f6; color:white; border-radius:50%; fill:none; stroke:currentColor; stroke-width:3; stroke-linecap:round; stroke-linejoin:round; }
  .reports section { padding: 9px 15px 10px; border-radius: 22px; margin-block: 10px; }
  .reports .annual-summary-card { background: light-dark(var(--card), #1c1c1e); }
  .heading { min-height: 22px; gap: 5px; }
  .heading h2 { margin-right: auto; font-size: 15px; display: flex; align-items: center; font-weight: 500; }
  .heading h2 svg { width: 16px; height: 16px; margin-right: 8px; border-radius: 5px; color: white; background: #ffce34; padding: 2px; }
  .heading button {
    display: inline-flex; align-items: center; justify-content: center; font-size: 12px; border-radius: 7px; min-height: 21px;
    padding: 2px 5px; color: var(--muted); background: light-dark(var(--cell), #292929); position:relative;
  }
  .heading button::before { content: ""; position: absolute; inset: -7px 0; }
  .heading button[aria-expanded] { background: transparent; padding: 0; width: 24px; }
  .heading button[aria-pressed=true] { background: light-dark(#e0e5eb, #303030); }
  .heading button svg { width: 17px; height: 17px; }
  .heading:has(> small) h2 { margin-right: 4px; }
  .heading small { font-size: 10px; margin-right: auto; }

  .chart .segments { margin: 0 auto; width: max-content; padding: 2px; border-radius: 18px; background:light-dark(var(--cell),#29282d); }
  .chart .segments button { font-size: 11px; min-width: 46px; min-height: 26px; border-radius: 15px; padding: 3px 8px; color:var(--text); }
  .rank { --rank-chevron: 32px; }
  .rank .rank-main { --symbol-size: 35px; min-height: 64px; }
  .rank-item + .rank-item { border-top: 1px solid var(--line); }
  .track { flex: 0 1 195px; background: light-dark(var(--line), #38383c); height: 6px; }
  .chart {
    display: flex; flex-direction: column; align-items: center; margin: 0; padding: 41px 3px 0; position: relative;
    --plot-height: 208px;
  }
  .chart .segments { order: 1; margin-top: 10px; }
  .chart > svg { width: 100%; height: var(--plot-height); overflow: visible; margin-top: -10px; margin-bottom: -30px; }
  .chart .axis { position: relative; width: 100%; height: 1lh; font-size: 12px; }
  .chart .axis button {
    position: absolute; transform: translateX(-50%); white-space: nowrap; padding: 0; min-height: 100%;
    background: transparent; color: inherit; font: inherit;
  }
  .date-value {
    position: absolute; top: 9px; display: flex; align-items: center; gap: 2px; font-size: 12px;
    margin: 0; padding: 4px 8px; background: light-dark(var(--cell), #212121); border-radius: 12px;
  }
  .date-value svg { flex: none; color: var(--muted); }
  .date-value input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
  .date-value input::-webkit-calendar-picker-indicator { position: absolute; inset: 0; width: 100%; height: 100%; padding:0; margin:0; }
  .date-value:has(input:focus-visible) { outline:2px solid var(--blue); }
  .asset-trend .chart { --plot-height: 167px; margin-inline: 54px 11px; padding-inline: 0; }
  .asset-trend .chart > svg { margin: 0; }
  .asset-trend .segments { position:relative; left:-21px; }
  .y-axis { position:absolute; top:41px; height:var(--plot-height); right:calc(100% + 3px); color:var(--muted); font-size:10px; }
  .y-axis span { position:absolute; right:0; transform:translateY(-50%); white-space:nowrap; }
  .point { position:absolute; width:10px; height:10px; transform: translate(-50%, -50%); border-radius:50%; border:2px solid #ffbf22; background:var(--card); pointer-events:none; }
  .asset-trend .chart .point { margin-top: 41px; }
  .tablebox { margin: 11px 2px 0; padding: 0 3px 6px; }
  .reports table { font-size: 13px; }
  .reports th, .reports td { text-align:center; border-bottom:0; padding: 8px 3px; }
  .reports th { font-weight: 500; color: var(--text); }
  .reports thead { border-bottom:1px solid var(--line); font-size:14px; }
  .reports tr > :first-child { text-align:center; }
  .reports tfoot { display:table-row-group; }
  .reports tbody { display:table-footer-group; }
  .reports .share-report { background:none; display:flex; margin:12px auto 0; align-items:center; gap:2px; font-size:13px; }
}
@media (max-width:360px) {
  .heading { flex-wrap:wrap; }
  .heading h2 { font-size:14px; }
  .heading button { font-size:11px; padding-inline:3px; }
  .chart .axis { font-size:10px; }
}
.category-heading { gap: 5px 8px; }
.category-heading h2 {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 auto 0 0;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  color: light-dark(var(--text), #f7f7f7);
}
.category-heading h2 svg {
  box-sizing: border-box;
  flex: none;
  width: 17px;
  height: 17px;
  padding: 2px;
  margin: 0;
  border-radius: 4px;
  color: white;
  background: #ffce34;
}
.category-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: end;
  align-items: center;
  gap: 5px;
  margin-inline-start: auto;
}
.category-heading .category-actions > button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  border-radius: 7px;
  min-height: 24px;
  padding: 2px 7px;
  color: light-dark(var(--text), #efefef);
  background: light-dark(var(--cell), #303030);
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
}
.category-heading .category-actions > button::before { content: ""; position: absolute; inset: -4px 0; }
.category-heading .category-actions > .category-compare[aria-pressed="false"] { color: var(--muted); }
.category-tabs {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  inline-size: 80px;
  block-size: 30px;
  margin: 0 auto 4px;
  padding: 2px;
  gap: 2px;
  border-radius: 16px;
  background: light-dark(var(--cell), #29282d);
}
.category-tabs button {
  min-width: 0;
  min-height: 0;
  block-size: 100%;
  border-radius: 14px;
  padding: 0;
  font-size: 11px;
  background: transparent;
  color: var(--text);
}
.category-tabs button[aria-pressed="true"] { background: #555459; color: white; }
@media (max-width: 600px) {
  .annual-summary-card { margin-inline: 2px; }
}
</style>
