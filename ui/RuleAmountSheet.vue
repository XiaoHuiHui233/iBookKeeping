<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import NumericKeypad from "./NumericKeypad.vue";
import { editExpression, numericKey } from "./numericInput";
import { amount, rateResult, type RateKind } from "./amount";
import FieldSheet from "./surfaces/FieldSheet.vue";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  value: string;
  commit?: (value: string) => Promise<void>;
  digits?: number;
  rate?: RateKind;
  signed?: boolean;
  inputLabel?: string;
  allowEmpty?: boolean;
  openingBalance?: boolean;
  allowZero?: boolean;
  title?: string;
  hint?: string;
}>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const sheet = ref<InstanceType<typeof FieldSheet>>();
const expression = ref(String(props.value)),
  error = ref("");
const input = ref<HTMLInputElement>();
const saving = ref(false);
onMounted(() =>
  input.value?.setSelectionRange(
    expression.value.length,
    expression.value.length,
  ),
);
async function press(key: string) {
  const field = input.value;
  if (!field || saving.value) return;
  error.value = "";
  const start = field.selectionStart ?? expression.value.length;
  const end = field.selectionEnd ?? start;
  const next = editExpression(expression.value, key, start, end);
  expression.value = next.value;
  await nextTick();
  field.focus({ preventScroll: true });
  field.setSelectionRange(next.caret, next.caret);
}
function physicalKey(event: KeyboardEvent) {
  if (
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return;
  if (event.key === "Enter" && event.target === input.value) {
    event.preventDefault();
    finish();
    return;
  }
  const key = numericKey(event);
  if (
    !key ||
    (event.key === "Delete" && event.target === input.value && !props.commit)
  )
    return;
  event.preventDefault();
  press(key);
}
function clear() {
  expression.value = "";
  error.value = "";
  input.value?.focus();
}
async function finish() {
  if (saving.value || sheet.value?.closing()) return;
  try {
    const text = expression.value
      .replace(/^\+/, "")
      .replaceAll("*", "×")
      .replaceAll("/", "÷")
      .replaceAll("-", "−")
      .replace(/(^|[+×−÷])\./g, (_, prefix) => prefix + "0.");
    const value =
      (props.allowEmpty || props.openingBalance) && !expression.value
        ? ""
        : props.rate
          ? rateResult(text, props.rate)
          : amount(
              text,
              Boolean(props.allowZero),
              2,
              props.signed,
              props.openingBalance ? "余额须精确到分" : undefined,
            );
    if (value.replace(/^-/, "").split(".")[0].length > 12)
      throw Error("金额最多支持十二位整数");
    if (props.digits === 0 && value && !value.endsWith(".00"))
      throw Error("该币种金额须为整数");
    if (props.commit) {
      saving.value = true;
      await props.commit(value);
    } else emit("confirm", value);
    if (sheet.value?.panel?.open) sheet.value.dismiss();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <Teleport to="body">
    <FieldSheet
      v-bind="$attrs"
      ref="sheet"
      class="amount-sheet"
      numeric
      :title="title || '请输入金额'"
      @keydown="physicalKey"
      @keydown.esc.stop
      @close="emit('close')"
    >
      <template #action
        ><button type="button" :disabled="saving" @click="finish">
          完成
        </button></template
      >
      <div class="amount-display">
        <input
          autofocus
          ref="input"
          v-model="expression"
          :aria-label="inputLabel || '金额算式'"
          :placeholder="hint"
          inputmode="none"
          :readonly="Boolean(commit)"
          maxlength="96"
          @input="error = ''"
        />
        <button
          type="button"
          aria-label="清空"
          :disabled="saving"
          @click="clear"
        >
          ×
        </button>
      </div>
      <small v-if="error" role="alert">{{ error }}</small>
      <NumericKeypad
        :disabled="saving"
        :finish-disabled="saving"
        @press="press"
        :finish="finish"
      />
    </FieldSheet>
  </Teleport>
</template>
