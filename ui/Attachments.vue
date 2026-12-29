<script setup lang="ts">
import { appBase } from "./appBase";
import { onMounted, ref } from "vue";
import { api, profileId, reload, s } from "./store";

const props = defineProps<{ event: number; readOnly?: boolean; visible: boolean }>();
const emit = defineEmits<{count: [number | null]}>();
const owner = profileId.value;
const path = "receipts/" + props.event;
const items = ref<{ name: string; sha256: string }[]>([]);
const busy = ref(true);
const message = ref("");
async function refresh() {
  items.value = (await api(path + "?owner=" + owner)).items;
  emit("count", items.value.length);
}
async function upload(event: Event) {
  if (props.readOnly || owner !== profileId.value) return;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  busy.value = true;
  message.value = "";
  try {
    if (!file.size || file.size > 512 * 1024)
      throw Error("请选择 1 字节至 512 KiB 的文件");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    if (props.readOnly || owner !== profileId.value) return;
    await api(path, { owner, name: file.name, data: btoa(binary) });
    await refresh();
    await reload(false, owner);
  } catch (err) {
    message.value = String(err);
  } finally {
    busy.value = false;
    input.value = "";
  }
}
async function remove(hash: string) {
  if (props.readOnly || owner !== profileId.value) return;
  busy.value = true;
  message.value = "";
  try {
    await api(path + "/" + hash + "?owner=" + owner, {});
    await refresh();
    await reload(false, owner);
  } catch (err) {
    message.value = String(err);
  } finally {
    busy.value = false;
  }
}
onMounted(async () => {
  try {
    await refresh();
  } catch (err) {
    emit("count", null);
    message.value = String(err);
  } finally {
    busy.value = false;
  }
});
</script>

<template>
  <section v-if="visible">
    <label v-if="!readOnly && s.settings.billImagesEnabled !== false"
      >添加附件（每份最多 512 KiB）<input
        type="file"
        :disabled="busy"
        @change="upload"
    /></label>
    <p v-for="item in items" :key="item.sha256">
      <a :href="appBase + 'api/v1/' + path + '/' + item.sha256 + '?owner=' + owner" download="receipt.bin" tabindex="0">{{
        item.name
      }}</a>
      <button
        type="button"
        :disabled="busy"
        v-if="!readOnly"
        :aria-label="'删除 ' + item.name"
        @click="remove(item.sha256)"
      >
        删除
      </button>
    </p>
    <p v-if="message" role="alert">{{ message }}</p>
  </section>
</template>
<style scoped>
section {
  border: 0;
  background: var(--card, #1c1c1c);
  color: var(--text, #eee);
  border-radius: 20px;
  padding: 16px;
}
label {
  color: var(--muted, #999);
  font-size: 14px;
}
label input {
  background: var(--cell, #232323);
  border: 0;
  border-radius: 12px;
  color: var(--text, #eee);
  padding: 10px;
}
input::file-selector-button,
button {
  background: var(--cell, #232323);
  color: var(--blue, #55b0f9);
  border: 0;
  padding: 5px 9px;
  border-radius: 8px;
}
p {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid var(--line, #292929);
  margin: 0;
  padding: 8px 0;
}
a {
  color: var(--blue, #55b0f9);
  overflow-wrap: anywhere;
}
button {
  color: var(--coral, #de6d5b);
  flex: none;
}
</style>
