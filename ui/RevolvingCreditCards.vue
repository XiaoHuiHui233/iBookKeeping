<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AssetHeadline from "./AssetHeadline.vue";
import Icon from "./Icon.vue";
import { creditScheduleLabels, nextCreditDates } from "./creditSchedule";
import { statementMonth, type RevolvingCredit, type RevolvingStatement } from "./revolvingCredit";
import { today, type Row } from "./store";

const props = defineProps<{
  account: Row; credit?: RevolvingCredit; money: (n: number) => string;
  repay?: boolean; blocked?: boolean; archived?: boolean;
}>();
const emit = defineEmits<{adjust: [event: MouseEvent]; repayment: [event: MouseEvent]}>();
const fields = computed(() => props.account.accountDisplay ?? {});
const configured = computed(() => !!creditScheduleLabels(fields.value).statement);
const asOf = computed(() => props.credit?.statementAsOf ?? today());
const days = computed(() => nextCreditDates(fields.value, asOf.value, "revolving").statement);
const active = computed(() => props.credit?.billingCycle?.statementDate);
const periods = computed(() => Object.values(props.credit?.statements ?? {})
  .filter(period => active.value && period.statementDate <= active.value)
  .sort((a, b) => a.statementDate.localeCompare(b.statementDate)));
const chosen = ref<string>();
watch(() => props.account.id, () => { chosen.value = undefined; });
const selected = computed(() => {
  const match = periods.value.findIndex(period => period.statementDate === (chosen.value ?? active.value));
  return match < 0 ? periods.value.length - 1 : match;
});
const statement = computed(() => periods.value[selected.value]);
function move(by: number) {
  const next = periods.value[selected.value + by];
  if (next) chosen.value = next.statementDate === active.value ? undefined : next.statementDate;
}
function state(period: RevolvingStatement) {
  if (!period.remaining && period.hasCharges) return "已还清";
  if (period.statementDate > asOf.value) return "未出账";
  if (!period.remaining) return "无应还";
  return period.repaymentDate && period.repaymentDate < asOf.value ? "已逾期" : "待还款";
}
const canPayStatement = computed(() => !props.blocked && (!!statement.value?.remaining || !configured.value));
</script>

<template>
  <section class="revolving-card revolving-debt" aria-label="信用账户欠款">
    <div class="revolving-identity">
      <AccountBadge :account="account" />
      <h2>{{ account.name }} <span v-if="account.included === false" class="asset-row-excluded" title="不计入总资产">不计入</span></h2>
      <button v-if="repay" type="button" :disabled="blocked" @click="emit('repayment', $event)">还款</button>
      <slot name="more" />
    </div>
    <p class="revolving-caption">{{ archived ? '账户余额' : '当前欠款' }} ({{ account.currency }})</p>
    <div class="revolving-amount">
      <strong><AssetHeadline :text="archived ? money(account.balance) : credit?.debt == null ? '—' : money(credit.debt)" /></strong>
      <button type="button" aria-label="调整余额" :disabled="blocked" :title="archived ? '请先恢复账户' : undefined" @click="emit('adjust', $event)"><Icon name="edit" :size="17" /></button>
    </div>
    <div class="revolving-meta">
      <span>可用额度 {{ credit?.available == null ? '—' : money(credit.available) }}</span>
      <span v-if="days != null">{{ days === 0 ? '今日出账' : `${days}天后出账` }}</span>
      <span v-else>未设置账单日</span>
    </div>
    <p v-if="account.note" class="revolving-caption">{{ account.note }}</p>
  </section>
  <section class="revolving-card revolving-statement" aria-label="当期账单">
    <div class="revolving-statement-top">
      <div aria-live="polite">
        <h2>{{ statement ? `${statementMonth(statement.statementDate)}账单` : '当期账单' }}</h2>
        <span v-if="statement" class="revolving-status">{{ state(statement) }}</span>
      </div>
      <div v-if="periods.length > 1" class="revolving-navigation">
        <button type="button" aria-label="上一期账单" :disabled="selected <= 0" @click="move(-1)">‹</button>
        <button type="button" aria-label="下一期账单" :disabled="selected >= periods.length - 1" @click="move(1)">›</button>
      </div>
    </div>
    <template v-if="statement">
      <div class="revolving-amount"><strong><AssetHeadline :text="money(statement.total)" /></strong></div>
      <div class="revolving-meta">
        <span>{{ statement.start }} 至 {{ statement.end }}</span>
        <span v-if="statement.repaymentDate">还款日 {{ statement.repaymentDate }}</span>
        <span v-if="statement.remaining !== statement.total">剩余应还 {{ money(statement.remaining) }}</span>
      </div>
    </template>
    <p v-else class="revolving-caption">{{ configured ? '账单暂不可用' : '设置账单日后可查看账期及汇总' }}</p>
    <button v-if="repay" type="button" :disabled="!canPayStatement" @click="canPayStatement && emit('repayment', $event)">本期还款</button>
  </section>
</template>

<style scoped>
.revolving-card { background: var(--card); margin: 0 0 12px; padding: 15px 17px; border-radius: 20px; }
.revolving-identity, .revolving-statement-top { display: flex; align-items: center; gap: 6px; }
.revolving-identity .account-badge { width: 34px; height: 34px; flex-basis: 34px; }
.revolving-identity h2, .revolving-statement h2 { margin: 0; font-size: 17px; line-height: 1.3; }
.revolving-identity h2 { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.revolving-identity .asset-row-excluded { display: inline-block; font-size: 10px; }
.revolving-card button, .revolving-card :slotted(.account-detail-more) { flex: none; min-height: 36px; padding: 0 9px; border-radius: 12px; font-size: 13px; }
.revolving-caption { margin: 9px 0 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.revolving-amount { display: flex; align-items: center; gap: 4px; }
.revolving-amount strong { min-width: 0; font-family: var(--amount-font); font-size: clamp(25px, 9vw, 38px); line-height: 1.2; overflow-wrap: anywhere; }
.revolving-amount button { min-width: 40px; background: transparent; color: var(--muted); }
.revolving-meta { display: flex; flex-wrap: wrap; gap: 5px 14px; margin-top: 6px; color: var(--muted); font-size: 12px; }
.revolving-statement-top { justify-content: space-between; }
.revolving-status { display: inline-block; color: var(--muted); font-size: 12px; }
.revolving-navigation { display: flex; flex: none; gap: 4px; }
.revolving-navigation button { width: 36px; font-size: 20px; }
.revolving-statement > button { margin-top: 10px; }
</style>