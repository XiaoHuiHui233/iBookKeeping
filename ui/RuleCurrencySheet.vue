<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import CurrencyFlag from "./CurrencyFlag.vue";
import { currencyRows, useQuotes, type Quote } from "./currencyCatalog";
import { currencies, fxPrefs, today } from "./store";
import { randomUUID } from "./uuid";
import { ownCurrencyHistory, releaseCurrencyHistory, isCurrencyReturn, outsideDialog, showPickerModal } from "./surfaces/dialog";
const props = defineProps<{
  value: string;
  locked?: boolean;
  choices?: string[];
  searchable?: boolean;
  busy?: boolean;
  hint?: string;
  status?: string;
  suppliedQuotes?: Record<string, Quote>;
  metadata?: (row: ReturnType<typeof currencyRows>["value"][number]) => string;
  saveChoice?: (code: string) => Promise<boolean>;
  owner?: number;
  date?: string;
  validate?: (code: string) => string;
}>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const { rows: fetched, error } = useQuotes(() => props.suppliedQuotes ? 0 : props.owner || 0,
  () => fxPrefs.value.base, () => props.date || today());
const catalog = currencyRows(() => props.choices ?? [...new Set([...currencies.value, ...(props.value ? [props.value] : [])])],
  computed(() => props.suppliedQuotes ?? fetched.value));
const query = ref("");
const rows = computed(() => catalog.value.filter(row =>
  [row.code, row.name, row.symbol].join(" ").toLowerCase().includes(query.value.trim().toLowerCase())));
const selectionError = ref("");
const panel = ref<HTMLDialogElement>();
let opener: HTMLElement | null;
let closing = false;
const token = randomUUID();
function closePanel() {
  panel.value?.close();
  emit("close");
  opener?.focus({ preventScroll: true });
}
function back(event: PopStateEvent) {
  if (!isCurrencyReturn(event)) return;
  if (props.busy) {
    ownCurrencyHistory(token);
    return;
  }
  closePanel();
}
function dismiss() {
  if (closing || props.busy) return;
  closing = true;
  if (history.state?.currencyPicker === token) history.back();
  else closePanel();
}
onMounted(() => {
  opener = document.activeElement as HTMLElement;
  ownCurrencyHistory(token);
  window.addEventListener("popstate", back, true);
  showPickerModal(panel.value);
});
onBeforeUnmount(() => {
  closing = true;
  releaseCurrencyHistory(token);
  window.removeEventListener("popstate", back, true);
});
async function select(code: string) {
  if (closing || props.busy) return;
  selectionError.value = props.validate?.(code) || "";
  if (selectionError.value || (props.saveChoice && !await props.saveChoice(code))) return;
  if (closing) return;
  emit("confirm", code);
  dismiss();
}
</script>
<template>
  <dialog ref="panel" class="rule-field-sheet currency-sheet debit-field-sheet" aria-label="选择货币"
    @cancel.stop.prevent="dismiss" @keydown.esc.stop.prevent="dismiss" @click.stop="outsideDialog($event) && dismiss()">
    <div class="field-bar"><button type="button" aria-label="关闭" @click="dismiss">×</button><strong>选择货币</strong></div>
    <input v-if="searchable" type="search" v-model="query" aria-label="搜索货币" placeholder="搜索货币" />
    <p v-if="status || error" role="alert">{{ status || error }}</p>
    <p v-if="hint || owner || suppliedQuotes">{{ hint || '汇率根据本位币显示' }}</p>
    <p v-if="selectionError" role="alert">{{ selectionError }}</p>
    <div class="currency-list">
      <button
        v-for="r in rows"
        :key="r.code"
        :title="metadata?.(r) || r.provenance"
        :aria-description="metadata?.(r) || r.provenance"
        :aria-pressed="r.code === value"
        :disabled="busy || (locked && r.code !== value)"
        type="button" @click="select(r.code)"
      >
        <CurrencyFlag :code="r.code" /><span
          >{{ r.name }}<span v-if="r.custom" class="custom-rate">自定义</span><small>{{ r.code }} ({{ r.symbol }}){{ locked && r.code !== value ? " · 账户币种不符" : "" }}</small></span
        ><span v-if="owner || suppliedQuotes" class="quote"
          >{{ r.rate }}</span
        >
      </button>
    </div>
  </dialog>
</template>

<style src="./rule-field-sheets.css"></style>
