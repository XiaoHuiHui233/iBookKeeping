<script setup lang="ts">
import { monthAnchor } from "./ledgerRange";
import { billClock, timePrefs } from "./store";
import { billVisible } from "./assetPreferences";
import { catalog as tagCatalog, sections as tagSections, tagColor } from "./tagCatalog";
import { eventsInReport, metricTotal, reportMetrics, claimLabels, flowLabels } from "./reportMetrics";
import {catalog, categoryLabel, categoryOperation, type Category} from "./categoryCatalog";
import SystemSymbol from "./SystemSymbol.vue";
import { prefs as devicePrefs } from "./deviceAppearance";
import CategorySymbol from "./CategorySymbol.vue";
import LedgerCategory from "./LedgerCategory.vue";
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
const props = defineProps<{home?: boolean}>();
const selectedAnchor = monthAnchor(month.value, timePrefs.value.monthStart);
const date = ref(month.value === today().slice(0,7) && today() >= selectedAnchor ? today() : selectedAnchor),
  period = ref("month"),
  filters = ref<Record<string, any[]>>({ books: book.value ? [book.value] : [], accounts: [], tags: [] }),
  draft = ref<typeof filters.value | null>(null),
  r = ref<Row>(),
  metric = ref("expense"),
  stock = ref("net"),
  selected = ref(""),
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
const metricRows = computed(() => reportMetrics(scopedEvents.value, s.claims));
const moneyFormat = computed(() => new Intl.NumberFormat("zh-CN", {style:"currency",currency:currency.value}));
const fmt = (n: number) => formatAmount(n, currency.value);
const money = (cents: number | null) => cents === null ? "—" : moneyFormat.value.format(cents / 100);
const drill = ref<HTMLDialogElement>();
const drillLabel = ref("");
function showRows(label: string) {
  drillLabel.value = label;
  drill.value?.showModal();
}
const lineChart = ref(false);
const compareRanks = ref(false);
const previous = ref<Row>();
watch([r, compareRanks], async ([report, enabled], _, onCleanup) => {
  previous.value = undefined;
  if (!enabled || !report) return;
  let active = true;
  onCleanup(() => { active = false; });
  const preceding = new Date(report.start+"T12:00:00Z");
  preceding.setUTCDate(preceding.getUTCDate()-1);
  try {
    const result = await api("report",{...report.scope,period:period.value,start:report.previousStart,end:report.previousEnd,date:preceding.toISOString().slice(0,10),currency:currency.value,convert:convert.value});
    if (active) previous.value = result;
  } catch (e) { if (active) error.value=String(e); }
});
const categoryMetric = ref("expense");
const hierarchy = ref(tablet.value ? "root" : "leaf");
type Rank = { label: string; path: string; row?: Category; systemIcon?: string; amount: number };
function scopedRanks(report?: Row) {
  const result = new Map<string, Rank>();
  if (!report) return result;
  function add(bookId: number, operation: string, fullPath: string, amount: number) {
    const rows = catalog(bookId, operation);
    const path = hierarchy.value === "root" ? (rows[fullPath] ? rows[fullPath].parent || fullPath : fullPath.split("/")[0]) : fullPath;
    const id = JSON.stringify([bookId, operation, path]);
    const systemIcon = operation === "" ? ({"手续费":"手续费","房贷利息":"利息支出"} as Record<string,string>)[path] : undefined;
    const rank = result.get(id) ?? {label: categoryLabel(rows, path), path, row: rows[path], systemIcon, amount: 0};
    rank.amount += amount;
    result.set(id, rank);
  }
  if (report.categoryTotals) {
    for (const item of report.categoryTotals) {
      if (item.metric === categoryMetric.value) add(item.book, item.operation, item.path, item.amount);
    }
  } else if (categoryMetric.value === "income") {
    for (const event of eventsInReport(visibleBills.value, report)) {
      if (event.income) add(event.book, categoryOperation(event.kind), event.categoryPath || event.category || "其他", event.income);
    }
  } else {
    // Legacy report responses aggregate across the requested books.
    const books = report.scope?.books ?? [];
    const totals: Record<string, number> = (hierarchy.value === "root" ? report.rootRanks : report.ranks) ?? {};
    for (const [path, amount] of Object.entries(totals)) add(books.length === 1 ? books[0] : 0, "expense", path, amount);
  }
  return result;
}
const rankRows = computed(() => scopedRanks(r.value));
const previousRows = computed(() => scopedRanks(previous.value));
const rankLabel = (id: string) => rankRows.value.get(id)?.label;
const ranks = computed(() => [...rankRows.value]
  .map(([id, rank]): [string, number] => [id, rank.amount])
  .sort((a, b) => b[1] - a[1]));
function pick(e: MouseEvent) {
  const el = e.currentTarget as SVGSVGElement,
    rect = el.getBoundingClientRect();
  const i = Math.round(
    ((e.clientX - rect.left) / rect.width) * (r.value!.days.length - 1),
  );
  selected.value =
    r.value!.days[Math.max(0, Math.min(i, r.value!.days.length - 1))].date;
}
const colors = ["#e27673", "#eead68", "#679fce", "#8ebeaa", "#a494c9"];
const segmentColors = computed(() => new Map(
  ranks.value.filter(([, amount]) => amount > 0)
    .map(([id], index) => [id, colors[index % colors.length]]),
));
const rankColor = (id: string) => segmentColors.value.get(id) ?? "var(--muted)";
const positiveTotal = computed(() => ranks.value.reduce((n,[,v]) => n+Math.max(0,v),0));
const callouts = computed(() => {
  let offset = 0;
  return ranks.value.filter(([,v]) => v>0).map(([name,value]) => {
    const fraction = value / positiveTotal.value;
    const angle = (offset + fraction / 2) * Math.PI * 2;
    offset += fraction;
    const x = 170 + Math.sin(angle)*114, y = 123-Math.cos(angle)*114;
    const side = x < 170 ? -1 : 1;
    const end = 170 + side*139;
    return {name,percent:Math.round(100*fraction)+"%",x,y,end,side,color:rankColor(name)};
  }).slice(0,5);
});
const ring = computed(() => {
  let pos = 0;
  const sum = ranks.value.reduce((a, x) => a + Math.max(0, x[1]), 0);
  return sum
    ? "conic-gradient(" +
        ranks.value
          .filter((x) => x[1] > 0)
          .map((x) => {
            let start = pos;
            pos += (100 * x[1]) / sum;
            return rankColor(x[0]) + " " + start + "% " + pos + "%";
          })
          .join(",") +
        ")"
    : "var(--cell, #232323)";
});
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
          (i * 300) / Math.max(1, values.length - 1) +
          "," +
          (70 - (65 * (n - min)) / (max - min)),
    )
    .join(" ");
}
function selectedValue(key: string) {
  const day = r.value?.days.find((d: Row) => d.date === selected.value);
  if (!day) return "—";
  return day[key] === null
    ? "缺少 " + day.missing.join("、") + " 汇率"
    : fmt(day[key]);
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
  share.value = kind === "share";
  draft.value =
    kind === "filters" ? JSON.parse(JSON.stringify(filters.value)) : null;
  dialog.value?.showModal();
}
function closeSheet() {
  dialog.value?.close();
}
function applyFilters() {
  if (draft.value) filters.value = draft.value;
  closeSheet();
}
const filterTags = computed(() => {
  const books = draft.value?.books || [];
  const tags = new Map<string,string>();
  for (const b of s.books) {
    if (books.length && !books.includes(b.id)) continue;
    for (const group of tagSections(tagCatalog(b.id),draft.value?.tags)) {
      for (const tag of group.tags) if (!tags.has(tag.name)) tags.set(tag.name,tagColor(tag));
    }
  }
  return tags;
});
function choices(k: string) {
  if (k==="accounts") {
    const books=draft.value?.books ?? [];
    return s.accounts.filter(a=>!a.placeholder && (a.assetBook==null || !books.length || books.includes(a.assetBook)));
  }
  return k === "tags" ? Array.from(filterTags.value.keys(),name=>({id:name,name})) : k === "books" ? selectableBooks.value : s.accounts;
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
const area = computed(() =>
  chartPath(stock.value)
    .split(/(?=M)/)
    .map((segment) => {
      const points = Array.from(segment.matchAll(/[ML]([\d.]+),/g));
      return points.length
        ? segment +
            " L" +
            points[points.length - 1][1] +
            ",75 L" +
            points[0][1] +
            ",75 Z"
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
          <Icon name="filter" :size="17" />
          筛选<span
            v-if="Object.values(filters).some((a) => a.length)"
            class="indicator"
          ></span>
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
          <Icon name="back" :size="16" /></button
        ><b>{{ tablet && period==="month" ? r.start.slice(0,4)+"年"+Number(r.start.slice(5,7))+"月" : r.start+" 至 "+r.end }}</b
        ><button v-if="period!=='custom'" aria-label="下期" @click="move(1)">
          <Icon name="back" style="transform: rotate(180deg)" :size="16" />
        </button>
      </div>
      <p v-if="!home && !visibleCharts.length">所有图表已隐藏，可在统计设置中开启。</p>
      <div class="report-columns"><div class="report-column" v-for="(column,index) in columns" :key="index">
      <template v-for="chart in column" :key="chart">
      <template v-if="chart==='balance'">
        <section class="report-summary">
          <h2><Icon name="coins"/>收支统计</h2>
          <div v-if="tablet" class="details">
            <div v-for="[label,value] in [['支出',r.expense],['收入',r.income],['结余',r.income-r.expense],['日均支出',r.expense/r.days.length],['退款',r.components.refund],['退款收入',r.components.refundIncome],['优惠',r.components.discount],['手续费',r.components.fee]]" :key="label">
              <span>{{ label }}</span>
              <b :data-flow="label==='收入'?'income':label==='支出'?'expense':undefined">{{ money(value) }}</b>
            </div>
          </div>
          <div v-else class="details totals metric-grid">
            <article v-for="key in ['expense', 'income']" :key="key" :class="key">
              <span>{{ labels[key] }} · {{ currency }}</span>
              <strong>{{ fmt(r[key]) }}</strong>
            </article>
            <div v-for="[name, n] in [
              ['期间结余', r.income - r.expense],
              ['上期支出', r.previousExpense],
              ['支出变化', r.expense - r.previousExpense],
              ['优惠', r.components.discount],
              ['手续费', r.components.fee],
              ['退款冲减', r.components.refund],
              ['退款收入', r.components.refundIncome],
              ['报销实际到账', r.receipts],
            ]" :key="name">
              <span>{{ name }}</span><b>{{ fmt(n) }}</b>
            </div>
          </div>
        </section>
        <p v-if="!r.matched">当前期间和筛选条件无匹配流水</p>
      </template>
      <section v-if="chart==='category'">
        <div class="heading">
          <h2><Icon v-if="tablet" name="pie"/>{{ tablet ? labels[categoryMetric]+"分类详情" : "分类详情" }}</h2>
          <button v-if="tablet && categoryMetric==='expense'" :aria-pressed="compareRanks" @click="compareRanks=!compareRanks">{{ compareRanks ? "隐藏环比金额" : "显示环比金额" }} ⇄</button>
          <select v-model="hierarchy" aria-label="分类层级">
            <option value="leaf">明细分类</option>
            <option value="root">一级分类</option>
          </select>
        </div>
        <div class="ring-wrap"><div class="donut" :style="{ background: ring }">
          <div>
            <span>总{{ labels[categoryMetric] }}</span><b>{{ fmt(r[categoryMetric]) }}</b><small v-if="tablet">{{ currency }}</small>
          </div>
        </div>
        <svg v-if="tablet" class="ring-lines" viewBox="0 0 340 246" aria-hidden="true"><g v-for="c in callouts"><polyline :points="c.x+','+c.y+' '+(c.end-c.side*8)+','+(c.y-5)+' '+c.end+','+(c.y-5)" fill="none" :stroke="c.color"/><text :x="c.end+c.side*2" :y="c.y" :text-anchor="c.side>0?'start':'end'">{{ c.percent }}</text></g></svg></div>
        <div v-if="tablet" class="category-legend"><span v-for="c in callouts" :style="{'--rank':c.color}">{{ rankLabel(c.name) }}</span></div>
        <div v-if="tablet" class="segments category-tabs"><button v-for="k in ['expense','income']" :aria-pressed="categoryMetric===k" @click="categoryMetric=k">{{ labels[k] }}</button></div>
        <div
          v-for="([name, n], i) in ranks"
          :key="name"
          class="rank"
          :style="{ '--rank': rankColor(name) }"
        >
          <CategorySymbol v-if="rankRows.get(name)?.row" :style="devicePrefs.icons==='跟随饼图颜色' ? {backgroundColor:rankColor(name)} : undefined" :row="rankRows.get(name)?.row" :path="rankRows.get(name)!.path" /><SystemSymbol v-else-if="rankRows.get(name)?.systemIcon" :name="rankRows.get(name)!.systemIcon!" :style="devicePrefs.icons==='跟随饼图颜色' ? {backgroundColor:rankColor(name)} : undefined" /><span v-else class="badge">{{ i + 1 }}</span>
          <div>
            <div class="ranklabel">
              <b>{{ rankLabel(name) }}</b
              ><b>{{ fmt(n) }}<small v-if="tablet && positiveTotal"> · {{ (100*n/positiveTotal).toFixed(1) }}%</small></b>
            </div>
            <small v-if="tablet && compareRanks && previous && categoryMetric==='expense'">环比 {{ fmt(n-(previousRows.get(name)?.amount ?? 0)) }} {{ currency }}</small>
            <div class="track">
              <i
                :style="{
                  width: (Math.max(0, n) / (ranks[0][1] || 1)) * 100 + '%',
                }"
              ></i>
            </div>
          </div>
        </div>
        <p v-if="!ranks.length">所选范围没有分类{{ labels[categoryMetric] }}</p>
      </section>
      <section v-if="chart==='claims' || chart==='flow'">
        <h2><Icon :name="chart==='claims' ? 'coins' : 'transfer'"/>{{ charts[chart] }}</h2>
        <div class="details metric-grid">
          <component v-for="label in (chart==='claims' ? claimLabels : flowLabels)" :key="label" :is="metricRows[label].length ? 'button' : 'div'" @click="metricRows[label].length && showRows(label)">
            <span>{{ label }}</span><b>{{ money(metricTotal(label,metricRows[label])) }}</b>
            <Icon v-if="metricRows[label].length" name="right" :size="16"/>
          </component>
        </div>
      </section>
      <section v-if="chart==='spending' || chart==='assets'">
        <div class="heading">
          <h2><Icon v-if="tablet" name="trend"/>{{ tablet ? (chart==='assets' ? '净资产趋势图' : labels[metric]+'统计图') : (chart==='assets' ? '净资产趋势' : '每日趋势') }}</h2>
          <button v-if="tablet && chart==='spending'" aria-label="切换图表类型" :aria-pressed="lineChart" @click="lineChart=!lineChart"><Icon :name="lineChart?'trend':'bars'"/></button>
          <input
            type="date"
            aria-label="查看日期"
            v-model="selected"
            :min="r.start"
            :max="r.end"
          />
        </div>
        <div
          class="chart"
        >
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
          <svg
            viewBox="0 0 300 80" :preserveAspectRatio="tablet ? 'none' : 'xMidYMid meet'"
            role="img"
            :aria-label="labels[chart==='assets' ? stock : metric] + '每日趋势'"
            @click="pick"
          >
            <path
              d="M0 5H300 M0 39H300 M0 74H300"
              fill="none"
              stroke="var(--line)"
              stroke-dasharray="2 3"
            />
            <template v-if="chart==='assets'">
              <path :d="area" fill="#f6bf4821" />
              <path
                :d="chartPath(stock)"
                fill="none"
                stroke="#f6bf48"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
              />
            </template>
            <path v-else-if="tablet && lineChart" :d="chartPath(metric)" fill="none" stroke="var(--blue)" stroke-width="2" vector-effect="non-scaling-stroke"/>
            <rect
              v-else
              v-for="(bar, i) in bars"
              :key="i"
              v-bind="bar"
              :fill="
                metric === 'expense'
                  ? 'var(--expense-ink)'
                  : metric === 'income'
                    ? 'var(--income-ink)'
                    : '#55b0f9'
              "
            />
          </svg>
          <div class="axis">
            <span>{{ r.start }}</span><span>{{ r.end }}</span>
          </div>
          <div class="value">
            {{ selected }} · {{ labels[chart==='assets' ? stock : metric] }}
            <b>{{ selectedValue(chart==='assets' ? stock : metric) }}</b>
          </div>
        </div>
        <label v-if="chart==='assets'" class="switch"
          >按各日有效汇率折算为 {{ currency
          }}<input type="checkbox" v-model="convert"
        /></label>
        <p v-if="chart==='assets'">
          资产按所选账本、账户及币种统计，包含期初余额。标签筛选仅作用于收支。
        </p>
      </section>
      <section v-if="chart==='summary'">
        <div class="heading">
          <h2><Icon v-if="tablet" name="layers"/>{{ tablet ? ({month:"月",week:"周",year:"年",custom:"自定义"}[period]+"账单汇总 ("+currency+")") : "每日汇总" }}</h2>
          <button v-if="tablet" :aria-pressed="color" @click="color=!color">显示结余颜色 ⇄</button><button v-else @click="openSheet('share')">分享预览</button>
        </div>
        <label v-if="!tablet" class="switch"
          >突出负结余<input type="checkbox" v-model="color"
        /></label>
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
              <tr v-for="d in detailDays" :key="d.date">
                <td>{{ d.date.slice(5) }}</td>
                <td data-flow="expense">{{ fmt(d.expense) }}</td>
                <td data-flow="income">{{ fmt(d.income) }}</td>
                <td :class="{ loss: color && d.surplus < 0 }">
                  {{ fmt(d.surplus) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr v-for="avg in [false, true]" :key="String(avg)">
                <th>{{ avg ? "日均" : "合计" }}</th>
                <td
                  v-for="(v, i) in [r.expense, r.income, r.income - r.expense]"
                  :key="i"
                >
                  {{ fmt(v / (avg ? r.days.length : 1)) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div><button v-if="tablet" @click="openSheet('share')">分享预览</button>
        <p>日均按区间全部 {{ r.days.length }} 天计算</p>
      </section></template></div></div>
    </template>
    <dialog class="metric-drill" ref="drill" :aria-label="drillLabel">
      <div class="heading"><h2>{{ drillLabel }}</h2><button @click="drill?.close()">关闭</button></div>
      <div class="row" v-for="row in metricRows[drillLabel]" :key="row.event.id">
        <LedgerCategory :event="row.event"><small>{{ row.event.date }} {{ billClock(row.event.time) }}</small></LedgerCategory><b>{{ money(row.amount) }}</b>
      </div>
    </dialog>
    <dialog
      ref="dialog"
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
          <h2 id="report-sheet-title">{{ share ? "分享预览" : "统计筛选" }}</h2>
          <button v-if="draft" @click="applyFilters">完成</button>
        </div>
        <div class="sheetbody" v-if="draft">
          <fieldset v-for="k in ['tags', 'books', 'accounts']" :key="k">
            <legend>{{ labels[k] }}</legend>
            <div :class="k === 'tags' ? 'chips' : 'choices'">
              <label
                ><input
                  type="checkbox"
                  :checked="!draft[k].length"
                  @change="draft[k] = []"
                /><span>全部</span></label
              ><label v-for="x in choices(k)" :key="x.id ?? x"
                ><input
                  type="checkbox"
                  v-model="draft[k]"
                  :value="x.id ?? x"
                /><span :style="k==='tags'?{color:filterTags.get(x.name)}:undefined">{{ x.name ?? x }}</span></label
              >
            </div>
          </fieldset>
        </div>
        <div class="sheetbody" v-if="share && r">
          <p v-for="k in ['books', 'accounts', 'tags']" :key="k">
            {{ labels[k] }} · {{ scopeNames(k) }}
          </p>
          <p>{{ tablet && period==="month" ? r.start.slice(0,4)+"年"+Number(r.start.slice(5,7))+"月" : r.start+" 至 "+r.end }} · {{ currency }}</p>
          <p>支出 {{ fmt(r.expense) }}　收入 {{ fmt(r.income) }}</p>
          <p>导出内容含当前筛选的每日汇总、资产趋势及分类排行。</p>
          <button
            @click="
              download(r, '期间报表.json');
              closeSheet();
            "
          >
            保存报表
          </button>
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
.reports section,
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
.ranklabel,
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
.donut span,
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
.donut {
  --diameter: 148px;
  width: var(--diameter);
  height: var(--diameter);
  flex: none;
  border-radius: 50%;
  padding: 19px;
  margin: 18px auto 20px;
}
.donut div {
  border-radius: 50%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  background: var(--card, #1c1c1c);
}
.donut b {
  max-width: 84%;
  font-size: 16px;
  overflow-wrap: anywhere;
  text-align: center;
}
.rank {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 11px;
  align-items: center;
  padding: 8px 0;
}
.badge {
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--rank);
  color: #161616;
  font-size: 13px;
  font-weight: 700;
  width: 26px;
  height: 26px;
}
.ranklabel {
  flex-wrap: wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.track {
  background: var(--cell, #232323);
  border-radius: 4px;
  height: 4px;
  margin-top: 6px;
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
.chart svg {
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
.reports fieldset {
  min-width: 0;
  border: 0;
  margin: 0 0 14px;
  padding: 0;
}
.reports legend {
  padding: 4px 0 7px;
}
.chips,
.choices {
  display: flex;
  gap: 8px;
}
.chips {
  flex-wrap: wrap;
}
.choices {
  flex-direction: column;
  gap: 0;
  border-radius: 15px;
  overflow: hidden;
  background: var(--cell, #232323);
}
.sheetbody label {
  position: relative;
  display: flex;
  align-items: center;
  cursor: pointer;
  margin: 0;
}
.sheetbody label input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.sheetbody label span {
  font-size: 15px;
}
.chips span {
  padding: 6px 13px;
  border-radius: 18px;
  background: var(--cell, #232323);
}
.chips :checked + span {
  background: #273d50;
  color: var(--blue, #55b0f9);
}
.choices span {
  width: 100%;
  padding: 11px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.choices label + label {
  border-top: 1px solid var(--line, #292929);
}
.choices span:after {
  content: "";
  border: 1px solid #555;
  border-radius: 50%;
  width: 17px;
  height: 17px;
}
.choices :checked + span:after {
  content: "✓";
  text-align: center;
  font-size: 12px;
  color: light-dark(var(--text), white);
  background: var(--blue, #55b0f9);
  border-color: transparent;
}
.sheetbody input:focus-visible + span {
  outline: 2px solid var(--blue, #55b0f9);
  outline-offset: -2px;
}
.range-fields{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:10px 0}
.range-fields label{display:grid;gap:4px}
</style>
