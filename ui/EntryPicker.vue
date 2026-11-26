<script setup lang="ts">
import { currencyLabel } from "./currencyCatalog";
import {bookAccounts} from "./assetPreferences";
import { appBase } from "./appBase";
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from "vue";
import { api, s, fmt, reload, type Row, currencies } from "./store";
import { useRulePicker } from "./useRulePicker";
import { randomUUID } from "./uuid";
import { iconForAccount } from "./iconTokens";
import { catalog, sections, tagColor } from "./tagCatalog";
import Icon from "./Icon.vue";
import PlaceMap from "./PlaceMap.vue";
const p = defineProps<{
  tool: string;
  draft: Row;
  files: File[];
  owner: number;
  recurring?: boolean;
  existing?: number;
  other?: number;
}>();
const emit = defineEmits<{ close: []; apply: [Row] }>();
const query = ref(""),
  account = ref(p.draft.account),
  tags = ref<string[]>([...p.draft.tags]);
const managingFavorites = ref(false);
const favoriteChanges = ref(new Map(Object.entries<boolean>(p.draft.tagChanges || {})));
function isFavorite(tag: string) {
  return favoriteChanges.value.get(tag) ?? (s.settings.tags || []).includes(tag);
}
const budget = ref(!!p.draft.excludeBudget),
  stats = ref(!!p.draft.excludeStats),
  location = ref<Row | null>(p.draft.location || null);
const isAccount = computed(() =>
  ["账户", "转入账户", "转出账户"].includes(p.tool),
);
const adding = ref(false),
  name = ref(""),
  kind = ref("钱包"),
  unit = ref(p.draft.currency),
  busy = ref(false),
  message = ref("");
const rulePicker = p.recurring ? useRulePicker(() => emit("close"), () => {
  if (busy.value) {
    history.pushState({...history.state}, "");
    return true;
  }
  if (!adding.value) return false;
  adding.value = false;
  message.value = "";
  nextTick(() => dialog.value?.querySelector<HTMLButtonElement>(".add-account")?.focus());
  return true;
}) : undefined;
const dialog = rulePicker?.panel ?? ref<HTMLDialogElement>();
function close() {
  if (busy.value) return;
  if (rulePicker) rulePicker.dismiss();
  else emit("close");
}
function beginAdd() {
  unit.value = currencies.value.includes(p.draft.currency) ? p.draft.currency : currencies.value[0] || "";
  if (rulePicker) {
    history.pushState({...history.state}, "");
    name.value = "";
    kind.value = "钱包";
    accountKey = randomUUID();
  }
  adding.value = true;
  nextTick(() => dialog.value?.querySelector<HTMLInputElement>(".tool-content input")?.focus());
}
function choose(id:number|null) {
  account.value = id;
  if (rulePicker) {
    emit("apply",{account:id});
    rulePicker.dismiss();
  }
}

const current = computed(() => catalog(p.draft.book));
const allTags = computed(() => [...current.value.tags.map(tag => tag.name), ...tags.value]);
const groups = computed(() => sections(current.value, tags.value).map(group => ({
  ...group,
  items: group.tags.filter(tag => tag.name.includes(query.value.trim())),
})));
const accounts = computed(() =>
  bookAccounts(p.draft.book,true).filter((a) =>
    [a.name, a.kind, a.currency].join(" ").toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
);
const credits = ref<Row>({});
const existing = ref<Row[]>([]),
  files = ref([...p.files]);
const urls = new Map<File, string>();
function receiptUrl(hash: string) {
  return appBase + "api/v1/receipts/" + p.existing + "/" + hash + "?owner=" + p.owner;
}
function preview(f: File) {
  if (!urls.has(f)) urls.set(f, URL.createObjectURL(f));
  return urls.get(f);
}
onBeforeUnmount(() => urls.forEach((u) => URL.revokeObjectURL(u)));
onMounted(async () => {
  if (!rulePicker) dialog.value?.showModal();
  if (
    isAccount.value &&
    s.accounts.some((a) => a.kind === "信贷" && a.limit != null)
  ) {
    try {
      credits.value = await api("credit", { month: p.draft.date.slice(0, 7),book:p.draft.book,owner:p.owner });
    } catch {
      /* Balance remains available offline. */
    }
  }
  if (p.tool === "图片" && p.existing) {
    try {
      existing.value = (
        await api("receipts/" + p.existing + "?owner=" + p.owner)
      ).items;
    } catch (e) {
      message.value = String(e);
    }
  }
});
function toggle(t: string) {
  tags.value = tags.value.includes(t)
    ? tags.value.filter((v) => v !== t)
    : [...tags.value, t];
}
async function addAccount() {
  if (!name.value.trim() || busy.value) return;
  busy.value = true;
  try {
    const result = await api("write", {
      action: "account",
      key: accountKey,
      data: {
        owner: p.owner,
        book: p.draft.book,
        date: p.draft.date,
        name: name.value.trim(),
        currency: unit.value,
        kind: kind.value,
      },
    });
    await reload();
    account.value = result.id;
    accountKey = randomUUID();
    if (rulePicker) { query.value = ""; rulePicker.dismiss(); return; }
    adding.value = false;
    await nextTick();
    dialog.value?.querySelector<HTMLButtonElement>(".confirm")?.focus();
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
let accountKey = randomUUID();
function selectFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  if (s.settings.billImagesEnabled === false) { input.value = ""; return; }
  const selected = Array.from(input.files || []);
  input.value = "";
  if (
    selected.some(
      (f) =>
        !f.type.startsWith("image/") ||
        !f.size ||
        f.size > 524288 ||
        f.name.length > 120,
    )
  ) {
    message.value = "请选择每张不超过 512 KiB 的图片（文件名最多 120 字）";
    return;
  }
  files.value.push(...selected);
  message.value = "";
}
function confirm() {
  if (isAccount.value) emit("apply", { account: account.value });
  else if (p.tool === "位置") emit("apply", { location: location.value });
  else if (p.tool === "标记")
    emit("apply", { excludeBudget: budget.value, excludeStats: stats.value });
  else if (p.tool === "标签")
    emit("apply", {
      tags: tags.value,
      tagChanges: Object.fromEntries(favoriteChanges.value),
    });
  else emit("apply", { files: files.value });
}
</script>
<template>
  <dialog
    ref="dialog"
    class="tool-dialog"
    :data-tool="isAccount ? 'account' : tool"
    :class="{ recurring, full: tool === '位置', tall: isAccount || tool === '标签' }"
    :aria-label="recurring ? (adding ? '添加账户' : '选择账户') : tool === '标记' ? '更多设置' : tool"
    @cancel.prevent="close"
    @click="$event.target === dialog && close()"
  >
    <section class="tool-body">
      <i class="handle"></i>
      <header>
        <button :disabled="busy" :aria-label="recurring ? '关闭' : '取消'" @click="close">{{ recurring ? "×" : "取消" }}</button>
        <h2>
          {{
            managingFavorites ? "管理常用标签" : adding
              ? "添加账户"
              : recurring ? "选择账户"
                : tool === "标记"
                  ? "更多设置"
                  : tool
          }}
        </h2>
        <button v-if="managingFavorites" @click="managingFavorites = false">返回</button>
        <button v-else-if="recurring && !adding" class="add-account" @click="beginAdd">添加账户</button>
        <button v-else
          class="confirm"
          :disabled="
            busy ||
            (tool === '位置' && !location) ||
            (adding ? !name.trim() : isAccount && tool !== '账户' && !account)
          "
          @click="
            adding ? addAccount() : confirm()
          "
        >
          {{ adding ? "创建" : "确定" }}
        </button>
      </header>
      <div class="tool-content">
        <template v-if="isAccount">
          <template v-if="adding"
            ><label>账户名称<input v-model="name" /></label
            ><label
              >类型<select v-model="kind">
                <option
                  v-for="k in [
                    '钱包',
                    '银行',
                    '信贷',
                    '交通卡',
                    '借入',
                    '借出',
                  ]"
                >
                  {{ k }}
                </option>
              </select></label
            ><label
              >币种<select v-model="unit">
                <option v-for="c in currencies" :key="c" :value="c">{{ currencyLabel(c) }}</option>
              </select></label
            ></template
          >
          <template v-else
            ><input
              type="search"
              aria-label="搜索账户"
              :placeholder="recurring ? '请输入账户名称' : '搜索账户'"
              v-model="query"
            /><button
              v-if="tool === '账户'"
              class="account-row"
              :aria-pressed="account == null"
              @click="choose(null)"
            >
              {{ recurring ? "不选择账户" : "无账户" }}
            </button>
            <button
              v-for="a in accounts"
              :key="a.id"
              class="account-row"
              :aria-pressed="a.id === account"
              :disabled="a.id === other"
              @click="choose(a.id)"
            >
              <Icon :name="iconForAccount(a.kind)" /><span
                >{{ a.name }}<small>{{ a.kind }}</small></span
              ><span v-if="a.balance != null" class="balance"
                >{{ a.currency }} {{ fmt(recurring ? a.balance : credits[a.id]?.available ?? a.balance, a.currency) }}
                <small v-if="recurring && a.limit != null && credits[a.id]?.available != null">
                  可用额度 {{ a.currency }} {{ fmt(credits[a.id].available, a.currency) }}
                </small>
                <small v-else>{{ !recurring && credits[a.id]?.available != null ? "可用额度" : "余额" }}</small></span
              >
            </button>
            <button v-if="!recurring" @click="beginAdd">＋ 添加账户</button></template
          ></template
        >
        <template v-if="tool === '标签'"
          ><input
            type="search"
            aria-label="搜索或创建标签"
            placeholder="搜索或创建标签"
            v-model="query"
          />
          <button
            v-if="!managingFavorites && current.enabled && query.trim() && !allTags.includes(query.trim())"
            @click="
              toggle(query.trim());
              query = '';
            "
          >
            创建「{{ query.trim() }}」
          </button>
          <details v-for="g in groups" :key="g.id ?? 0" open>
            <summary>{{ g.name }}（{{ g.items.length }}）</summary>
            <button
              v-for="t in g.items" :key="t.name" :style="{color:tagColor(t)}"
              class="tag"
              :aria-pressed="
                managingFavorites ? isFavorite(t.name) : tags.includes(t.name)
              "
              @click="managingFavorites ? favoriteChanges.set(t.name, !isFavorite(t.name)) : toggle(t.name)"
            >
              {{ t.name }}
            </button>
          </details>
          <button v-if="!managingFavorites" @click="managingFavorites = true">管理常用标签</button>
          </template
        >
        <template v-if="tool === '标记'"
          ><label class="flag"
            >标记为不计入预算<input type="checkbox" v-model="budget" /></label
          ><label class="flag"
            >标记为不计入收支<input type="checkbox" v-model="stats" /></label
        ></template>
        <template v-if="tool === '位置'"
          ><PlaceMap
            :value="draft.location"
            @change="location = $event"
          /><button @click="emit('apply', { location: null })">
            清除位置并退出
          </button></template
        >
        <template v-if="tool === '图片'"
          ><div v-if="s.settings.billImagesEnabled !== false" class="image-actions">
            <label
              ><Icon name="paperclip" />选择设备图片<input
                type="file"
                accept="image/*"
                multiple
                @change="selectFiles"
            /></label>
            <label
              ><Icon name="camera" />拍照<input
                type="file"
                accept="image/*"
                capture="environment"
                @change="selectFiles"
            /></label>
          </div>
          <small v-if="s.settings.billImagesEnabled !== false">每张最多 512 KiB</small>
           <small v-else>账单图片已关闭</small>
          <div class="photos">
            <figure v-for="r in existing" :key="r.sha256">
              <a :href="receiptUrl(r.sha256)" download
                ><img
                  v-if="/\.(png|jpe?g|webp|gif|avif)$/i.test(r.name)"
                  :src="receiptUrl(r.sha256) + '&thumbnail=1'"
                  alt=""
                  loading="lazy"
                />{{ r.name }}</a
              >
              <figcaption>已保存</figcaption>
            </figure>
            <figure v-for="(f, i) in files">
              <img :src="preview(f)" :alt="f.name" />
              <figcaption>{{ f.name }}</figcaption>
              <button @click="files.splice(i, 1)">移除</button>
            </figure>
          </div></template
        >
        <p v-if="message" role="alert">{{ message }}</p>
      </div>
    </section>
  </dialog>
</template>
<style>
html:has(.tool-dialog[open]) {
  overflow: hidden;
}
.tool-dialog {
  padding: 0;
  border: 0;
  background: transparent;
  color: light-dark(var(--text), #fafafa);
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-width: 100%;
  max-height: 96dvh;
  overflow: visible;
  color-scheme: inherit;
}
.tool-dialog::backdrop {
  background: #000a;
}
.tool-body {
  margin: 0;
  padding: 0;
  background: light-dark(var(--card), #1b1b1e);
  border-radius: 24px 24px 0 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  max-height: 96dvh;
  padding-bottom: env(safe-area-inset-bottom);
}
.tool-dialog.tall .tool-body {
  height: min(78dvh, 720px);
}
.tool-dialog.full,
.tool-dialog.full .tool-body {
  height: 100dvh;
  max-height: 100dvh;
}
.tool-dialog.full .tool-body {
  border-radius: 0;
  padding-top: env(safe-area-inset-top);
}
.handle {
  align-self: center;
  width: 38px;
  height: 4px;
  border-radius: 4px;
  background: light-dark(var(--line), #5c5c62);
  margin: 9px;
}
.tool-body header,
.flag,
.account-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.tool-body header {
  padding: 0 12px 8px;
  border-bottom: 1px solid #333;
}
.tool-body h2 {
  font-size: 17px;
  margin: 0;
}
.tool-body button,
.tool-body summary {
  min-height: 44px;
}
.tool-body header button {
  background: none;
  color: #91bdff;
}
.tool-content {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 14px;
  display: grid;
  align-content: start;
  gap: 10px;
}
.tool-content input:not([type="checkbox"]),
.tool-content select {
  width: 100%;
  min-height: 40px;
  border-radius: 10px;
  padding: 8px;
  background: light-dark(var(--cell), #303034);
  color: light-dark(var(--text), white);
}
.tool-content .account-row {
  justify-content: flex-start;
  text-align: start;
}
.tool-content small {
  display: block;
  color: light-dark(var(--muted), #bcbcc2);
}
.balance {
  margin-left: auto;
  text-align: end;
}
.tool-content [aria-pressed="true"] {
  box-shadow: inset 0 0 0 2px #7baeff;
}
.tool-content .tag {
  border-radius: 24px;
  margin: 3px;
}
.flag input[type=checkbox] {appearance:none;width:44px;height:26px;border:0;border-radius:20px;background: light-dark(var(--line), #48484f);position:relative;cursor:pointer}
.flag input[type=checkbox]::before {content:"";position:absolute;inset:3px auto 3px 3px;width:20px;border-radius:50%;background:white}
.flag input[type=checkbox]:checked {background:#349459}
.flag input[type=checkbox]:checked::before {left:21px}
.flag {
  min-height: 48px;
}
.image-actions {
  display: flex;
  gap: 10px;
}
.image-actions label {
  position: relative;
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  min-height: 80px;
  border-radius: 14px;
  background: light-dark(var(--cell), #303034);
  cursor: pointer;
}
.image-actions input[type="file"] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.image-actions label:focus-within {
  outline: 2px solid #91bdff;
}
.photos {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.photos figure {
  margin: 0;
  width: 100px;
  overflow-wrap: anywhere;
}
.photos img {
  width: 100%;
  height: 90px;
  object-fit: cover;
  border-radius: 12px;
}
.tool-content summary {
  cursor: pointer;
}
.tool-content p:empty {
  display: none;
}
@media (prefers-reduced-motion: no-preference) {
  .tool-dialog[open] {
    animation: tool-enter 0.15s ease-out;
  }
  @keyframes tool-enter {
    from {
      transform: translateY(12px);
      opacity: 0.8;
    }
  }
}
@media (max-width: 600px) {
  [data-tool="account"].tall .tool-body { height:min(74.65dvh,calc(100dvh - env(safe-area-inset-top))) }
  [data-tool="account"] .account-row { min-height:65px }
  [data-tool="标签"].tall .tool-body { height:66.2dvh }
  [data-tool="标记"] .tool-body { height:27.47dvh; min-height:min(205px,90dvh) }
  [data-tool="标签"] .handle { margin:4px }
  [data-tool="标签"] header { padding-bottom:0 }
  [data-tool="标签"] .tool-content { padding-top:5px }
  [data-tool="标记"] .flag { background:light-dark(var(--cell),#232325); border-radius:12px; padding:0 12px; margin:0 }
  .tool-dialog:not([data-tool="图片"])::backdrop { background:rgb(0 0 0 / 29.4%) }
  .tool-dialog.full .tool-body { position:relative; isolation:isolate }
  .tool-dialog.full .handle { display:none }
  .tool-dialog.full header { z-index:1; background:var(--card); padding-top:6px }
  .tool-dialog.full .tool-content { pointer-events:none; flex:1; display:flex; flex-direction:column; min-height:0; padding:10px; gap:4px }
  .tool-dialog.full .tool-content > * { pointer-events:auto }
  .tool-dialog.full .map { position:absolute; inset:0; z-index:-1; width:100%; height:100% }
  .tool-dialog.full .map-controls { display:flex; justify-content:flex-end; margin-bottom:auto }
  .tool-dialog.full .tool-content > :is(small,label,details,p:not(:empty)) { background:var(--card); border-radius:10px; padding:4px 10px; margin-block:0 }
  .tool-dialog.full .tool-content > :not(.map) { flex-shrink:0 }
  .tool-dialog.full details[open] { max-height:36dvh; overflow:auto }
}
.tool-dialog.recurring.tall .tool-body {height:min(82.4dvh,820px);box-sizing:border-box}
.recurring .tool-body header {display:grid;grid-template-columns:1fr auto 1fr;background:transparent;min-height:48px;height:auto;margin:0}
.recurring header button:first-child {justify-self:start;color:inherit;font-size:22px}
.recurring header button:last-child {justify-self:end}
.recurring .account-row {min-width:0}
.recurring .account-row span {overflow-wrap:anywhere}
</style>
