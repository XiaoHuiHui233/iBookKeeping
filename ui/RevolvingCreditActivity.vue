<script setup lang="ts">
import { computed, ref } from "vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import { calendarMonthRange, groupPeriods, type CreditActivityRow } from "./creditGroupDetail";
import { statementMonth, type RevolvingStatement, type CreditMinor } from "./revolvingCredit";

const props = defineProps<{
  rows: CreditActivityRow[]; asOf: string; statements?: Record<string, RevolvingStatement>;
  money: (n: CreditMinor | bigint | undefined) => string;
  blocked?: boolean; archived?: boolean;
}>();
const emit = defineEmits<{ transaction: [id: number, trigger: HTMLButtonElement] }>();
const groups = computed(() => groupPeriods(props.rows, props.statements));
const expanded = ref(new Map<string, boolean>());
const isOpen = (key: string, index: number) => expanded.value.get(key) ?? index === 0;
function toggle(key: string, index: number, event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== isOpen(key, index)) expanded.value.set(key, open);
}
const alternate = ref(false);
const showDebt = computed(() => props.archived ? alternate.value : !alternate.value);
function dayHeading(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `${date.slice(5)} 星期${"日一二三四五六"[day]}`;
}
</script>

<template>
  <p v-if="!groups.size" class="revolving-empty" role="status">暂无交易</p>
  <button v-else type="button" class="revolving-mode" aria-label="切换逐笔欠款或余额" :aria-pressed="showDebt"
    @click="alternate = !alternate">逐笔{{ showDebt ? '欠款' : '余额' }} ⇄</button>
  <details v-for="([key, group], index) in groups" :key="key" class="revolving-period"
    :data-statement-date="group.statement?.statementDate" :open="isOpen(key, index)" @toggle="toggle(key, index, $event)">
    <summary class="revolving-period-heading">
      <span class="revolving-period-main"><strong>{{ statementMonth(key) }}{{ group.statement ? '账单' : '' }}</strong>
        <small>{{ group.statement ? `${group.statement.start} 至 ${group.statement.end}` : calendarMonthRange(group.date) }}</small>
        <small v-if="group.statement">{{ group.statement.statementDate > asOf ? '未出账' : '账单金额' }} {{ money(group.statement.total) }}</small>
      </span>
      <span class="revolving-period-totals">
        <span class="account-flow-out">流出 {{ money(group.outgoing) }}</span>
        <span class="account-flow-in">流入 {{ money(group.incoming) }}</span>
      </span>
    </summary>
    <details v-for="[date, day] in group.days" :key="date" class="revolving-posting-day" open>
      <summary><span>{{ dayHeading(date) }}</span><span class="revolving-day-totals"><span class="account-flow-out">流出 {{ money(day.outgoing) }}</span><span class="account-flow-in">流入 {{ money(day.incoming) }}</span></span></summary>
      <AccountPostingRow v-for="row in day.rows" :key="row.event.id" v-bind="row.posting" :disabled="blocked || row.posting.disabled"
        :balance-title="showDebt ? '欠款' : '余额'" :balance="showDebt ? row.debt : row.posting.balance"
        @transaction="(id, trigger) => emit('transaction', id, trigger)" />
    </details>
  </details>
</template>

<style scoped>
.revolving-mode { display:block; margin: 0 0 8px auto; padding:0 10px; min-height:32px; font-size:12px; border-radius:99px; }
.revolving-period { margin-block: 0 10px; background: var(--detail-card, var(--card)); border-radius: 17px; }
.revolving-period-heading { display:flex; justify-content:space-between; gap:8px; padding:12px 14px; list-style:none; overflow-wrap:anywhere; cursor:pointer; }
.revolving-period-heading::-webkit-details-marker { display:none; }
.revolving-period-main { display:grid; gap:3px; }
.revolving-period-main strong::after { content:' ▸'; color:var(--muted); }
.revolving-period[open] > .revolving-period-heading .revolving-period-main strong::after { content:' ▾'; }
.revolving-period-main small, .revolving-posting-day > summary { color:var(--muted); font-size:12px; }
.revolving-period-totals { display:grid; align-content:start; gap:3px; text-align:end; font-size:12px; }
.revolving-posting-day { margin:0; padding:5px 14px; border-top:1px solid var(--detail-line, var(--line)); }
.revolving-posting-day > summary { padding-block:5px; cursor:pointer; overflow-wrap:anywhere; }
.revolving-day-totals { display:inline-flex; justify-content:flex-end; flex-wrap:wrap; gap:3px 10px; float:inline-end; }
.revolving-empty { margin:30px 0; color:var(--muted); text-align:center; }
.account-flow-out { color:light-dark(#aa332a, #ff756b); }
.account-flow-in { color:light-dark(#237543, #72d69c); }
</style>
