<script setup lang="ts">
import { useRulePicker } from "../useRulePicker";

const props = defineProps<{ title: string; inline?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"), undefined, !props.inline);
defineExpose({ panel, dismiss });
</script>
<template>
  <dialog ref="panel" class="rule-field-sheet" :aria-label="title" @cancel.prevent="dismiss" @click="backdrop">
    <div class="field-bar">
      <button type="button" aria-label="关闭" @click="dismiss">×</button>
      <strong>{{ title }}</strong>
      <slot name="action" :dismiss="dismiss"/>
    </div>
    <slot :dismiss="dismiss"/>
  </dialog>
</template>

<style src="../rule-field-sheets.css"></style>
