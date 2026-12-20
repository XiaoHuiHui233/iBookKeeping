<script setup lang="ts">
import { computed, ref, useId } from "vue";
import AssetGroupToggle from "./AssetGroupToggle.vue";
import AssetGestureRow from "./AssetGestureRow.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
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
  splitBy?: (account: Row) => unknown[];
  typeFor: (account: Row) => string;
  subtotal: (members: Row[]) => string;
  creditSubtotal: (members: Row[]) => string;
  balance: (members: Row[]) => string;
  money: (amount: number, currency: string) => string;
  cnyMoney?: (cents: bigint) => string;
  credit: Row;
  asOf: string;
  masked?: boolean;
  inactive?: boolean;
  rowOrders?: AssetRowOrders;
}>();
const emit = defineEmits<{
  open: [account: Row, trigger: EventTarget | null];
  openGroup: [members: Row[], trigger: EventTarget | null];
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
  const rows = groupAssetRows(props.accounts, props.groups, props.groupFor, props.splitBy);
  return [...new Set([...props.order, ...rows.keys()])].flatMap(name => {
    const items = rows.get(name);
    return items ? [{name, items:orderedAssetRows(items.map(row => row.members), props.rowOrders?.[name], row => row.map(a => a.id))}] : [];
  });
});

</script>

<template>
  <div class="hidden-assets-body">
    <p v-if="!sections.length" class="hidden-assets-empty">暂无隐藏资产</p>
    <section v-for="({name, items}, i) in sections" :key="name" class="hidden-asset-group">
      <h3>
        <AssetGroupToggle v-if="name === '信用账户'" :name="name" :count="items.length" :controls="`${listId}-${i}`"
          :total="masked ? undefined : creditSubtotal(items.flat())" :expanded="!collapsed.has(name)" @toggle="toggle(name)" />
        <button v-else type="button" class="hidden-asset-group-toggle" :aria-controls="`${listId}-${i}`"
          :aria-expanded="!collapsed.has(name)" @click="toggle(name)">
          <span class="hidden-group-name">{{ name }}</span>
          <span v-if="name === '资金账户' && !masked" class="asset-group-total">余额：{{ subtotal(items.flat()) }}</span>
          <Icon name="down" :size="13" />
        </button>
      </h3>
      <ul v-show="!collapsed.has(name)" class="hidden-asset-list" :id="`${listId}-${i}`" role="list">
        <AssetGestureRow v-for="members in items" :key="members[0].id" as="li" hidden class="hidden-asset-swipe"
          :group="name" :members="members" :gestures="gestures" :inactive="inactive" @action="action" v-slot="{opened, activate}">
          <AssetRowContent layout="hidden" :members="members" :type-for="typeFor" :as-of="asOf" :opened="opened" :credit="credit"
            :currency-prompt="currencyPrompt === members[0].id" :balance="balance" :money="money" :cny-money="cnyMoney" :masked="masked"
            @open="activate(() => members.length > 1 ? currencyPrompt = members[0].id : emit('open', members[0], $event))"
            @open-group="(group, trigger) => activate(() => emit('openGroup', group, trigger))">
          <template #figures="{ describeMember, scheduleFor, scheduleTitle, amountsFor, hasSecondary, creditRow }">
            <div class="hidden-asset-figures">
              <AssetRowAmounts :balance="balance(members)" :currency="members[0].currency" :money="money" :masked="masked"
                v-bind="members.length === 1 ? amountsFor(members[0]) : {}" />
              <template v-if="members.length > 1">
                <button v-for="member in members" :key="member.id" type="button" class="hidden-asset-member hidden-asset-currency"
                  :aria-label="`${member.name} ${member.currency}详情`"
                  :aria-describedby="describeMember(member)"
                  @click="activate(() => { currencyPrompt = undefined; emit('open', member, $event.currentTarget); })">
                  <span>{{ member.currency }} ›</span>
                  <small v-if="scheduleFor(member)" class="asset-row-hint" :title="scheduleTitle(member)">{{ scheduleFor(member) }}</small>
                  <AssetRowAmounts v-if="!masked && (creditRow || hasSecondary(member))" v-bind="amountsFor(member)"
                    :balance="creditRow ? balance([member]) : undefined" :currency="member.currency" :money="money" />
                </button>
              </template>
            </div>
            <Icon v-if="members.length === 1" name="right" :size="12" class="hidden-asset-chevron" />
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
.hidden-asset-group + .hidden-asset-group { margin-top: 18px; }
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
.hidden-asset-list:has(.asset-row-credit-account) { background: light-dark(var(--card), #212121); }
.hidden-asset-row {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, max-content) auto;
  align-items: center;
  gap: 6px;
  min-height: 65px;
  padding: 12px 14px 12px 20px;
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
  max-width: min(43vw, 190px);
  text-align: end;
  overflow-wrap: anywhere;
  font-family: var(--amount-font);
  font-variant-numeric: tabular-nums;
}
.hidden-asset-chevron { color: light-dark(var(--muted), #929292); pointer-events: none; }
.hidden-asset-currency { display: grid; justify-items: end; }
.hidden-asset-currency .asset-row-hint { font-size: 11.5px; }
@media (max-width: 360px) {
  .hidden-asset-row { padding-inline: 12px; gap: 8px; }
  .hidden-asset-swipe + .hidden-asset-swipe .hidden-asset-row::before { inset-inline-start: 12px; }
}
</style>
