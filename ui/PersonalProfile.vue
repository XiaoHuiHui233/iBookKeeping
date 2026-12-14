<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { api, uploadAvatar, user } from "./store";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: number; avatarUrl: string; displayName: string; focusPassword: boolean }>();
const emit = defineEmits<{ avatar: [present: boolean]; rename: [name: string]; back: []; logout: [] }>();
const name = ref(props.displayName || user.value);
const pending = ref(false), message = ref(""), failure = ref("");
async function save(action: "upload" | "remove" | "password", event: Event) {
  if (pending.value) return;
  const element = event.currentTarget;
  const endpoint = "profile/" + (action === "password" ? "password" : "avatar") + "?owner=" + props.owner;
  message.value = failure.value = "";
  pending.value = true;
  try {
    if (element instanceof HTMLFormElement) {
      const fields = new FormData(element);
      await api(endpoint, fields);
      element.reset();
      message.value = "密码已修改";
    } else if (action === "upload" && element instanceof HTMLInputElement) {
      const file = element.files?.[0];
      if (!file) return;
      await uploadAvatar(props.owner, file);
      emit("avatar", true);
      message.value = "头像已更新";
    } else if (action === "remove") {
      await api(endpoint, undefined, "DELETE");
      emit("avatar", false);
      message.value = "头像已移除";
    }
  } catch (e) {
    failure.value = e instanceof Error ? e.message : "操作失败";
  } finally {
    if (element instanceof HTMLInputElement) element.value = "";
    pending.value = false;
  }
}

type Panel = "nickname" | "avatar";
const panel = ref<Panel>();
const dialog = ref<HTMLDialogElement>();
const title = ref<HTMLElement>();
const labels = { nickname: "编辑昵称", avatar: "管理头像" };
async function openPanel(which: Panel) {
  name.value = props.displayName || user.value;
  message.value = failure.value = "";
  panel.value = which;
  await nextTick();
  dialog.value?.showModal();
}
function closePanel() {
  if (!pending.value) dialog.value?.close();
}
function rename() {
  if (!name.value.trim()) return;
  emit("rename", name.value.trim());
  closePanel();
}
async function logout() {
  if (pending.value || !window.confirm("确定退出登录？")) return;
  pending.value = true;
  try {
    await api("logout", {});
    emit("logout");
  } catch (error) {
    failure.value = error instanceof Error ? error.message : "退出失败";
  } finally {
    pending.value = false;
  }
}
const currentPassword = ref<HTMLInputElement>();
onMounted(() => {
  if (props.focusPassword) currentPassword.value?.focus();
  else title.value?.focus({preventScroll: true});
});
</script>

<template>
  <main class="personal">
    <header>
      <button class="round" aria-label="返回" @click="emit('back')"><Icon name="back" /></button>
      <h1 ref="title" tabindex="-1">个人信息</h1>
    </header>
    <div class="content">
      <button class="avatar round" aria-label="管理头像" @click="openPanel('avatar')">
        <img v-if="avatarUrl" :src="avatarUrl" alt="" /><Icon v-else name="user" :size="44" />
      </button>
      <div class="group">
        <button class="info-row" @click="openPanel('nickname')">昵称 <span>{{ displayName || user }}</span><Icon name="right" :size="18"/></button>
        <div class="info-row">账户名<span>{{ user }}</span></div>
      </div>
      <details class="group password-section" :open="focusPassword">
        <summary class="info-row">修改密码<Icon name="right" :size="18"/></summary>
        <form @submit.prevent="save('password', $event)">
          <label>当前密码<input ref="currentPassword" name="old_password" type="password" autocomplete="current-password" required /></label>
          <label>新密码<input name="new_password1" type="password" autocomplete="new-password" required /></label>
          <label>确认新密码<input name="new_password2" type="password" autocomplete="new-password" required /></label>
          <button type="submit" class="primary" :disabled="pending">修改密码</button>
        </form>
      </details>
      <button class="sign-out" :disabled="pending" @click="logout">退出登录</button>
      <template v-if="!panel">
        <p role="alert" v-if="failure">{{ failure }}</p>
        <p role="status" v-if="message">{{ message }}</p>
      </template>
    </div>
    <dialog v-if="panel" ref="dialog" class="controls" :aria-label="labels[panel]"
      @keydown.esc.stop @cancel="pending && $event.preventDefault()" @close="panel = undefined; message = failure = ''">
      <h2 v-if="panel">{{ labels[panel] }}</h2>
      <form v-if="panel === 'nickname'" @submit.prevent="rename">
        <label>昵称（此浏览器）<input autofocus v-model="name" maxlength="80" required /></label>
        <button class="primary" :disabled="!name.trim()">保存</button>
      </form>
      <template v-if="panel === 'avatar'">
        <label>{{ avatarUrl ? "替换头像" : "上传头像" }}
          <input type="file" accept="image/jpeg,image/png" aria-describedby="avatar-limits" :disabled="pending" @change="save('upload', $event)" />
        </label>
        <small id="avatar-limits">JPEG 或 PNG 静态图片，最大 2 MiB，单边最多 4096 像素，总计最多 800 万像素。</small>
        <button v-if="avatarUrl" :disabled="pending" @click="save('remove', $event)">移除头像</button>
      </template>
      <p role="alert" v-if="failure">{{ failure }}</p>
      <p role="status" v-if="message">{{ message }}</p>
      <button v-if="panel" :disabled="pending" @click="closePanel">{{ panel === 'nickname' ? '取消' : '关闭' }}</button>
    </dialog>
  </main>
</template>

<style scoped>
.personal { min-height: 100dvh; padding: max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom)); background: var(--bg); }
header { position: relative; height: 44px; justify-content: center; }
header button { position: absolute; left: 0; width: 44px; height: 44px; background: light-dark(var(--card), #303030); box-shadow: inset 0 0 0 1px #9992; }
header button svg { width: 25px; height: 25px; stroke-width: 2.2; }
.content, header { max-width: 560px; margin-inline: auto; }
h1 { font-size: 17px; font-weight: 500; margin: 0; outline: none; }
.avatar.round { padding: 0; display: grid; width: 90px; height: 90px; margin: 35px auto 25px; overflow: hidden; }
.avatar img { object-fit: cover; border-radius: 50%; }
.group { background: var(--card); border-radius: 26px; padding-left: 20px; }
.info-row { width: 100%; min-height: 52px; display: flex; align-items: center; gap: 4px; padding: 0 12px 0 0; font-size: 16px; background: transparent; white-space: nowrap; }
.info-row + .info-row { border-top: 1px solid var(--line); padding-right: 18px; }
.info-row span { margin-left: auto; color: var(--muted); overflow: hidden; text-overflow: ellipsis; font-size: 15px; }
.info-row svg { flex: none; color: var(--muted); stroke-width: 2.5; }
.password-section { margin-top: 20px; }
summary { list-style: none; justify-content: space-between; }
summary::-webkit-details-marker { display: none; }
.password-section[open] summary svg { transform: rotate(90deg); }
.password-section form { padding: 0 18px 18px 0; }
.password-section label { display: grid; gap: 5px; margin: 12px 0; }
.password-section input { min-width: 0; }
.password-section button, .sign-out { width: 100%; }
.sign-out { margin-top: 20px; border-radius: 26px; min-height: 52px; background: var(--card); color: var(--coral); font-size: 16px; }
.controls { width: min(400px,calc(100% - 32px)); max-height: 90dvh; overflow: auto; margin: auto; padding: 22px; border: 0; border-radius: 24px; color: var(--text); background: var(--card); }
.controls::backdrop { background: rgb(0 0 0 / 55%); }
.controls label { display: grid; gap: 5px; margin: 12px 0; }
.controls button { margin-top: 10px; width: 100%; }
</style>
