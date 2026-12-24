<script setup lang="ts">
import { computed } from "vue";
import Icon from "./Icon.vue";
import type { AnnualSummary } from "./reportPeriods";

const props = defineProps<{ summary: AnnualSummary; currency: string; color: boolean; preview?: boolean }>();
defineEmits<{ toggleColor: []; share: [] }>();
const fields = ["expense", "income", "surplus"] as const;
const rows = computed(() => [
  { key: "total", title: "总计", amounts: props.summary.total },
  { key: "average", title: "月均", amounts: props.summary.average },
  ...props.summary.months.map(row => ({ key: row.month, title: `${Number(row.month.slice(5, 7))}月`, amounts: row })),
]);
const formatter = computed(() => new Intl.NumberFormat("zh-CN", {
  style: "currency", currency: props.currency, currencyDisplay: "narrowSymbol",
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}));
const full = (cents: number | undefined) => cents === undefined ? "—" : formatter.value.format(cents / 100);
const display = (cents: number | undefined) => cents !== undefined && Math.abs(cents) >= 10_000_000
  ? formatter.value.format(cents / 1_000_000) + "万" : full(cents);
function balanceTone(cents: number | undefined) {
  return props.color && cents ? cents < 0 ? "negative" : "positive" : undefined;
}
</script>

<template>
  <div class="annual-summary">
    <header class="annual-heading">
      <h2 class="annual-title"><span class="annual-icon" aria-hidden="true"><Icon name="layers" :size="12"/></span>年账单汇总 ({{ currency }})</h2>
      <button v-if="!preview" type="button" class="annual-color" :aria-pressed="color" @click="$emit('toggleColor')">
        {{ color ? '显示结余颜色' : '不显示结余颜色' }} ⇄
      </button>
    </header>
    <div class="annual-grid">
      <table :aria-label="`年账单汇总 (${currency})`">
        <colgroup><col class="annual-month-col"/><col span="3"/></colgroup>
        <thead><tr><th scope="col">日期</th><th scope="col">支出</th><th scope="col">收入</th><th scope="col">结余</th></tr></thead>
        <tbody>
          <tr v-for="row in rows" :key="row.key" :class="{ 'annual-key-row': row.key === 'total' || row.key === 'average' }">
            <th scope="row">{{ row.title }}</th>
            <td v-for="field in fields" :key="field" :data-balance-tone="field === 'surplus' ? balanceTone(row.amounts?.[field]) : undefined">
              <span :title="full(row.amounts?.[field])">{{ display(row.amounts?.[field]) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="!preview" type="button" class="annual-share" @click="$emit('share')">
      分享当前页面 <Icon name="right" :size="14" aria-hidden="true"/>
    </button>
  </div>
</template>

<style scoped>
.annual-summary { min-width: 0; color: var(--text, #f5f5f6); }
.annual-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; margin: 0 0 8px; }
.annual-heading .annual-title { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 15px; font-weight: 600; }
.annual-icon { display: inline-grid; place-items: center; flex: 0 0 16px; height: 16px; color: white; background: #ffca2e; border-radius: 5px; }
.annual-heading .annual-icon svg { width: 12px; height: 12px; margin: 0; padding: 0; background: transparent; }
.annual-heading .annual-color { margin-inline-start: auto; min-height: 30px; padding: 2px 6px; border-radius: 7px; color: var(--muted); background: light-dark(var(--cell), #29292b); font-size: 12px; }
.annual-grid { container-type: inline-size; overflow: hidden; border-radius: 12px; background: light-dark(var(--cell, #f1f1f4), #242426); }
.annual-grid table { width: 100%; table-layout: fixed; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 12px; font-size: clamp(10px, 3.85cqw, 13px); }
.annual-month-col { width: 16%; }
.annual-grid th, .annual-grid td { height: 35px; padding: 0 3px; text-align: center; white-space: nowrap; }
.annual-grid th { font-weight: 500; }
.annual-grid thead { border-bottom: 1px solid light-dark(var(--line), #3a3a3c); }
.annual-grid thead th { font-weight: 700; }
.annual-key-row { font-weight: 600; }
.annual-grid td > span { display: block; overflow: hidden; text-overflow: ellipsis; }
.annual-grid [data-balance-tone="negative"] { color: light-dark(#bc3528, #ff7062); }
.annual-grid [data-balance-tone="positive"] { color: light-dark(#197447, #6dd59b); }
.annual-summary .annual-share { display: flex; align-items: center; gap: 3px; justify-content: center; width: max-content; max-width: 100%; margin: 5px auto 0; min-height: 40px; color: var(--blue, #55b0f9); background: transparent; font-size: 13px; }
.annual-summary button:focus-visible { outline: 2px solid var(--blue, #55b0f9); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .annual-grid td { transition: color 120ms ease-out; }
}
</style>
