<script setup lang="ts">
import { ref } from "vue";
import AmountExpressionField from "./AmountExpressionField.vue";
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
const field = ref<InstanceType<typeof AmountExpressionField>>();
const expression = ref(String(props.value)),
  error = ref("");
const saving = ref(false);
const unavailable = () => saving.value || (sheet.value?.closing() ?? false);
async function finish() {
  if (unavailable()) return;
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
      @keydown="field?.keydown($event)"
      @keydown.esc.stop
      @close="emit('close')"
    >
      <template #action
        ><button type="button" :disabled="saving" @click="finish">
          完成
        </button></template
      >
      <AmountExpressionField ref="field" v-model="expression" :label="inputLabel || '金额算式'"
        :hint="hint" :readonly="Boolean(commit)" :disabled="saving" :unavailable="unavailable"
        panel-shortcuts :finish="finish" @edit="error = ''">
        <small v-if="error" role="alert">{{ error }}</small>
      </AmountExpressionField>
    </FieldSheet>
  </Teleport>
</template>
