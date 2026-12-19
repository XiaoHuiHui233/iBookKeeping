<script setup lang="ts">
import { computed } from "vue";
import { names, type Row } from "./store";
import { eventCategoryLabel, categoryOperation } from "./categoryCatalog";
import LedgerEventSymbol from "./LedgerEventSymbol.vue";
const props = defineProps<{ event: Row; noteFirst?:boolean; systemIcon?:string }>();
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
  <LedgerEventSymbol :event="event" :system-icon="systemIcon" fallback />
  <span class="grow">{{ noteFirst ? event.note : title }}<slot :title="title" /></span>
</template>
