<script setup lang="ts">
import { computed } from "vue";
import { eventSystemIcon } from "./eventSystemIcon";
import { names, type Row } from "./store";
import { catalog, eventCategoryLabel, categoryOperation } from "./categoryCatalog";
import CategorySymbol from "./CategorySymbol.vue";
import SystemSymbol from "./SystemSymbol.vue";
import Icon from "./Icon.vue";
const props = defineProps<{ event: Row; noteFirst?:boolean; systemIcon?:string }>();
const operation = computed(() => categoryOperation(props.event.kind));
const path = computed(
  () => props.event.categoryPath ?? props.event.category ?? "",
);
const rows = computed(() => catalog(props.event.book, operation.value));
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
const flowIcon = computed(() => props.systemIcon ?? eventSystemIcon(props.event));
</script>
<template>
  <SystemSymbol v-if="flowIcon" :name="flowIcon" />
  <CategorySymbol v-else-if="operation" :row="rows[path]" :path="path" />
  <span v-else class="badge"
    ><Icon
      :name="
        ['transfer', 'repayment'].includes(event.kind) ? 'transfer' : 'receipt'
      "
  /></span>
  <span class="grow">{{ noteFirst ? event.note : title }}<slot :title="title" /></span>
</template>
