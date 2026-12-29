<script lang="ts">
export type TransferBenefitMode = "credit" | "instant";
export type TransferBenefitInput = {mode: TransferBenefitMode; amount: string; account: number | null};
export type TransferBenefit = {mode: TransferBenefitMode; amount: number; account: number; currency: string; incomeId: number | null};
export type TransferBenefitChoice = {id: number; name: string; currency: string};
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { amount } from "./amount";
import AmountExpressionField from "./AmountExpressionField.vue";
import { fractionDigits } from "./store";
import FieldSheet from "./surfaces/FieldSheet.vue";
import { cycleFocus } from "./surfaces/dialog";
import { randomUUID } from "./uuid";

const p = defineProps<{
  choices: TransferBenefitChoice[]; payer?: number; principal: number; initial?: TransferBenefit; revision: number;
  pending: boolean; message: string; save: (input: TransferBenefitInput, key: string) => Promise<void>;
}>();
const emit = defineEmits<{close: []}>();
const sheet = ref<InstanceType<typeof FieldSheet>>();
const field = ref<InstanceType<typeof AmountExpressionField>>();
const mode = ref<TransferBenefitMode>("credit"), beneficiary = ref<number>(), expression = ref("");
const error = ref("");
let cleared = false;
const options = computed(() => mode.value === "instant" ? p.choices.filter(a => a.id === p.payer) : p.choices);
const selected = computed(() => options.value.find(a => a.id === beneficiary.value));
let retry: {fingerprint: string; key: string} | undefined;
let active = true;
let submitting = false;

watch(() => p.revision, () => {
  mode.value = p.initial?.mode === "instant" && p.payer != null ? "instant" : "credit";
  beneficiary.value = options.value.find(a => a.id === p.initial?.account)?.id ?? options.value.at(-1)?.id;
  expression.value = p.initial ? String(p.initial.amount / 100) : "";
  cleared = false;
  error.value = "";
  retry = undefined;
}, {immediate: true});
onBeforeUnmount(() => {
  active = false;
  if (sheet.value?.panel?.open) sheet.value.panel.close();
});

const blocked = () => !active || submitting || p.pending || !!sheet.value?.closing();
function chooseMode(event: Event) {
  if (blocked()) return;
  const choice = (event.currentTarget as HTMLSelectElement).value;
  if (choice !== "credit" && (choice !== "instant" || p.payer == null)) return;
  const currency = selected.value?.currency;
  mode.value = choice;
  beneficiary.value = selected.value?.id ?? options.value.at(-1)?.id;
  if (currency !== selected.value?.currency) { expression.value = ""; cleared = false; }
  error.value = "";
}
function chooseAccount(event: Event) {
  if (blocked()) return;
  const account = options.value.find(a => String(a.id) === (event.currentTarget as HTMLSelectElement).value);
  if (!account) return;
  if (account.currency !== selected.value?.currency) { expression.value = ""; cleared = false; }
  beneficiary.value = account.id;
  error.value = "";
}
function keydown(event: KeyboardEvent) {
  cycleFocus(event, sheet.value?.panel);
  if (event.key === "Enter" && event.repeat) { event.preventDefault(); return; }
  field.value?.keydown(event);
}
async function finish() {
  if (blocked()) return;
  error.value = "";
  try {
    if (!expression.value && !cleared) throw Error("请填写优惠金额；输入 0 可清除已有优惠");
    const result = amount(expression.value || "0", true, 2, true, "优惠须精确到分");
    const cents = BigInt(result.replace(".", ""));
    if (cents < 0n) throw Error("优惠金额不能为负数");
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("优惠金额过大");
    const account = selected.value;
    if (cents > 0n && !account) throw Error("请选择受益账户");
    if (account && !fractionDigits(account.currency) && cents % 100n !== 0n) throw Error(`${account.currency} 金额须为整数`);
    if (mode.value === "instant" && cents > BigInt(p.principal)) throw Error("立减金额不能超过本金");
    const input = {mode: mode.value, amount: cents === 0n ? "0" : result, account: cents === 0n ? null : account!.id};
    const fingerprint = JSON.stringify(input);
    if (retry?.fingerprint !== fingerprint) retry = {fingerprint, key: randomUUID()};
    submitting = true;
    await p.save(input, retry.key);
  } catch (failure) {
    if (active) error.value = failure instanceof Error ? failure.message : "优惠保存失败";
  } finally { submitting = false; }
}
</script>

<template>
  <FieldSheet ref="sheet" inline title="填写金额" class="amount-sheet transfer-benefit-sheet" :dismiss-disabled="pending"
    @keydown.stop="keydown" @cancel.stop @close="emit('close')">
    <template #action><button type="button" aria-label="保存转账优惠" :disabled="pending" @click="finish">完成</button></template>
    <AmountExpressionField ref="field" v-model="expression" label="优惠金额" :hint="selected ? `金额 (${selected.currency})` : '金额'"
      readonly :disabled="pending" :unavailable="blocked" :finish="finish" @edit="error = ''; cleared = false" @clear="cleared = !!initial">
      <div class="benefit-options">
        <label>优惠方式
          <select aria-label="优惠方式" :value="mode" :disabled="pending" @change="chooseMode">
            <option value="credit">实际到账</option>
            <option value="instant" :disabled="payer == null">净扣款立减</option>
          </select>
        </label>
        <label>受益账户
          <select aria-label="受益账户" :value="beneficiary" :disabled="pending" @change="chooseAccount">
            <option v-for="account in options" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
          </select>
        </label>
      </div>
      <p v-if="error || message" class="benefit-error" role="alert">{{ error || message }}</p>
      <p v-else-if="pending" class="benefit-error" role="status">正在保存…</p>
    </AmountExpressionField>
  </FieldSheet>
</template>

<style scoped>
dialog.transfer-benefit-sheet {
  height: auto; max-height: min(96dvh, calc(100dvh - env(safe-area-inset-top)));
  padding-bottom: max(16px, env(safe-area-inset-bottom)); overscroll-behavior: contain;
}
dialog.transfer-benefit-sheet::backdrop { background: rgb(32 32 34 / 72%); }
.transfer-benefit-sheet :deep(.amount-display input) { font-size: 1rem; }
.transfer-benefit-sheet :deep(.rule-pad .equals) { background: #ffbd1e; color: white; font-weight: 600; }
.transfer-benefit-sheet :deep(.rule-pad) { flex: none; margin-top: 12px; grid-template-rows: repeat(4, clamp(44px, 7dvh, 58px)); }
.benefit-options { display: grid; gap: 6px; padding: 8px 5px 0; }
.benefit-options label { display: grid; grid-template-columns: 5em minmax(0, 1fr); align-items: center; gap: 6px; }
.benefit-options select { min-width: 0; max-width: none; min-height: 40px; color: var(--text); background: var(--cell); }
.benefit-error { font-size: .9rem; margin: 8px 5px 0; }
</style>
