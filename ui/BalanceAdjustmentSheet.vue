<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { amount } from "./amount";
import AmountExpressionField from "./AmountExpressionField.vue";
import { available, catalog, categoryLabel } from "./categoryCatalog";
import { describe } from "./currencyCatalog";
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
const field = ref<InstanceType<typeof AmountExpressionField>>();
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

const unavailable = () => !active || saving.value || (sheet.value?.closing() ?? false);
function keydown(event: KeyboardEvent) {
  cycleFocus(event, sheet.value?.panel);
  field.value?.keydown(event);
}
async function finish() {
  if (unavailable()) return;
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
      <AmountExpressionField ref="field" v-model="expression" label="账户当前余额"
        :hint="hint" readonly :disabled="saving" :unavailable="unavailable" :finish="finish"
        @clear="category = undefined" @edit="error = ''">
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
      </AmountExpressionField>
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
dialog.balance-adjustment::backdrop { background: rgb(0 0 0 / 30%); }
dialog.balance-adjustment::before { height: 3px; margin-bottom: 0; background: currentColor; opacity: .8; }
.balance-adjustment :deep(.field-bar strong) { font-size: 16px; }
.balance-adjustment :deep(.amount-display input:focus) {
  outline: none;
  background-image: linear-gradient(var(--blue), var(--blue));
  background-size: 2px 20px;
  background-position: 11px center;
  background-repeat: no-repeat;
}
.balance-adjustment :deep(.amount-display input:focus-visible:not(:placeholder-shown)) { outline: 1px solid var(--blue); }
.balance-adjustment :deep(.amount-display input::placeholder) { font-size: clamp(12px, 3.8vw, 16px); color: var(--muted); }
.adjustment-record, .adjustment-category {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  margin: 7px 5px 0;
  font-size: 15px;
}
.adjustment-record { color: var(--muted); font-size: 12px; }
.adjustment-record input {
  appearance: none;
  min-height: 0;
  width: 13px;
  height: 13px;
  margin: 0;
  padding: 0;
  border: 1px solid currentColor;
  background: transparent;
  border-radius: 50%;
}
.adjustment-record input:checked { background: var(--blue); box-shadow: inset 0 0 0 2px var(--card); }
.adjustment-category select { flex: 1; min-width: 0; max-width: none; color: var(--text); background: var(--cell); }
.adjustment-help, .adjustment-error { display: block; margin: 3px 5px 0; font-size: 13px; }
.adjustment-help { color: var(--muted); }
.balance-adjustment :deep(.rule-pad) { flex: none; grid-template-rows: repeat(4, clamp(44px, 6.1dvh, 52px)); margin-top: 12px; }
:global(html[data-large-pad="true"] .balance-adjustment .rule-pad) { grid-template-rows: repeat(4, 62px); }
</style>
