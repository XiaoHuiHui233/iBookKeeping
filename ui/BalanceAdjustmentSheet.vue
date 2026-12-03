<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { amount } from "./amount";
import { available, catalog, categoryLabel } from "./categoryCatalog";
import { describe } from "./currencyCatalog";
import { editExpression, numericKey } from "./numericInput";
import NumericKeypad from "./NumericKeypad.vue";
import { fractionDigits } from "./store";
import FieldSheet from "./surfaces/FieldSheet.vue";
import { cycleFocus } from "./surfaces/dialog";
import { randomUUID } from "./uuid";

type BalanceBasis = { balance: number; date: string; throughToday: boolean };
type Confirmation = { amount: string; expectedBalance: number; date: string; time: string;
  throughToday: boolean; asEntry: boolean; category?: string };
const props = defineProps<{
  book: number; currency: string; initial: BalanceBasis; masked: boolean; canRecord: boolean;
  confirm: (confirmation: Confirmation, key: string) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const sheet = ref<InstanceType<typeof FieldSheet>>();
const input = ref<HTMLInputElement>();
const basis = ref(props.initial);
const expression = ref("");
const asEntry = ref(false);
const category = ref<{ operation: string; path: string }>();
const saving = ref(false);
const error = ref("");
let active = true;
let retry: { fingerprint: string; data: Confirmation; key: string } | undefined;
onBeforeUnmount(() => { active = false; });

const hint = computed(() => {
  if (props.masked) return "请输入账户当前余额（••••）";
  const balance = BigInt(basis.value.balance);
  const magnitude = balance < 0n ? -balance : balance;
  const cents = magnitude % 100n;
  const decimal = cents || fractionDigits(props.currency) ? `.${String(cents).padStart(2, "0")}` : "";
  const formatted = (magnitude / 100n).toLocaleString("zh-CN") + decimal;
  return `请输入账户当前余额（${balance < 0n ? "-" : ""}${describe(props.currency).symbol}${formatted}）`;
});
function targetAmount() {
  const result = amount(expression.value, true, 2, true, "余额须精确到分");
  if (result.replace(/^-/, "").split(".")[0].length > 12) throw Error("金额最多支持十二位整数");
  if (fractionDigits(props.currency) === 0 && !result.endsWith(".00"))
    throw Error(`${props.currency} 金额须为整数`);
  return result;
}
const operation = computed(() => {
  if (!asEntry.value) return "";
  try {
    const target = Number(targetAmount().replace(".", "")); // At most twelve whole digits and two fractional digits.
    return target > basis.value.balance ? "income" : target < basis.value.balance ? "expense" : "";
  } catch { return ""; }
});
const paths = computed(() => operation.value ? available(props.book, operation.value) : []);
const selectedPath = computed(() => category.value?.operation === operation.value ? category.value?.path ?? "" : "");
const categoryTitle = computed(() => operation.value === "income" ? "收入分类" : "支出分类");

async function press(key: string) {
  const field = input.value;
  if (!field || saving.value || sheet.value?.closing()) return;
  error.value = "";
  const start = field.selectionStart ?? expression.value.length;
  const edited = editExpression(expression.value, key, start, field.selectionEnd ?? start);
  expression.value = edited.value;
  await nextTick();
  if (active && !saving.value) {
    field.focus({ preventScroll: true });
    field.setSelectionRange(edited.caret, edited.caret);
  }
}
function clear() {
  if (saving.value) return;
  expression.value = "";
  category.value = undefined;
  error.value = "";
  input.value?.focus({ preventScroll: true });
}
function keydown(event: KeyboardEvent) {
  cycleFocus(event, sheet.value?.panel);
  if (event.target !== input.value || event.isComposing) return;
  if (event.key === "Enter") {
    event.preventDefault();
    void finish();
  } else {
    const key = numericKey(event);
    if (key) { event.preventDefault(); void press(key); }
  }
}
async function finish() {
  if (!active || saving.value || sheet.value?.closing()) return;
  error.value = "";
  try {
    const value = targetAmount();
    const record = asEntry.value;
    if (record && !props.canRecord) throw Error("此账户当前不可用于记账，请取消勾选后再调整");
    let path: string | undefined;
    if (record && operation.value) {
      path = selectedPath.value;
      if (!paths.value.some(([key]) => key === path)) throw Error(`请选择${categoryTitle.value}`);
    }
    const fields = { amount: value, expectedBalance: basis.value.balance, date: basis.value.date,
      throughToday: basis.value.throughToday, asEntry: record, ...(path ? { category: path } : {}) };
    const fingerprint = JSON.stringify(fields);
    if (retry?.fingerprint !== fingerprint) {
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit",
        minute: "2-digit", hourCycle: "h23" }).format(new Date());
      retry = { fingerprint, data: { ...fields, time }, key: randomUUID() };
    }
    saving.value = true;
    await props.confirm(retry.data, retry.key);
    if (active) sheet.value?.dismiss();
  } catch (e) {
    if (!active) return;
    const failure = e as Error & { status?: number; adjustment?: BalanceBasis };
    const updated = failure.adjustment;
    if (failure.status === 409 && updated && Number.isSafeInteger(updated.balance) &&
        /^\d{4}-\d{2}-\d{2}$/.test(updated.date) && typeof updated.throughToday === "boolean") {
      basis.value = updated;
      category.value = undefined;
      retry = undefined;
    }
    error.value = failure.message || "余额调整失败，请重试";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <FieldSheet ref="sheet" class="amount-sheet balance-adjustment" title="余额调整" numeric
      :dismiss-disabled="saving" @keydown="keydown" @keydown.esc.stop @close="emit('close')">
      <template #action>
        <button type="button" :disabled="saving" aria-label="完成余额调整" @click="finish">完成</button>
      </template>
      <div class="amount-display">
        <input ref="input" autofocus type="text" :value="expression" :placeholder="hint" aria-label="账户当前余额"
          inputmode="none" readonly :disabled="saving" />
        <button type="button" :disabled="saving" aria-label="清空" @click="clear">×</button>
      </div>
      <label class="adjustment-record">
        <input type="checkbox" aria-label="将增减金额记为收支" :checked="asEntry" :disabled="saving || (!canRecord && !asEntry)"
          @change="asEntry = ($event.currentTarget as HTMLInputElement).checked; category = undefined; error = ''" />
        将增减金额记为收支
      </label>
      <small v-if="!canRecord" class="adjustment-help">此账户当前不可用于记账，仍可调整余额。</small>
      <label v-if="operation && canRecord" class="adjustment-category">
        <span>{{ categoryTitle }}</span>
        <select :aria-label="categoryTitle" :value="selectedPath" :disabled="saving"
          @change="category = {operation, path: ($event.currentTarget as HTMLSelectElement).value}; error = ''">
          <option value="" disabled>请选择</option>
          <option v-for="[key] in paths" :key="key" :value="key">{{ categoryLabel(catalog(book, operation), key) }}</option>
        </select>
      </label>
      <small v-if="error" class="adjustment-error" role="alert">{{ error }}</small>
      <small v-if="saving" class="adjustment-help" role="status">正在保存…</small>
      <NumericKeypad :disabled="saving" :finish-disabled="saving" @press="press" :finish="finish" />
    </FieldSheet>
  </Teleport>
</template>

<style scoped>
:global(html:has(.balance-adjustment[open])) { overflow: hidden; }
dialog.balance-adjustment {
  height: auto;
  max-height: min(96dvh, calc(100dvh - env(safe-area-inset-top)));
  overscroll-behavior: contain;
}
.balance-adjustment .amount-display input::placeholder { font-size: clamp(12px, 3.8vw, 16px); color: var(--muted); }
.adjustment-record, .adjustment-category {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  margin: 7px 5px 0;
  font-size: 15px;
}
.adjustment-record input { width: 18px; height: 18px; margin: 0; accent-color: var(--blue); }
.adjustment-category select { flex: 1; min-width: 0; max-width: none; color: var(--text); background: var(--cell); }
.adjustment-help, .adjustment-error { display: block; margin: 3px 5px 0; font-size: 13px; }
.adjustment-help { color: var(--muted); }
.balance-adjustment .rule-pad { flex: none; grid-template-rows: repeat(4, clamp(44px, 7.2dvh, 62px)); margin-top: 9px; }
:global(html[data-large-pad="true"]) .balance-adjustment .rule-pad { grid-template-rows: repeat(4, 62px); }
</style>
