<script setup lang="ts">
import { computed, ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import Icon from "./Icon.vue";
import LoanAdjustmentRow from "./LoanAdjustmentRow.vue";
import TransactionTags from "./TransactionTags.vue";
import { loanAssetSummary } from "./assetPreferences";
import { calendarDaysBetween } from "./creditSchedule";
import { bounds } from "./ledgerRange";
import { loanMonths, loanReminder, stageDue, type LoanFlows, type LoanPosting, type LoanView } from "./loanPlan";
import { timePrefs, today, type Row } from "./store";

const props = defineProps<{
  account: Row; model: LoanView; flows: LoanFlows; mobile?: boolean; titleId?: string; showSigns?: boolean;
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
const months = computed(() => loanMonths(props.flows, props.model.plan,
  date => props.model.plan?.version === 2 ? date.slice(0, 7) : bounds(date, "按月查看", timePrefs.value)[0].slice(0, 7)));
const expanded = ref(new Map<string, boolean>());
const opened = (period: string, index: number) => expanded.value.get(period) ?? index === 0;
function toggle(period: string, index: number, event: Event) {
  const open = (event.currentTarget as HTMLDetailsElement).open;
  if (open !== opened(period, index)) expanded.value.set(period, open);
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
    <details v-for="({period, days, incoming, outgoing}, index) in months" :key="period" class="loan-period"
      :open="opened(period, index)" @toggle="toggle(period, index, $event)">
      <summary><strong>{{ period.slice(0, 4) }}年 {{ period.slice(5) }}月</strong>
        <span>流入 {{ money(incoming) }} · 流出 {{ money(outgoing) }}</span><Icon name="down" :size="15" /></summary>
      <div v-for="day in days" :key="day.date" class="loan-day">
        <div class="loan-day-heading"><strong>{{ day.date.slice(5) }}</strong><span>流入 {{ money(day.incoming) }} · 流出 {{ money(day.outgoing) }}</span></div>
        <template v-for="{posting, payment} in day.rows" :key="posting.event.id">
          <article v-if="payment" class="loan-payment-row">
            <div>
              <strong>贷款还款</strong>
              <small v-if="model.plan?.version === 2 && postingView(posting).route">{{ postingView(posting).route }}</small>
              <small>本金 {{ money(payment.principal) }} · 利息 {{ money(payment.interest) }}</small>
              <small class="loan-source-links">
                <button type="button" :data-event-id="payment.principalEvent" aria-haspopup="dialog" :disabled="blocked"
                  @click="emit('transaction', payment.principalEvent, $event.currentTarget as HTMLButtonElement)">本金原流水</button>
                <button v-if="payment.interestEvent != null" type="button" :data-event-id="payment.interestEvent" aria-haspopup="dialog" :disabled="blocked"
                  @click="emit('transaction', payment.interestEvent, $event.currentTarget as HTMLButtonElement)">利息原流水</button>
              </small>
              <TransactionTags :event="posting.event"
                :related-event="payment.interestEvent == null ? undefined : lookupTransaction?.(payment.interestEvent, account.id)" />
            </div>
            <div class="loan-payment-total">
              <b>{{ money(payment.principal + payment.interest, showSigns) }}</b>
              <small v-if="payment.remainingInterestAfter != null">还后本息 {{ money(payment.balanceAfter + payment.remainingInterestAfter) }}</small>
              <small v-else-if="model.plan?.version === 2">还后本金 {{ money(payment.balanceAfter) }} · 本息未核对</small>
              <small v-else>欠款 {{ money(payment.balanceBefore) }} → {{ money(payment.balanceAfter) }}</small>
            </div>
          </article>
          <AccountPostingRow v-else v-bind="postingView(posting)" @transaction="(id, trigger) => emit('transaction', id, trigger)" />
        </template>
        <LoanAdjustmentRow v-for="adjustment in day.adjustments" :key="adjustment.id" :adjustment="adjustment" :money="money" />
      </div>
    </details>
  </section>
</template>

<style scoped>
.loan-account-detail { display: grid; gap: 12px; }
.loan-account-detail[data-mobile=true] { padding: 0 16px calc(20px + env(safe-area-inset-bottom)); }
.loan-detail-header { position: sticky; inset-block-start: 0; z-index: 3; padding: 8px 0; background: var(--bg); display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; }
.archived-loan-header button { border-radius: 50%; }
.loan-detail-header h1 { font-size: 17px; text-align: center; margin: 0; }
.loan-detail-header button, .loan-detail-remaining button { display: grid; place-items: center; min-height: 44px; min-width: 44px; padding: 0; }
.loan-detail-summary, .loan-period { border-radius: 20px; background: var(--card); padding: 12px 14px; }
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
.loan-plan-link, .loan-source-links button { color: var(--blue); background: transparent; padding: 4px 6px; min-height: 34px; }
.loan-period > summary, .loan-day-heading, .loan-payment-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, max-content); align-items: baseline; gap: 6px; }
.loan-period > summary { grid-template-columns: minmax(0, 1fr) minmax(0, max-content) 15px; cursor: pointer; }
.loan-day { padding-top: 10px; }
.loan-day-heading, .loan-period > summary span { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.loan-payment-row { padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
.loan-payment-row small { display: block; color: var(--muted); margin-top: 3px; }
.loan-payment-total, .loan-day-heading span, .loan-period > summary span { text-align: end; font-variant-numeric: tabular-nums; }
.loan-detail-error { color: var(--red); }
</style>
