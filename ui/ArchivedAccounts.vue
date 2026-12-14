<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from "vue";
import AssetRowContent from "./AssetRowContent.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
import Icon from "./Icon.vue";
import { accountType } from "./assetPreferences";
import { translate as t } from "./settingsMenu";
import { cycleFocus, outsideDialog } from "./surfaces/dialog";
import { randomUUID } from "./uuid";
import type { Row } from "./store";

const props = defineProps<{
  accounts: Row[];
  groups: string[];
  groupFor: (account: Row) => string;
  balance: (account: Row) => string;
  money: (amount: number, currency: string) => string;
  action?: number;
  restore: (account: number, key: string) => Promise<unknown>;
}>();
const emit = defineEmits<{back: []; open: [id: number]; dismiss: []}>();
const id = useId();
const title = ref<HTMLElement>();
const dialog = ref<HTMLDialogElement>();
const cancel = ref<HTMLButtonElement>();
const collapsed = ref(new Set<string>());
const sections = computed(() => {
  const rows = new Map<string, Row[]>();
  // Keep each archived native account separate: the restore command takes one ID.
  for (const account of props.accounts) {
    const name = props.groupFor(account);
    if (!rows.has(name)) rows.set(name, []);
    rows.get(name)!.push(account);
  }
  return props.groups.flatMap(name => {
    const members = rows.get(name);
    return members?.length ? [{name, members}] : [];
  });
});
function toggle(name: string) {
  if (collapsed.value.has(name)) collapsed.value.delete(name);
  else collapsed.value.add(name);
}

type Action = { id: number; name: string; key?: string };
const action = shallowRef<Action>();
const confirming = ref(false);
const busy = ref(false);
const failure = ref("");
let origin: { id: number; element: HTMLElement | null; scroll: number } | undefined;
function open(account: Row, trigger: EventTarget | null) {
  if (busy.value || props.action !== undefined) return;
  origin = {id:account.id, element:trigger instanceof HTMLElement ? trigger : null, scroll:window.scrollY};
  origin.element?.focus({preventScroll:true});
  emit("open", account.id);
}
function dismiss() {
  if (!busy.value) emit("dismiss");
}
function dialogKey(event: KeyboardEvent) {
  event.stopPropagation();
  if (event.key === "Escape") {
    event.preventDefault();
    dismiss();
  } else cycleFocus(event, dialog.value);
}
watch([() => props.action, dialog], async ([accountId, panel]) => {
  if (!panel) return;
  const account = props.accounts.find(row => row.id === accountId);
  confirming.value = false;
  failure.value = "";
  if (!account) {
    const wasOpen = panel.open;
    if (wasOpen) panel.close();
    action.value = undefined;
    const previous = origin;
    origin = undefined;
    if (previous) {
      window.scrollTo(0, previous.scroll);
      const stillArchived = props.accounts.some(row => row.id === previous.id);
      (stillArchived && previous.element?.isConnected ? previous.element : title.value)?.focus({preventScroll:true});
    } else if (wasOpen) title.value?.focus({preventScroll:true});
    return;
  }
  const current = {id:account.id, name:account.name};
  action.value = current;
  await nextTick();
  if (action.value !== current || !panel.isConnected) return;
  if (!panel.open) panel.showModal();
  cancel.value?.focus({preventScroll:true});
}, {flush:"post"});
async function chooseRestore() {
  if (busy.value || !action.value) return;
  confirming.value = true;
  await nextTick();
  cancel.value?.focus({preventScroll:true});
}
async function confirmRestore() {
  const current = action.value;
  if (!confirming.value || !current || busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    // Retain the same idempotency key if the write succeeds but its readback fails.
    await props.restore(current.id, current.key ??= randomUUID());
    if (action.value === current) emit("dismiss");
  } catch (error) {
    if (action.value === current) failure.value = String(error);
  } finally {
    busy.value = false;
  }
}
onMounted(() => title.value?.focus({preventScroll:true}));
onBeforeUnmount(() => { if (dialog.value?.open) dialog.value.close(); });
</script>

<template>
  <main class="archived-accounts-page" :aria-labelledby="`${id}-title`">
    <header class="archived-accounts-bar">
      <div class="archived-accounts-inset">
        <button class="archived-accounts-back" type="button" :aria-label="t('返回')" @click="emit('back')">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <path d="M19 12H5m6-6-6 6 6 6" />
          </svg>
        </button>
        <h1 :id="`${id}-title`" ref="title" tabindex="-1">{{ t('已归档账户') }}</h1>
      </div>
    </header>
    <div class="archived-accounts-inset archived-accounts-body">
      <p v-if="!sections.length" class="archived-accounts-empty">暂无归档账户</p>
      <section v-for="({name, members}, index) in sections" :key="name" class="archived-accounts-group">
        <h2>
          <button type="button" class="archived-group-toggle" :aria-expanded="!collapsed.has(name)"
            :aria-controls="`${id}-group-${index}`" @click="toggle(name)">
            <span>{{ name }}</span><Icon name="down" :size="14" />
          </button>
        </h2>
        <ul :id="`${id}-group-${index}`" class="archived-account-list" :hidden="collapsed.has(name)" role="list">
          <li v-for="account in members" :key="account.id">
            <AssetRowContent layout="archive" :members="[account]" :type-for="accountType" @open="open(account, $event)">
              <template #figures>
                <AssetRowAmounts :balance="balance(account)" :currency="account.currency" :money="money" />
              </template>
            </AssetRowContent>
          </li>
        </ul>
      </section>
    </div>
    <dialog ref="dialog" class="archived-account-action" :aria-labelledby="`${id}-action-title`"
      :aria-describedby="action ? `${id}-action-account` : undefined" :aria-busy="busy"
      @cancel.stop.prevent="dismiss" @keydown="dialogKey" @click="outsideDialog($event) && dismiss()">
      <div v-if="action" class="archived-action-body">
        <h2 :id="`${id}-action-title`">{{ confirming ? '确认恢复账户' : '账户操作' }}</h2>
        <p :id="`${id}-action-account`">{{ action.name }}</p>
        <p v-if="confirming">恢复后将回到归档前的账户可见状态，不修改余额或流水。</p>
        <p v-if="failure" role="alert">恢复失败：{{ failure }}</p>
        <div class="archived-action-buttons">
          <button ref="cancel" type="button" :disabled="busy" @click="dismiss">取消</button>
          <button v-if="!confirming" type="button" @click="chooseRestore">恢复账户</button>
          <button v-else type="button" :disabled="busy" @click="confirmRestore">确认恢复</button>
        </div>
      </div>
    </dialog>
  </main>
</template>

<style scoped>
.archived-accounts-page {
  min-height: 100dvh;
  max-width: none;
  padding: 0;
  background: var(--bg);
  color: var(--text);
}
.archived-accounts-inset {
  width: min(100%, 720px);
  margin-inline: auto;
  /* Match both sides of the title in landscape safe areas. */
  padding-inline: max(16px, env(safe-area-inset-left), env(safe-area-inset-right));
}
.archived-accounts-bar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: block;
  padding-block: max(12px, env(safe-area-inset-top)) 10px;
  background: var(--bg);
}
.archived-accounts-bar .archived-accounts-inset {
  display: grid;
  grid-template-columns: minmax(44px, 1fr) auto minmax(44px, 1fr);
  align-items: center;
  gap: 8px;
}
.archived-accounts-bar h1 {
  margin: 0;
  text-align: center;
  font-size: 17px;
  line-height: 22px;
  font-weight: 600;
}
.archived-accounts-bar h1:focus { outline: none; }
.archived-accounts-back {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid light-dark(rgb(0 0 0 / 10%), rgb(255 255 255 / 13%));
  background: light-dark(rgb(0 0 0 / 6%), rgb(255 255 255 / 13%));
  touch-action: manipulation;
}
.archived-accounts-body { padding-block: 4px calc(24px + env(safe-area-inset-bottom)); }
.archived-accounts-group { margin: 0; padding: 0; background: none; border: 0; }
.archived-accounts-group + .archived-accounts-group { margin-block-start: 13px; }
.archived-accounts-group h2 { margin: 0; }
.archived-group-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 0 4px;
  background: none;
  text-align: start;
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
  touch-action: manipulation;
}
.archived-group-toggle svg { flex: none; color: var(--muted); transition: transform 150ms ease; }
.archived-group-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
@media (prefers-reduced-motion: reduce) { .archived-group-toggle svg { transition: none; } }
.archived-account-list {
  margin: 0;
  padding: 0;
  list-style: none;
  background: light-dark(var(--card), #1c1c1e);
  border-radius: 24px;
  overflow: hidden;
}
.archived-account-list li + li { position: relative; }
.archived-account-list li + li::before {
  content: '';
  position: absolute;
  inset-block-start: 0;
  inset-inline: 67px 18px;
  border-top: 1px solid var(--line);
  pointer-events: none;
}
@media (max-width: 360px) { .archived-account-list li + li::before { inset-inline: 58px 12px; } }
.archived-accounts-empty { color: var(--muted); text-align: center; padding-block: 28px; }
.archived-account-action {
  width: min(calc(100% - 32px), 360px);
  max-height: calc(100dvh - 32px);
  padding: 20px;
  border: 0;
  border-radius: 24px;
  background: light-dark(var(--card), #252527);
  color: var(--text);
  overflow-wrap: anywhere;
}
.archived-account-action::backdrop { background: rgb(0 0 0 / 42%); }
.archived-action-body > p { margin: 8px 0; }
.archived-action-body > [role="alert"] { color: var(--coral); }
.archived-action-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-block-start: 14px; }
.archived-action-buttons > button { flex: 1 1 auto; min-height: 44px; }
</style>
