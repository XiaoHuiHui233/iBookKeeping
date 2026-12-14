<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { api, write } from "./store";
import { groupCategories, catalog, type Category } from "./categoryCatalog";
import {
  iconGroups,
  maskPath,
} from "./entryCategoryMetadata";
import { fallbackEmojiFamily, emojiFamilies, colorFamilies, legacyColorFamilies, familyRoots, styledGroups } from "./categoryArt";
import { linearChoices, linearFamilies, linearIcon } from "./linearIcons";
import systemGroups from "../ledger/systemIcons.json";
import { appearance, systemIcons, systemStyle } from "./systemAppearance";
import SystemSymbol from "./SystemSymbol.vue";
import CategorySymbol from "./CategorySymbol.vue";
import Icon from "./Icon.vue";
import CategoryFileDialog from "./CategoryFileDialog.vue";
import ChildCategorySort from "./ChildCategorySort.vue";
import PrimaryCategoryFlow from "./PrimaryCategoryFlow.vue";
import ChildCategoryActions from "./ChildCategoryActions.vue";
const props = defineProps<{ book: number; owner: number; initial?: string }>();
const emit = defineEmits(["close"]);
const dialog = ref<HTMLDialogElement>(),
  op = ref(props.initial || "expense"),
  opened = ref(new Set<string>()),
  editing = ref(false),
  path = ref(""),
  search = ref(""),
  tab = ref("线性图标"),
  group = ref("餐饮"),
  error = ref(""),
  busy = ref(false);
const rows = computed(() => catalog(props.book, op.value));
const grouped = computed(() => groupCategories(props.book, op.value));
const children = (parent: string) => grouped.value.get(parent) ?? [];
const defaults = (): Category => ({
  name: "",
  parent: "",
  icon: linearChoices(op.value === "income" ? "财务" : "餐饮")[0].token,
  color: op.value === "income" ? "#47b891" : "#f16554",
  hidden: false,
});
const draft = ref(defaults());
const families = computed(() => tab.value === "Emoji" ? emojiFamilies : tab.value === "彩色图标" ? colorFamilies : linearFamilies);
const results = ref<HTMLElement>(), rail = ref<HTMLElement>();
let editorOrigin = 0;
function displayFamily(root:string) {
  return Object.keys(familyRoots).find(key => familyRoots[key] === root) ?? root;
}
function familyFor(row: Category) {
  if (row.icon.startsWith("emoji:")) return fallbackEmojiFamily(row.icon) ?? "餐饮";
  if (tab.value !== "线性图标")
    return Object.entries(styledGroups(tab.value)).find(([,items]) => items.some(i => i.token === row.icon))?.[0] ?? legacyColorFamilies.get(row.icon) ?? "餐饮";
  const saved = linearIcon(row.icon);
  if (saved) return saved.family;
  const root = maskPath(row.icon)?.split("/")[0]
    ?? Object.entries(iconGroups).find(([, items]) => items.includes(row.icon))?.[0]
    ?? (row.parent || row.name);
  return linearFamilies.includes(displayFamily(root)) ? displayFamily(root) : op.value === "income" ? "财务" : "餐饮";
}
function switchTab(value:string) {
  if (tab.value === value) return;
  tab.value = value;
  group.value = "餐饮";
  rail.value?.scrollTo(0,0);
}
watch(rail, el => el?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"}), {flush:"post"});
watch([tab, group, search], () => results.value?.scrollTo(0, 0), {flush:"post"});
watch(editing, (active, _, cleanup) => {
  if (!active) {
    dialog.value?.scrollTo(0, editorOrigin);
    return;
  }
  const modal = dialog.value!;
  const viewport = window.visualViewport;
  function fit() {
    if (viewport) {
      modal.style.setProperty("--editor-height", viewport.height + "px");
      modal.style.setProperty("--editor-top", viewport.offsetTop + "px");
    }
  }
  fit();
  viewport?.addEventListener("resize", fit);
  viewport?.addEventListener("scroll", fit);
  cleanup(() => {
    viewport?.removeEventListener("resize", fit);
    viewport?.removeEventListener("scroll", fit);
    modal.style.removeProperty("--editor-height");
    modal.style.removeProperty("--editor-top");
  });
}, {flush:"post"});
function edit(parent = "", key = "") {
  editorOrigin = dialog.value?.scrollTop ?? 0;
  path.value = key;
  editOriginal = key ? {...rows.value[key]} : undefined;
  draft.value = key ? { ...rows.value[key] } : { ...defaults(), parent };
  tab.value = /^(emoji:|art:emoji:)/.test(draft.value.icon)
    ? "Emoji"
    : /^(color:|art:color:)/.test(draft.value.icon)
      ? "彩色图标"
      : "线性图标";
  editing.value = true;
  search.value = "";
  group.value = familyFor(draft.value);
  error.value = "";
}
const pages = ["已归档分类", "系统图标管理", "分类分享"];
const page = ref("");
let listScroll = 0;
function openPage(name: string) {
  listScroll = dialog.value?.scrollTop ?? 0;
  history.pushState({...history.state, categoryPage:true}, "");
  page.value = name;
  nextTick(() => dialog.value?.scrollTo(0, 0));
}
const archived = computed(() => Object.entries(rows.value).filter(([,row]) => row.hidden));
async function restore(key: string) {
  busy.value = true;
  try {
    await write("category", {owner:props.owner, book:props.book, operation:op.value, path:key, restore:true});
    error.value = "";
  } catch (e) {error.value = String(e)} finally {busy.value = false}
}
const filesOpen = ref(false);
let fileTrigger: HTMLElement;
function openFooter(name:string, event:MouseEvent) {
  if (name !== pages[2]) return openPage(name);
  fileTrigger = event.currentTarget as HTMLElement;
  listScroll = dialog.value?.scrollTop ?? 0;
  filesOpen.value = true;
}
function closeFiles() {
  filesOpen.value = false;
  nextTick(() => {
    fileTrigger.focus({preventScroll:true});
    dialog.value?.scrollTo(0, listScroll);
  });
}
const childKey = ref("");
const primary = ref(false);
let editOriginal: Category | undefined;
const sorting = ref(false);
let sortOriginScroll = 0;
function openSort() {
  sortOriginScroll = dialog.value?.scrollTop ?? 0;
  sorting.value = true;
}
const anchor = ref<HTMLElement>();
let originParent = "", closingChild = false;
const workflow = ref("");
const notice = ref("");
let noticeTimer: ReturnType<typeof setTimeout>;
function startFlow(action:string) {
  if (["demote", "delete"].includes(action) && Object.values(rows.value).some(row => row.parent === childKey.value)) {
    notice.value = action === "demote" ? "已包含二级分类，无法更改" : "已包含二级分类，无法删除";
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.value = "", 2400);
    closeChild();
  } else workflow.value = action;
}
function openActions(key:string, event:MouseEvent) {
  notice.value = "";
  primary.value = !rows.value[key].parent;
  anchor.value = event.currentTarget as HTMLElement;
  originParent = rows.value[key].parent;
  childKey.value = key;
  history.pushState({...history.state, childCategory:true}, "");
}
function closeChild() {
  if (closingChild || !childKey.value) return;
  closingChild = true;
  history.back();
}
function back() {
  if (busy.value) return;
  if (childKey.value) closeChild();
  else if (editing.value) editing.value = false;
  else if (page.value) history.back();
  else emit("close");
  error.value = "";
}
async function save() {
  if (busy.value) return;
  const key = path.value;
  busy.value = true;
  try {
    await write("category", {
      owner: props.owner,
      book: props.book,
      operation: op.value,
      path: key || undefined,
      ...(primary.value && childKey.value ? {scope:"root", expectedRow: editOriginal} : {}),
      name: draft.value.name,
      parent: draft.value.parent,
      color: draft.value.color,
      icon: draft.value.icon,
    });
    if (childKey.value) closeChild();
    else editing.value = false;
    error.value = "";
  } catch (e) {
    error.value = String(e);
  } finally {
    busy.value = false;
  }
}
const options = computed(() => {
  if (tab.value !== "线性图标") {
    const groups = styledGroups(tab.value);
    return search.value ? Object.values(groups).flat() : groups[group.value] ?? [];
  }
  return linearChoices(group.value, search.value);
});
type Panel = "menu" | "background" | "style" | "reset" | "icon" | "color";
const panel = ref<Panel>(), selected = ref(""), color = ref(""), panelError = ref("");
const sheet = ref<HTMLDialogElement>(), fileInput = ref<HTMLInputElement>();
const panelTitle = computed(() => panel.value === "icon" || panel.value === "color" ? selected.value :
  panel.value === "background" ? "图标背景" : panel.value === "reset" ? "重置为默认风格" : panel.value === "style" ? "设置图标风格" : "系统图标选项");
const pendingFamily = ref("");
function chooseStyle(style: string, event: Event) {
  if (style === "线性") return saveAppearance("style", {style});
  pendingFamily.value = style;
  showPanel("background", event);
}
function dismissBackdrop(event: MouseEvent) {
  if ((panel.value !== "background" && panel.value !== "style") || event.target !== sheet.value) return;
  const bounds = sheet.value.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closePanel();
}
const triggers: HTMLElement[] = [];
function showPanel(value: Panel, event: Event, name = "") {
  triggers.push(event.currentTarget as HTMLElement);
  if (value === "icon") selected.value = name;
  if (value === "color") color.value = appearance.value.icons[selected.value]?.color || systemIcons[selected.value].color;
  history.pushState({...history.state, systemPanel:value}, "");
  panel.value = value;
  panelError.value = "";
  nextTick(() => {
    if (!sheet.value?.open) sheet.value?.showModal();
    sheet.value?.querySelector<HTMLElement>("button,input:not([hidden])")?.focus({preventScroll:true});
  });
}
function closePanel() {
  if (!busy.value) history.back();
}
let mounted = true;
async function saveAppearance(action: string, fields: Record<string,string | File> = {}) {
  if (busy.value) return;
  busy.value = true;
  panelError.value = "";
  const savedPanel = panel.value;
  const data = new FormData();
  data.set("action", action);
  for (const [key,value] of Object.entries(fields)) data.set(key,value);
  try {
    const result = await api("profile/system-icons?owner=" + props.owner, data);
    if (!mounted) return;
    appearance.value = result;
    if (panel.value && panel.value === savedPanel) history.go(-triggers.length);
  } catch (e) {panelError.value = String(e)}
  finally {busy.value = false}
}
function upload() {
  const file = fileInput.value?.files?.[0];
  if (fileInput.value) fileInput.value.value = "";
  if (file) void saveAppearance("image", {name:selected.value, image:file});
}
function leavePage() {
  if (childKey.value && history.state?.childCategory) return;
  if (childKey.value) {
    const key = childKey.value;
    const parent = rows.value[key]?.parent || originParent;
    closingChild = false;
    const restoreScroll = sorting.value;
    sorting.value = false;
    childKey.value = "";
    workflow.value = "";
    editing.value = false;
    nextTick(() => {
      if (restoreScroll) dialog.value?.scrollTo(0, sortOriginScroll);
      const fallback = Array.from(dialog.value?.querySelectorAll<HTMLButtonElement>(".parent button") ?? []).find(b=>b.ariaLabel===rows.value[parent]?.name);
      const tile = dialog.value?.querySelector<HTMLElement>(`[data-${primary.value ? "root" : "child"}-key="${CSS.escape(key)}"]`);
      (tile ?? fallback ?? dialog.value?.querySelector("button"))?.focus({preventScroll:true});
    });
    return;
  }
  if (panel.value) {
    const previous = history.state?.systemPanel as Panel | undefined;
    let trigger = triggers.pop();
    if (!previous) {
      trigger = triggers[0] ?? trigger;
      triggers.length = 0;
      sheet.value?.close();
    }
    panel.value = previous;
    panelError.value = "";
    nextTick(() => {
      if (previous) sheet.value?.querySelector<HTMLButtonElement>(`button[data-panel="${trigger?.dataset.panel}"]`)?.focus({preventScroll:true});
      else trigger?.focus({preventScroll:true});
    });
    return;
  }
  if (!page.value) return;
  const index = pages.indexOf(page.value);
  page.value = "";
  error.value = "";
  nextTick(() => requestAnimationFrame(() => {
    dialog.value?.scrollTo(0, listScroll);
    const trigger = dialog.value?.querySelectorAll<HTMLButtonElement>("footer button")[index];
    trigger?.focus({preventScroll:true});
    trigger?.scrollIntoView({block:"nearest"});
  }));
}
onMounted(() => {
  dialog.value?.showModal();
  window.addEventListener("popstate", leavePage);
});
onBeforeUnmount(() => { clearTimeout(noticeTimer); mounted = false; window.removeEventListener("popstate", leavePage) });
</script>
<template>
  <dialog
    ref="dialog"
    class="cat-manager"
    :class="{'icon-editor': editing, 'root-list': !editing && !page, 'system-list': page === pages[1]}"
    :aria-label="page || '分类管理'"
    aria-modal="true"
    @cancel.prevent="back"
  >
    <header>
      <button
        :aria-label="editing || page ? '返回分类列表' : '返回分类来源'"
        @click="back"
      >
        <Icon v-if="editing" name="back" :size="24" /><template v-else>‹</template>
      </button>
      <div v-if="page === pages[1]" class="system-heading">
        <strong>{{ page }}</strong>
        <small>当前图标风格：{{ systemStyle.label }}</small>
      </div>
      <strong v-else-if="page">{{ page }}</strong>
      <strong v-else-if="editing">{{ path ? `修改类型 "${editOriginal?.name}"` : `添加${op === "income" ? "收入" : "支出"}类型` }}</strong>
      <div v-else class="segments">
        <button
          v-for="(label, k) in { expense: '支出', income: '收入' }"
          :aria-pressed="op === k"
          @click="
            op = k;
            opened.clear();
          "
        >
          {{ label }}
        </button>
      </div>
      <button
        v-if="editing"
        aria-label="保存分类"
        :disabled="busy || !draft.name.trim()"
        @click="save()"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m3 12 7 8L21 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg></button
      ><button v-else-if="!page" aria-label="添加一级分类" @click="edit()">＋</button><button v-else-if="page === pages[1]" aria-label="系统图标选项" @click="showPanel('menu', $event)">···</button><span v-else style="width:44px" />
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="editing"
      ><section class="preview" :class="{ linear: draft.icon.startsWith('linear:') }">
        <CategorySymbol :row="draft" :path="path || draft.name" /><input
          v-model="draft.name"
          aria-label="分类名称"
          placeholder="分类名称"
          maxlength="120"
        />
      </section>
      <section class="palette">
        <span class="color-wheel"><input
          type="color"
          v-model="draft.color"
          aria-label="自定义颜色"
        /></span><button
          v-for="c in [
            '#f16554',
            '#ffa238',
            '#ffcc44',
            '#52b1ed',
            '#0088ff',
            '#705ada',
            '#47b891',
          ]"
          :key="c"
          :style="{ background: c, '--swatch': c }"
          :aria-label="c"
          :aria-pressed="draft.color === c"
          @click="draft.color = c"
        />
      </section>
      <section class="picker">
        <div class="segments">
          <button
            v-for="t in ['线性图标', 'Emoji', '彩色图标']"
            :aria-pressed="tab === t"
            @click="switchTab(t)"
          >
            {{ t }}<span v-if="t === '彩色图标'" aria-hidden="true"> (PRO)</span>
          </button>
        </div>
        <div class="icon-search">
          <Icon name="search" />
          <input v-model="search" aria-label="搜索图标" placeholder="输入关键词" />
        </div>
        <div class="library">
          <aside ref="rail" tabindex="0" aria-label="图标分组">
            <button
              v-for="g in families" :key="g"
              :aria-pressed="group === g"
              @click="group = g"
            >
              {{ g }}
            </button>
          </aside>
          <div class="icons" ref="results" tabindex="0" aria-label="图标选择" :class="{ illustrated: tab !== '线性图标', color: tab === '彩色图标' }">
            <button
              v-for="item in options.filter(
                (i) => i.label.includes(search) || i.token.includes(search),
              )"
              :key="item.token"
              :aria-label="item.label + '图标'"
              :aria-pressed="draft.icon === item.token"
              @click="draft.icon = item.token"
            >
              <CategorySymbol
                :row="{ ...draft, icon: item.token, color: 'light-dark(#e8e8ed, #38383c)' }"
                :path="item.label"
              />
              <span class="icon-label" :class="{ compact: item.label.length > 8 }">{{ item.label }}</span>
            </button>
          </div>
        </div>
      </section></template
    >
    <section v-else-if="page === pages[0]">
      <strong>{{op === "income" ? "收入" : "支出"}}</strong>
      <p v-if="!archived.length">暂无已归档分类</p>
      <div v-for="[key,row] in archived" :key="key" class="parent">
        <span>{{row.parent ? rows[row.parent].name + " / " : ""}}{{row.name}}</span>
        <button :disabled="busy || rows[row.parent]?.hidden" @click="restore(key)">{{rows[row.parent]?.hidden ? "先恢复一级分类" : "恢复"}}</button>
      </div>
    </section>
    <template v-else-if="page === pages[1]">
      <section v-for="group in systemGroups" :key="group.name" class="system-group">
        <h3>{{group.name}}</h3>
        <div><button v-for="item in group.items" :key="item.name" @click="showPanel('icon', $event, item.name)">
          <SystemSymbol :name="item.name"/><span>{{item.name}}</span>
        </button></div>
      </section>
      <dialog ref="sheet" class="system-sheet" :aria-label="panelTitle" @click="dismissBackdrop" @cancel.prevent="closePanel" @keydown.esc.stop>
        <template v-if="panel === 'menu'">
          <button data-panel="style" @click="showPanel('style',$event)">设置图标风格</button>
          <button data-panel="reset" @click="showPanel('reset',$event)">重置为默认风格</button>
        </template>
        <template v-if="panel === 'style'">
          <button v-for="style in ['线性','Emoji','彩色']" :data-panel="style" :aria-pressed="systemStyle.family === style" :disabled="busy" @click="chooseStyle(style,$event)">{{style}}</button>
        </template>
        <template v-if="panel === 'background'">
          <button v-for="background in ['透明','系统']" :key="background" :disabled="busy"
            @click="saveAppearance('style',{style:pendingFamily + ':' + background})">{{background === '透明' ? '背景色透明' : '跟随系统配色'}}</button>
        </template>
        <template v-if="panel === 'icon' || panel === 'color'">
          <div class="system-title"><SystemSymbol v-if="panel === 'color'" :name="selected"/>{{selected}}</div>
          <template v-if="panel === 'icon'">
            <button data-panel="color" :disabled="busy" @click="showPanel('color',$event)">选择颜色</button>
            <button :disabled="busy" @click="fileInput?.click()">选择自定义图片</button>
            <input ref="fileInput" type="file" hidden accept="image/jpeg,image/png" @change="upload"/>
          </template>
          <template v-else>
            <input v-model="color" type="color" aria-label="图标颜色"/>
            <button :disabled="busy" @click="saveAppearance('color',{name:selected,color})">保存</button>
          </template>
        </template>
        <template v-if="panel === 'reset'">
          <strong>重置为默认风格</strong><p>将本账号的 23 个系统图标恢复为线性，清除自定义颜色和图片。分类、账本和流水均保留。</p>
          <button :disabled="busy" @click="saveAppearance('reset')">确认重置</button>
        </template>
        <p v-if="panelError" role="alert">{{panelError}}</p>
        <button :disabled="busy" @click="closePanel">取消</button>
      </dialog>
    </template>
    <section v-else class="roots">
      <template v-for="[key, row] in children('')" :key="key"
        ><div class="parent">
          <button
            :aria-label="row.name"
            :aria-expanded="opened.has(key)"
            @click="opened.has(key) ? opened.delete(key) : opened.add(key)"
          >
            <small>{{ opened.has(key) ? "▾" : "▸" }}</small><CategorySymbol
              :row="row"
              :path="key"
              :has-children="!!children(key).length"
            /><span class="category-name">{{ row.name }}</span></button
          ><button
            class="more"
            :aria-label="'管理' + row.name"
            aria-haspopup="dialog" :aria-expanded="childKey === key" :data-root-key="key"
            @click="openActions(key,$event)"
          >
            ⋯
          </button>
        </div>
        <div v-if="opened.has(key)" class="children">
          <button
            v-for="[id, child] in children(key)"
            :aria-label="child.name"
            :key="id" :data-child-key="id"
            @click="openActions(id,$event)"
          >
            <CategorySymbol :row="child" :path="id" /><span class="category-name">{{ child.name }}</span></button
          ><button aria-label="添加子分类" @click="edit(key)">
            <b>＋</b>添加
          </button>
        </div>
        </template
      >
    </section>
    <ChildCategorySort v-if="sorting" :title="primary ? '一级分类排序' : '[' + (rows[childKey]?.name ?? childKey) + '] 二级分类排序'" :siblings="children(originParent)" :parent="originParent" :book="book" :owner="owner" :operation="op" @close="closeChild"/>
    <PrimaryCategoryFlow v-else-if="workflow && childKey" :initial="workflow" :owner="owner" :book="book" :operation="op" :source="childKey" :rows="rows" @close="closeChild"/>
    <ChildCategoryActions @workflow="startFlow" v-else-if="childKey && anchor && !editing" :owner="owner" :book="book" :operation="op" :primary="primary" :source="childKey" :rows="rows" :anchor="anchor" @sort="openSort" @edit="edit('',childKey)" @close="closeChild"/>
    <div v-if="notice" role="status" class="category-notice"><b aria-hidden="true">×</b><span>{{ notice }}</span></div>
    <CategoryFileDialog v-if="filesOpen" :owner="owner" :book="book" :operation="op" @close="closeFiles"/>
    <footer v-if="!page && !editing"><template v-for="(name,index) in pages" :key="name"><span v-if="index" aria-hidden="true"> | </span><button @click="openFooter(name,$event)">{{name}}</button></template></footer>
  </dialog>
</template>
<style scoped>
.category-notice {
  position: fixed;
  z-index: 3;
  top: max(2px, calc(env(safe-area-inset-top) - 3px));
  left: 50%;
  transform: translateX(-50%);
  width: min(66%, 260px);
  min-height: 50px;
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 6px 16px;
  border-radius: 30px;
  background: light-dark(#ffffffdf, #363636c9);
  backdrop-filter: blur(14px);
  box-shadow: inset 0 0 0 1px #8885;
  pointer-events: none;
}
.category-notice b { color: #ff4248; font: 700 32px/1 sans-serif; }
.category-notice span { max-width: 156px; text-align: center; font-size: 14px; line-height: 18px; color: light-dark(var(--text), #ccc); }
.cat-manager {
  box-sizing: border-box;
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(100%, 520px);
  height: 100dvh;
  max-height: none;
  max-width: 100%;
  padding: 0 16px 24px;
  border: 0;
  background: light-dark(var(--bg), #111);
  color: light-dark(var(--text), #fff);
  overflow: auto;
  color-scheme: inherit;
}
footer { text-align: center; font-size: 12px; color: var(--muted); }
.cat-manager footer button { background: transparent; min-height: 44px; padding-inline: 5px; }
.category-name { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.system-heading { text-align: center; line-height: 21px; font-size: 17px; }
.system-heading small { font-size: 10px; line-height: 15px; color: light-dark(var(--muted), #888); }
.cat-manager .system-group {
  padding: 0;
  margin: 17px 2px 0;
  background: transparent;
}
.cat-manager .system-group:first-of-type { margin-top: 3px; }
.system-group h3 { font-size: 14px; line-height: 20px; font-weight: 500; margin: 0 3px 8px; }
.cat-manager .system-group > div {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0;
  padding: 0 5px;
  background: light-dark(var(--card), #232323);
  border: 0;
  border-radius: 26px;
}
.cat-manager .system-group button {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 8px;
  background: transparent;
  --symbol-size: 35px;
  padding: 16.5px 0 10px;
  font-size: 12px;
  line-height: 18px;
}
.cat-manager button {-webkit-tap-highlight-color:transparent}
.system-sheet {
  position: fixed;
  inset: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
  margin: auto;
  width: min(320px, calc(100vw - 32px));
  max-height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px);
  box-sizing: border-box;
  padding: 16px;
  border: 0;
  border-radius: 36px;
  background: light-dark(#f8f8f9c9, #39393999);
  color: inherit;
  backdrop-filter: blur(9px);
  box-shadow: inset 0 0 0 1px #8883, 0 8px 28px #0003;
}
.system-sheet[open] { display: grid; gap: 8px; }
.system-sheet::backdrop { background: #0008; }
.cat-manager .system-sheet button,
.cat-manager .system-sheet button[aria-pressed="true"] {
  min-height: 48px;
  border-radius: 24px;
  background: light-dark(#ffffffc9, #ffffff22);
  font-size: 17px;
}
.system-sheet button:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
.system-title { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 38px; font-size: 17px; }
.system-sheet input[type=color] {width:100%;height:48px}
.system-sheet p {margin:4px;line-height:1.5}

pre {white-space:pre-wrap;overflow-wrap:anywhere}
.cat-manager::backdrop {
  background: #000b;
}
.cat-manager header,
.parent,
.preview,
.palette,
.segments {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cat-manager header {
  position: sticky;
  top: 0;
  z-index: 1;
  justify-content: space-between;
  background: light-dark(var(--bg), #111);
  padding: 16px 0;
}
.cat-manager button {
  background: light-dark(var(--cell), #29292b);
  color: inherit;
  border: 0;
  border-radius: 12px;
  padding: 8px;
  cursor: pointer;
}
.cat-manager header > button {
  border-radius: 50%;
  width: 44px;
  height: 44px;
  font-size: 26px;
  line-height: 1;
}
.cat-manager section {
  background: light-dark(var(--card), #202021);
  border-radius: 18px;
  padding: 14px;
  margin: 10px 0;
}
.cat-manager .segments {
  background: light-dark(var(--cell), #303033);
  border-radius: 25px;
  padding: 3px;
  gap: 0;
}
.segments button {
  flex: 1;
  background: transparent;
  padding: 6px 14px;
}
.cat-manager button[aria-pressed="true"] {
  background: light-dark(var(--line), #59595e);
}
.parent {
  justify-content: space-between;
  border-bottom: 1px solid #444;
  min-height: 64px;
}
.parent > button:first-child {
  flex: 1;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 12px;
  background: none;
  font-size: 17px;
}
.parent small {
  color: light-dark(var(--muted), #aaa);
}
.parent .more {
  color: #159aff;
  border: 1px solid;
  border-radius: 50%;
  padding: 0;
  width: 23px;
  height: 23px;
  min-height: 23px;
  line-height: 18px;
}
.children,
.icons {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px 2px;
}
.children {
  background: light-dark(var(--bg), #171718);
  padding: 12px 4px;
  border-radius: 14px;
}
.children button,
.icons button {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 6px;
  font-size: 12px;
  padding: 4px 0;
  background: none;
  overflow-wrap: anywhere;
}
.children b {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: light-dark(var(--line), #555);
  font-size: 22px;
}
.icon-editor .preview {
  --symbol-size: 50px;
  gap: 13px;
  padding-inline-start: 13px;
}
.icon-editor .preview .category-symbol { border-radius: 34%; }
.cat-manager .preview input[aria-label="分类名称"] {
  height: 50px;
  font-size: 17px;
  padding-inline: 15px;
  border-radius: 15px;
  background: light-dark(var(--cell), #38383c);
}
.cat-manager input:not([type="color"]) {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 12px;
  border: 0;
  border-radius: 12px;
  background: light-dark(var(--cell), #39393c);
  color: light-dark(var(--text), white);
}
.palette {
  overflow-x: auto;
}
.icon-editor .palette { gap: 15px; scrollbar-width: none; }
.icon-editor .palette button { position: relative; }
.icon-editor .palette button::after { content: none; }
.icon-editor .palette button:first-of-type::before {
  content: "系统配色";
  position: absolute;
  top: -7px;
  left: 10px;
  padding: 0 3px;
  border-radius: 4px;
  white-space: nowrap;
  font-size: 8px;
  line-height: 12px;
  background: light-dark(#eeeef0, #38383c);
  color: light-dark(#666, #aaa);
}
.icon-editor .palette > button,
.color-wheel {
  box-sizing: border-box;
  flex: none;
  width: 40px;
  height: 40px;
  min-height: 40px;
  padding: 0;
  border-radius: 50%;
}
.color-wheel {
  position: relative;
  background: conic-gradient(#ffc800, #ff972b, #ff402e, #b44fa7, #6058df, #009dff, #31bc52, #9dc72d, #ffc800);
}
.cat-manager.icon-editor .color-wheel input[type="color"] {
  border: 0;
  min-height: 100%;
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.color-wheel:has(:focus-visible) {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
.palette button[aria-pressed="true"] {
  box-shadow: inset 0 0 0 4px var(--swatch), inset 0 0 0 7px white;
}
.library {
  gap: 15px;
  margin-top: 11px;
  margin-right: -7.5px;
}
.library aside {
  display: grid;
  align-content: start;
  gap: 15px;
}
.icons {
  flex: 1;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
@media (max-width: 600px) {
  .cat-manager {
    padding-top: env(safe-area-inset-top);
    padding-bottom: max(24px, env(safe-area-inset-bottom));
  }
  .cat-manager:is(.root-list, .system-list) {
    padding-top: 0;
    padding-bottom: calc(18px + env(safe-area-inset-bottom));
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .cat-manager.system-list { padding-bottom: calc(30px + env(safe-area-inset-bottom)); }
  .cat-manager:is(.root-list, .system-list) > header {
    padding: max(4px, env(safe-area-inset-top)) 16px 10px;
    margin-inline: -16px;
  }
  .system-list > header {
    background: light-dark(#ffffffd9, #191919cb);
    backdrop-filter: blur(10px);
    box-shadow: inset 0 -1px #8881;
  }
  .root-list > header .segments {
    width: min(170px, 48%);
    height: 37px;
    background: light-dark(var(--cell), #303030);
    box-shadow: inset 0 0 0 1px #8883;
    padding: 4px;
  }
  .root-list > header .segments button { border-radius: 20px; height: 100%; min-height: 0; padding: 0; font-size: 13px; }
  .root-list > header button[aria-pressed="true"] { background: light-dark(#fff, #191919); font-weight: 600; }
  .cat-manager:is(.root-list, .system-list) > header > button {
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0;
    padding: 0;
    background: light-dark(var(--card), #303030);
    box-shadow: inset 0 0 0 1px #8883, 0 2px 12px #0001;
  }
  .cat-manager:is(.root-list, .system-list) > header > button:first-child::before {
    content: '';
    width: 12px;
    height: 12px;
    border-left: 2.5px solid;
    border-bottom: 2.5px solid;
    transform: translateX(2px) rotate(45deg);
  }
  .root-list > header > button:last-child::before, .children b::before {
    content: '';
    width: 17px;
    height: 17px;
    background: linear-gradient(currentColor 0 0) center/2px 100% no-repeat,
      linear-gradient(currentColor 0 0) center/100% 2px no-repeat;
  }
  .system-list > header > button:last-child::before {
    content: '';
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 8px 0, -8px 0;
  }
  .cat-manager .roots {
    margin-inline: 2px;
    margin-bottom: 4px;
    padding: 0 18px;
    background: light-dark(var(--card), #1c1c1c);
    border-radius: 21px;
  }
  .cat-manager .roots > .parent {
    position: relative;
    min-height: 65px;
    padding: 0;
    border: 0;
  }
  .roots > .parent:not(:last-child):not(:has(+ .children))::after {
    content: '';
    position: absolute;
    inset: auto -18px 0 2px;
    height: 1px;
    background: light-dark(var(--line), #393939);
  }
  .cat-manager .roots > .children {
    display: grid;
    background: light-dark(var(--bg), #161616);
    padding: 15.5px 10px;
    grid-auto-rows: minmax(56.333px, auto);
    gap: 23.667px 0;
    border: 0;
    border-radius: 18px;
  }
  .roots:has(> .children:last-child) { padding-bottom: 10px; }
  .parent { --symbol-size: 35px; }
  .parent > button:first-child { min-width: 0; padding-left: 2px; gap: 11px; font-size: 16px; }
  .roots .parent small {
    width: 6px;
    flex: none;
    height: 8px;
    font-size: 0;
    background: currentColor;
    clip-path: polygon(0 0, 100% 50%, 0 100%);
  }
  .roots .parent [aria-expanded="true"] small { transform: rotate(90deg); }
  .children { --symbol-size: 30px; }
  .children b {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    background: light-dark(var(--line), #606060);
    font-size: 0;
  }
  .children button { gap: 8px; padding: 0; min-width: 0; grid-template-columns: minmax(0, 1fr); line-height: 18px; }
  .children .category-name { max-width: min(100%, 4.5em); }
  .parent .more {
    flex: none;
    width: 44px; height: 44px; border: 0; background: none; position: relative;
    transform: translateX(12px);
    font-size: 0;
    color: light-dark(#0878d4, #009aff);
  }
  .parent .more::before {
    content: ""; position: absolute; inset: 12px; border: 1.5px solid; border-radius: 50%;
  }
  .parent .more::after {
    content: '';
    position: absolute;
    inset: 21px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: -4px 0, 4px 0;
  }
}
/* The modal is in the top layer, but its app ancestors still own scroll offsets. */
:global(:is(html, body, #app, main.page, .ipad-pane, .entry-scroll):has(.icon-editor[open])) {
  overflow: hidden;
  overscroll-behavior: none;
}
.cat-manager.icon-editor {
  container: category-editor / size;
  padding-inline: 15px;
  padding-top: max(8px, env(safe-area-inset-top));
  top: var(--editor-top, 0px);
  bottom: auto;
  height: var(--editor-height, 100dvh);
  display: flex;
  flex-direction: column;
  overflow: clip;
  overscroll-behavior: none;
  padding-bottom: max(8px, env(safe-area-inset-bottom));
}
.icon-editor::backdrop { touch-action: none; }
.cat-manager.icon-editor header { padding: 0 1px 5px; }
.icon-editor header strong { font-size: 17px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.icon-editor header > button {
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  background: light-dark(var(--cell), #303030);
  box-shadow: inset 0 0 0 .5px #ffffff28, 0 2px 7px #0002;
}
.icon-editor header button[aria-label="保存分类"] { background: #0391ff; color: white; }
.cat-manager.icon-editor section {
  margin: 10px 0 0;
  padding-block: 15px;
  padding-right: 15px;
  background: var(--card);
  border-radius: 16px;
}
.cat-manager.icon-editor :is(.palette, .picker) { padding-left: 15px; }
.cat-manager.icon-editor .picker { padding-bottom: 0; overflow: clip; }
.icon-editor .picker > .segments {
  height: 31px;
  border: 0;
  margin: 0 0 9px;
  padding: 2px;
  background: light-dark(#eeeeef, #313134);
}
.icon-editor .segments button {
  height: 27px;
  min-height: 0;
  min-width: 0;
  padding: 0;
  font-size: clamp(10px, 3.6cqw, 13px);
  white-space: nowrap;
  border-radius: 16px;
}
.icon-editor .segments button[aria-pressed=true] { background: light-dark(white, #69696d); }
.icon-editor .icon-search { position: relative; margin-inline: -2px; padding: 0; width: auto; border: 0; }
.icon-search svg { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); pointer-events: none; }
.cat-manager .icon-search input[aria-label="搜索图标"] {
  height: 44px;
  padding: 0 12px 0 40px;
  font-size: 17px;
  border-radius: 22px;
  background: light-dark(var(--cell), #262626);
}
.icon-search input::placeholder { color: light-dark(#77777c, #9c9ca1); }
.icon-editor > *, .icon-editor .picker > * { flex: none; }
.icon-editor header, .icon-editor .preview, .icon-editor .segments { touch-action: none; }
.icon-editor .palette {
  overflow: auto hidden;
  touch-action: pan-x;
  overscroll-behavior: contain;
}
.icon-editor .picker, .icon-editor .picker > .library {
  flex: 1 1 0;
  min-height: 0;
}
.icon-editor .picker { display: flex; flex-direction: column; }
.icon-editor .picker > .library {
  width: auto;
  display: flex;
  align-items: stretch;
  padding: 0;
  border: 0;
  overflow: clip;
}
.icon-editor .library aside {
  width: min(65px, 20cqw);
  flex: none;
  padding-bottom: 20px;
}
.icon-editor .library aside, .icon-editor .icons {
  overflow: hidden auto;
  touch-action: pan-y;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.icon-editor .library aside button {
  min-height: 0;
  height: 35px;
  padding: 0 2px;
  font-size: 15px;
  background: light-dark(#eeeef0, #38383c);
}
.icon-editor .library aside button[aria-pressed=true] {
  background: linear-gradient(140deg, #3296ff, #7bc4ff);
  color: white;
}
.icon-editor .icons {
  min-width: 0;
  min-height: 0;
  margin-left: -7.5px;
  align-content: start;
  --symbol-size: min(45px, 16cqw);
  grid-auto-rows: 69px;
  gap: 16px 0;
  padding-bottom: 16px;
}
.icon-editor .icons button {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: var(--symbol-size) 16px;
  gap: 7px;
  min-width: 0;
  height: auto;
  padding: 0;
  background: none;
  font-size: clamp(10px, 3.4cqw, 12px);
  line-height: 16px;
  color: light-dark(#61616a, #7f7f7f);
}
.icon-editor .icon-label {
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.icon-editor .icon-label.compact { font-size: 10px; }
.icon-editor .icons .category-symbol { color: light-dark(#45454a, #f0f0f0); }
.icon-editor .icons.illustrated .category-symbol { border-radius: 34%; }
.icon-editor :deep(.reference-mask) { mask-position: center; }
.icon-editor .preview.linear :deep(.reference-mask) { mask-size: 76%; }
.icon-editor .icons :deep(.reference-mask) { mask-size: 73%; }
.icon-editor .icons.color :deep(img) { width: 64%; height: 64%; }
/* The preview already mirrors the draft; keep a separate keyboard focus cue. */
.icon-editor .icons button:focus-visible { outline-offset: -2px; }
@container category-editor (max-height: 650px) {
  .cat-manager.icon-editor header { padding-block: 4px; }
  .cat-manager.icon-editor section { margin: 2px 0; padding-block: 8px; }
  .cat-manager.icon-editor .palette { min-height: 0; }
}
@container category-editor (max-height: 400px) {
  .cat-manager.icon-editor header { padding-block: 2px; }
  .icon-editor header > button { height: 32px; min-height: 32px; }
  .cat-manager.icon-editor section { padding-block: 3px; }
  .icon-editor .preview { --symbol-size: 32px; }
  .icon-editor .palette button:first-of-type::before { display: none; }
  .cat-manager.icon-editor .preview input,
  .cat-manager.icon-editor input[aria-label="搜索图标"] {
    height: 32px;
    min-height: 32px;
    padding-block: 4px;
  }
  .icon-editor .picker > .segments { margin: 0 0 4px; }
  .icon-editor .picker > .library { margin-top: 4px; }
}
</style>