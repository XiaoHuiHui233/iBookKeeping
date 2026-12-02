<script setup lang="ts">
import { ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import LedgerCategory from "./LedgerCategory.vue";
import { billClock, month, timePrefs, type Row } from "./store";

defineProps<{
  account: Row;
  flows: Record<string, { event: Row; delta: number; balance: number }[]>;
  display: (amount: number, currency: string) => string;
  credit?: Row;
  compact?: boolean;
  editable?: boolean;
  repay?: boolean;
  showSigns: boolean;
}>();
const emit = defineEmits<{ edit: []; adjust: []; repayment: [] }>();
const summary = ref<HTMLElement>();
defineExpose({ focusTitle: () => summary.value?.focus({ preventScroll: true }) });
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
    <button v-if="repay" @click="emit('repayment')">本期还款</button>
    <button v-if="editable" @click="emit('edit')">编辑账户</button>
    <button @click="emit('adjust')">调整余额</button>
  </section>
  <section v-for="(rows,m,index) in flows" :key="m"><details :open="index===0"><summary>{{ m }} · {{ rows.length }} 笔
    <small>流入 {{ display(rows.reduce((n,row)=>n+Math.max(row.delta,0),0),account.currency) }} · 流出 {{ display(rows.reduce((n,row)=>n-Math.min(row.delta,0),0),account.currency) }}</small></summary>
    <template v-for="(row,i) in rows" :key="row.event.id">
      <h3 v-if="!i || rows[i-1].event.date!==row.event.date">{{ row.event.date }}</h3>
      <div class="row"><LedgerCategory :event="row.event"><small>{{ billClock(row.event.time) || (timePrefs.billTime ? "—" : "") }}</small></LedgerCategory><b>{{ showSigns && row.delta>0 ? '+' : '' }}{{ display(row.delta, account.currency) }}<small>余额 {{ display(row.balance, account.currency) }} {{ account.currency }}</small></b></div>
    </template>
  </details></section>
</template>
