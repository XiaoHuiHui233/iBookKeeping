<script setup lang="ts">
import { computed, ref } from "vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import CreditActivityPeriod from "./CreditActivityPeriod.vue";
import CreditDetailIdentity from "./CreditDetailIdentity.vue";
import CreditDetailNav from "./CreditDetailNav.vue";
import { detailMoney } from "./creditDetailSummary";
import LoanAdjustmentRow from "./LoanAdjustmentRow.vue";
import { creditBalance, creditRoute, creditTime, creditTone, type CreditFlowMinor } from "./creditGroupDetail";
import { loanMonths, loanRepaymentCalendar, stageDue, type LoanFlows, type LoanPayment, type LoanPosting, type LoanValuation, type LoanView } from "./loanPlan";
import { timePrefs, today, type Row } from "./store";

const props = defineProps<{
  account: Row; model: LoanView; flows: LoanFlows; mobile?: boolean; titleId?: string;
  valuation?: LoanValuation;
  blocked?: boolean; canEnter?: boolean; archived?: boolean; masked?: boolean; transactionError?: string;
  money: (amount: number | null, positiveSign?: boolean) => string;
  postingView: (row: LoanPosting) => { event: Row; time: string; amount: string; balance: string; route?: string; mobile?: boolean; disabled?: boolean };
  lookupTransaction?: (id: number, accountId: number) => Row | undefined;
}>();
const emit = defineEmits<{
  back: []; entry: [target: EventTarget | null]; plan: [target: HTMLButtonElement]; transaction: [id: number, trigger: HTMLButtonElement];
}>();
const nav = ref<InstanceType<typeof CreditDetailNav>>(), planButton = ref<HTMLButtonElement>();
defineExpose({ focusTitle: () => nav.value?.focusTitle(), focusPlan: () => planButton.value?.focus({preventScroll:true}) });
const due = computed(() => {
  const view = props.model;
  if (view.settled || view.remainingPrincipal <= 0) return;
  if (view.plan?.version === 2) return stageDue(view);
  const row = view.plan?.installments.find(period => period.status === "remaining");
  if (row) return {period:row.period, amount:row.principal == null || row.interest == null ? null : row.principal + row.interest};
  if (view.paid !== null && view.periods !== null && view.paid < view.periods) return {period:view.paid + 1, amount:null};
});
const dueHint = computed(() => loanRepaymentCalendar(props.model, props.account, today())?.hint);
const shown = (amount: number | null, withSymbol = true) => props.masked ? "••••" : detailMoney(amount, props.account.currency, withSymbol);
const remaining = computed(() => props.valuation ? Math.max(0, -props.valuation.balance) : props.model.remainingTotal);
const principalOnly = computed(() => props.valuation && !props.valuation.verified && props.valuation.balance < 0);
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
    <CreditDetailNav ref="nav" :title-id="titleId" :archived="archived" :entry-disabled="archived || !canEnter || blocked"
      @back="emit('back')" @entry="emit('entry', $event.currentTarget)" />
    <section class="loan-detail-summary">
      <CreditDetailIdentity :account="account" loan><slot name="more" /></CreditDetailIdentity>
      <p v-if="archived" class="loan-detail-meta">账户余额 ({{ account.currency }}) {{ shown(valuation?.balance ?? account.balance) }}</p>
      <div class="loan-detail-due">
        <span>{{ model.settled ? '已还清' : due ? `第 ${due.period} 期应还` : '本期应还' }}</span>
        <strong>{{ shown(model.settled ? 0 : due?.amount ?? null) }}</strong>
      </div>
      <div class="loan-detail-meta loan-detail-facts">
        <span :title="!masked && (principalOnly || remaining === null) ? '剩余未还本息未核对' : undefined"><b>剩余未还</b>{{ principalOnly && !masked ? '（仅本金）' : '' }} {{ shown(remaining, false) }}</span>
        <span v-if="dueHint && !model.settled"><b>还款日</b> {{ dueHint }}</span>
      </div>
      <div class="loan-detail-meta loan-detail-total"><span :title="!masked && model.total === null ? '未核对本息' : undefined"><b>贷款总额</b> {{ shown(model.total) }}</span>
        <button ref="planButton" type="button" class="loan-plan-link" aria-label="查看贷款计划" :disabled="blocked"
          @click="!blocked && emit('plan', $event.currentTarget as HTMLButtonElement)">{{ model.periods === null ? '查看贷款计划' : `(期数：${model.paid ?? '—'}/${model.periods})` }}</button>
      </div>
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
.loan-activity { display: grid; gap: 15px; }
.loan-account-detail { --detail-bg: light-dark(var(--bg), #111); --detail-card: light-dark(var(--card), #1c1c1e); background: var(--detail-bg); padding: 0 max(18px, env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left)); }
.loan-account-detail :deep(.credit-detail-nav) { margin-block-end: 1px; }
.loan-detail-summary { box-sizing: border-box; min-height: 200px; padding: 18px; border-radius: 24px; background: var(--detail-card); color: light-dark(var(--text), #f8f8f8); }
.loan-detail-meta { margin: 5px 0 0; color: var(--muted); font-size: 12.5px; line-height: 19px; overflow-wrap: anywhere; }
.loan-detail-facts, .loan-detail-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 13px; }
.loan-detail-total { gap: 0 4px; }
.loan-detail-meta b { font-weight: 650; }
.loan-detail-due { margin-top: 14px; }
.loan-detail-due > span { display: block; color: var(--muted); font-size: 14px; font-weight: 650; }
.loan-detail-due > strong { display: block; font: 550 34px/1.16 var(--amount-font, system-ui); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.loan-plan-link { position: relative; padding: 0; border: 0; min-height: 19px; font-size: inherit; line-height: inherit; color: var(--blue); background: transparent; }
.loan-plan-link::after { position: absolute; inset: -8px 0; content: ""; }

.loan-detail-error { color: var(--red); }
</style>
