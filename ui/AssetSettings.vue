<script setup lang="ts">
import { computed, ref, nextTick } from "vue";
import { book, fmt, write, type Row } from "./store";
import {
  accountIcon,
  bookAccounts,
  groups,
  preferences,
  switches,
} from "./assetPreferences";
import { describe } from "./currencyCatalog";
import Icon from "./Icon.vue";
const props = defineProps<{ owner: number; masked: boolean }>();
const prefs = computed(() => preferences(book.value));
const saving = ref(false),
  message = ref("");
async function save(changes: Row) {
  if (saving.value) return;
  saving.value = true;
  message.value = "";
  try {
    await write("assetPreferences", {
      owner: props.owner,
      book: book.value,
      changes,
    });
  } catch (e) {
    message.value = String(e);
  } finally {
    saving.value = false;
  }
}
const dialog = ref<HTMLDialogElement>(),
  panel = ref(""),
  query = ref("");
const defaults: Record<string, string> = {
  expense: "优先支出账户",
  income: "优先收入账户",
};
const choices = computed(() => bookAccounts(book.value, true));
async function open(panelName: string) {
  panel.value = panelName;
  query.value = "";
  await nextTick();
  dialog.value?.showModal();
}
async function choose(id: number | null) {
  await save({ [panel.value]: id });
  if (!message.value) dialog.value?.close();
}
const sorting = computed(
  () => panel.value === "accountOrder" || panel.value === "groups",
);
const rows = computed<Row[]>(() =>
  panel.value === "groups"
    ? prefs.value.groups.map((name: string) => ({ id: name, name }))
    : bookAccounts(book.value),
);
async function move(from: number, to: number) {
  if (from < 0 || to < 0 || to >= rows.value.length || from === to) return;
  const ids = rows.value.map((a) => a.id);
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  await save({ [panel.value]: ids });
}
let origin = -1;
function start(e: PointerEvent, i: number) {
  if (saving.value || (e.target as Element).closest("button")) return;
  origin = i;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function finish(e: PointerEvent) {
  const row = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-order]");
  if (row && origin >= 0) move(origin, Number(row.dataset.order));
  origin = -1;
}
</script>
<template>
  <div class="asset-settings">
    <label v-for="(label, key) in switches" :key="key">
      <span>{{ label }}<small v-if="key === 'remind'">记账时提示</small></span>
      <input
        type="checkbox"
        role="switch"
        :aria-label="label"
        :checked="prefs[key]"
        :disabled="saving || (key !== 'enabled' && !prefs.enabled)"
        @change="save({ [key]: !prefs[key] })"
      />
    </label>
    <button
      class="line"
      v-for="(label, key) in defaults"
      :aria-label="label"
      :disabled="!prefs.enabled || saving"
      @click="open(String(key))"
    >
      {{ label }}
      <small
        >{{
          choices.find((a) => a.id === prefs[key])?.name || "不设置"
        }}
        ›</small
      >
    </button>
    <button
      class="line"
      :disabled="!prefs.enabled"
      @click="open('accountOrder')"
    >
      记账账户排序
    </button>
    <button class="line" :disabled="!prefs.enabled" @click="open('groups')">
      资产分组排序
    </button>
    <dialog
      ref="dialog"
      aria-labelledby="asset-panel-title"
      @close="panel = ''"
    >
      <header>
        <h2 id="asset-panel-title">
          {{
            sorting
              ? panel === "groups"
                ? "资产分组排序"
                : "记账账户排序"
              : "选择默认账户"
          }}
        </h2>
        <button @click="dialog?.close()">关闭</button>
      </header>
      <small v-if="!sorting">{{ defaults[panel] }}</small>
      <template v-if="sorting">
        <ol>
          <li
            v-for="(a, i) in rows"
            :key="a.id"
            :data-order="i"
            :aria-posinset="i + 1"
            :aria-setsize="rows.length"
            @pointerdown="start($event, i)"
            @pointerup="finish"
            @pointercancel="origin = -1"
          >
            <span aria-label="拖动排序">☰</span
            ><Icon v-if="a.kind" :name="accountIcon(a)" />
            <span class="grow"
              >{{ a.name
              }}<small v-if="a.kind"
                >{{ a.subtype || a.kind }} · {{ a.currency }} {{ describe(a.currency).symbol }}
                {{ masked ? "••••" : fmt(a.balance, a.currency) }}</small
              >
              <small v-if="a.limit != null" class="limit"
                >信用额度 {{ a.currency }} {{ describe(a.currency).symbol }} {{ masked ? "••••" : fmt(a.limit, a.currency) }}</small
              ></span
            >
            <button
              :aria-label="'上移' + a.name"
              :disabled="!i || saving"
              @click="move(i, i - 1)"
            >
              ↑
            </button>
            <button
              :aria-label="'下移' + a.name"
              :disabled="i === rows.length - 1 || saving"
              @click="move(i, i + 1)"
            >
              ↓
            </button>
          </li>
        </ol>
        <button
          :disabled="saving"
          @click="save({ [panel]: panel === 'groups' ? groups : [] })"
        >
          重置排序
        </button>
      </template>
      <template v-else
        ><input
          type="search"
          v-model="query"
          aria-label="输入账户名称搜索"
          placeholder="输入账户名称搜索"
        />
        <button class="line" :disabled="saving" @click="choose(null)">
          不设置
        </button>
        <button
          v-for="a in choices.filter((a) => a.name.includes(query.trim()))"
          :key="a.id"
          class="line"
          :disabled="saving"
          @click="choose(a.id)"
        >
          {{ a.name }}
          <small>{{ a.currency }} {{ describe(a.currency).symbol }} {{ masked ? "••••" : fmt(a.balance, a.currency) }}</small>
        </button>
      </template>
    </dialog>
    <p role="alert" v-if="message">{{ message }}</p>
  </div>
</template>
<style scoped>
.asset-settings {
  background: #20232b;
  color: #f4f4fa;
  padding: 4px 14px;
  border-radius: 18px;
  margin-bottom: 18px;
  color-scheme: dark;
}
.asset-settings label,
.asset-settings .line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 52px;
  border-bottom: 1px solid #393d48;
  margin: 0;
  gap: 10px;
}
.asset-settings small {
  display: block;
  color: #b6bac7;
  font-size: 12px;
}
.asset-settings input[type="checkbox"] {
  width: 42px;
  height: 24px;
  appearance: none;
  background: #505562;
  border-radius: 20px;
  border: 0;
  padding: 3px;
  cursor: pointer;
}
.asset-settings input[type="checkbox"]:before {
  content: "";
  display: block;
  border-radius: 50%;
  background: white;
  width: 18px;
  height: 18px;
}
.asset-settings input:checked {
  background: #398869;
}
.asset-settings input:checked:before {
  transform: translateX(18px);
}
.asset-settings .line {
  width: 100%;
  text-align: left;
  color: inherit;
  background: transparent;
}
dialog {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 540px);
  max-height: 80dvh;
  overflow: auto;
  margin: auto auto 0;
  padding: 16px 18px max(18px, env(safe-area-inset-bottom));
  background: #20232b;
  color: #f4f4fa;
  border: 0;
  border-radius: 20px 20px 0 0;
}
dialog::backdrop {
  background: #0009;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
button:focus-visible {
  outline: 2px solid #78abff;
}
ol {
  padding: 0;
  list-style: none;
}
li {
  touch-action: none;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid #40434d;
}
li .grow {
  flex: 1;
}
li button {
  min-width: 32px;
  padding: 5px;
}
.limit {
  white-space: nowrap;
}
</style>
