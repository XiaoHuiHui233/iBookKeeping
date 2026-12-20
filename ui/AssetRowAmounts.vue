<script setup lang="ts">
defineProps<{
  balance?: string;
  currency: string;
  money: (amount: number, currency: string) => string;
  available?: number | null;
  availableText?: string;
  availableTitle?: string;
  availableObserved?: boolean;
  loan?: boolean;
  loanTotal?: number;
  masked?: boolean;
}>();
</script>

<template>
  <span class="asset-amount-lines">
    <span v-if="balance !== undefined" class="asset-row-balance">{{ masked ? '••••' : balance }}</span>
    <span v-if="!masked && loan" class="asset-row-secondary"
      :title="loanTotal == null ? '暂无已核实本息资料' : undefined">总贷款: {{ loanTotal == null ? '待核对' : money(loanTotal, currency) }}</span>
    <span v-else-if="!masked && (availableText !== undefined || available != null)" class="asset-row-secondary" :title="availableTitle">{{
      `可用额度: ${availableText ?? (available == null ? '' : money(available, currency))}${availableObserved ? '（核对值）' : ''}`
    }}</span>
  </span>
</template>

<style scoped>
.asset-amount-lines {
  display: grid;
  gap: 2px;
  min-width: 0;
  text-align: end;
  overflow-wrap: anywhere;
  font-family: var(--amount-font);
  font-variant-numeric: tabular-nums;
}
.asset-row-balance { font-size: 15px; font-weight: 400; line-height: 20px; word-spacing: -.18em; }
.asset-row-secondary { color: light-dark(var(--muted), #929292); font-size: 11.5px; font-weight: 400; line-height: 16px; }
@media (max-width: 360px) { .asset-row-balance { font-size: 14px; } }
</style>
