<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AssetHeadline from "./AssetHeadline.vue";
import Icon from "./Icon.vue";
import { calendarDaysBetween } from "./creditSchedule";
import { positive, statementMonth, type CreditMinor, type RevolvingStatement, type RevolvingView } from "./revolvingCredit";
import type { Row } from "./store";

const props = defineProps<{
  account: Row; members?: Row[]; view?: RevolvingView; asOf: string; currency: string;
  debt: string; available: string; availableTitle?: string; hint?: string;
  money: (n: CreditMinor | undefined) => string;
  repay?: boolean; blocked?: boolean; adjustBlocked?: boolean; archived?: boolean; masked?: boolean;
}>();
const emit = defineEmits<{adjust: [event: MouseEvent]; repayment: [event: MouseEvent]}>();
const periods = computed(() => {
  const rows = Object.values(props.view?.statements ?? {}).sort((a, b) => a.statementDate.localeCompare(b.statementDate));
  // Future rows may exist for activity grouping, but only the next bill is
  // meaningful in the switcher. The issued card remains independent of it.
  const upcoming = rows.find(p => p.statementDate > props.asOf);
  return rows.filter(p => p.statementDate <= props.asOf || p === upcoming);
});
const issued = computed(() => periods.value.filter(p => p.statementDate <= props.asOf));
const latest = computed(() => issued.value.find(p => positive(p.remaining)) ?? issued.value.at(-1) ?? periods.value[0]);
const upcoming = computed(() => periods.value.find(p => p.statementDate > props.asOf));
const chosen = ref<string>();
watch(() => props.account.id, () => { chosen.value = undefined; });
const selected = computed(() => periods.value.findIndex(p => p.statementDate === (chosen.value ?? latest.value?.statementDate)));
const statement = computed(() => periods.value[selected.value] ?? latest.value);
const countdown = computed(() => {
  const due = issued.value.filter(p => positive(p.remaining) && p.repaymentDate).map(p => p.repaymentDate!).sort()[0];
  const days = calendarDaysBetween(props.asOf, due ?? props.view?.nextIssue);
  if (days === undefined) return props.hint;
  if (due && days < 0) return `还款已逾期 · ${due}`;
  return `${days === 0 ? '今日' : `${days}天后`}${due ? '还款' : '出账'}`;
});
function move(by: number) {
  const next = periods.value[selected.value + by];
  if (next) chosen.value = next.statementDate === latest.value?.statementDate ? undefined : next.statementDate;
}
function status(period: RevolvingStatement) {
  if (period.statementDate > props.asOf) return "未出账";
  if (period.remaining === null) return `剩余应还 ${props.money(null)}`;
  if (positive(period.remaining)) return `剩余应还 ${props.money(period.remaining)}`;
  if (period.hasCharges === false && positive(props.view?.debt)) return "无应还";
  return "已还清";
}
const canPay = computed(() => !props.blocked && props.repay && !!statement.value && statement.value.statementDate <= props.asOf && positive(statement.value.remaining));
</script>

<template>
  <section class="revolving-card revolving-debt" aria-label="信用账户欠款">
    <div class="revolving-identity">
      <AccountBadge :account="account" :members="members" />
      <h2>{{ account.name }} <span v-if="account.included === false && !members" class="asset-row-excluded" title="不计入总资产">不计入</span></h2>
      <button v-if="repay" type="button" :disabled="blocked" @click="emit('repayment', $event)">还款</button>
      <slot name="more" />
    </div>
    <p class="revolving-caption">{{ archived && !members ? '账户余额' : '当前欠款' }} ({{ currency }})</p>
    <div class="revolving-amount">
      <strong class="asset-row-balance"><AssetHeadline :text="debt" /></strong>
      <button type="button" aria-label="调整余额" :disabled="blocked || adjustBlocked" :title="archived ? '请先恢复账户' : undefined" @click="emit('adjust', $event)"><Icon name="edit" :size="17" /></button>
    </div>
    <div class="revolving-meta">
      <span class="asset-row-secondary" :title="masked ? undefined : availableTitle">可用额度{{ members ? ':' : '' }} {{ available }}</span>
      <span>{{ countdown || '未设置账单日' }}</span>
    </div>
    <p v-if="view?.pendingInstallments && (view.pendingInstallments.total === null || positive(view.pendingInstallments.total))" class="revolving-pending">分期待入账金额: {{ money(view.pendingInstallments.total) }} (含利息: {{ money(view.pendingInstallments.interest) }})</p>
    <p v-if="account.note && !members" class="revolving-caption">{{ account.note }}</p>
  </section>
  <section class="revolving-card revolving-statement" aria-label="当期账单">
    <div class="revolving-statement-top">
      <div class="revolving-identity" aria-live="polite">
        <AccountBadge :account="account" :members="members" />
        <div>
          <h2>{{ statement ? `${statementMonth(statement.statementDate)}账单` : '当期账单' }}</h2>
          <span v-if="statement" class="revolving-status">{{ status(statement) }}</span>
        </div>
      </div>
      <div v-if="periods.length > 1" class="revolving-navigation">
        <button type="button" aria-label="上一期账单" :disabled="selected <= 0" @click="move(-1)">‹</button>
        <button type="button" aria-label="下一期账单" :disabled="selected >= periods.length - 1" @click="move(1)">›</button>
      </div>
    </div>
    <div v-if="statement" class="revolving-statement-mid">
      <div>
        <p class="revolving-caption">{{ statement.statementDate > asOf ? '未出账金额' : '本期金额' }}</p>
        <div class="revolving-amount"><strong><AssetHeadline :text="money(statement.total)" /></strong></div>
      </div>
      <button v-if="repay" type="button" :disabled="!canPay" @click="canPay && emit('repayment', $event)">本期还款</button>
    </div>
    <p v-else class="revolving-caption">{{ countdown ? '账单暂不可用' : '设置账单日后可查看账期及汇总' }}</p>
    <div v-if="statement" class="revolving-meta">
      <span>{{ statement.start }} 至 {{ statement.end }}</span>
      <span v-if="statement.repaymentDate && statement.statementDate <= asOf">还款日 {{ statement.repaymentDate }}</span>
      <span v-if="upcoming && upcoming !== statement">下期未出账 {{ money(upcoming.total) }}</span>
    </div>
  </section>
</template>

<style scoped>
.revolving-card { background: var(--detail-card, var(--card)); margin: 0 0 12px; padding: 15px 17px; border-radius: 20px; }
.revolving-identity, .revolving-statement-top, .revolving-statement-mid { display: flex; align-items: center; gap: 8px; }
.revolving-identity .account-badge { width: 34px; height: 34px; flex-basis: 34px; }
.revolving-identity h2, .revolving-statement h2 { margin: 0; font-size: 17px; line-height: 1.3; }
.revolving-identity h2 { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.revolving-identity .asset-row-excluded { display: inline-block; font-size: 10px; }
.revolving-card button, .revolving-card :slotted(.account-detail-more) { flex: none; min-height: 36px; padding: 0 9px; border-radius: 12px; font-size: 13px; }
.revolving-caption { margin: 9px 0 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.revolving-amount { display: flex; align-items: center; gap: 4px; }
.revolving-amount strong { min-width: 0; font: 400 clamp(25px, 9vw, 38px)/1.2 var(--amount-font); overflow-wrap: anywhere; }
.revolving-amount button { min-width: 40px; background: transparent; color: var(--muted); }
.revolving-meta { display: flex; flex-wrap: wrap; gap: 5px 14px; margin-top: 6px; color: var(--muted); font-size: 12px; }
.revolving-pending { color: var(--blue); font-size: 12px; margin: 7px 0 0; }
.revolving-statement-top, .revolving-statement-mid { justify-content: space-between; }
.revolving-status { display: inline-block; color: var(--muted); font-size: 12px; }
.revolving-navigation { display: flex; flex: none; gap: 4px; }
.revolving-navigation button { width: 36px; font-size: 20px; }
</style>
