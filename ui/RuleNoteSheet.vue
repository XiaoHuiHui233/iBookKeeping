<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import { useRulePicker } from "./useRulePicker";
const props = defineProps<{ value: string }>();
const emit = defineEmits<{ confirm: [value: string]; close: [] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
const draft = ref(props.value),
  field = ref<HTMLTextAreaElement>();
function position() {
  const viewport = window.visualViewport;
  if (!viewport || !panel.value) return;
  const style = panel.value.style;
  style.bottom =
    Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height) +
    8 +
    "px";
  style.maxHeight = Math.max(0, viewport.height - 16) + "px";
  style.left = viewport.offsetLeft + viewport.width / 2 + "px";
  style.width = Math.min(520, Math.max(0, viewport.width - 16)) + "px";
}
onMounted(() => {
  position();
  field.value?.focus({ preventScroll: true });
  field.value?.setSelectionRange(draft.value.length, draft.value.length);
  window.visualViewport?.addEventListener("resize", position);
  window.visualViewport?.addEventListener("scroll", position);
});
onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener("resize", position);
  window.visualViewport?.removeEventListener("scroll", position);
});
</script>
<template>
  <dialog
    ref="panel"
    class="rule-field-sheet note-sheet"
    aria-label="填写备注"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <div class="field-bar">
      <button aria-label="关闭" @click="dismiss">×</button
      ><strong>填写备注</strong
      ><button
        @click="
          emit('confirm', draft);
          dismiss();
        "
      >
        完成
      </button>
    </div>
    <textarea
      ref="field"
      autofocus
      v-model="draft"
      aria-label="备注"
      rows="3"
    ></textarea>
  </dialog>
</template>
