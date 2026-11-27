<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { appearance } from "./appearance";
import { choices, fonts } from "./appearanceOptions";
import { choose, prefs } from "./deviceAppearance";
import { translate as t } from "./settingsMenu";
import { appBase } from "./appBase";
import Icon from "./Icon.vue";
const props = defineProps<{ keyboard: boolean }>();
const emit = defineEmits<{ keyboard: []; back: [] }>();
const labels = {
  theme: "主题模式",
  keyboard: "键盘样式",
  font: "记账数字字体",
  palette: "收支配色",
  bills: "账单金额颜色",
  icons: "分类统计图标颜色",
  appIcon: "主屏幕图标更换",
  calendar: "收支日历样式",
  size: "键盘大小",
  order: "数字顺序",
  deletion: "删除键位置",
  operators: "显示乘除运算符",
};
type Key = keyof typeof labels;
const cards = computed<Key[][]>(() =>
  props.keyboard
    ? [["size"], ["order"], ["deletion"], ["operators"]]
    : [
        ["theme"],
        ["keyboard"],
        ["font"],
        ["palette", "bills"],
        ["icons"],
        ["appIcon"],
        ["calendar"],
      ],
);
const themes = { system: "跟随系统", light: "浅色模式", dark: "深色模式" };
const active = ref<Key>("theme"),
  dialog = ref<HTMLDialogElement>(),
  draft = ref("");
let trigger: HTMLElement | null;
function summary(key: Key) {
  if (key === "theme")
    return themes[appearance.value as keyof typeof themes] || themes.system;
  if (key === "icons") return prefs.value.icons.slice(2);
  return key in choices ? prefs.value[key as keyof typeof choices] : "";
}
const options = computed(() =>
  active.value === "theme"
    ? Object.values(themes)
    : choices[active.value as keyof typeof choices] || [],
);
async function open(key: Key, event: MouseEvent) {
  if (key === "keyboard") return emit("keyboard");
  active.value = key;
  draft.value = prefs.value.font;
  trigger = event.currentTarget as HTMLElement;
  await nextTick();
  dialog.value?.showModal();
}
function close() {
  dialog.value?.close();
  trigger?.focus({ preventScroll: true });
}
function commit(value: string) {
  if (active.value === "theme") {
    appearance.value =
      Object.keys(themes)[Object.values(themes).indexOf(value)];
  } else choose(active.value as keyof typeof choices, value);
  close();
}
function cycleFocus(event: KeyboardEvent) {
  const buttons = dialog.value?.querySelectorAll("button");
  if (!buttons?.length) return;
  const first = buttons[0],
    last = buttons[buttons.length - 1];
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
function backdrop(e: MouseEvent) {
  if (e.target !== dialog.value) return;
  const r = dialog.value!.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    close();
}
</script>
<template>
  <div class="appearance-settings" :class="{ keyboard }">
    <header>
      <button :aria-label="t('返回')" @click="emit('back')">
        <Icon name="back" />
      </button>
      <h1>{{ t(keyboard ? "键盘样式" : "外观") }}</h1>
    </header>
    <section v-for="card in cards" :key="card[0]">
      <template v-for="key in card" :key="key">
        <label v-if="key === 'bills' || key === 'operators'"
          >{{ t(labels[key])
          }}<input
            type="checkbox"
            role="switch"
            :checked="prefs[key]"
            @change="choose(key, ($event.target as HTMLInputElement).checked)"
        /></label>
        <button
          v-else
          :aria-haspopup="key === 'keyboard' ? undefined : 'dialog'"
          @click="open(key, $event)"
        >
          {{ t(labels[key])
          }}<span>{{ t(summary(key)) }}<Icon name="right" :size="14" /></span>
        </button>
      </template>
    </section>
    <dialog
      ref="dialog"
      :class="active === 'font' ? 'font-sheet' : 'language-dialog'"
      :aria-label="t(active === 'font' ? '选择字体' : labels[active])"
      @keydown.tab="cycleFocus"
      @cancel.prevent="close"
      @click="backdrop"
    >
      <template v-if="active === 'font'"
        ><div class="font-bar">
          <button :aria-label="t('关闭')" @click="close">×</button
          ><strong>{{ t("选择字体") }}</strong
          ><button @click="commit(draft)">{{ t("完成") }}</button>
        </div>
        <div class="font-list">
          <button
            v-for="name in choices.font"
            :aria-pressed="draft === name"
            :style="{ fontFamily: fonts[name] }"
            @click="draft = name"
          >
            {{ name }}<b aria-hidden="true" v-if="draft === name">✓</b>
          </button>
        </div></template
      >
      <template v-else
        ><template v-if="active === 'appIcon'"
          ><img :src="appBase + 'icon-192.png'" alt="iBookKeeping" />
          <p>
            {{ t("安装或重新安装时，主屏幕图标由浏览器和系统决定。") }}
          </p></template
        >
        <button v-for="value in options" @click="commit(value)">
          {{ t(value) }}</button><button @click="close">
          {{ t("取消") }}
        </button></template
      >
    </dialog>
  </div>
</template>
<style scoped>
.appearance-settings {
  max-width: 680px;
  margin: auto;
  color: var(--text);
}
header {
  justify-content: center;
  position: relative;
  display: grid;
  place-items: center;
  height: 44px;
  margin-bottom: 30px;
}
.keyboard header {
  margin-bottom: 20px;
}
.appearance-settings header h1 {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  text-align: center;
  font-size: 17px;
  font-weight: 600;
  margin: 0;
}
header button {
  position: absolute;
  left: 0;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  padding: 0;
  background: light-dark(#eee, #303030);
}
section {
  background: light-dark(white, #1c1c1c);
  border-radius: 26px;
  margin: 0 0 25px;
  padding: 0 17px 0 20px;
  overflow: hidden;
}
.keyboard section {
  margin-bottom: 15px;
}
section button,
section label {
  width: 100%;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  font-size: 16px;
  text-align: start;
  padding: 0;
  margin: 0;
}
section button span {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: 14px;
  text-align: end;
}
section button + label {
  border-top: 1px solid var(--line);
}
input {
  appearance: none;
  flex: none;
  width: 63px;
  height: 28px;
  min-height: 28px;
  border: 0;
  border-radius: 20px;
  background: #59595e;
  padding: 2px;
  margin: 0;
}
input:before {
  display: block;
  content: "";
  width: 37px;
  height: 24px;
  background: white;
  border-radius: 14px;
}
input:checked {
  background: #34c759;
}
input:checked:before {
  margin-left: auto;
}
.language-dialog {
  border-radius: 32px;
}
.appearance-settings :is(button, label, input) {
  -webkit-tap-highlight-color: transparent;
}
.language-dialog::backdrop {
  background: rgb(0 0 0 / 47%);
}
.language-dialog button:focus-visible {
  outline-color: currentColor;
}
.language-dialog img {
  width: 72px;
  margin: auto;
  border-radius: 16px;
}
.font-sheet {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 680px);
  max-width: 100%;
  max-height: calc(100dvh - env(safe-area-inset-top));
  margin: 0 auto;
  border: 0;
  border-radius: 28px 28px 0 0;
  padding: 12px 16px max(16px, env(safe-area-inset-bottom));
  background: light-dark(white, #1c1c1c);
  color: inherit;
  overflow: auto;
}
.font-sheet[open] {
  display: flex;
  flex-direction: column;
}
.font-sheet::backdrop {
  background: #0005;
}
.font-sheet:before {
  content: "";
  width: 36px;
  height: 3px;
  flex: none;
  margin: 0 auto;
  border-radius: 4px;
  background: #777;
}
.font-bar,
.font-list button {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.font-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  min-height: 35px;
}
.font-bar button:first-child {
  justify-self: start;
}
.font-bar button:last-child {
  justify-self: end;
}
.font-bar button {
  min-height: 35px;
  padding-block: 0;
}
.font-sheet button {
  color: inherit;
  background: transparent;
}
.font-bar button:last-child,
.font-list b {
  color: var(--blue);
}
.font-list {
  overflow: auto;
}
.font-list button {
  height: 55px;
  width: 100%;
  padding: 0 4px;
  font-size: 16px;
  font-weight: 600;
  border: 0;
  border-radius: 0;
}
</style>
