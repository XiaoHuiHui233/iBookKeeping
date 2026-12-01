<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { padRows, operators } from "./deviceAppearance";
import { amount, rateResult, type RateKind } from "./amount";
import FieldSheet from "./surfaces/FieldSheet.vue";
const props = defineProps<{
  value: string;
  saveBudget?: (value: string | null) => Promise<void>;
  digits?: number;
  rate?: RateKind;
  signed?: boolean;
  inline?: boolean;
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
onMounted(() =>
  input.value?.setSelectionRange(
    expression.value.length,
    expression.value.length,
  ),
);
async function press(key: string) {
  const field = input.value;
  if (!field) return;
  error.value = "";
  const start = field.selectionStart ?? expression.value.length;
  const end = field.selectionEnd ?? start;
  const deleting = key === "删除";
  const left = expression.value.slice(
    0,
    deleting && start === end ? Math.max(0, start - 1) : start,
  );
  const right = expression.value.slice(end);
  if (
    key === "." &&
    (left.split(/[+×−÷*/-]/).at(-1) + right.split(/[+×−÷*/-]/)[0]).includes(".")
  )
    return;
  const insert = deleting ? "" : key === "." && !/\d$/.test(left) ? "0." : key;
  const result = left + insert + right;
  if (result.length > 96) return;
  expression.value = result;
  await nextTick();
  field.setSelectionRange(
    left.length + insert.length,
    left.length + insert.length,
  );
}
function physicalKey(event: KeyboardEvent) {
  if (!props.saveBudget || event.ctrlKey || event.metaKey || event.altKey)
    return;
  const aliases: Record<string, string> = {
    Backspace: "删除",
    "*": "×",
    "-": "−",
    "/": "÷",
  };
  const key = aliases[event.key] || event.key;
  if (key === "删除" || /^[0-9.+×−÷]$/.test(key)) {
    event.preventDefault();
    press(key);
  }
}
const saving = ref(false);
async function finish() {
  if (saving.value) return;
  try {
    const text = expression.value
      .replace(/^\+/, "")
      .replaceAll("*", "×")
      .replaceAll("/", "÷")
      .replaceAll("-", "−")
      .replace(/(^|[+×−÷])\./g, (_, prefix) => prefix + "0.");
    const value =
      (props.saveBudget || props.openingBalance) && !expression.value
        ? ""
        : props.rate
          ? rateResult(text, props.rate)
          : amount(
              text,
              Boolean(props.saveBudget || props.allowZero),
              2,
              props.signed,
              props.openingBalance ? "余额须精确到分" : undefined,
            );
    if (value.replace(/^-/, "").split(".")[0].length > 12)
      throw Error("金额最多支持十二位整数");
    if (props.digits === 0 && value && !value.endsWith(".00"))
      throw Error("该币种金额须为整数");
    if (props.saveBudget) {
      saving.value = true;
      await props.saveBudget(value || null);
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
  <FieldSheet ref="sheet" class="amount-sheet" :inline="inline"
    :title="title || (saveBudget ? '设置预算' : '请输入金额')" @close="emit('close')">
    <template #action><button type="button" @click="finish">完成</button></template>
    <div class="amount-display">
      <input
        autofocus
        ref="input"
        v-model="expression"
        :aria-label="saveBudget ? '请输入预算' : '金额算式'"
        :placeholder="hint || (saveBudget ? '请输入预算' : undefined)"
        inputmode="none"
        :readonly="Boolean(saveBudget)"
        @keydown="physicalKey"
        maxlength="96"
        @input="error = ''"
        @keydown.enter.prevent="finish"
      /><button
        type="button"
        aria-label="清空"
        @click="
          expression = '';
          error = '';
        "
      >
        ×
      </button>
    </div>
    <small v-if="error" role="alert">{{ error }}</small>
    <div class="rule-pad">
      <template v-for="(row, i) in padRows" :key="i">
        <button
          type="button"
          v-for="key in row"
          :key="key"
          :aria-label="key"
          @click="press(key)"
        >
          {{ key === "删除" ? "⌫" : key }}
        </button>
        <div v-if="i < 2" class="operators">
          <button type="button" v-for="op in operators[i]" @click="press(op)">
            {{ op }}
          </button>
        </div>
        <button type="button" v-if="i === 2" class="equals" @click="finish">
          完成
        </button>
      </template>
    </div>
  </FieldSheet>
</template>
