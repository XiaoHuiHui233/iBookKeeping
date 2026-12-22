<script setup lang="ts">
import { computed, ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import CreditActivityPeriod from "./CreditActivityPeriod.vue";
import Icon from "./Icon.vue";
import LoanAdjustmentRow from "./LoanAdjustmentRow.vue";
import { loanAssetSummary } from "./assetPreferences";
import { creditBalance, creditRoute, creditTime, creditTone, type CreditFlowMinor } from "./creditGroupDetail";
import { calendarDaysBetween } from "./creditSchedule";
import { loanMonths, loanReminder, stageDue, type LoanFlows, type LoanPayment, type LoanPosting, type LoanView } from "./loanPlan";
import { timePrefs, today, type Row } from "./store";

const props = defineProps<{
  account: Row; model: LoanView; flows: LoanFlows; mobile?: boolean; titleId?: string;
  blocked?: boolean; canEnter?: boolean; repay?: boolean; archived?: boolean; transactionError?: string;
  money: (amount: number | null, positiveSign?: boolean) => string;
  postingView: (row: LoanPosting) => { event: Row; time: string; amount: string; balance: string; route?: string; mobile?: boolean; disabled?: boolean };
  lookupTransaction?: (id: number, accountId: number) => Row | undefined;
}>();
const emit = defineEmits<{
  back: []; entry: [target: EventTarget | null]; adjust: [target: EventTarget | null];
  repayment: [target: EventTarget | null]; plan: [target: HTMLButtonElement]; transaction: [id: number, trigger: HTMLButtonElement];
}>();
const title = ref<HTMLElement>(), planButton = ref<HTMLButtonElement>();
defineExpose({ focusTitle: () => title.value?.focus({preventScroll:true}), focusPlan: () => planButton.value?.focus({preventScroll:true}) });
const schedule = computed(() => loanReminder(props.model, props.account, today()));
const due = computed(() => stageDue(props.model));
const dueHint = computed(() => {
  const days = calendarDaysBetween(today(), due.value?.date);
  return days === undefined ? "还款日未核对" : days < 0 ? "已到期，未确认还款" : days === 0 ? "今日还款" : `${days} 天后还款`;
});
const referenceDay = computed(() => loanAssetSummary(props.account)?.monthlyDay);
const fields = computed(() => {
  const stage = props.model.plan?.stage;
  return stage ? {firstRepaymentDate:stage.firstRepaymentDate, repaymentMethod:stage.method, loanRate:stage.rate}
    : props.account.accountDisplay ?? {};
});
const months = computed(() => loanMonths(props.flows, props.model.plan));
const defaultPeriod = computed(() => (months.value.find(month => month.hasPostings) ?? months.value[0])?.period);
const expanded = ref(new Map<string, boolean>());
const formatFlow = (n: CreditFlowMinor) => props.money(n === null ? null : Number(n));
function activityPosting(posting: LoanPosting, payment?: LoanPayment) {
  const original = props.postingView(posting);
  const {event, delta, balance} = posting;
  const row = {
    ...original, ...creditBalance(balance, props.money), disabled: props.blocked || original.disabled,
    time: creditTime(event, timePrefs.value.billTime !== false), route: creditRoute(original.route),
    amount: props.money(delta, event.kind !== "opening"), creditTone: creditTone(original.event, delta < 0),
  };
  if (!payment) return row;
  const remainingInterest = payment.remainingInterestAfter ??
    (payment.balanceAfter === 0 && props.model.plan?.settledOn === payment.date ? 0 : undefined);
  const relatedEvent = payment.interestEvent == null ? undefined :
    props.lookupTransaction?.(payment.interestEvent, props.account.id);
  return {
    ...row, event:{...row.event, operationLabel:"还款"}, creditTone:"payment" as const, relatedEvent,
    amount: props.money(payment.principal + payment.interest, true),
    ...(remainingInterest === undefined
      ? {balanceTitle:"欠款本金", balance:`${props.money(payment.balanceAfter)} · 本息待核对`}
      : creditBalance(-(payment.balanceAfter + remainingInterest), props.money)),
  };
}
</script>

<template>
  <section class="loan-account-detail" :data-mobile="!!mobile">
    <header v-if="mobile" class="loan-detail-header" :class="{'archived-loan-header': archived}">
      <button type="button" aria-label="返回" @click="emit('back')"><Icon name="back" :size="23" /></button>
      <h1 :id="titleId" ref="title" tabindex="-1">账户详情</h1>
      <button type="button" aria-label="记一笔" :disabled="archived || !canEnter || blocked" :title="archived ? '请先恢复账户' : canEnter ? '记一笔' : '此账户当前不可用于记账'" @click="emit('entry', $event.currentTarget)"><Icon name="plus" :size="23" /></button>
    </header>
    <section class="loan-detail-summary">
      <div class="loan-detail-identity">
        <AccountBadge :account="account" />
        <h2 v-if="mobile">{{ account.name }}<span v-if="account.included === false" class="asset-row-excluded">不计入</span></h2>
        <h2 v-else ref="title" tabindex="-1">{{ account.name }}<span v-if="account.included === false" class="asset-row-excluded">不计入</span></h2>
        <slot name="more" v-if="mobile" />
      </div>
      <p v-if="archived" class="loan-detail-meta">账户余额 ({{ account.currency }}) {{ money(account.balance) }}</p>
      <p v-if="model.settled" class="loan-detail-settled">已还清<template v-if="model.plan?.settledOn"> · {{ model.plan.settledOn }}</template></p>
      <div v-if="due" class="loan-detail-due">
        <span>第 {{ due.period }} 期应还（{{ account.currency }}）</span>
        <strong>{{ money(due.amount) }}</strong>
        <p class="loan-detail-meta">剩余未还本息 {{ money(model.remainingTotal) }}<template v-if="model.remainingTotal === null"> · 剩余本金 {{ money(model.remainingPrincipal) }}</template></p>
        <p class="loan-detail-meta"><template v-if="due.date">还款日 {{ due.date }} · </template>{{ dueHint }}</p>
      </div>
      <div v-else class="loan-detail-remaining">
        <div><span>剩余未还{{ model.remainingTotal === null ? '本金' : '' }}（{{ account.currency }}）</span>
          <strong>{{ money(model.remainingTotal ?? model.remainingPrincipal) }}</strong></div>
        <button type="button" aria-label="调整余额" :disabled="archived || blocked" :title="archived ? '请先恢复账户' : undefined" @click="emit('adjust', $event.currentTarget)"><Icon name="edit" :size="18" /></button>
      </div>
      <p v-if="!due" class="loan-detail-meta">还款日历<template v-if="referenceDay"> · 原约定每月 {{ referenceDay }} 日</template>
        · {{ model.settled ? '已结清，不再提醒' : schedule ? `${schedule}还款` : '暂无已知还款日' }}</p>
      <p class="loan-detail-meta">贷款总额（本息） {{ money(model.total) }}<template v-if="model.total === null"> · 未核对本息</template></p>
      <p v-if="fields.firstRepaymentDate || fields.repaymentMethod || fields.loanRate" class="loan-detail-meta">
        <template v-if="fields.firstRepaymentDate">首次还款 {{ fields.firstRepaymentDate }} </template>
        <template v-if="fields.repaymentMethod">· {{ fields.repaymentMethod }} </template>
        <template v-if="fields.loanRate">· 年利率 {{ fields.loanRate }}<template v-if="!String(fields.loanRate).endsWith('%')">%</template></template>
      </p>
      <p v-if="account.note" class="loan-detail-meta">{{ account.note }}</p>
      <button ref="planButton" type="button" class="loan-plan-link" aria-label="查看贷款计划" :disabled="blocked"
        @click="emit('plan', $event.currentTarget as HTMLButtonElement)">{{ model.periods === null ? '查看贷款计划' : `已还 ${model.paid ?? '—'} / ${model.periods} 期` }} <span aria-hidden="true">›</span></button>
      <button v-if="repay && !archived && !model.settled && model.remainingPrincipal > 0" type="button" :disabled="blocked" @click="emit('repayment', $event.currentTarget)">本期还款</button>
    </section>
    <slot name="actions" />
    <p v-if="transactionError" role="alert" class="loan-detail-error">{{ transactionError }}</p>
    <p v-if="!months.length" role="status" class="loan-detail-meta">暂无交易</p>
    <div v-else class="loan-activity">
      <CreditActivityPeriod v-for="{period, days, incoming, outgoing} in months" :key="period" :period="period" loan
        :days="days" :incoming="incoming" :outgoing="outgoing" :format="formatFlow"
        :open="expanded.get(period) ?? period === defaultPeriod" @toggle="expanded.set(period, $event)">
        <template #day="{date}">
          <AccountPostingRow v-for="{posting, payment} in days.find(day => day.date === date)?.rows" :key="posting.event.id"
            v-bind="activityPosting(posting, payment)" @transaction="(id, trigger) => emit('transaction', id, trigger)" />
          <LoanAdjustmentRow v-for="adjustment in days.find(day => day.date === date)?.adjustments" :key="adjustment.id"
            :adjustment="adjustment" :money="money" />
        </template>
      </CreditActivityPeriod>
    </div>
  </section>
</template>

<style scoped>
.loan-account-detail { display: grid; gap: 12px; }
.loan-account-detail[data-mobile=true] { padding: 0 16px calc(20px + env(safe-area-inset-bottom)); }
.loan-detail-header { position: sticky; inset-block-start: 0; z-index: 3; padding: 8px 0; background: var(--bg); display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; }
.archived-loan-header button { border-radius: 50%; }
.loan-detail-header h1 { font-size: 17px; text-align: center; margin: 0; }
.loan-detail-header button, .loan-detail-remaining button { display: grid; place-items: center; min-height: 44px; min-width: 44px; padding: 0; }
.loan-detail-summary { border-radius: 20px; background: var(--card); padding: 12px 14px; }
.loan-detail-identity { display: flex; gap: 9px; align-items: center; }
.loan-detail-identity h2 { font-size: 17px; flex: 1; margin: 0; overflow-wrap: anywhere; }
.loan-detail-identity .asset-row-excluded { margin-inline-start: 6px; }
.loan-detail-settled, .loan-detail-meta { margin: 7px 0 4px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.loan-detail-settled { color: var(--blue); }
.loan-detail-remaining { display: flex; align-items: end; gap: 6px; margin-top: 8px; }
.loan-detail-remaining span, .loan-detail-remaining strong { display: block; }
.loan-detail-remaining strong { font-size: clamp(25px, 6vw, 34px); line-height: 1.15; overflow-wrap: anywhere; }
.loan-detail-due { margin-top: 12px; }
.loan-detail-due > span { display: block; color: var(--muted); font-size: 13px; }
.loan-detail-due > strong { display: block; font-size: clamp(30px, 9vw, 42px); line-height: 1.1; font-family: var(--amount-font); overflow-wrap: anywhere; }
.loan-plan-link { color: var(--blue); background: transparent; padding: 4px 6px; min-height: 34px; }
.loan-activity { display: grid; gap: 15px; }
.loan-detail-error { color: var(--red); }
</style>
