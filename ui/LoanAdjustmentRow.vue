<script setup lang="ts">
import { adjustmentTitles, type LoanAdjustment } from "./loanPlan";

defineProps<{ adjustment: LoanAdjustment; money: (amount: number | null) => string }>();
</script>

<template>
  <article class="loan-adjustment-row">
    <div>
      <strong>{{ adjustmentTitles[adjustment.kind] }}</strong>
      <small>{{ adjustment.date }}<template v-if="adjustment.period != null"> · 对应第 {{ adjustment.period }} 期</template> · 不计流入流出</small>
      <small v-if="adjustment.rateAfter != null">年利率
        <template v-if="adjustment.rateBefore != null">{{ adjustment.rateBefore }}% → </template>{{ adjustment.rateAfter }}%</small>
      <small v-if="adjustment.balanceBefore != null || adjustment.balanceAfter != null">
        欠款 {{ money(adjustment.balanceBefore ?? null) }} → {{ money(adjustment.balanceAfter ?? null) }}
      </small>
      <small v-if="adjustment.principal != null || adjustment.interest != null">
        本金 {{ money(adjustment.principal ?? null) }} · 利息 {{ money(adjustment.interest ?? null) }}
      </small>
    </div>
    <b v-if="adjustment.principal != null && adjustment.interest != null">{{ money(adjustment.principal + adjustment.interest) }}</b>
  </article>
</template>

<style scoped>
.loan-adjustment-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
.loan-adjustment-row small { display: block; color: var(--muted); margin-top: 2px; }
.loan-adjustment-row b { color: var(--muted); font-variant-numeric: tabular-nums; }
</style>
