<script setup lang="ts">
import { onMounted, ref } from "vue";
defineProps<{ kind: string; title: string }>();
const emit = defineEmits(["back"]);
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
function outside(event: MouseEvent) {
  const r = dialog.value!.getBoundingClientRect();
  if (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  )
    emit("back");
}
</script>
<template>
  <Teleport to="body"
    ><dialog
      ref="dialog"
      class="flow-dialog"
      :class="kind"
      :aria-label="title"
      @cancel.stop.prevent="emit('back')"
      @click.self="outside"
    >
      <slot /></dialog
  ></Teleport>
</template>
<style scoped>
.flow-dialog {
  position: fixed;
  box-sizing: border-box;
  color: var(--text);
  border: 0;
  margin: auto;
  inset: 0;
  background: light-dark(#fff, #1c1c1c);
  max-height: calc(100dvh - 16px);
  overscroll-behavior: contain;
}
.flow-dialog::backdrop {
  background: #0008;
}
.bottom::backdrop { background: #0005; }
.full {
  margin: 0 auto;
  width: min(100%, 660px);
  height: 100dvh;
  max-height: none;
  max-width: none;
  border-radius: 0;
  background: var(--bg);
  padding: 0 16px max(18px, env(safe-area-inset-bottom));
}
.bottom {
  inset: auto 0 0;
  width: min(100%, 660px);
  max-width: none;
  margin: 0 auto;
  border-radius: 30px 30px 0 0;
  padding: 7px 7px max(22px, env(safe-area-inset-bottom));
}
.bottom::before {
  content: "";
  display: block;
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #aaa;
  margin: 0 auto;
}
.center {
  inset: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
  max-height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px);
  width: min(320px, calc(100% - 28px));
  padding: 16px;
  border-radius: 36px;
  background: light-dark(#f3f3f3df, #39393999);
  backdrop-filter: blur(9px);
  box-shadow: inset 0 0 0 1px #8884;
}
</style>