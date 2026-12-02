<script setup lang="ts">
import { computed, ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import LedgerCategory from "./LedgerCategory.vue";
import { billClock, month, timePrefs, type Row } from "./store";

type Posting = { event: Row; delta: number; balance: number };
const props = defineProps<{
  account: Row;
  flows: Record<string, Posting[]>;
  display: (amount: number, currency: string) => string;
  credit?: Row;
  compact?: boolean;
  editable?: boolean;
  repay?: boolean;
  daily?: boolean;
  showSigns: boolean;
}>();
const emit = defineEmits<{ edit: []; adjust: [trigger: EventTarget | null]; repayment: [trigger: EventTarget | null] }>();
const summary = ref<HTMLElement>();
defineExpose({ focusTitle: () => summary.value?.focus({ preventScroll: true }) });
const months = computed(() => Object.entries(props.flows).map(([month, rows]) => {
  const days = new Map<string, Posting[]>();
  for (const row of rows) {
    const group = days.get(row.event.date);
    if (group) group.push(row);
    else days.set(row.event.date, [row]);
  }
  return {month, rows, days};
}));
const flowIn = (rows: Posting[]) => props.display(rows.reduce((sum, row) => sum + Math.max(row.delta, 0), 0), props.account.currency);
const flowOut = (rows: Posting[]) => props.display(rows.reduce((sum, row) => sum - Math.min(row.delta, 0), 0), props.account.currency);
</script>

<template>
  <section class="hero"><AccountBadge :account="account" />
    <small :tabindex="compact ? -1 : undefined" ref="summary">{{ account.name }} · 当前余额 · {{ account.currency }}</small>
    <strong>{{ display(account.balance, account.currency) }}</strong>
    <p v-if="account.subtype">{{ account.subtype }} {{ account.accountDisplay?.bank }}</p>
    <p v-if="account.note">{{ account.note }}</p>
    <p v-if="account.accountDisplay?.statementDay">账单日 {{ account.accountDisplay.statementDay }}</p>
    <p v-if="account.accountDisplay?.reminderTime">提醒时间（仅记录） {{ account.accountDisplay.reminderTime }}</p>
    <p v-if="account.accountDisplay?.repaymentDay">还款日期 {{ account.accountDisplay.repaymentDay }}</p>
    <p v-if="compact && credit">欠款 {{ display(credit.debt, account.currency) }} · {{ month }} 账单 {{ display(credit.statement, account.currency) }}</p>
    <p v-if="credit?.available != null">可用额度 {{ display(credit.available, account.currency) }}</p>
    <p v-if="account.accountDisplay?.loanRate">利率 {{ account.accountDisplay.loanRate }}</p>
    <p v-if="account.accountDisplay?.repaymentMethod">还款方式 {{ account.accountDisplay.repaymentMethod }}</p>
    <p v-if="account.accountDisplay?.loanTerm">贷款期 {{ account.accountDisplay.loanTerm }}</p>
    <button v-if="repay" @click="emit('repayment', $event.currentTarget)">本期还款</button>
    <button v-if="editable" @click="emit('edit')">编辑账户</button>
    <button @click="emit('adjust', $event.currentTarget)">调整余额</button>
  </section>
  <p v-if="!months.length" class="empty" role="status">暂无交易</p>
  <section v-for="({month: period, rows, days}, index) in months" :key="period"><details :open="index===0"><summary>{{ period }} · {{ rows.length }} 笔
    <small>流入 {{ flowIn(rows) }} · 流出 {{ flowOut(rows) }}</small></summary>
    <template v-for="[date, postings] in days" :key="date">
      <h3>{{ date }} <small v-if="daily">流入 {{ flowIn(postings) }} · 流出 {{ flowOut(postings) }}</small></h3>
      <div v-for="row in postings" :key="row.event.id" class="row">
        <LedgerCategory :event="row.event"><small>{{ billClock(row.event.time) || (timePrefs.billTime ? "—" : "") }}</small><small v-if="daily && row.event.note">{{ row.event.note }}</small></LedgerCategory>
        <b>{{ showSigns && row.delta>0 ? '+' : '' }}{{ display(row.delta, account.currency) }}<small>余额 {{ display(row.balance, account.currency) }} {{ account.currency }}</small></b>
      </div>
    </template>
  </details></section>
</template>
