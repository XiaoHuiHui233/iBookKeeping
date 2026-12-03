<script setup lang="ts">
import { computed, ref, useId } from "vue";
import AccountBadge from "./AccountBadge.vue";
import Icon from "./Icon.vue";
import type { Row } from "./store";
import AssetGestureRow from "./AssetGestureRow.vue";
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

// Only configured schedule days are hints. Do not infer due dates or an
// overdue/paid state from balances, credit limits or the selected bill month.
const hints = computed(() => {
  const result = new Map<number, string>();
  const date = new Date(`${props.asOf}T00:00:00Z`);
  const y = date.getUTCFullYear(), m = date.getUTCMonth();
  function daysUntil(day: unknown) {
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 31) return Infinity;
    const at = (month: number) => Date.UTC(y, month, Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()));
    const thisMonth = at(m);
    return ((thisMonth < +date ? at(m + 1) : thisMonth) - +date) / 86_400_000;
  }
  for (const rows of props.rows.values()) for (const row of rows) for (const a of row.members) {
    if (a.kind !== "信贷") continue;
    const statement = daysUntil(a.accountDisplay?.statementDay);
    const repayment = daysUntil(a.accountDisplay?.repaymentDay);
    const nearest = Math.min(statement, repayment);
    if (!Number.isFinite(nearest)) continue;
    const label = statement === repayment ? "出账／还款" : nearest === statement ? "出账" : "还款";
    result.set(a.id, (nearest === 0 ? "今日" : `${nearest}天后`) + label);
  }
  return result;
});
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
      <div class="row">
        <button type="button" class="account-name" :aria-label="`${a.name}${members.length > 1 ? ' 账户组' : ''}详情`"
          data-asset-detail :aria-expanded="opened" aria-keyshortcuts="ArrowLeft ArrowRight Escape"
          :title="a.name"
          @click="activate(() => members.length > 1 ? currencyPrompt = a.id : emit('open', a, $event.currentTarget))">
          <AccountBadge :account="a" />
          <span class="asset-row-identity">
            <span class="asset-row-name">{{ a.name }}</span>
            <span class="asset-row-meta">
              <span class="asset-row-type">{{ typeFor(a) }}</span>
              <small v-if="currencyPrompt === a.id && members.length > 1" role="status">请选择账户币种</small>
              <span class="asset-row-excluded" v-if="members.every(member => !member.included)">不计入</span>
              <span class="asset-row-hint" v-if="members.length === 1 && hints.has(a.id)">{{ hints.get(a.id) }}</span>
            </span>
          </span>
        </button>
        <div v-if="!masked || members.length > 1" class="asset-row-ledger">
          <span v-if="!masked && members.length > 1" class="asset-row-balance">{{ balance(members) }}</span>
          <button v-for="member in members" :key="member.id" type="button" class="asset-row-money"
            :aria-label="members.length > 1 ? `${member.name} ${member.currency}详情` : `调整余额 ${member.name}`"
            :aria-describedby="members.length === 1 ? `${listId}-balance-${member.id}` : undefined"
            @click="activate(() => { currencyPrompt = undefined; members.length > 1
              ? emit('open', member, $event.currentTarget) : emit('adjust', member); })">
            <span v-if="members.length === 1" :id="`${listId}-balance-${member.id}`" class="asset-row-balance">{{ balance(members) }}</span>
            <span class="asset-row-credit" v-if="members.length > 1 || credit[member.id]?.available != null">
              <span v-if="members.length > 1">{{ member.currency }} ›</span>
              <span v-if="!masked && credit[member.id]?.available != null">可用额度 {{ money(credit[member.id].available, member.currency) }}</span>
              <span v-if="members.length > 1 && hints.has(member.id)" class="asset-row-hint">{{ hints.get(member.id) }}</span>
              <span v-if="members.length > 1 && !member.included && members.some(other => other.included)" class="asset-row-excluded">不计入</span>
            </span>
          </button>
        </div>
      </div>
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
.asset-group-count { white-space: nowrap; font-size: 13px; }
.asset-group-total {
  margin-inline-start: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: end;
  color: light-dark(var(--muted), #b8b8ba);
  font-size: 13px;
  font-weight: 500;
}
.asset-group-toggle svg { color: light-dark(var(--muted), #a6a6aa); }
.asset-group-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
.asset-row-list {
  border-radius: 20px;
  background: var(--card);
  overflow: hidden;
}
.asset-account-group.asset-phone-group .asset-row-list .row {
  position: relative;
  align-items: stretch;
  gap: 6px;
  min-height: 65px;
  margin: 0;
  padding: 0 20px;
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
.asset-phone-group .row .account-name,
.asset-phone-group .row .asset-row-money {
  min-width: 0;
  padding: 6px 0;
  min-height: 44px;
  border-radius: 6px;
  background: none;
  line-height: 1.25;
}
.account-name {
  display: flex;
  align-items: center;
  gap: 11px;
  flex: 1 1 auto;
  text-align: start;
}
.asset-phone-group .account-badge { width: 36px; height: 36px; flex-basis: 36px; }
.asset-row-identity { display: grid; min-width: 0; gap: 4px; }
.asset-row-name { font-size: 18px; font-weight: 600; }
.asset-row-name, .asset-row-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-row-meta, .asset-row-credit {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 1px 5px;
  min-width: 0;
  color: light-dark(var(--muted), #a7a7a7);
  font-size: 12px;
  font-weight: 450;
}
.asset-row-excluded {
  padding-inline: 4px;
  border-radius: 4px;
  background: light-dark(#e6e6e8, #3a3a3a);
  white-space: nowrap;
  line-height: 15px;
}
.asset-row-ledger {
  display: grid;
  align-content: center;
  flex: 0 1 auto;
  max-width: 60%;
  min-width: 0;
  text-align: end;
}
.asset-row-money { display: grid; justify-items: end; align-content: center; gap: 4px; text-align: end; }
.asset-row-balance { font-size: 16px; font-weight: 550; min-width: 0; overflow-wrap: anywhere; }
.asset-row-credit { justify-content: end; font-size: 11px; }
.asset-row-hint { color: light-dark(#666872, #b6b6ba); white-space: nowrap; }
@media (max-width: 360px) {
  .asset-account-group.asset-phone-group .asset-row-list .row { padding-inline: 12px; }
  .asset-phone-group .mobile-asset-swipe + .mobile-asset-swipe .row::before { inset-inline-start: 12px; }
  .account-name { gap: 8px; }
  .asset-row-name { font-size: 16px; }
  .asset-row-balance { font-size: 14px; }
}
</style>