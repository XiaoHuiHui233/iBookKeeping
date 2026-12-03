<script setup lang="ts">
import { useRulePicker } from "../useRulePicker";

const props = defineProps<{ title: string; inline?: boolean; numeric?: boolean; dismissDisabled?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { panel, dismiss, backdrop, closing } = useRulePicker(() => emit("close"), undefined, !props.inline, props.numeric);
defineExpose({ panel, dismiss, closing });
</script>
<template>
  <dialog ref="panel" class="rule-field-sheet" :aria-label="title" @cancel.prevent="!dismissDisabled && dismiss()"
    @click="!dismissDisabled && backdrop($event)">
    <div class="field-bar">
      <button type="button" aria-label="关闭" :disabled="dismissDisabled" @click="!dismissDisabled && dismiss()">×</button>
      <strong>{{ title }}</strong>
      <slot name="action" :dismiss="dismiss"/>
    </div>
    <slot :dismiss="dismiss"/>
  </dialog>
</template>

<style src="../rule-field-sheets.css"></style>
