<script setup lang="ts">
import type { RateKind } from "./amount";
import { ref } from "vue";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import { translate as t } from "./settingsMenu";
defineProps<{
  modelValue?: string | number;
  rate?: RateKind;
  signed?: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const open = ref(false);
</script>
<template>
  <button
    class="amount-calculator"
    type="button"
    :disabled="disabled"
    :aria-label="t('金额计算器')"
    aria-haspopup="dialog"
    @click.prevent="
      ($event.currentTarget as HTMLElement).focus({ preventScroll: true });
      open = true;
    "
  >
    ±
  </button>
  <RuleAmountSheet
    v-if="open"
    :value="String(modelValue ?? '')"
    :rate="rate"
    :signed="signed"
    allow-zero
    @confirm="emit('update:modelValue', $event)"
    @close="open = false"
  />
</template>
