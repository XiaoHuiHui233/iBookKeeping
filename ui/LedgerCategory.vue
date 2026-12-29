<script setup lang="ts">
import { computed } from "vue";
import { names, type Row } from "./store";
import { eventCategoryLabel, categoryOperation } from "./categoryCatalog";
import LedgerEventSymbol from "./LedgerEventSymbol.vue";
import Icon from "./Icon.vue";
import type { CreditPostingTone } from "./creditGroupDetail";
import { benefitParentId, transferBenefit } from "./transferBenefitPosting";
const props = defineProps<{ event: Row; noteFirst?:boolean; systemIcon?:string; creditTone?:CreditPostingTone }>();
const nativeTransfer = computed(() => !!transferBenefit(props.event) || benefitParentId(props.event) !== undefined);
const operation = computed(() => categoryOperation(props.event.kind));
const path = computed(
  () => props.event.categoryPath ?? props.event.category ?? "",
);
const title = computed(() => {
  if (props.event.isReimbursementReceipt) return "报销入账";
  if (props.event.operationLabel) return props.event.operationLabel;
  if (["transfer", "repayment"].includes(props.event.kind)) return "转账";
  if (operation.value)
    return eventCategoryLabel(props.event) || names[props.event.kind];
  const kind = names[props.event.kind] || props.event.kind;
  return path.value && !["其他", "期初余额", kind].includes(path.value)
    ? eventCategoryLabel(props.event) + " · " + kind
    : kind;
});
</script>
<template>
  <span v-if="creditTone && creditTone !== 'expense' && !nativeTransfer" class="credit-posting-symbol" :data-tone="creditTone" aria-hidden="true">
    <Icon :name="creditTone === 'benefit' ? 'gift' : creditTone === 'income' ? 'income' : event.kind === 'adjust' ? 'coins' : 'transfer'" :size="21" />
  </span>
  <LedgerEventSymbol v-else :event="event" :system-icon="systemIcon" :credit-expense="creditTone === 'expense'" fallback />
  <span class="grow"><slot name="heading" :title="title">{{ noteFirst ? event.note : title }}</slot><slot :title="title" /></span>
</template>

<style scoped>
.credit-posting-symbol {
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  border-radius: 50%;
  background: #d39a23;
  color: #fff;
}
.credit-posting-symbol[data-tone=benefit], .credit-posting-symbol[data-tone=income] { background: #529d60; }
</style>
