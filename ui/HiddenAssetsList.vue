<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import AccountBadge from "./AccountBadge.vue";
import Icon from "./Icon.vue";
import { accountGroup } from "./assetPreferences";
import type { Row } from "./store";
import { useRowSwipe } from "./useRowSwipe";

const props = defineProps<{
  accounts: Row[];
  groups: number[][];
  order: string[];
  groupFor: (account: Row) => string;
  typeFor: (account: Row) => string;
  subtotal: (members: Row[]) => string;
  balance: (members: Row[]) => string;
  money: (amount: number, currency: string) => string;
  credit: Row;
  mortgages: Row[];
  asOf: string;
  inactive?: boolean;
}>();
const emit = defineEmits<{
  open: [account: Row, trigger: EventTarget | null];
  action: [operation: "delete" | "unhide" | "edit", accounts: Row[], trigger?: HTMLElement];
}>();
const openTray = ref<number>();
const trayWidth = 212;
function reveal(id: number, open: boolean) {
  if (open) openTray.value = id;
  else if (openTray.value === id) openTray.value = undefined;
}
const swipe = useRowSwipe(() => trayWidth, reveal);
const dragging = (id: number) => swipe.drag.value?.id === id;
const offset = (id: number) => dragging(id) ? swipe.drag.value!.offset : openTray.value === id ? -trayWidth : 0;
function closeOutside(event: Event) {
  if (openTray.value === undefined || !(event.target instanceof Element)) return;
  if (event.target.closest(".hidden-asset-swipe")?.getAttribute("data-swipe-id") !== String(openTray.value))
    openTray.value = undefined;
}
onMounted(() => document.addEventListener("pointerdown", closeOutside, true));
onBeforeUnmount(() => document.removeEventListener("pointerdown", closeOutside, true));
watch(() => props.inactive, () => { swipe.reset(); openTray.value = undefined; });
function open(account: Row, rowId: number, event: MouseEvent) {
  if (openTray.value === rowId) reveal(rowId, false);
  else emit("open", account, event.currentTarget);
}
function closeFromKey(id: number, event: KeyboardEvent, escape = false) {
  if (openTray.value !== id) return;
  if (escape) event.stopPropagation();
  event.preventDefault();
  reveal(id, false);
  (event.currentTarget as HTMLElement).querySelector<HTMLElement>(".hidden-asset-open")?.focus({preventScroll:true});
}
function action(operation: "delete" | "unhide" | "edit", members: Row[], event: MouseEvent) {
  if (props.inactive || openTray.value !== members[0].id) return;
  reveal(members[0].id, false);
  const trigger = (event.currentTarget as HTMLElement)?.closest(".hidden-asset-swipe")?.querySelector<HTMLElement>(".hidden-asset-open");
  emit("action", operation, members, trigger ?? undefined);
}
const collapsed = ref(new Set<string>());
const listId = useId();
const toggle = (name: string) => {
  if (collapsed.value.has(name)) collapsed.value.delete(name);
  else collapsed.value.add(name);
};
const sections = computed(() => {
  const membership = new Map<number, number>();
  for (const group of props.groups) for (const id of group) membership.set(id, group[0]);
  const rows = new Map<string, Row[][]>();
  const joined = new Map<string, Row[]>();
  for (const account of props.accounts) {
    const section = props.groupFor(account), group = membership.get(account.id);
    if (!rows.has(section)) rows.set(section, []);
    // Keep an edited member separate, as on the assets home. Only hidden
    // members entered this view; never include a visible member in its total.
    const key = JSON.stringify([group, section, account.assetBook, account.kind, account.name]);
    const existing = group === undefined ? undefined : joined.get(key);
    if (existing) existing.push(account);
    else {
      const members = [account];
      rows.get(section)!.push(members);
      if (group !== undefined) joined.set(key, members);
    }
  }
  return [...new Set([...props.order, ...rows.keys()])].flatMap(name => {
    const items = rows.get(name);
    return items ? [{name, items}] : [];
  });
});

const activeMortgages = computed(() => new Map(props.mortgages.filter(m => m.remaining > 0).map(m => [m.liability, m])));
const originalLoan = (a: Row) => {
  const plan = activeMortgages.value.get(a.id);
  return plan && plan.currency === a.currency && Number.isSafeInteger(plan.original) ? plan.original : undefined;
};

function nextHint(a: Row) {
  if (accountGroup(a) !== "信用账户") return "";
  const date = new Date(`${props.asOf}T00:00:00Z`);
  const y = date.getUTCFullYear(), m = date.getUTCMonth();
  function daysUntil(day: unknown) {
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 31) return Infinity;
    const at = (month: number) => Date.UTC(y, month, Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()));
    return ((at(m) < +date ? at(m + 1) : at(m)) - +date) / 86_400_000;
  }
  const statement = daysUntil(a.accountDisplay?.statementDay);
  const repayment = daysUntil(a.accountDisplay?.repaymentDay);
  const nearest = Math.min(statement, repayment);
  if (!Number.isFinite(nearest)) return "";
  const label = statement === repayment ? "出账／还款" : nearest === statement ? "出账" : "还款";
  return (nearest === 0 ? "今日" : `${nearest}天后`) + label;
}
</script>

<template>
  <div class="hidden-assets-body">
    <p v-if="!sections.length" class="hidden-assets-empty">暂无隐藏资产</p>
    <section v-for="({name, items}, i) in sections" :key="name" class="hidden-asset-group">
      <h3>
        <button type="button" class="hidden-asset-group-toggle" :aria-controls="`${listId}-${i}`"
          :aria-expanded="!collapsed.has(name)" @click="toggle(name)">
          <span class="hidden-group-name">{{ name }}</span>
          <span v-if="name === '资金账户'" class="asset-group-total">余额：{{ subtotal(items.flat()) }}</span>
          <Icon name="down" :size="13" />
        </button>
      </h3>
      <ul v-show="!collapsed.has(name)" class="hidden-asset-list" :id="`${listId}-${i}`" role="list">
        <li v-for="members in items" :key="members[0].id" class="hidden-asset-swipe" :data-account-ids="members.map(a=>a.id).join(',')"
          :data-swipe-id="members[0].id" @pointerdown="swipe.down($event, members[0].id, openTray === members[0].id)"
          @pointermove="swipe.move($event, members[0].id)" @pointerup="swipe.end($event, members[0].id)"
          @pointercancel="swipe.end($event, members[0].id)" @lostpointercapture.self="swipe.end($event, members[0].id)"
          @pointerleave="swipe.leave(members[0].id)" @click.capture="swipe.captureClick($event, members[0].id)"
          @keydown.left.prevent="reveal(members[0].id, true)" @keydown.right="closeFromKey(members[0].id, $event)"
          @keydown.esc="closeFromKey(members[0].id, $event, true)">
          <div class="hidden-asset-row" :class="{'hidden-asset-dragging':dragging(members[0].id)}"
            :style="{transform:`translateX(${offset(members[0].id)}px)`}">
            <button type="button" class="hidden-asset-open" :aria-label="`${members[0].name}${members.length > 1 ? ' 账户组' : ''}详情`"
              :aria-expanded="openTray === members[0].id" aria-keyshortcuts="ArrowLeft ArrowRight Escape"
              title="左滑或按左方向键显示操作" @click="open(members[0], members[0].id, $event)">
              <AccountBadge :account="members[0]" />
              <span class="hidden-asset-identity">
                <span class="hidden-asset-title">
                  <strong class="hidden-asset-name" :title="members[0].name">{{ members[0].name }}</strong>
                  <span class="asset-row-excluded" v-if="members.every(a => a.included === false)">不计入</span>
                </span>
                <span class="hidden-asset-meta">
                  <span>{{ typeFor(members[0]) }}</span>
                  <span v-if="members.length === 1 && nextHint(members[0])" class="hidden-asset-hint">{{ nextHint(members[0]) }}</span>
                </span>
              </span>
            </button>
            <div class="hidden-asset-figures">
              <span class="asset-row-balance">{{ balance(members) }}</span>
              <template v-for="member in members" :key="member.id">
                <button v-if="members.length > 1" type="button" class="hidden-asset-member"
                  :aria-label="`${member.name} ${member.currency}详情`" @click="open(member, members[0].id, $event)">
                  {{ member.currency }} ›
                </button>
                <span v-if="credit[member.id]?.available != null" class="hidden-asset-secondary">
                  可用额度 {{ money(credit[member.id].available, member.currency) }}
                </span>
                <span v-if="originalLoan(member) != null" class="hidden-asset-secondary">
                  总贷款 {{ money(originalLoan(member), member.currency) }}
                </span>
              </template>
            </div>
          </div>
          <div class="hidden-asset-swipe-actions" :style="{width:`${trayWidth}px`}"
            :inert="openTray !== members[0].id || dragging(members[0].id)" :aria-hidden="openTray !== members[0].id || dragging(members[0].id)">
            <button type="button" class="hidden-swipe-delete" @click="action('delete', members, $event)">删除</button>
            <button type="button" class="hidden-swipe-unhide" @click="action('unhide', members, $event)">取消隐藏</button>
            <button type="button" class="hidden-swipe-edit" @click="action('edit', members, $event)">编辑</button>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.hidden-assets-body {
  padding: 16px max(16px, env(safe-area-inset-right)) calc(36px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
.hidden-assets-empty { margin: 32px 0; color: var(--muted); text-align: center; }
.hidden-asset-group {
  background: none;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
}
.hidden-asset-group + .hidden-asset-group { margin-top: 16px; }
.hidden-asset-group h3 { margin: 0 0 8px; padding: 0; }
.hidden-asset-group-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 28px;
  border: 0;
  padding: 0 6px;
  background: none;
  text-align: start;
  line-height: 20px;
  font-size: 15px;
  font-weight: 650;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.hidden-group-name { min-width: 0; }

.hidden-asset-group-toggle > svg { flex: none; margin-inline-start: auto; color: light-dark(#6b6d74, #a7a7a7); }
.hidden-asset-group-toggle[aria-expanded="false"] > svg { transform: rotate(-90deg); }
.hidden-asset-group-toggle .asset-group-total {
  margin-inline-start: auto;
  text-align: end;
  color: light-dark(#555760, #b8b8ba);
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.hidden-asset-group-toggle .asset-group-total + svg { margin-inline-start: 0; }
.hidden-asset-list {
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--card);
  border-radius: 20px;
  overflow: hidden;
}
.hidden-asset-swipe { position: relative; overflow: hidden; touch-action: pan-y pinch-zoom; }
.hidden-asset-swipe-actions {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  grid-template-columns: 1fr 1.45fr 1fr;
}
.hidden-asset-swipe-actions button { border: 0; border-radius: 0; padding: 4px; color: #fff; font-size: 13px; }
.hidden-swipe-delete { background: #c43b38; }
.hidden-swipe-unhide { background: #2268c8; }
.hidden-swipe-edit { background: #595e66; }
.hidden-asset-row {
  position: relative;
  z-index: 1;
  background: var(--card);
  transition: transform .16s ease-out;
  user-select: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, max-content);
  align-items: start;
  gap: 12px;
  min-height: 65px;
  padding: 14px 14px 11px 20px;
}
.hidden-asset-row.hidden-asset-dragging { transition: none; }
@media (prefers-reduced-motion: reduce) { .hidden-asset-row { transition: none; } }
.hidden-asset-swipe + .hidden-asset-swipe .hidden-asset-row::before {
  content: "";
  position: absolute;
  pointer-events: none;
  inset: 0 1px auto 20px;
  height: 1px;
  background: light-dark(var(--line), #2b2b2b);
  transform: scaleY(.5);
  transform-origin: top;
}
.hidden-asset-open {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  align-items: start;
  gap: inherit;
  text-align: start;
  color: inherit;
  padding: 0;
  min-width: 0;
  border: 0;
  background: none;
}
.hidden-asset-open::after { content: ""; position: absolute; inset: 0; }
.hidden-asset-open > .account-badge { width: 36px; height: 36px; }
.hidden-asset-member { position: relative; min-height: 32px; background: none; padding: 0 4px; }
.hidden-asset-identity { min-width: 0; display: grid; gap: 2px; }
.hidden-asset-title { display: flex; align-items: center; gap: 5px; min-width: 0; }
.hidden-asset-name {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 17px;
  line-height: 22px;
  font-weight: 600;
}
.hidden-asset-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 1px 5px;
  font-size: 11px;
  line-height: 16px;
  color: light-dark(#62646b, #a7a7a7);
}
.hidden-asset-meta > span { min-width: 0; overflow-wrap: anywhere; }
.hidden-asset-title .asset-row-excluded {
  flex: none;
  color: light-dark(#62646b, #a7a7a7);
  font-size: 11px;
  padding: 0 4px;
  border-radius: 4px;
  background: light-dark(#e6e6e8, #3a3a3a);
  white-space: nowrap;
  line-height: 15px;
}
.hidden-asset-figures {
  display: grid;
  align-self: stretch;
  align-content: center;
  gap: 2px;
  min-width: 0;
  max-width: min(37vw, 190px);
  text-align: end;
  overflow-wrap: anywhere;
  font-family: var(--amount-font);
  font-variant-numeric: tabular-nums;
}
.hidden-asset-figures:has(.hidden-asset-secondary) { align-content: start; }
.hidden-asset-figures .asset-row-balance { font-size: 16px; line-height: 20px; font-weight: 550; }
.hidden-asset-secondary { color: light-dark(#62646b, #a7a7a7); font-size: 11px; line-height: 16px; }
@media (max-width: 360px) {
  .hidden-asset-row { padding-inline: 12px; gap: 8px; }
  .hidden-asset-swipe + .hidden-asset-swipe .hidden-asset-row::before { inset-inline-start: 12px; }
  .hidden-asset-name { font-size: 16px; }
  .hidden-asset-figures .asset-row-balance { font-size: 14px; }
}
</style>
