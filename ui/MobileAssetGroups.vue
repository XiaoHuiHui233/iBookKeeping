<script setup lang="ts">
import { computed, ref, useId } from "vue";
import Icon from "./Icon.vue";
import type { Row } from "./store";
import AssetGestureRow from "./AssetGestureRow.vue";
import AssetRowContent from "./AssetRowContent.vue";
import { orderedAssetRows, useAssetRowGestures, type AssetRowOperation, type AssetRowOrders } from "./useAssetRowGestures";

const props = defineProps<{
  names: string[];
  rows: Map<string, { first: Row; members: Row[] }[]>;
  subtotal: (group: string) => string;
  money: (amount: number, currency: string) => string;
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
  adjust: [account: Row];
  action: [operation: AssetRowOperation, accounts: Row[], trigger?: HTMLElement];
  reorder: [group: string, ids: number[]];
}>();
const gestures = useAssetRowGestures(() => !!props.inactive, (group, ids) => emit("reorder", group, ids));
const displayed = computed(() => new Map([...props.rows].map(([group, rows]) =>
  [group, orderedAssetRows(rows, props.rowOrders?.[group], row => row.members.map(a => a.id))])));
const collapsed = ref(new Set<string>());
const currencyPrompt = ref<number>();
const listId = useId();
const groupId = (i: number) => `${listId}-${i}`;
function toggle(name: string) {
  gestures.reset();
  if (collapsed.value.has(name)) collapsed.value.delete(name);
  else collapsed.value.add(name);
}
</script>

<template>
  <section class="asset-account-group asset-phone-group" v-for="(name, i) in names" :key="name">
    <h2>
      <button type="button" class="asset-group-toggle" :aria-controls="groupId(i)"
        :aria-expanded="!collapsed.has(name)" @click="toggle(name)">
        <span class="asset-group-label">{{ name }} <span class="asset-group-count">({{ rows.get(name)?.length ?? 0 }})</span></span>
        <span v-if="!masked" class="asset-group-total" :title="subtotal(name)">{{ subtotal(name) }}</span>
        <Icon name="down" :size="14" />
      </button>
    </h2>
    <div v-show="!collapsed.has(name)" class="asset-row-list" :id="groupId(i)">
      <AssetGestureRow v-for="{ first: a, members } in displayed.get(name)" :key="a.id" as="div" class="mobile-asset-swipe"
        :group="name" :members="members" :gestures="gestures" :inactive="inactive"
        @action="(...args) => emit('action', ...args)" v-slot="{opened, activate}">
      <AssetRowContent layout="phone" :members="members" :type-for="typeFor" :as-of="asOf" :opened="opened"
        :currency-prompt="currencyPrompt === a.id"
        @open="activate(() => members.length > 1 ? currencyPrompt = a.id : emit('open', a, $event.currentTarget))">
      <template #figures="{ describeMember, scheduleFor }">
        <div v-if="!masked || members.length > 1" class="asset-row-ledger">
          <span v-if="!masked && members.length > 1" class="asset-row-balance">{{ balance(members) }}</span>
          <button v-for="member in members" :key="member.id" type="button" class="asset-row-money"
            :aria-label="members.length > 1 ? `${member.name} ${member.currency}详情` : `调整余额 ${member.name}`"
            :aria-describedby="members.length === 1 ? `${listId}-balance-${member.id}`
              : describeMember(member)"
            @click="activate(() => { currencyPrompt = undefined; members.length > 1
              ? emit('open', member, $event.currentTarget) : emit('adjust', member); })">
            <span v-if="members.length === 1" :id="`${listId}-balance-${member.id}`" class="asset-row-balance">{{ balance(members) }}</span>
            <span class="asset-row-credit" v-if="members.length > 1 || credit[member.id]?.available != null">
              <span v-if="members.length > 1">{{ member.currency }} ›</span>
              <span v-if="!masked && credit[member.id]?.available != null">可用额度 {{ money(credit[member.id].available, member.currency) }}</span>
              <span v-if="members.length > 1 && scheduleFor(member)" class="asset-row-hint">{{ scheduleFor(member) }}</span>
            </span>
          </button>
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
.asset-group-toggle {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-height: 28px;
  padding: 0 6px;
  text-align: start;
  background: none;
  font-size: 15px;
  line-height: 20px;
  font-weight: 650;
}
.asset-group-toggle::after { content: ""; position: absolute; inset: -7px 0; }
.asset-group-label { min-width: 0; overflow-wrap: anywhere; }
.asset-group-count { white-space: nowrap; font-size: 12px; font-weight: 400; color: light-dark(var(--muted), #929292); }
.asset-group-total {
  margin-inline-start: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: end;
  color: light-dark(var(--muted), #919191);
  font-size: 12px;
  font-weight: 400;
}
.asset-group-toggle svg { color: light-dark(var(--muted), #a6a6aa); }
.asset-group-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
.asset-row-list {
  border-radius: 24px;
  background: var(--card);
  overflow: hidden;
}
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
.asset-row-balance { font-size: 15px; font-weight: 400; word-spacing: -.18em; min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 360px) {
  .asset-account-group.asset-phone-group .asset-row-list .row { padding-inline: 12px; }
  .asset-phone-group .mobile-asset-swipe + .mobile-asset-swipe .row::before { inset-inline-start: 12px; }
  .asset-row-balance { font-size: 14px; }
}
</style>
