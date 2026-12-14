<script setup lang="ts">
import { computed, ref, useId } from "vue";
import AssetGestureRow from "./AssetGestureRow.vue";
import AssetRowContent from "./AssetRowContent.vue";
import Icon from "./Icon.vue";
import { groupAssetRows } from "./assetPreferences";
import type { Row } from "./store";
import { orderedAssetRows, useAssetRowGestures, type AssetRowOperation, type AssetRowOrders } from "./useAssetRowGestures";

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
  rowOrders?: AssetRowOrders;
}>();
const emit = defineEmits<{
  open: [account: Row, trigger: EventTarget | null];
  action: [operation: "delete" | "unhide" | "edit", accounts: Row[], trigger?: HTMLElement];
  reorder: [group: string, ids: number[]];
}>();
const gestures = useAssetRowGestures(() => !!props.inactive, (group, ids) => emit("reorder", group, ids));
function action(operation: AssetRowOperation, members: Row[], trigger?: HTMLElement) {
  if (operation !== "hide") emit("action", operation, members, trigger);
}
const collapsed = ref(new Set<string>());
const currencyPrompt = ref<number>();
const listId = useId();
const toggle = (name: string) => {
  gestures.reset();
  if (collapsed.value.has(name)) collapsed.value.delete(name);
  else collapsed.value.add(name);
};
const sections = computed(() => {
  // Only hidden accounts are supplied here; never include a visible member in the total.
  const rows = groupAssetRows(props.accounts, props.groups, props.groupFor);
  return [...new Set([...props.order, ...rows.keys()])].flatMap(name => {
    const items = rows.get(name);
    return items ? [{name, items:orderedAssetRows(items.map(row => row.members), props.rowOrders?.[name], row => row.map(a => a.id))}] : [];
  });
});

const activeMortgages = computed(() => new Map(props.mortgages.filter(m => m.remaining > 0).map(m => [m.liability, m])));
const originalLoan = (a: Row) => {
  const plan = activeMortgages.value.get(a.id);
  return plan && plan.currency === a.currency && Number.isSafeInteger(plan.original) ? plan.original : undefined;
};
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
        <AssetGestureRow v-for="members in items" :key="members[0].id" as="li" hidden class="hidden-asset-swipe"
          :group="name" :members="members" :gestures="gestures" :inactive="inactive" @action="action" v-slot="{opened, activate}">
          <AssetRowContent layout="hidden" :members="members" :type-for="typeFor" :as-of="asOf" :opened="opened"
            :currency-prompt="currencyPrompt === members[0].id"
            @open="activate(() => members.length > 1 ? currencyPrompt = members[0].id : emit('open', members[0], $event.currentTarget))">
          <template #figures="{ describeMember }">
            <div class="hidden-asset-figures">
              <span class="asset-row-balance">{{ balance(members) }}</span>
              <template v-for="member in members" :key="member.id">
                <button v-if="members.length > 1" type="button" class="hidden-asset-member"
                  :aria-label="`${member.name} ${member.currency}详情`"
                  :aria-describedby="describeMember(member)"
                  @click="activate(() => { currencyPrompt = undefined; emit('open', member, $event.currentTarget); })">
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
          </template>
          </AssetRowContent>
        </AssetGestureRow>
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

.hidden-asset-group-toggle > svg { flex: none; margin-inline-start: auto; color: light-dark(#6b6d74, #929292); }
.hidden-asset-group-toggle[aria-expanded="false"] > svg { transform: rotate(-90deg); }
.hidden-asset-group-toggle .asset-group-total {
  margin-inline-start: auto;
  text-align: end;
  color: light-dark(#555760, #919191);
  font-size: 12px;
  font-weight: 400;
  overflow-wrap: anywhere;
}
.hidden-asset-group-toggle .asset-group-total + svg { margin-inline-start: 0; }
.hidden-asset-list {
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--card);
  border-radius: 24px;
  overflow: hidden;
}
.hidden-asset-row {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, max-content);
  align-items: center;
  gap: 6px;
  min-height: 65px;
  padding: 12px 18px 12px 20px;
}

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
.hidden-asset-member { position: relative; min-height: 32px; background: none; padding: 0 4px; }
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
.hidden-asset-figures .asset-row-balance { font-size: 15px; line-height: 20px; font-weight: 400; }
.hidden-asset-secondary { color: light-dark(#62646b, #929292); font-size: 11.5px; line-height: 16px; }
@media (max-width: 360px) {
  .hidden-asset-row { padding-inline: 12px; gap: 8px; }
  .hidden-asset-swipe + .hidden-asset-swipe .hidden-asset-row::before { inset-inline-start: 12px; }
  .hidden-asset-figures .asset-row-balance { font-size: 14px; }
}
</style>
