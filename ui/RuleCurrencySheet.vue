<script setup lang="ts">
import { ref } from "vue";
import CurrencyFlag from "./CurrencyFlag.vue";
import { currencyRows,useQuotes } from "./currencyCatalog";
import { currencies, fxPrefs, today } from "./store";
import FieldSheet from "./surfaces/FieldSheet.vue";
const props = defineProps<{
  value: string;
  locked: boolean;
  owner: number;
  date?: string;
  inline?: boolean;
  validate?: (code: string) => string;
}>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const { rows:quotes,error }=useQuotes(()=>props.owner,()=>fxPrefs.value.base,()=>props.date || today());
const rows=currencyRows(()=>[...new Set([...currencies.value,...(props.value?[props.value]:[])])],quotes);
const selectionError = ref("");
function select(code: string, dismiss: () => void) {
  selectionError.value = props.validate?.(code) || "";
  if (selectionError.value) return;
  emit("confirm", code);
  dismiss();
}
</script>
<template>
  <FieldSheet class="currency-sheet" :inline="inline" title="选择货币" @close="emit('close')" v-slot="{ dismiss }">
    <p v-if="error" role="alert">{{ error }}</p><p>汇率根据本位币显示</p>
    <p v-if="selectionError" role="alert">{{ selectionError }}</p>
    <div class="currency-list">
      <button
        v-for="r in rows"
        :key="r.code"
        :title="r.provenance"
        :aria-description="r.provenance"
        :aria-pressed="r.code === value"
        :disabled="locked && r.code !== value"
        type="button" @click="select(r.code, dismiss)"
      >
        <CurrencyFlag :code="r.code" /><span
          >{{ r.name }}<span v-if="r.custom" class="custom-rate">自定义</span><small>{{ r.code }} ({{ r.symbol }}){{ locked && r.code !== value ? " · 账户币种不符" : "" }}</small></span
        ><span class="quote"
          >{{ r.rate }}</span
        >
      </button>
    </div>
  </FieldSheet>
</template>
