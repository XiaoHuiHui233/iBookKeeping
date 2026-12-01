<script setup lang="ts">
import { ref } from "vue";
import RuleCurrencySheet from "./RuleCurrencySheet.vue";
import { currencyLabel } from "./currencyCatalog";

defineProps<{ modelValue: string; choices: string[]; label: string }>();
const emit = defineEmits<{ "update:modelValue": [code: string] }>();
const open = ref(false);
function show(event: MouseEvent) {
  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
  open.value = true;
}
</script>

<template>
  <button type="button" :aria-label="label" aria-haspopup="dialog" @click="show">
    {{ modelValue ? currencyLabel(modelValue) : "请选择货币" }}
  </button>
  <Teleport to="body">
    <RuleCurrencySheet v-if="open" :value="modelValue" :choices="choices" searchable
      @confirm="emit('update:modelValue', $event)" @close="open = false" />
  </Teleport>
</template>
