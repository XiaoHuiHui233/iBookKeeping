<script setup lang="ts" generic="T extends string | number">
import { ref } from "vue";
import { outsideDialog, cycleFocus } from "./dialog";

defineProps<{
  options: readonly T[];
  label: (value: T) => string;
  selected?: T;
  cancelLabel: string;
  dismissPadding?: boolean;
}>();
const emit = defineEmits<{ select: [T] }>();
const panel = ref<HTMLDialogElement>();
let opener: HTMLElement | undefined;
function open(trigger?: HTMLElement) {
  opener = trigger;
  panel.value?.showModal();
}
function close() {
  panel.value?.close();
  opener?.focus({ preventScroll: true });
  opener = undefined;
}
function select(value: T) {
  emit("select", value);
  close();
}
defineExpose({ open, close });
</script>
<template>
  <dialog ref="panel" @cancel.prevent="close" @keydown.esc.stop
    @keydown.tab="cycleFocus($event, panel)"
    @click.stop="(outsideDialog($event) || (dismissPadding && $event.target === panel)) && close()">
    <button v-for="value in options" :key="value"
      :aria-pressed="selected === undefined ? undefined : selected === value"
      @click="select(value)">{{ label(value) }}</button>
    <button @click="close">{{ cancelLabel }}</button>
  </dialog>
</template>
