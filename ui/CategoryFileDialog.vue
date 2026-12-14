<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { api, download, write } from "./store";
const props = defineProps<{ owner: number; book: number; operation: string }>();
const emit = defineEmits(["close"]);
const dialog = ref<HTMLDialogElement>(),
  picker = ref<HTMLInputElement>();
const plan = ref<{
  added: string[];
  unchanged: number;
  conflicts: string[];
  digest: string;
}>();
const error = ref(""),
  busy = ref(false);
let file = "",
  generation = 0,
  committing = false;
const scope = { ...props };
function close() {
  if (committing) return;
  generation++;
  dialog.value?.close();
  emit("close");
}
async function run(action: (current: () => boolean) => Promise<void>) {
  const token = ++generation;
  busy.value = true;
  error.value = "";
  try {
    await action(() => generation === token && !!dialog.value?.open);
  } catch (e) {
    if (generation === token) error.value = String(e);
  } finally {
    busy.value = false;
  }
}
function saveFile() {
  void run(async (current) => {
    const doc = await api("category-file-export", scope);
    if (current()) {
      download(
        doc,
        (scope.operation === "expense" ? "支出" : "收入") + "分类.json",
      );
      close();
    }
  });
}
function readFile() {
  const input = picker.value!;
  const selected = input.files?.[0];
  input.value = "";
  if (!selected) return;
  void run(async (current) => {
    if (selected.size > 1048576) throw Error("分类文件超过 1 MiB");
    file = new TextDecoder("utf-8", { fatal: true }).decode(
      await selected.arrayBuffer(),
    );
    const result = await api("category-file-preview", { ...scope, file });
    if (current()) plan.value = result;
  });
}
function confirm() {
  if (!plan.value || busy.value) return;
  committing = true;
  void run(async () => {
    try {
      await write("categoryMerge", {
        ...scope,
        file,
        digest: plan.value!.digest,
      });
    } catch (e) {
      plan.value = undefined;
      throw e;
    } finally {
      committing = false;
    }
    close();
  });
}
function dismissOutside(event: MouseEvent) {
  const r = dialog.value!.getBoundingClientRect();
  if (
    event.target === dialog.value &&
    (event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom)
  )
    close();
}
watch(() => [props.owner, props.book, props.operation], close);
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="分类分享"
    @cancel.prevent="close"
    @click="dismissOutside"
  >
    <template v-if="plan">
      <strong
        >导入预览 · {{ operation === "expense" ? "支出" : "收入" }}</strong
      >
      <p>
        新增 {{ plan.added.length }} 项，已有 {{ plan.unchanged }} 项，冲突跳过
        {{ plan.conflicts.length }} 项
      </p>
      <ul v-if="plan.added.length || plan.conflicts.length">
        <li v-for="item in [...plan.added, ...plan.conflicts]" :key="item">
          {{ item }}
        </li>
      </ul>
      <button :disabled="busy || !plan.added.length" @click="confirm">
        确认导入
      </button>
    </template>
    <template v-else>
      <button :disabled="busy" @click="saveFile">导出到文件</button>
      <button :disabled="busy" @click="picker?.click()">从文件导入</button>
    </template>
    <button :disabled="committing" @click="close">取消</button>
    <input
      ref="picker"
      hidden
      type="file"
      accept=".json,application/json"
      @change="readFile"
    />
    <p v-if="error" role="alert">{{ error }}</p>
  </dialog>
</template>
<style scoped>
dialog {
  position: fixed;
  inset: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
  margin: auto;
  box-sizing: border-box;
  width: min(320px, calc(100vw - 32px));
  max-height: 85dvh;
  padding: 16px;
  border: 0;
  border-radius: 36px;
  background: light-dark(#f4f4f6de, #39393999);
  backdrop-filter: blur(9px);
  color: inherit;
  box-shadow:
    inset 0 0 0 1px #8885,
    0 8px 28px #0003;
}
dialog[open] {
  display: grid;
  gap: 8px;
}
dialog::backdrop {
  background: #0008;
}
dialog[open] button {
  width: 100%;
  height: 48px;
  border: 0;
  border-radius: 999px;
  color: inherit;
  background: light-dark(#ffffffb5, #ffffff24);
  font: inherit;
  font-size: 17px;
  cursor: pointer;
}
button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -3px;
}
p,
ul {
  margin: 0;
}
ul {
  max-height: 40dvh;
  overflow: auto;
  overflow-wrap: anywhere;
}
</style>