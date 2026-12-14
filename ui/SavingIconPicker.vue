<script setup lang="ts">
import { computed, ref } from "vue";
import type { Category } from "./categoryCatalog";
import CategorySymbol from "./CategorySymbol.vue";
import Icon from "./Icon.vue";
import { linearChoices, linearFamilies, linearIcon } from "./linearIcons";
import { styledGroups, colorFamilies, emojiFamilies } from "./categoryArt";
import { useRulePicker } from "./useRulePicker";

const props = defineProps<{ initial?: Category }>();
const emit = defineEmits<{ close: []; confirm: [icon: string, color: string] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"), undefined, false);
const tabs = ["线性图标", "Emoji", "彩色图标"];
const colors = ["#f16554", "#47b891", "#ffa238", "#ffcc44", "#52b1ed", "#0088ff", "#705ada"];
const icon = ref(props.initial?.icon || "");
const color = ref(props.initial?.color || "#ffa238");
const tab = ref(icon.value.startsWith("art:emoji:") ? "Emoji" :
  icon.value.startsWith("art:color:") ? "彩色图标" : "线性图标");
const family = ref(linearIcon(icon.value)?.family ??
  Object.entries(styledGroups(tab.value)).find(([, items]) => items.some(i => i.token === icon.value))?.[0] ?? "餐饮");
const families = computed(() => tab.value === "Emoji" ? emojiFamilies : tab.value === "彩色图标" ? colorFamilies : linearFamilies);
const search = ref("");
const options = computed(() => {
  const query = search.value.trim();
  const groups = styledGroups(tab.value);
  const items = tab.value === "线性图标" ? linearChoices(family.value, query)
    : query ? Object.values(groups).flat() : groups[family.value] ?? [];
  return items.filter(i => i.label.includes(query) || i.token.includes(query));
});
function chooseFamily(value: string) {
  family.value = value;
  search.value = "";
}
function confirm() {
  if (icon.value) emit("confirm", icon.value, color.value);
  dismiss();
}
</script>
<template>
  <dialog ref="panel" class="saving-picker" aria-labelledby="saving-icon-heading"
    @keydown.esc.stop @cancel.prevent="dismiss" @click="backdrop">
    <header>
      <button aria-label="取消" @click="dismiss"><Icon name="close" /></button>
      <h2 id="saving-icon-heading">配置图标</h2>
      <button @click="confirm">确定</button>
    </header>
    <div class="palette">
      <label class="wheel" :style="{ '--swatch': color }">
        <input type="color" aria-label="自定义颜色" v-model="color" />
      </label>
      <button v-for="c in colors" :key="c" :aria-label="c" :aria-pressed="c === color"
        :style="{ background: c }" @click="color = c" />
    </div>
    <section>
      <div class="segments">
        <button v-for="t in tabs" :key="t" :aria-pressed="tab === t"
          @click="tab = t; chooseFamily('餐饮')">{{ t === '彩色图标' ? '彩色图标 (PRO)' : t }}</button>
      </div>
      <label class="search"><Icon name="search" /><input v-model="search" aria-label="搜索图标" placeholder="输入关键词" /></label>
      <div class="library">
        <aside :key="tab" aria-label="图标家族">
          <button v-for="g in families" :key="g" :aria-pressed="family === g" @click="chooseFamily(g)">{{ g }}</button>
        </aside>
        <div class="saving-icon-grid" :class="{ illustrated: tab !== '线性图标', color: tab === '彩色图标' }"
          :key="[tab, family, search].join('/')">
          <button v-for="i in options" :key="i.token" :aria-label="i.label + '图标'" :aria-pressed="icon === i.token"
            @click="icon = i.token">
            <CategorySymbol :row="{ icon: i.token, color: icon === i.token ? color : 'light-dark(#e8e8ed, #38383c)', name: i.label, parent: '', hidden: false }" :path="i.label" />
            <span class="saving-icon-caption" :class="{ compact: i.label.length > 8 }">{{ i.label }}</span>
          </button>
          <p v-if="!options.length">没有匹配的图标</p>
        </div>
      </div>
    </section>
  </dialog>
</template>
<style scoped>
.saving-picker {
  color-scheme: inherit; box-sizing: border-box; position: fixed; inset: auto 0 0; margin: 0 auto;
  width: min(100%, 520px); max-width: 100%; height: min(96dvh, calc(100dvh - env(safe-area-inset-top))); max-height: 100dvh;
  padding: 16px 15px max(20px, env(safe-area-inset-bottom)); overflow: hidden;
  border: 0; border-radius: 32px 32px 0 0; background: var(--bg); color: var(--text);
}
.saving-picker[open] { display: flex; flex-direction: column; gap: 10px; }
.saving-picker::backdrop { background: #000b; }
button { border: 0; background: light-dark(#eeeef0, #38383c); color: inherit; font: inherit; padding: 0; }
header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin-bottom: 10px; }
header h2 { margin: 0; font-size: 17px; font-weight: 500; }
header button { border-radius: 24px; min-height: 44px; }
header button:first-child { justify-self: start; width: 44px; display: grid; place-items: center; }
header button:last-child { justify-self: end; padding: 0 17px; }
.palette, section { background: var(--card); border-radius: 16px; padding: 15px; }
.saving-picker .palette { box-sizing: border-box; flex: 0 0 70px; min-height: 0; display: flex; gap: 15px; overflow-x: auto; align-items: center; scrollbar-width: none; }
.saving-picker .palette > button, .saving-picker .wheel { box-sizing: border-box; width: 40px; max-height: 40px; padding: 0; position: relative; flex: 0 0 40px; height: 40px; min-height: 40px; border-radius: 50%; }
.palette button[aria-pressed=true] { box-shadow: inset 0 0 0 3px #fff; }
.wheel { background: conic-gradient(#ffce40, #ef475b, #5963f6, #27c583, #ffce40); }
.wheel::before { content: ''; position: absolute; inset: 4px; border: 3px solid #222; background: var(--swatch); border-radius: inherit; }
.wheel input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.wheel:focus-within, button:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
section {
  margin: 0;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-bottom: 0;
  overflow: clip;
  gap: 10px;
}
.segments {
  display: flex;
  padding: 2px;
  background: light-dark(#eeeeef, #313134);
  border-radius: 24px;
}
.segments button {
  flex: 1;
  white-space: nowrap;
  font-size: clamp(10px, 3.3vw, 13px);
  min-height: 27px;
  background: transparent;
  border-radius: inherit;
}
.segments button[aria-pressed=true] { background: light-dark(white, #69696d); }
.search {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 -2px;
  padding: 0 12px;
  background: light-dark(var(--cell), #262626);
  border-radius: 22px;
  min-height: 44px;
}
.search input { flex: 1; min-width: 0; background: transparent; color: inherit; border: 0; padding: 0; font-size: 17px; }
.search input::placeholder { color: light-dark(#77777c, #9c9ca1); }
.library {
  display: grid;
  grid-template-columns: min(65px, 18vw) minmax(0, 1fr);
  margin-right: -7.5px;
  gap: 7.5px;
  min-height: 0;
  flex: 1;
}
aside, .saving-icon-grid { overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; padding-bottom: 16px; }
aside button { display: block; width: 100%; min-height: 35px; margin-bottom: 15px; border-radius: 12px; }
aside button[aria-pressed=true] { background: linear-gradient(140deg, #3296ff, #7bc4ff); color: white; }
.saving-icon-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0,1fr));
  align-content: start;
  row-gap: 16px;
}
.saving-icon-grid > button {
  height: 69px;
  min-width: 0;
  background: transparent;
  display: flex;
  flex-flow: column nowrap;
  align-items: center;
  gap: 7px;
  font-size: clamp(10px, 3.1vw, 12px);
  color: light-dark(#61616a, #7f7f7f);
  --symbol-size: min(45px, 13vw);
}
.saving-icon-grid button[aria-pressed=false] .category-symbol { color: light-dark(#45454a, #f0f0f0); }
.saving-icon-grid.illustrated .category-symbol { border-radius: 34%; }
.saving-icon-grid :deep(.reference-mask) { mask-position: center; mask-size: 73%; }
.saving-icon-grid.color :deep(img) { width: 64%; height: 64%; }
.saving-icon-caption {
  display: block;
  flex: 0 0 17px;
  max-width: 100%;
  line-height: 17px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.saving-icon-caption.compact { font-size: 10px; }
.saving-icon-grid p { grid-column: 1 / -1; text-align: center; }
@media (max-height: 540px) {
  .saving-picker { padding-block: 4px; }
  .saving-picker[open], section { gap: 4px; }
  header { margin-bottom: 0; }
  section { padding-top: 4px; }
}
</style>
