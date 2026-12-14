<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import AccountBadge from "./AccountBadge.vue";
import Icon from "./Icon.vue";
import { isPersonalLoan } from "./assetPreferences";
import { loanAccounts, loanEditorSeed, loanKinds, loanRoute, reorderLoanAccounts, type LoanKind, type LoanPage } from "./assetLoans";
import type { Row } from "./store";

const props = defineProps<{
  page: LoanPage;
  accounts: Row[];
  ownerBook: number;
  archivedIds: ReadonlySet<number>;
  onHome: boolean;
  assetEnabled: boolean;
  active: boolean;
  blocked?: boolean;
  balance: (account: Row) => string;
  save: (changes: Row) => Promise<unknown>;
}>();
const emit = defineEmits<{
  navigate: [path: string, replace?: boolean];
  back: [];
  add: [seed: ReturnType<typeof loanEditorSeed>];
}>();
const activeRows = computed(() => props.active
  ? loanAccounts(props.accounts, props.ownerBook, props.page.kind, props.archivedIds).filter(isPersonalLoan) : []);
const rows = computed(() => props.page.panel === "archive" && props.active
  ? loanAccounts(props.accounts, props.ownerBook, props.page.kind, props.archivedIds, true).filter(isPersonalLoan) : activeRows.value);
const selected = computed(() => {
  const page = props.page;
  return page.panel === "detail" ? activeRows.value.find(a => a.id === page.accountId) : undefined;
});
const title = computed(() => {
  switch (props.page.panel) {
    case "detail": return selected.value?.name ?? `${props.page.kind}账户详情`;
    case "scope": return "显示范围";
    case "archive": return `已归档${props.page.kind}`;
    case "sort": return `${props.page.kind}排序`;
    default: return "借入／借出管理";
  }
});
const menu = ref(false), pending = ref(false), message = ref("");
const more = ref<HTMLButtonElement>(), firstAction = ref<HTMLButtonElement>(), heading = ref<HTMLElement>();
const scroll = ref<HTMLElement>();
watch(() => props.page, async () => {
  menu.value = false;
  message.value = "";
  await nextTick();
  scroll.value?.scrollTo(0, 0);
  if (props.page.panel === "list") scroll.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  else heading.value?.focus({ preventScroll: true });
}, { immediate: true });

async function toggleMenu() {
  menu.value = !menu.value;
  if (menu.value) {
    await nextTick();
    firstAction.value?.focus({ preventScroll: true });
  }
}
function dismissMenu() {
  if (!menu.value) return;
  menu.value = false;
  more.value?.focus({ preventScroll: true });
}
function escape(event: KeyboardEvent) {
  if (!menu.value) return;
  event.preventDefault();
  dismissMenu();
}
function navigate(segment: string) {
  menu.value = false;
  emit("navigate", `${loanRoute(props.page.kind)}/${segment}`);
}
function changeKind(kind: LoanKind) {
  if (kind !== props.page.kind) emit("navigate", loanRoute(kind), true);
  else dismissMenu();
}
function add() {
  if (!props.active) return;
  if (menu.value) dismissMenu();
  emit("add", loanEditorSeed(props.page.kind));
}
async function save(changes: Row) {
  if (!props.active || pending.value) return;
  pending.value = true;
  message.value = "";
  const current = props.page;
  try { await props.save(changes); }
  catch (e) {
    if (props.page === current) message.value = e instanceof Error ? e.message : "保存失败";
  } finally { pending.value = false; }
}
function move(from: number, to: number) {
  if (!props.assetEnabled || props.page.panel !== "sort") return;
  const changed = reorderLoanAccounts(props.accounts.map(a => a.id), activeRows.value.map(a => a.id), from, to);
  if (changed) return save({ accountOrder: changed });
}
</script>

<template>
  <main ref="scroll" class="loan-management" :inert="blocked" aria-labelledby="loan-management-title" @keydown.esc="escape">
    <header class="loan-toolbar">
      <button type="button" class="loan-back" aria-label="返回" @click="emit('back')"><Icon name="back" :size="23" /></button>
      <h1 id="loan-management-title" ref="heading" tabindex="-1" :class="{'sr-only':page.panel === 'list'}">{{ title }}</h1>
      <template v-if="page.panel === 'list'">
        <div class="loan-segments" role="group" aria-label="借款方向">
          <button v-for="kind in loanKinds" :key="kind" type="button" :aria-pressed="page.kind === kind" @click="changeKind(kind)">{{ kind }}</button>
        </div>
        <div class="loan-actions">
          <button ref="more" type="button" aria-label="更多" :aria-expanded="menu" aria-controls="loan-actions-menu" @click="toggleMenu"><Icon name="more" :size="21" /></button>
          <button type="button" :aria-label="`新增${page.kind}账户`" :disabled="!active" @click="add"><Icon name="plus" :size="23" /></button>
        </div>
        <div v-if="menu" class="loan-popover" id="loan-actions-menu" role="group" aria-label="借款管理操作">
          <button ref="firstAction" type="button" @click="navigate('scope')">
            <span>显示范围<small>{{ onHome ? '同时显示在资产首页' : '仅在借入／借出管理页显示' }}</small></span><Icon name="right" :size="15" />
          </button>
          <button type="button" @click="navigate('archive')">查看已归档</button>
          <button type="button" @click="navigate('sort')">排序</button>
        </div>
      </template>
    </header>
    <div v-if="menu" class="loan-dismiss" aria-hidden="true" @click="dismissMenu"></div>
    <p v-if="message" class="loan-message" role="alert">{{ message }}</p>
    <p v-if="!active" class="loan-empty" role="status">正在读取账册…</p>
    <div v-else-if="page.panel === 'scope'" class="loan-body">
      <p class="loan-note">仅影响本账本在资产首页显示的借入／借出账户行，不影响管理入口、余额或资产汇总。</p>
      <div class="loan-list loan-scope" role="group" aria-label="显示范围">
        <button v-for="option in [true, false]" :key="String(option)" type="button" :aria-pressed="onHome === option"
          :disabled="pending" @click="onHome !== option && save({loansOnAssetHome:option})">
          {{ option ? '同时显示在资产首页' : '仅在借入／借出管理页显示' }}<Icon v-if="onHome === option" name="check" :size="19" />
        </button>
      </div>
    </div>
    <div v-else-if="page.panel === 'detail' && selected" class="loan-body account-flow">
      <slot name="detail" :account="selected" />
    </div>
    <p v-else-if="!rows.length || page.panel === 'detail'" class="loan-empty" role="status">暂无数据</p>
    <div v-else class="loan-body">
      <p v-if="page.panel === 'sort' && !assetEnabled" class="loan-note">开启资产设置后才可调整记账账户排序。</p>
      <ul class="loan-list" role="list">
        <li v-for="(a, index) in rows" :key="a.id" class="loan-row">
          <component :is="page.panel === 'list' ? 'button' : 'div'" class="loan-row-content"
            :type="page.panel === 'list' ? 'button' : undefined" :aria-label="page.panel === 'list' ? `${a.name}详情` : undefined"
            @click="page.panel === 'list' && navigate(`account/${a.id}`)">
            <AccountBadge :account="a" />
            <span class="loan-identity"><strong>{{ a.name }}</strong><small>{{ a.currency }}<template v-if="a.visible === false"> · 已隐藏</template></small></span>
            <span class="loan-balance">{{ balance(a) }}</span>
            <Icon v-if="page.panel === 'list'" name="right" :size="15" />
          </component>
          <button v-if="page.panel === 'archive'" type="button" :aria-label="`恢复${a.name}`" :disabled="pending"
            @click="save({organize:{operation:'restore',account:a.id}})">恢复</button>
          <div v-if="page.panel === 'sort'" class="loan-move">
            <button type="button" :aria-label="`上移${a.name}`" :disabled="pending || !assetEnabled || index === 0" @click="move(index,index-1)"><Icon name="up" :size="19" /></button>
            <button type="button" :aria-label="`下移${a.name}`" :disabled="pending || !assetEnabled || index === rows.length-1" @click="move(index,index+1)"><Icon name="down" :size="19" /></button>
          </div>
        </li>
      </ul>
    </div>
  </main>
</template>

<style scoped>
.loan-management {
  --loan-top: max(12px, env(safe-area-inset-top));
  --loan-left: max(16px, env(safe-area-inset-left));
  --loan-right: max(16px, env(safe-area-inset-right));
  position: fixed;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0 0 env(safe-area-inset-bottom);
  background: light-dark(var(--bg), #111);
  color: light-dark(var(--text), #f4f4f4);
  overflow: auto;
  overscroll-behavior: contain;
}
.loan-toolbar {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr);
  align-items: center;
  min-height: calc(var(--loan-top) + 54px);
  padding: var(--loan-top) var(--loan-right) 10px var(--loan-left);
  background: light-dark(var(--bg), #111);
}
.loan-toolbar h1 { grid-column: 2; max-width: 62vw; margin: 0; font-size: 17px; line-height: 1.3; text-align: center; overflow-wrap: anywhere; }
.loan-back, .loan-segments, .loan-actions {
  border-radius: 999px;
  border: 1px solid light-dark(rgb(0 0 0 / 9%), rgb(255 255 255 / 10%));
  background: light-dark(#e8e8ec, #303030);
  box-shadow: inset 0 1px 2px rgb(255 255 255 / 13%), inset 0 -1px 1px rgb(0 0 0 / 22%);
}
.loan-back, .loan-segments, .loan-actions { grid-row: 1; }
.loan-back, .loan-actions button { display: grid; place-items: center; padding: 0; width: 48px; height: 42px; }
.loan-back { grid-column: 1; justify-self: start; width: 44px; height: 44px; }
.loan-segments { grid-column: 2; justify-self: center; display: flex; padding: 3px; }
.loan-segments button {
  position: relative; min-height: 26px; min-width: clamp(40px, 14vw, 56px); padding: 0 7px; border-radius: inherit; background: none; font-size: 13px;
}
.loan-segments button::after { content: ""; position: absolute; inset: -9px 0; }
.loan-segments button[aria-pressed="true"] {
  background: light-dark(#fff, #181818); font-weight: 700; box-shadow: 0 1px 2px rgb(0 0 0 / 24%);
}
.loan-actions { grid-column: 3; justify-self: end; display: flex; }
.loan-actions button { border-radius: inherit; background: transparent; }
@media (max-width: 340px) { .loan-actions button { width: 37px; } }
.loan-popover {
  position: absolute;
  z-index: 1;
  top: var(--loan-top);
  max-height: calc(100dvh - var(--loan-top) - 8px);
  overflow-y: auto;
  right: var(--loan-right);
  width: min(250px, calc(100vw - var(--loan-left) - var(--loan-right)));
  padding: 9px 15px;
  border: 1px solid light-dark(rgb(0 0 0 / 12%), rgb(255 255 255 / 14%));
  border-radius: 32px;
  background: light-dark(rgb(248 248 250 / 94%), rgb(45 45 46 / 94%));
  -webkit-backdrop-filter: blur(18px) saturate(125%);
  backdrop-filter: blur(18px) saturate(125%);
  box-shadow: 0 12px 35px rgb(0 0 0 / 36%);
}
.loan-popover button, .loan-scope button {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; text-align: left; background: none;
}
.loan-popover button { font-size: 17px; }
.loan-popover button > span { flex: 1; }
.loan-popover button > span small { margin-top: 2px; color: light-dark(var(--muted), #b0b0b3); }
.loan-scope button + button, .loan-row + .loan-row { border-top: 1px solid var(--line); }
.loan-popover button:is(:hover, :focus-visible), .loan-row button:is(:hover, :focus-visible) { background: light-dark(rgb(0 0 0 / 5%), rgb(255 255 255 / 6%)); }
.loan-dismiss { position: fixed; inset: 0; z-index: 1; }
.loan-empty { flex: 1; display: grid; place-items: center; margin: 0; padding-bottom: 22px; color: light-dark(var(--muted), #686868); font-size: 17px; font-weight: 600; }
.loan-body { width: min(100%, 620px); margin: 0 auto; padding: 12px var(--loan-right) 24px var(--loan-left); }
.loan-list { margin: 0; padding: 0; border-radius: 18px; background: var(--card); }
.loan-row { display: flex; align-items: center; gap: 5px; min-width: 0; padding-right: 8px; }
.loan-row-content {
  display: flex; flex: 1; align-items: center; gap: 9px; min-height: 60px; min-width: 0; padding: 8px 10px;
  background: transparent; text-align: left;
}
.loan-identity { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.loan-balance { text-align: right; font-size: 14px; overflow-wrap: anywhere; }
.loan-note, .loan-message { color: var(--muted); font-size: 14px; }
.loan-message { padding-inline: var(--loan-left) var(--loan-right); color: light-dark(#9f2626, #ffb5b5); }
.loan-scope button { justify-content: space-between; }
.loan-move { display: flex; }
.loan-move button { padding: 0 6px; background: none; }
.loan-management button { -webkit-tap-highlight-color: transparent; }
</style>
