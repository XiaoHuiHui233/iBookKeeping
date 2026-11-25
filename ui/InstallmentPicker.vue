<script setup lang="ts">
import { ref } from "vue";
import { useRulePicker } from "./useRulePicker";
const props = defineProps<{
  title: string;
  value: any;
  choices?: [any, string][];
  multiple?: boolean;
  numeric?: boolean;
  max?: number;
}>();
const emit = defineEmits<{ close: []; confirm: [value: any] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
const local = ref(Array.isArray(props.value) ? [...props.value] : props.value);
function finish(value: any) {
  emit("confirm", value);
  dismiss();
}
function choose(value: any) {
  if (props.multiple)
    local.value = local.value.includes(value)
      ? local.value.filter((x: string) => x !== value)
      : [...local.value, value];
  else finish(value);
}
</script>
<template>
  <dialog
    ref="panel"
    class="inst-picker"
    :aria-label="title"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <form
      v-if="!choices || numeric"
      @submit.prevent="finish(numeric ? Number(local) : local)"
    >
      <label
        >{{ title
        }}<input
          v-model="local"
          autofocus
          required
          :type="numeric ? 'number' : 'text'"
          :min="numeric ? 1 : undefined"
          :max="max"
          maxlength="120"
      /></label>
      <select v-if="numeric" v-model="local" :aria-label="title + '滚轮'">
        <option v-for="i in max" :value="i">{{ i }} 期</option>
      </select>
      <button>完成</button>
    </form>
    <button
      v-for="[key, label] in choices"
      type="button"
      :aria-label="label"
      :aria-pressed="multiple ? local.includes(key) : key === local"
      @click="choose(key)"
    >
      {{ label }}<span v-if="multiple && local.includes(key)"> ✓</span>
    </button>
    <button v-if="multiple" @click="finish(local)">完成</button>
    <button @click="dismiss">取消</button>
  </dialog>
</template>
<style scoped>
.inst-picker {
  color-scheme: dark;
  background: #292929;
  color: white;
  border: 0;
  border-radius: 24px;
  padding: 14px;
  width: min(calc(100vw - 16px), 420px);
  box-sizing: border-box;
  max-height: 80dvh;
  overflow: auto;
}
.inst-picker button,
.inst-picker input {
  width: 100%;
  display: block;
  margin: 5px 0;
  background: #454545;
  color: white;
  min-height: 52px;
  border-radius: 25px;
}
.inst-picker::backdrop {
  background: #0009;
}
</style>
