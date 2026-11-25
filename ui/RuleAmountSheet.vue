<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { amount } from "./amount";
import { useRulePicker } from "./useRulePicker";
const props = defineProps<{
  value: string;
  saveBudget?: (value: string | null) => Promise<void>;
  digits?: number;
  allowZero?: boolean;
  title?: string;
  hint?: string;
}>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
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
    const value =
      props.saveBudget && !expression.value
        ? ""
        : amount(
            expression.value
              .replace(/^\+/, "")
              .replaceAll("*", "×")
              .replaceAll("/", "÷")
              .replaceAll("-", "−")
              .replace(/(^|[+×−÷])\./g, (_, prefix) => prefix + "0."),
            Boolean(props.saveBudget || props.allowZero),
          );
    if (value.split(".")[0].length > 12) throw Error("金额最多支持十二位整数");
    if (props.digits === 0 && value && !value.endsWith(".00"))
      throw Error("该币种金额须为整数");
    if (props.saveBudget) {
      saving.value = true;
      await props.saveBudget(value || null);
    } else emit("confirm", value);
    if (panel.value?.open) dismiss();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <dialog
    ref="panel"
    class="rule-field-sheet amount-sheet"
    :aria-label="title || (saveBudget ? '设置预算' : '请输入金额')"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <div class="field-bar">
      <button aria-label="关闭" @click="dismiss">×</button
      ><strong>{{ title || (saveBudget ? "设置预算" : "请输入金额") }}</strong
      ><button @click="finish">完成</button>
    </div>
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
      <template
        v-for="key in [
          '1',
          '2',
          '3',
          '+×',
          '4',
          '5',
          '6',
          '−÷',
          '7',
          '8',
          '9',
          '完成',
          '.',
          '0',
          '删除',
        ]"
        :key="key"
      >
        <div v-if="key === '+×' || key === '−÷'" class="operators">
          <button v-for="op in key" @click="press(op)">{{ op }}</button>
        </div>
        <button
          v-else
          :class="{ equals: key === '完成' }"
          :aria-label="key"
          @click="key === '完成' ? finish() : press(key)"
        >
          {{ key === "删除" ? "⌫" : key }}
        </button>
      </template>
    </div>
  </dialog>
</template>
