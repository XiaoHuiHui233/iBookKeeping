<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useRulePicker } from "./useRulePicker";

const props = defineProps<{ count: number | null }>();
const emit = defineEmits<{ close: []; confirm: [count: number | null] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
const editing = ref(false);
const draft = ref(props.count ? String(props.count) : "");
const input = ref<HTMLInputElement>();
const valid = computed(
  () =>
    /^\d+$/.test(draft.value) &&
    Number(draft.value) >= 1 &&
    Number(draft.value) <= 100000,
);

async function edit() {
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.select();
}
function update(event: Event) {
  const field = event.target as HTMLInputElement;
  if (/^\d*$/.test(field.value)) draft.value = field.value;
  else field.value = draft.value;
}
function confirm(count: number | null) {
  emit("confirm", count);
  dismiss();
}
</script>
<template>
  <dialog
    ref="panel"
    class="rule-count-dialog"
    :class="{ 'schedule-menu': !editing }"
    :aria-label="editing ? '填写限制次数' : '执行次数'"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <form v-if="editing" @submit.prevent="valid && confirm(Number(draft))">
      <label
        >剩余执行次数<input
          ref="input"
          inputmode="numeric"
          pattern="[0-9]*"
          autocomplete="off"
          placeholder="1–100000"
          :value="draft"
          @input="update"
      /></label>
      <button :disabled="!valid">确定</button>
      <button type="button" @click="dismiss">取消</button>
    </form>
    <template v-else>
      <button type="button" @click="confirm(null)">不限制</button>
      <button type="button" @click="edit">填写限制次数</button>
      <button type="button" @click="dismiss">取消</button>
    </template>
  </dialog>
</template>
<style scoped>
.rule-count-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  box-sizing: border-box;
  width: min(320px, calc(100vw - 32px));
  max-height: calc(100dvh - 24px);
  height: fit-content;
  padding: 16px;
  border: 0;
  border-radius: 24px;
  color: var(--text);
  background: light-dark(var(--card), #303035ed);
  backdrop-filter: blur(18px);
  box-shadow: 0 12px 55px #0005;
}
.rule-count-dialog::backdrop {
  background: #0007;
}
.rule-count-dialog[open],
.rule-count-dialog form {
  display: grid;
  gap: 8px;
}
.rule-count-dialog button,
.rule-count-dialog input {
  width: 100%;
  height: 48px;
  border: 0;
  border-radius: 24px;
  background: light-dark(var(--cell), #ffffff12);
  color: inherit;
  font: inherit;
  text-align: center;
}
.rule-count-dialog input {
  margin-top: 8px;
}
.rule-count-dialog button:disabled {
  opacity: 0.45;
}
</style>
