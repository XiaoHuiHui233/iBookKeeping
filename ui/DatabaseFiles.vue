<script setup lang="ts">
import {onBeforeUnmount, ref} from "vue";
import Icon from "./Icon.vue";
import {api, download, profileId, reload, today, user} from "./store";

const props = defineProps<{owner: number}>();
const owner = props.owner;
const username = user.value;
let mounted = true;
onBeforeUnmount(() => { mounted = false; });
const current = () => mounted && owner > 0 && owner === profileId.value && username === user.value;
const picker = ref<HTMLInputElement>();
const busy = ref(false), message = ref(""), failure = ref("");
const limit = 32 * 1024 * 1024; // Django DATA_UPLOAD_MAX_MEMORY_SIZE
const scope = "?owner=" + owner;

function validate(data: any) {
  if (!data || !["ibook-1","ibook-2","ibook-3"].includes(data.format)
      || !Array.isArray(data.entries)
      || !data.entries.every((entry: any) => entry && typeof entry.action === "string"
        && typeof entry.key === "string" && entry.payload && typeof entry.payload === "object" && !Array.isArray(entry.payload))
      || (data.format === "ibook-1" ? "attachments" in data : !Array.isArray(data.attachments))
      || (data.format === "ibook-3") !== ("supplemental" in data))
    throw Error("请选择有效的 iBookKeeping 数据库备份文件");
  if (new Blob([JSON.stringify(data)]).size > limit) throw Error("数据库备份超过 32 MiB");
}

async function operate(task: () => Promise<void>) {
  if (busy.value || !current()) return;
  busy.value = true;
  failure.value = message.value = "";
  try { await task(); }
  catch (e) { if (current()) failure.value = e instanceof Error ? e.message : "操作失败"; }
  finally { busy.value = false; }
}
function save() {
  return operate(async () => {
    const data = await api("backup" + scope);
    if (!current()) return;
    validate(data);
    download(data, "iBookKeeping-" + data.format + "-" + today() + ".json", 0);
    message.value = "已导出数据库";
  });
}
function selected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  return operate(async () => {
    if (file.size > limit) throw Error("数据库备份超过 32 MiB");
    const text = await file.text();
    if (!current()) return;
    let data;
    try { data = JSON.parse(text); }
    catch { throw Error("文件为空或不是有效的 JSON"); }
    validate(data);
    if (!window.confirm("将「" + file.name + "」导入当前账号「" + username +
        "」？仅空账号可导入，允许未经修改的默认账本。不会覆盖已有数据。")) return;
    const result = await api("restore" + scope, data);
    if (!current()) return;
    message.value = "已导入 " + result.count + " 条记录";
    await reload(false, owner);
  });
}
</script>

<template>
  <section class="database-files">
    <button :disabled="busy" @click="picker?.click()">导入数据库<Icon name="right" :size="14"/></button>
    <button :disabled="busy" @click="save">导出数据库<Icon name="right" :size="14"/></button>
    <input ref="picker" hidden type="file" accept=".json,application/json" @change="selected"/>
  </section>
  <p v-if="failure" role="alert">{{ failure }}</p>
  <p v-if="message" role="status">{{ message }}</p>
</template>

<style scoped>
.database-files { background: var(--card); border-radius: 16px; padding: 0 20px; }
.database-files button {
  display: flex; align-items: center; justify-content: space-between;
  width: 100%; height: 52px; padding: 0; background: transparent; border-radius: 0;
}
.database-files button + button { border-top: 1px solid var(--line); }
.database-files svg { color: var(--muted); }
</style>
