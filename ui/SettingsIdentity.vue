<script setup lang="ts">
import { ref } from "vue";
import { translate as t } from "./settingsMenu";
import Icon from "./Icon.vue";
import { uploadAvatar } from "./store";

const props = defineProps<{ owner: number; avatarUrl: string; name: string }>();
const emit = defineEmits<{ profile: []; uploaded: [owner: number] }>();
const dialog = ref<HTMLDialogElement>();
const picker = ref<HTMLInputElement>();
const trigger = ref<HTMLButtonElement>();
const pending = ref(false);
const failure = ref("");

function close() {
  dialog.value?.close();
  trigger.value?.focus();
}
function choose() {
  close();
  picker.value?.click();
}
function outside(event: MouseEvent) {
  if (event.target !== dialog.value || !dialog.value) return;
  const { left, right, top, bottom } = dialog.value.getBoundingClientRect();
  if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) close();
}
async function change() {
  const file = picker.value?.files?.[0];
  if (!file || pending.value) return;
  picker.value!.value = "";
  pending.value = true;
  failure.value = "";
  const owner = props.owner;
  try {
    await uploadAvatar(owner, file);
    emit("uploaded", owner);
  } catch (error) {
    failure.value = error instanceof Error ? error.message : t("操作失败");
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="settings-identity">
    <button ref="trigger" class="avatar" :aria-label="t('头像选项')" aria-haspopup="dialog" @click="dialog?.showModal()">
      <img v-if="avatarUrl" :src="avatarUrl" alt="" />
      <Icon v-else name="user" :size="36" />
    </button>
    <strong>{{ name }}</strong>
    <input ref="picker" hidden type="file" accept="image/jpeg,image/png" @change="change" />
    <p v-if="failure" role="alert">{{ failure }}</p>
  </div>
  <dialog ref="dialog" class="avatar-actions" :aria-label="t('头像选项')" @cancel.prevent="close" @keydown.esc.stop @click="outside">
    <button autofocus :disabled="pending" @click="choose">{{ t("更换头像") }}</button>
    <button @click="close(); emit('profile')">{{ t("查看个人信息") }}</button>
    <button @click="close">{{ t("取消") }}</button>
  </dialog>
</template>

<style scoped>
.avatar-actions {
  box-sizing: border-box; inset: 0; margin: auto; width: min(320px, calc(100vw - 32px));
  padding: 16px; border: 0; border-radius: 24px; color: white;
  background: rgb(43 43 47 / 92%); backdrop-filter: blur(18px);
}
.avatar-actions[open] { display: grid; gap: 8px; }
.avatar-actions::backdrop { background: rgb(0 0 0 / 45%); }
.avatar-actions button {
  width: 100%; height: 48px; border: 0; border-radius: 14px;
  background: rgb(255 255 255 / 14%); color: inherit; font-size: 16px;
}
.avatar-actions button:focus-visible { outline: 2px solid white; outline-offset: -3px; }
</style>
