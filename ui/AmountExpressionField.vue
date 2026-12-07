<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import NumericKeypad from "./NumericKeypad.vue";
import { acceptsNumericInput, editExpression, numericKey } from "./numericInput";

const expression = defineModel<string>({ required: true });
const props = defineProps<{
  label: string;
  hint?: string;
  readonly?: boolean;
  disabled?: boolean;
  unavailable: () => boolean;
  panelShortcuts?: boolean;
  finish: () => void | Promise<void>;
}>();
const emit = defineEmits<{ edit: []; clear: [] }>();
const input = ref<HTMLInputElement>();
let mounted = true;
const blocked = () => !mounted || props.disabled || props.unavailable();
onBeforeUnmount(() => { mounted = false; });
onMounted(async () => {
  await nextTick();
  if (!blocked()) input.value?.setSelectionRange(expression.value.length, expression.value.length);
});
async function press(key: string) {
  const field = input.value;
  if (!field || blocked()) return;
  const start = field.selectionStart ?? expression.value.length;
  const edited = editExpression(expression.value, key, start, field.selectionEnd ?? start);
  expression.value = edited.value;
  emit("edit");
  await nextTick();
  if (blocked()) return;
  field.focus({ preventScroll: true });
  field.setSelectionRange(edited.caret, edited.caret);
}
function clear() {
  if (blocked()) return;
  expression.value = "";
  emit("edit");
  emit("clear");
  input.value?.focus({ preventScroll: true });
}
function keydown(event: KeyboardEvent) {
  const fromField = event.target === input.value;
  if (blocked() || !acceptsNumericInput(event) || (!fromField && !props.panelShortcuts)) return;
  if (event.key === "Enter" && fromField) {
    event.preventDefault();
    void props.finish();
    return;
  }
  // A directly editable field leaves forward Delete to the browser.
  if (event.key === "Delete" && fromField && !props.readonly) return;
  const key = numericKey(event);
  if (!key) return;
  event.preventDefault();
  void press(key);
}
defineExpose({ keydown });
</script>

<template>
  <div class="amount-display">
    <input ref="input" v-model="expression" autofocus type="text" :aria-label="label" :placeholder="hint"
      inputmode="none" :readonly="readonly" :disabled="disabled" maxlength="96" @input="emit('edit')" />
    <button type="button" aria-label="清空" :disabled="disabled" @click="clear">×</button>
  </div>
  <slot />
  <NumericKeypad :disabled="disabled" :finish-disabled="disabled" @press="press" :finish="finish" />
</template>
