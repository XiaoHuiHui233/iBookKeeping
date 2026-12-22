<script setup lang="ts">
import Icon from "./Icon.vue";
import { calendarMonthRange, type CreditFlowMinor } from "./creditGroupDetail";

const props = defineProps<{
  period: string; range?: [string, string]; bill?: { text: string; issued: boolean };
  incoming: CreditFlowMinor; outgoing: CreditFlowMinor;
  days: { date: string; incoming: CreditFlowMinor; outgoing: CreditFlowMinor }[];
  format: (amount: CreditFlowMinor) => string;
  open: boolean; statementDate?: string; loan?: boolean;
}>();
const emit = defineEmits<{ toggle: [open: boolean] }>();
function toggle(event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== props.open) emit("toggle", open);
}
const monthDay = (iso: string) => `${iso.slice(5, 7)}月${iso.slice(8, 10)}日`;
function dayHeading(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `${date.slice(5)} 星期${"日一二三四五六"[day]}`;
}
const hasFlow = (n: CreditFlowMinor) => n !== 0 && n !== 0n;
</script>

<template>
  <details class="credit-activity-period" :data-statement-date="statementDate" :data-loan="loan || undefined"
    :open="open" @toggle="toggle">
    <summary class="credit-period-heading">
      <span class="credit-period-main">
        <strong>{{ period.slice(0, 4) }}年{{ period.slice(5, 7) }}月</strong>
        <small class="credit-period-chip">{{ (range ?? calendarMonthRange(period)).map(monthDay).join(' - ') }}</small>
        <small v-if="bill" class="credit-period-chip" :title="bill.issued ? '按账期计算，不等同于流水流出合计' : undefined">
          账单金额: {{ bill.text }}<Icon v-if="bill.issued" name="info" :size="12" />
        </small>
      </span>
      <span class="credit-period-totals">
        <span class="credit-flow-out">流出: {{ format(outgoing) }}</span>
        <span class="credit-flow-in">流入: {{ format(incoming) }}</span>
      </span>
      <Icon name="right" :size="14" class="credit-period-chevron" />
    </summary>
    <div class="credit-period-body">
      <section v-for="day in days" :key="day.date" class="credit-activity-day">
        <div class="credit-day-heading">
          <span>{{ dayHeading(day.date) }}</span>
          <span class="credit-day-totals">
            <span v-if="hasFlow(day.outgoing)">流出: {{ format(day.outgoing) }}</span>
            <span v-if="hasFlow(day.incoming)">流入: {{ format(day.incoming) }}</span>
          </span>
        </div>
        <slot name="day" :date="day.date" />
      </section>
    </div>
  </details>
</template>

<style scoped>
.credit-activity-period {
  background: light-dark(var(--detail-card, var(--card)), #1c1c1e);
  border-radius: 17px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.credit-period-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) fit-content(44%) 14px;
  align-items: center;
  gap: 8px;
  min-block-size: 80px;
  padding: 8px 15px;
  border-radius: inherit;
  list-style: none;
  cursor: pointer;
}
[data-loan] > .credit-period-heading { min-block-size: 64px; }
.credit-period-heading::-webkit-details-marker { display: none; }
.credit-period-heading:focus-visible { outline-offset: -3px; }
.credit-period-main, .credit-period-totals { display: grid; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
.credit-period-main strong { line-height: 1.15; font-size: 15px; font-weight: 650; }
.credit-period-chip {
  display: flex;
  align-items: center;
  gap: 3px;
  justify-self: start;
  max-width: 100%;
  padding: 0 5px;
  border: 1px solid light-dark(#dddde3, #404044);
  border-radius: 5px;
  background: light-dark(#f2f2f6, #262626);
  color: var(--detail-quiet, var(--muted));
  font-size: 11px;
  line-height: 1.35;
}
.credit-period-chip :deep(svg) { flex-shrink: 0; }
.credit-period-totals { text-align: end; font-size: 12px; }
.credit-flow-out { color: light-dark(#a33330, #ff7970); }
.credit-flow-in { color: light-dark(#266c44, #79d899); }
.credit-period-chevron { color: var(--muted); transition: transform 160ms ease; }
.credit-activity-period[open] > .credit-period-heading .credit-period-chevron { transform: rotate(90deg); }
.credit-period-body { padding-inline: 15px; }
.credit-activity-period[open] > .credit-period-body { animation: credit-period-open 150ms ease-out; }
@keyframes credit-period-open { from { opacity: .55; } to { opacity: 1; } }
.credit-activity-day { border-block-start: 1px solid var(--detail-line, var(--line)); }
.credit-day-heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 3px 8px; padding-block: 8px 3px; }
.credit-day-heading, .credit-day-totals { color: var(--detail-quiet, var(--muted)); font-size: 12px; overflow-wrap: anywhere; }
.credit-day-totals { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px 8px; margin-inline-start: auto; }
@media (prefers-reduced-motion: reduce) {
  .credit-period-chevron { transition: none; }
  .credit-activity-period[open] > .credit-period-body { animation: none; }
}
</style>