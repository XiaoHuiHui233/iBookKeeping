<script setup lang="ts">
import { useSurfacePlacement } from "./surfaces/placement";
import { ref, onMounted } from "vue";
import FieldSheet from "./surfaces/FieldSheet.vue";
const props = defineProps<{ value: string }>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const sheet = ref<InstanceType<typeof FieldSheet>>();
const draft = ref(props.value),
  field = ref<HTMLTextAreaElement>();
function position() {
  const viewport = window.visualViewport;
  const panel = sheet.value?.panel;
  if (!viewport || !panel) return;
  const style = panel.style;
  style.bottom =
    Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height) +
    8 +
    "px";
  style.maxHeight = Math.max(0, viewport.height - 16) + "px";
  style.left = viewport.offsetLeft + viewport.width / 2 + "px";
  style.width = Math.min(520, Math.max(0, viewport.width - 16)) + "px";
}
useSurfacePlacement(position, "keyboard");
onMounted(() => {
  field.value?.focus({ preventScroll: true });
  field.value?.setSelectionRange(draft.value.length, draft.value.length);
});
</script>
<template>
  <FieldSheet ref="sheet" class="note-sheet" title="填写备注" @close="emit('close')">
    <template #action="{ dismiss }">
      <button type="button" @click="emit('confirm', draft); dismiss()">完成</button>
    </template>
    <textarea
      ref="field"
      autofocus
      v-model="draft"
      aria-label="备注"
      rows="3"
    ></textarea>
  </FieldSheet>
</template>
