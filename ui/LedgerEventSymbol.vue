<script setup lang="ts">
import { computed } from "vue";
import { catalog, categoryOperation } from "./categoryCatalog";
import { eventSystemIcon, postedInstallment } from "./eventSystemIcon";
import { s, type Row } from "./store";
import CategorySymbol from "./CategorySymbol.vue";
import SystemSymbol from "./SystemSymbol.vue";
import Icon from "./Icon.vue";

const props = defineProps<{
  event: Row;
  systemIcon?: string;
  fallback?: boolean;
  automaticOnly?: boolean;
  categoryOnly?: boolean;
  creditExpense?: boolean;
}>();
const palette = {
  expense: { legacy: "#f16554", automatic: "#EF6454" },
  income: { legacy: "#47b891", automatic: "#41C46F" },
};
const path = computed(() => props.event.categoryPath ?? props.event.category ?? "");
const operation = computed(() => categoryOperation(props.event.kind));
const category = computed(() => {
  const rows = catalog(props.event.book, operation.value);
  return path.value && Object.hasOwn(rows, path.value) ? rows[path.value] : undefined;
});
const categorizedPurchase = computed(() => {
  if (props.event.kind !== "installment" || !category.value) return false;
  const { mode, term } = postedInstallment(props.event);
  return mode === "purchase" && term?.interest === 0;
});
const flowIcon = computed(() => props.systemIcon ?? (
  categorizedPurchase.value ? undefined : eventSystemIcon(props.event)
));
const automatic = computed(() => {
  const event = props.event;
  return !flowIcon.value && (categorizedPurchase.value || (
    (event.kind === "expense" || event.kind === "income") &&
    !event.isReimbursementReceipt &&
    (event.rule != null || event.postingLabels?.includes("自动"))
  ));
});
const presentation = computed(() => {
  const row = category.value;
  if (!automatic.value || !row || !operation.value) return row;
  const colors = palette[operation.value];
  // The projected catalog also contains defaults. The saved row, when present,
  // wins even if its color or icon is the same as the old default.
  const saved = s.settings.categoryCatalog?.[props.event.book]?.[operation.value]?.[path.value];
  const color = !saved?.color && (!row.color || row.color.toLowerCase() === colors.legacy)
    ? colors.automatic : row.color;
  const icon = !saved?.icon && operation.value === "income" && path.value === "公积金" && row.icon === "公积金"
    ? "automatic:housing-fund" : row.icon;
  return { ...row, color, icon };
});
</script>

<template>
  <template v-if="!automaticOnly || (automatic && category)">
    <span v-if="creditExpense && !operation" class="credit-expense-symbol" aria-hidden="true"><Icon name="receipt" :size="20" /></span>
    <CategorySymbol v-else-if="creditExpense" :row="category" :path="path" credit-expense />
    <SystemSymbol v-else-if="flowIcon && !categoryOnly" :name="flowIcon" />
    <CategorySymbol v-else-if="operation" :row="presentation" :path="path" />
    <span v-else-if="fallback" class="badge">
      <Icon :name="['transfer', 'repayment'].includes(event.kind) ? 'transfer' : 'receipt'" />
    </span>
  </template>
</template>

<style scoped>
.credit-expense-symbol { display: grid; place-items: center; width: 35px; height: 35px; border-radius: 50%; background: #eb6755; color: #fff; }
</style>
