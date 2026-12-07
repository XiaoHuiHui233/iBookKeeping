<script setup lang="ts">
import { computed } from "vue";
import type { Row } from "./store";

const props = defineProps<{ event: Row }>();
const labels = computed(() => {
  // Provenance comes from the server's posting labels. The statistics flag
  // belongs to this bill, not its rule, account or budget settings.
  const result = new Set<string>(props.event.postingLabels ?? []);
  if (props.event.excludeStats) result.add("不计收支");
  else result.delete("不计收支");
  return [...result];
});
</script>

<template>
  <small v-if="labels.length" class="posting-labels">
    <span v-for="label in labels" :key="label" class="posting-label">{{ label }}</span>
  </small>
</template>
