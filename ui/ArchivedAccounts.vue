<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from "vue";
import AssetRowContent from "./AssetRowContent.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
import Icon from "./Icon.vue";
import { accountType, isMultiCurrencyCreditGroup } from "./assetPreferences";
import { translate as t } from "./settingsMenu";
import { cycleFocus, outsideDialog } from "./surfaces/dialog";
import { randomUUID } from "./uuid";
import type { Row } from "./store";

const props = defineProps<{
  accounts: Row[];
  groups: string[];
  rows: Map<string, { first: Row; members: Row[] }[]>;
  balance: (account: Row) => string;
  groupBalance: (members: Row[]) => string;
  money: (amount: number, currency: string) => string;
  asOf: string;
  credit: Row;
  cnyMoney: (cents: bigint) => string;
  masked: boolean;
  selected?: number;
  operation?: "restore" | "delete";
  commit: (operation: "restore" | "delete", account: number, key: string) => Promise<unknown>;
}>();
const emit = defineEmits<{back: []; open: [id: number, trigger: EventTarget | null];
  openGroup: [members: Row[], trigger: EventTarget | null]; dismiss: []}>();
const id = useId();
const title = ref<HTMLElement>();
const dialog = ref<HTMLDialogElement>();
const cancel = ref<HTMLButtonElement>();
const collapsed = ref(new Set<string>());
const sections = computed(() => {
  return props.groups.flatMap(name => {
    const rows = props.rows.get(name)?.flatMap(({members}) =>
      isMultiCurrencyCreditGroup(members) ? [members] : members.map(account => [account]));
    return rows?.length ? [{name, rows}] : [];
  });
});
function toggle(name: string) {
  if (collapsed.value.has(name)) collapsed.value.delete(name);
  else collapsed.value.add(name);
}

type Action = { id: number; name: string; operation: "restore" | "delete"; key?: string };
const action = shallowRef<Action>();
const busy = ref(false);
const failure = ref("");
function open(account: Row, trigger: EventTarget | null) {
  if (!busy.value && props.selected === undefined) emit("open", account.id, trigger);
}
function focusTitle() { title.value?.focus({preventScroll:true}); }
defineExpose({ focusTitle });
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
watch([() => props.selected, () => props.operation, dialog], async ([accountId, operation, panel]) => {
  if (!panel) return;
  const account = props.accounts.find(row => row.id === accountId);
  failure.value = "";
  if (!account || !operation) {
    if (panel.open) panel.close();
    action.value = undefined;
    return;
  }
  const current: Action = {id:account.id, name:account.name, operation};
  action.value = current;
  await nextTick();
  if (action.value !== current || !panel.isConnected) return;
  if (!panel.open) panel.showModal();
  cancel.value?.focus({preventScroll:true});
}, {flush:"post"});
async function confirmAction() {
  const current = action.value;
  if (!current || busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    // Retain the same idempotency key if the write succeeds but its readback fails.
    await props.commit(current.operation, current.id, current.key ??= randomUUID());
  } catch (error) {
    if (action.value === current) failure.value = String(error);
  } finally {
    busy.value = false;
  }
}
onMounted(() => { if (props.selected === undefined) focusTitle(); });
onBeforeUnmount(() => { if (dialog.value?.open) dialog.value.close(); });
</script>

<template>
  <main class="archived-accounts-page" :aria-labelledby="selected === undefined ? `${id}-title` : `${id}-detail`">
    <div v-show="selected === undefined">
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
        <section v-for="({name, rows}, index) in sections" :key="name" class="archived-accounts-group">
          <h2>
            <button type="button" class="archived-group-toggle" :aria-expanded="!collapsed.has(name)"
              :aria-controls="`${id}-group-${index}`" @click="toggle(name)">
              <span>{{ name }}</span><Icon name="down" :size="14" />
            </button>
          </h2>
          <ul :id="`${id}-group-${index}`" class="archived-account-list" :hidden="collapsed.has(name)" role="list">
            <li v-for="members in rows" :key="members[0].id">
              <AssetRowContent layout="archive" :members="members" :type-for="accountType" :as-of="asOf" :credit="credit"
                :balance="groupBalance" :money="money" :cny-money="cnyMoney" :masked="masked"
                @open="open(members[0], $event)" @open-group="(group, trigger) => { if (!busy && selected === undefined) emit('openGroup', group, trigger); }">
                <template #figures>
                  <AssetRowAmounts :balance="balance(members[0])" :currency="members[0].currency" :money="money" />
                </template>
              </AssetRowContent>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <div v-if="selected !== undefined" class="archived-detail-surface">
      <slot name="detail" :title-id="`${id}-detail`" />
    </div>
    <dialog ref="dialog" class="archived-account-action" :aria-labelledby="`${id}-action-title`"
      :aria-describedby="action ? `${id}-action-account` : undefined" :aria-busy="busy"
      @cancel.stop.prevent="dismiss" @keydown="dialogKey" @click="outsideDialog($event) && dismiss()">
      <div v-if="action" class="archived-action-body">
        <h2 :id="`${id}-action-title`">{{ action.operation === 'restore' ? '确认恢复账户' : '确认删除账户' }}</h2>
        <p :id="`${id}-action-account`">{{ action.name }}</p>
        <p v-if="action.operation === 'restore'">恢复后将回到归档前的账户可见状态，不修改余额或流水。</p>
        <p v-else>删除不可撤销。已有流水、关联导入历史或仍被引用的账户不能删除；共享账户删除后会从所有账本移除。</p>
        <p v-if="failure" role="alert">{{ action.operation === 'restore' ? '恢复' : '删除' }}失败：{{ failure }}</p>
        <div class="archived-action-buttons">
          <button ref="cancel" type="button" :disabled="busy" @click="dismiss">取消</button>
          <button type="button" :disabled="busy" :class="{'archived-action-destructive':action.operation === 'delete'}" @click="confirmAction">
            {{ action.operation === 'restore' ? '确认恢复' : '确认删除' }}</button>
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
.archived-detail-surface { width: min(100%, 720px); margin-inline: auto; }
.archived-detail-surface :deep(.archive-detail-more) {
  position: relative;
  flex: none;
  margin-inline-start: auto;
  min-width: 44px;
  min-height: 28px;
  padding: 4px 10px;
  border: 0;
  border-radius: 999px;
  background: #343434;
  color: white;
  font-size: 12px;
}
.archived-detail-surface :deep(.archive-detail-more)::after { content: ""; position: absolute; inset: -8px 0; }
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
.archived-action-destructive, .archived-action-body > [role="alert"] { color: var(--coral); }
.archived-action-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-block-start: 14px; }
.archived-action-buttons > button { flex: 1 1 auto; min-height: 44px; }
</style>
