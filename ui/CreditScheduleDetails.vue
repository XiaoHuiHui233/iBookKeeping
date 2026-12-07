<script setup lang="ts">
import { computed } from "vue";
import { accountCreditProfile } from "./assetPreferences";
import { creditScheduleLabels } from "./creditSchedule";
import type { Row } from "./store";

const props = defineProps<{account: Row; cycle?: Row; money: (value: number) => string}>();
const profile = computed(() => accountCreditProfile(props.account));
const fields = computed(() => props.account.accountDisplay ?? {});
const labels = computed(() => creditScheduleLabels(fields.value));
</script>

<template>
  <template v-if="profile === 'revolving'">
    <p v-if="labels.statement">账单日 {{ labels.statement }}</p>
    <p v-if="labels.repayment">还款日期 {{ labels.repayment }}</p>
    <p v-if="cycle">本期账单 {{ money(cycle.total) }} · {{ cycle.start }} 至 {{ cycle.end }}</p>
  </template>
  <template v-if="profile === 'loan'">
    <p v-if="fields.firstRepaymentDate">首次还款日 {{ fields.firstRepaymentDate }}</p>
    <p v-if="fields.loanTotalPeriods">已还 {{ fields.loanPaidPeriods ?? '未记录' }} / {{ fields.loanTotalPeriods }} 期</p>
    <p v-else-if="fields.loanTerm">原贷款期 {{ fields.loanTerm }}</p>
    <p v-if="fields.loanRate">年利率 {{ fields.loanRate }}<template v-if="!String(fields.loanRate).endsWith('%')">%</template></p>
    <p v-if="fields.repaymentMethod">还款方式 {{ fields.repaymentMethod }}</p>
  </template>
  <p v-if="fields.reminderTime">提醒时间（仅记录） {{ fields.reminderTime }}</p>
</template>
