<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type { Row } from "./store";
import AssetGroupToggle from "./AssetGroupToggle.vue";
import AssetGestureRow from "./AssetGestureRow.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
import AssetRowContent from "./AssetRowContent.vue";
import { orderedAssetRows, useAssetRowGestures, type AssetRowOperation, type AssetRowOrders } from "./useAssetRowGestures";

const props = defineProps<{
  names: string[];
  rows: Map<string, { first: Row; members: Row[] }[]>;
  subtotal: (group: string) => string;
  money: (amount: number, currency: string) => string;
  cnyMoney?: (cents: bigint) => string;
  balance: (members: Row[]) => string;
  credit: Row;
  asOf: string;
  typeFor: (account: Row) => string;
  masked?: boolean;
  rowOrders?: AssetRowOrders;
  inactive?: boolean;
}>();
const emit = defineEmits<{
  open: [account: Row, trigger: EventTarget | null];
  openGroup: [members: Row[], trigger: EventTarget | null];
  action: [operation: AssetRowOperation, accounts: Row[], trigger?: HTMLElement];
  reorder: [group: string, ids: number[]];
}>();
const gestures = useAssetRowGestures(() => !!props.inactive, (group, ids) => emit("reorder", group, ids));
const displayed = computed(() => new Map([...props.rows].map(([group, rows]) =>
  [group, orderedAssetRows(rows, props.rowOrders?.[group], row => row.members.map(a => a.id))])));
const collapsed = defineModel<Set<string>>("collapsed", {default: () => new Set<string>()});
const currencyPrompt = ref<number>();
const listId = useId();
const groupId = (i: number) => `${listId}-${i}`;
function toggle(name: string) {
  gestures.reset();
  const next = new Set(collapsed.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  collapsed.value = next;
}
</script>

<template>
  <section class="asset-account-group asset-phone-group" v-for="(name, i) in names" :key="name">
    <h2>
      <AssetGroupToggle :name="name" :count="rows.get(name)?.length ?? 0" :controls="groupId(i)"
        :total="masked ? undefined : subtotal(name)" :expanded="!collapsed.has(name)" @toggle="toggle(name)" />
    </h2>
    <div v-show="!collapsed.has(name)" class="asset-row-list" :id="groupId(i)">
      <AssetGestureRow v-for="{ first: a, members } in displayed.get(name)" :key="a.id" as="div" class="mobile-asset-swipe"
        :group="name" :members="members" :gestures="gestures" :inactive="inactive"
        @action="(...args) => emit('action', ...args)" v-slot="{opened, activate}">
      <AssetRowContent layout="phone" :members="members" :type-for="typeFor" :as-of="asOf" :opened="opened" :credit="credit"
        :currency-prompt="currencyPrompt === a.id" :balance="balance" :money="money" :cny-money="cnyMoney" :masked="masked"
        @open="activate(() => members.length > 1 ? currencyPrompt = a.id : emit('open', a, $event))"
        @open-group="(group, trigger) => activate(() => emit('openGroup', group, trigger))">
      <template #figures="{ describeMember, scheduleFor, scheduleTitle, amountsFor, hasSecondary, creditRow }">
        <div v-if="!masked || members.length > 1" class="asset-row-ledger">
          <AssetRowAmounts v-if="!masked" :balance="balance(members)" :currency="a.currency" :money="money"
            v-bind="members.length === 1 ? amountsFor(a) : {}" />
          <template v-if="members.length > 1">
            <button v-for="member in members" :key="member.id" type="button" class="asset-row-money"
              :aria-label="`${member.name} ${member.currency}详情`" :aria-describedby="describeMember(member)"
              @click="activate(() => { currencyPrompt = undefined; emit('open', member, $event.currentTarget); })">
              <span class="asset-row-credit">
                <span>{{ member.currency }} ›</span>
                <span v-if="scheduleFor(member)" class="asset-row-hint" :title="scheduleTitle(member)">{{ scheduleFor(member) }}</span>
              </span>
              <AssetRowAmounts v-if="!masked && (creditRow || hasSecondary(member))" v-bind="amountsFor(member)"
                :balance="creditRow ? balance([member]) : undefined" :currency="member.currency" :money="money" />
            </button>
          </template>
        </div>
      </template>
      </AssetRowContent>
      </AssetGestureRow>
    </div>
  </section>
</template>

<style scoped>
.asset-account-group.asset-phone-group {
  padding: 0;
  margin: 16px 0 0;
  background: none;
  min-width: 0;
}
.asset-account-group.asset-phone-group h2 { margin: 0 0 8px; padding: 0; }

.asset-row-list {
  border-radius: 24px;
  background: var(--card);
  overflow: hidden;
}
.asset-row-list:has(.asset-row-credit-account) { background: light-dark(var(--card), #212121); }
.asset-account-group.asset-phone-group .asset-row-list .row {
  position: relative;
  align-items: stretch;
  gap: 6px;
  min-height: 65px;
  margin: 0;
  padding: 0 18px 0 20px;
  border: 0;
  border-radius: 0;
  background: none;
}
.asset-phone-group .mobile-asset-swipe + .mobile-asset-swipe .row::before {
  position: absolute;
  content: "";
  pointer-events: none;
  inset: 0 1px auto 20px;
  height: 1px;
  background: light-dark(var(--line), #2b2b2b);
  transform: scaleY(.5);
  transform-origin: top;
}
.asset-phone-group .row .asset-row-money {
  min-width: 0;
  padding: 6px 0;
  min-height: 44px;
  border-radius: 6px;
  background: none;
  line-height: 1.25;
}
.asset-row-credit {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 1px 5px;
  min-width: 0;
  color: light-dark(var(--muted), #929292);
  font-size: 11.5px;
  line-height: 16px;
  font-weight: 400;
  justify-content: end;
}
.asset-row-ledger {
  display: grid;
  align-content: center;
  flex: 0 1 auto;
  max-width: 60%;
  min-width: 0;
  text-align: end;
}
.asset-row-money { display: grid; justify-items: end; align-content: center; gap: 3px; text-align: end; }

@media (max-width: 360px) {
  .asset-account-group.asset-phone-group .asset-row-list .row { padding-inline: 12px; }
  .asset-phone-group .mobile-asset-swipe + .mobile-asset-swipe .row::before { inset-inline-start: 12px; }
}
</style>
