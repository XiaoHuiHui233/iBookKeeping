<script setup lang="ts">
import CurrencyFlag from "./CurrencyFlag.vue";
import { currencyRows,useQuotes } from "./currencyCatalog";
import { currencies, fxPrefs, today } from "./store";
import { useRulePicker } from "./useRulePicker";
const props = defineProps<{ value: string; locked: boolean; owner:number; date?:string }>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
const { rows:quotes,error }=useQuotes(()=>props.owner,()=>fxPrefs.value.base,()=>props.date || today());
const rows=currencyRows(()=>[...new Set([...currencies.value,...(props.value?[props.value]:[])])],quotes);
</script>
<template>
  <dialog
    ref="panel"
    class="rule-field-sheet currency-sheet"
    aria-label="选择货币"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <div class="field-bar">
      <button aria-label="关闭" @click="dismiss">×</button
      ><strong>选择货币</strong>
    </div>
    <p v-if="error" role="alert">{{ error }}</p><p>汇率根据本位币显示</p>
    <div class="currency-list">
      <button
        v-for="r in rows"
        :key="r.code"
        :title="r.provenance"
        :aria-description="r.provenance"
        :aria-pressed="r.code === value"
        :disabled="locked && r.code !== value"
        @click="
          emit('confirm', r.code);
          dismiss();
        "
      >
        <CurrencyFlag :code="r.code" /><span
          >{{ r.name }}<span v-if="r.custom" class="custom-rate">自定义</span><small>{{ r.code }} ({{ r.symbol }}){{ locked && r.code !== value ? " · 账户币种不符" : "" }}</small></span
        ><span class="quote"
          >{{ r.rate }}</span
        >
      </button>
    </div>
  </dialog>
</template>
