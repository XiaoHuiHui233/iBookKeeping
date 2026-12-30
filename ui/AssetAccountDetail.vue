<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import AssetHeadline from "./AssetHeadline.vue";
import AccountBadge from "./AccountBadge.vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import CreditDetailNav from "./CreditDetailNav.vue";
import { detailMoney, type BillRepayment } from "./creditDetailSummary";
import CreditScheduleDetails from "./CreditScheduleDetails.vue";
import RevolvingCreditCards from "./RevolvingCreditCards.vue";
import RevolvingCreditActivity from "./RevolvingCreditActivity.vue";
import LoanAccountDetail from "./LoanAccountDetail.vue";
import LoanPlanView from "./LoanPlanView.vue";
import Icon from "./Icon.vue";
import { accountCreditProfile, accountInBook, assetLoanView } from "./assetPreferences";
import { creditPostingBadge, creditRowDecorations, type CreditMinor, type RevolvingCredit } from "./revolvingCredit";
import { creditBalance, creditGroupRepaymentLabel, creditRoute, creditTime, creditTone, isCreditGroupRepayment, type CreditActivityRow } from "./creditGroupDetail";
import { describe } from "./currencyCatalog";
import { bounds } from "./ledgerRange";
import { billClock, book, month, profileId, s, timePrefs, today, type Row } from "./store";
import { isTopUpAccount, topUpPosting, transferBenefitTitle, transferLegs } from "./topUpAccount";
import { benefitParentId, transferBenefit } from "./transferBenefitPosting";
import { unassignedEndpoints, unassignedTransferRoute } from "./transferProjection";
import { accountOpening } from "./historicalOpening";
import type { LoanValuation } from "./loanPlan";

type Posting = { event: Row; delta: number; balance: number };
const props = defineProps<{
  account: Row;
  flows: Record<string, Posting[]>;
  display: (amount: number, currency: string) => string;
  credit?: Row & RevolvingCredit;
  compact?: boolean;
  editable?: boolean;
  repay?: boolean;
  daily?: boolean;
  showSigns: boolean;
  mobile?: boolean;
  titleId?: string;
  canEnter?: boolean;
  blocked?: boolean;
  archived?: boolean;
  masked?: boolean;
  transactionError?: string;
  loanSettings?: boolean;
  loanValuation?: LoanValuation;
  lookupTransaction?: (id: number, accountId: number) => Row | undefined;
}>();
const emit = defineEmits<{
  edit: []; adjust: [trigger: EventTarget | null]; repayment: [trigger: EventTarget | null, cap?: BillRepayment];
  topUp: [trigger: EventTarget | null];
  back: []; entry: [trigger: EventTarget | null]; transaction: [id: number, trigger: HTMLButtonElement];
  planEdit: [trigger: HTMLButtonElement];
}>();
const summary = ref<HTMLElement>();
const creditNav = ref<InstanceType<typeof CreditDetailNav>>();
const revolving = computed(() => accountCreditProfile(props.account) === "revolving");
const loan = computed(() => assetLoanView(props.account));
const valuedBalance = computed(() => props.loanValuation?.balance ?? props.account.balance);
const remainingLabel = computed(() => props.loanValuation?.verified || valuedBalance.value >= 0 ? "剩余未还" : "剩余未还（仅本金）");
const loanDetail = ref<InstanceType<typeof LoanAccountDetail>>();
const loanPlan = ref<InstanceType<typeof LoanPlanView>>();
const planOpen = ref(false);
const id = useId();
const planKey = computed(() => `${id}:${profileId.value}:${book.value}:${props.account.id}`);
let planScroll: { dialog?: HTMLDialogElement; top: number } | undefined;
async function showPlan(open: boolean) {
  if (planOpen.value === open) return;
  planOpen.value = open;
  await nextTick();
  if (open !== planOpen.value) return;
  if (open) {
    if (planScroll?.dialog) planScroll.dialog.scrollTop = 0;
    else if (props.mobile) window.scrollTo(0, 0);
    loanPlan.value?.focusTitle();
  } else {
    if (planScroll?.dialog) planScroll.dialog.scrollTop = planScroll.top;
    else if (planScroll && props.mobile) window.scrollTo(0, planScroll.top);
    loanDetail.value?.focusPlan();
    planScroll = undefined;
  }
}
function openPlan(trigger: HTMLButtonElement) {
  if (!loan.value || props.blocked || planOpen.value) return;
  const dialog = trigger.closest?.("dialog") as HTMLDialogElement | null;
  planScroll = {dialog: dialog ?? undefined, top: dialog?.scrollTop ?? window.scrollY};
  history.pushState({...history.state, assetLoanPlan: planKey.value}, "");
  void showPlan(true);
}
function closePlan() {
  if (!planOpen.value || props.blocked) return false;
  if (history.state?.assetLoanPlan === planKey.value) history.back();
  else void showPlan(false);
  return true;
}
function syncPlan(event: PopStateEvent) {
  void showPlan(!!loan.value && event.state?.assetLoanPlan === planKey.value);
}
onMounted(() => window.addEventListener("popstate", syncPlan));
onBeforeUnmount(() => window.removeEventListener("popstate", syncPlan));
watch(planKey, () => { if (planOpen.value) void showPlan(false); });
function focusTitle() {
  if (planOpen.value) loanPlan.value?.focusTitle();
  else if (loan.value) loanDetail.value?.focusTitle();
  else if (revolving.value) creditNav.value?.focusTitle();
  else summary.value?.focus({preventScroll:true});
}
defineExpose({ focusTitle, closePlan });
function viewTransaction(id: number, trigger: HTMLButtonElement) {
  emit("transaction", id, trigger);
}
const topUp = computed(() => isTopUpAccount(props.account));
function openEditor(action: "adjust" | "entry" | "repayment" | "topUp", event: MouseEvent, cap?: BillRepayment) {
  if (props.archived || props.blocked || ((action === "entry" || action === "topUp") && !props.canEnter) ||
      (action === "repayment" && !props.repay)) return;
  const button = event.currentTarget as HTMLButtonElement;
  button.focus({ preventScroll: true });
  if (action === "adjust") emit("adjust", button);
  else if (action === "entry") emit("entry", button);
  else if (action === "topUp") emit("topUp", button);
  else emit("repayment", button, cap);
}

const nativeLayout = computed(() => props.archived || props.mobile || topUp.value || revolving.value);
const writeDisabled = computed(() => props.archived || props.blocked);
const entryDisabled = computed(() => writeDisabled.value || !props.canEnter);
function money(amount: number, positiveSign = false, withSymbol = true, currency = props.account.currency) {
  if (props.masked) return "••••";
  const text = props.display(amount, currency);
  const sign = positiveSign && amount > 0 ? "+" : "";
  if (!withSymbol) return sign + text;
  const symbol = describe(currency).symbol;
  return text.startsWith("-") ? `-${symbol}${text.slice(1)}` : sign + symbol + text;
}
function loanMoney(amount: number | null, positiveSign = false) {
  return amount === null ? "—" : money(amount, positiveSign);
}
const months = computed(() => Object.entries(props.flows).map(([month, rows]) => {
  const days = new Map<string, Posting[]>();
  for (const row of rows) {
    const group = days.get(row.event.date);
    if (group) group.push(row);
    else days.set(row.event.date, [row]);
  }
  return {month, rows, days};
}));
const incoming = (rows: Posting[]) => rows.reduce((sum, row) => sum + (row.event.kind === "opening" ? 0 : Math.max(row.delta, 0)), 0);
const outgoing = (rows: Posting[]) => rows.reduce((sum, row) => sum - (row.event.kind === "opening" ? 0 : Math.min(row.delta, 0)), 0);
const flowIn = (rows: Posting[]) => props.display(incoming(rows), props.account.currency);
const flowOut = (rows: Posting[]) => props.display(outgoing(rows), props.account.currency);
const monthRange = (date: string) => bounds(date, "按月查看", timePrefs.value)
  .map(d => topUp.value ? `${d.slice(5, 7)}月${d.slice(8, 10)}日` : `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`).join(" - ");
function dayHeading(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `${date.slice(5)} 星期${"日一二三四五六"[day]}`;
}
const monthExpanded = ref(new Map<string, boolean>());
watch(planKey, () => monthExpanded.value.clear());
const isOpen = (period: string, index: number) => monthExpanded.value.get(period) ?? index === 0;
function saveToggle(period: string, index: number, event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== isOpen(period, index)) monthExpanded.value.set(period, open);
}
const currentAccounts = computed(() => new Map(s.accounts.filter(a => accountInBook(book.value, a)).map(a => [a.id, a])));
// Account flows have already passed the ordinary/hidden/archive read policy.
const shownEvents = computed(() => new Map(Object.values(props.flows).flat()
  .filter(row => row.event.book === book.value).map(({event}) => [event.id, event])));
const opening = computed(() => accountOpening(s.historicalAccountOpenings, book.value, props.account.id));
const discounts = computed(() => new Map(opening.value?.discounts.map(row => [row.event, row.discount] as const)));
const bonuses = computed(() => new Set(opening.value?.discounts.map(row => row.bonusEvent)));
function postingView({event, delta, balance}: Posting) {
  const {showSigns, account} = props;
  const mobile = nativeLayout.value;
  const clock = billClock(event.time);
  const legs = transferLegs(event);
  const from = legs && currentAccounts.value.get(legs.source[0]);
  const to = legs && currentAccounts.value.get(legs.target[0]);
  const projection = legs && to ? topUpPosting(event, account, to, legs) : undefined;
  const partial = unassignedEndpoints(event);
  const accountName = (id: number) => currentAccounts.value.get(id)?.name;
  const create = event.id === opening.value?.event;
  const bonus = bonuses.value.has(event.id);
  const discount = discounts.value.get(event.id);
  const nativeBenefit = transferBenefit(event);
  const parentId = benefitParentId(event);
  const nativeTitle = isCreditGroupRepayment(event) ? creditGroupRepaymentLabel : transferBenefitTitle(event, id => currentAccounts.value.get(id),
    parentId === undefined ? undefined : shownEvents.value.get(parentId));
  const withSymbol = mobile || !!nativeTitle;
  const label = create ? "账户创建" : bonus ? "充值优惠" :
    topUp.value && event.kind === "transfer" && (discount || (opening.value && partial?.in?.[0] === account.id))
      ? "充值" : nativeTitle ?? projection?.label ?? (event.kind === "transfer" && isTopUpAccount(to) ? "充值" : undefined);
  const note = opening.value?.notes[event.id];
  return {
    event: label || note !== undefined ? {...event, operationLabel: label ?? event.operationLabel, note: note ?? event.note} : event,
    mobile, disabled: props.blocked,
    time: mobile ? [event.date.slice(5), clock].filter(Boolean).join(" ") : clock || (timePrefs.value.billTime ? "—" : ""),
    route: unassignedTransferRoute(event, accountName, props.archived || opening.value ? "[外部账户]" : "") ??
      (from?.name && to?.name ? `${from.name} ${nativeBenefit ? "➜" : "→"} ${to.name}` : undefined),
    amount: money(nativeTitle ? delta : projection?.delta ?? delta, showSigns && !create, withSymbol,
      nativeTitle ? undefined : projection?.currency),
    balance: money(balance, false, withSymbol) + (withSymbol ? "" : ` ${account.currency}`),
    systemIcon: create ? "账户创建" : bonus ? "优惠" : label === "充值" && !nativeBenefit ? "转账" : undefined,
    discount: discount !== undefined ? money(discount) : nativeBenefit && money(nativeBenefit.amount, false, true, nativeBenefit.currency),
    originalAmount: discount !== undefined && event.kind === "expense" ? money(-delta + discount) : undefined,
    initialBalance: create ? money(delta) : undefined,
  };
}
const creditAsOf = computed(() => props.credit?.statementAsOf ?? today());
const datedCredit = computed(() => props.credit?.assetDisplay?.asOf === creditAsOf.value ? props.credit.assetDisplay : undefined);
const creditView = computed(() => datedCredit.value?.statements ? datedCredit.value : props.credit);
const creditAvailable = computed(() => datedCredit.value ? datedCredit.value.available : props.credit?.available);
const creditSchedule = computed(() => datedCredit.value?.schedule ?? props.account.accountDisplay ?? {});
const shownCreditDebt = computed(() => {
  const debt = props.archived ? props.account.balance : creditView.value?.debt ?? props.credit?.debt;
  return props.masked ? "••••" : detailMoney(debt, props.account.currency);
});
const shownCreditAvailable = computed(() => props.masked ? "••••" : detailMoney(creditAvailable.value, props.account.currency,
  positiveInstallments(creditView.value?.pendingInstallments?.total)));
const positiveInstallments = (amount: CreditMinor | undefined) => amount === null || (amount != null && BigInt(amount) > 0n);
function creditMoney(value: CreditMinor | bigint | undefined) {
  if (props.masked) return "••••";
  return value == null ? "—" : money(Number(value));
}
const creditRows = computed<CreditActivityRow[]>(() => {
  if (!revolving.value) return [];
  const rows = Object.values(props.flows).flat();
  const decorations = creditRowDecorations(creditView.value, new Set(rows.map(row => row.event.id)));
  return rows.map(row => {
    const view = postingView(row);
    const extra = creditPostingBadge(view.event, row.delta > 0 && !transferBenefit(row.event), decorations, (amount, code) => money(amount, false, true, code));
    return {
      event:row.event, flow:row.delta, incoming:row.delta > 0, outgoing:row.delta < 0,
      bonus:decorations.benefits.get(row.event.id)?.bonus,
      posting:{...view, ...extra, ...creditBalance(row.balance, money), creditTone:creditTone(extra.event, row.delta < 0),
        time:creditTime(row.event, timePrefs.value.billTime !== false), route:creditRoute(view.route),
        amount:money(row.delta, row.event.kind !== "opening"), discount:extra.discount ?? view.discount},
    };
  });
});

</script>

<template>
  <template v-if="loan">
    <LoanPlanView v-if="planOpen" ref="loanPlan" :account-name="account.name" :currency="account.currency" :title-id="titleId"
      :model="loan" :money="loanMoney" :editable="loanSettings && !archived" :disabled="blocked" :masked="masked"
      @back="closePlan" @edit="!writeDisabled && emit('planEdit', $event)" />
    <LoanAccountDetail v-else ref="loanDetail" :account="account" :model="loan" :valuation="loanValuation" :flows="flows" :posting-view="postingView"
      :mobile="mobile || archived" :title-id="titleId" :money="loanMoney" :blocked="blocked" :can-enter="canEnter" :archived="archived"
      :masked="masked" :transaction-error="transactionError" :lookup-transaction="lookupTransaction" @transaction="viewTransaction" @plan="openPlan"
      @back="emit('back')" @entry="!writeDisabled && emit('entry', $event)">
      <template #more><slot name="more" /></template>
      <template #actions><slot name="actions" /></template>
    </LoanAccountDetail>
  </template>
  <div v-else-if="nativeLayout" class="mobile-account-detail" :class="{'wide-top-up-detail': topUp && !mobile, 'revolving-detail-page': revolving}">
    <CreditDetailNav v-if="revolving" ref="creditNav" :title-id="titleId" :entry-disabled="entryDisabled" :archived="archived"
      @back="emit('back')" @entry="openEditor('entry', $event)" />
    <header v-else class="account-detail-header">
      <button v-if="mobile || archived || revolving" type="button" aria-label="返回" @click="emit('back')"><Icon name="back" :size="23" /></button>
      <h1 :id="titleId" ref="summary" tabindex="-1">账户详情</h1>
      <button type="button" aria-label="记一笔" :disabled="entryDisabled"
        :title="archived ? '请先恢复账户' : canEnter ? '记一笔' : '此账户当前不可用于记账'" @click="openEditor('entry', $event)"><Icon name="plus" :size="23" /></button>
    </header>
    <RevolvingCreditCards v-if="revolving" :key="account.id" :account="account" :view="creditView" :schedule="creditSchedule"
      :as-of="creditAsOf" :currency="account.currency" :debt="shownCreditDebt" :available="shownCreditAvailable" :masked="masked"
      :repay="repay && !archived" :blocked="writeDisabled" :archived="archived" @adjust="openEditor('adjust', $event)"
      @repayment="openEditor('repayment', $event)" @bill-repayment="(event, cap) => openEditor('repayment', event, cap)">
      <template #more><slot name="more" /></template>
    </RevolvingCreditCards>
    <section v-else class="account-balance-card">
      <div class="account-balance-identity">
        <AccountBadge :account="account" />
        <h2>{{ account.name }}<span v-if="account.included === false" class="asset-row-excluded" title="不计入总资产">不计入</span></h2>
        <button v-if="topUp" class="account-detail-top-up" type="button" :disabled="entryDisabled" :title="archived ? '请先恢复账户' : undefined" @click="openEditor('topUp', $event)">充值</button>
        <slot name="more" />
      </div>
      <div class="account-balance-caption">账户余额 ({{ account.currency }})</div>
      <div class="account-balance-display">
        <strong><AssetHeadline :text="money(valuedBalance)" /></strong>
        <button type="button" aria-label="调整余额" :disabled="writeDisabled" :title="archived ? '请先恢复账户' : undefined" @click="openEditor('adjust', $event)"><Icon name="edit" :size="17" /></button>
      </div>
      <p v-if="loanValuation" class="account-balance-meta">{{ remainingLabel }} {{ money(Math.max(0, -valuedBalance)) }}</p>
      <div v-if="account.subtype || account.note || account.accountDisplay || credit || repay" class="account-balance-meta">
        <p v-if="account.subtype">{{ account.subtype }} {{ account.accountDisplay?.bank }}</p>
        <p v-if="account.note">{{ account.note }}</p>
        <CreditScheduleDetails :account="account" :cycle="credit?.billingCycle ?? undefined" :money="money" />
        <p v-if="credit">欠款 {{ money(credit.debt) }} · {{ month }} 账单 {{ money(credit.statement) }}</p>
        <p v-if="credit?.available != null">可用额度 {{ money(credit.available) }}</p>
        <button v-if="repay" type="button" :disabled="blocked" @click="openEditor('repayment', $event)">本期还款</button>
      </div>
    </section>
    <slot name="actions" />
    <p v-if="transactionError" class="account-flow-error" role="alert">{{ transactionError }}</p>
    <RevolvingCreditActivity v-if="revolving" :key="account.id" :rows="creditRows" :statements="creditView?.statements" :money="creditMoney"
      :as-of="creditAsOf" :blocked="blocked" @transaction="viewTransaction" />
    <template v-else>
      <p v-if="!months.length" class="account-flow-empty" role="status">暂无交易</p>
      <details v-for="({month: period, rows, days}, index) in months" :key="period" class="account-period"
      :open="isOpen(period, index)" @toggle="saveToggle(period, index, $event)">
      <summary class="account-period-heading">
        <span class="account-period-date">
          <strong>{{ period.slice(0, 4) }}年 {{ period.slice(5) }}月</strong>
          <small>{{ monthRange(rows[0].event.date) }}{{ archived ? ` · ${rows.length} 笔` : "" }}</small>
        </span>
        <span class="account-period-totals">
          <span class="account-flow-out">流出{{ topUp ? ":" : "" }} {{ money(outgoing(rows)) }}</span>
          <span class="account-flow-in">流入{{ topUp ? ":" : "" }} {{ money(incoming(rows)) }}</span>
        </span>
        <Icon name="down" :size="15" />
      </summary>
      <div v-for="[date, postings] in days" :key="date" class="account-flow-day">
        <div class="account-day-heading">
          <h3>{{ dayHeading(date) }}</h3>
          <div class="account-day-totals">
            <template v-if="topUp">
              <span v-if="outgoing(postings) || postings.some(row => row.event.id === opening?.event)">流出: {{ money(outgoing(postings)) }}</span>
              <span v-if="incoming(postings) || postings.some(row => row.event.id === opening?.event)">流入: {{ money(incoming(postings)) }}</span>
            </template>
            <template v-else>
              <span>流入 {{ money(incoming(postings)) }}</span>
              <span>流出 {{ money(outgoing(postings)) }}</span>
            </template>
          </div>
        </div>
        <AccountPostingRow v-for="row in postings" :key="row.event.id" v-bind="postingView(row)" @transaction="viewTransaction" />
      </div>
    </details>
    </template>
  </div>
  <template v-else>
  <section class="hero"><AccountBadge :account="account" />
    <small tabindex="-1" ref="summary">{{ account.name }} · 当前余额 · {{ account.currency }}
      <span v-if="account.included === false" class="asset-row-excluded" title="不计入总资产">不计入</span>
    </small>
    <strong>{{ display(valuedBalance, account.currency) }}</strong>
    <p v-if="loanValuation">{{ remainingLabel }} {{ money(Math.max(0, -valuedBalance)) }}</p>
    <p v-if="account.subtype">{{ account.subtype }} {{ account.accountDisplay?.bank }}</p>
    <p v-if="account.note">{{ account.note }}</p>
    <CreditScheduleDetails :account="account" :cycle="credit?.billingCycle ?? undefined" :money="money" />
    <p v-if="compact && credit">欠款 {{ display(credit.debt, account.currency) }} · {{ month }} 账单 {{ display(credit.statement, account.currency) }}</p>
    <p v-if="credit?.available != null">可用额度 {{ display(credit.available, account.currency) }}</p>
    <button v-if="repay" @click="emit('repayment', $event.currentTarget)">本期还款</button>
    <button v-if="editable" @click="emit('edit')">编辑账户</button>
    <button @click="emit('adjust', $event.currentTarget)">调整余额</button>
  </section>
  <p v-if="transactionError" class="account-flow-error" role="alert">{{ transactionError }}</p>
  <p v-if="!months.length" class="empty" role="status">暂无交易</p>
  <section v-for="({month: period, rows, days}, index) in months" :key="period"><details :open="isOpen(period, index)" @toggle="saveToggle(period, index, $event)"><summary>{{ period }} · {{ rows.length }} 笔
    <small>流入 {{ flowIn(rows) }} · 流出 {{ flowOut(rows) }}</small></summary>
    <template v-for="[date, postings] in days" :key="date">
      <h3>{{ date }} <small v-if="daily">流入 {{ flowIn(postings) }} · 流出 {{ flowOut(postings) }}</small></h3>
      <AccountPostingRow v-for="row in postings" :key="row.event.id" v-bind="postingView(row)" @transaction="viewTransaction" />
    </template>
  </details></section></template>
</template>

<style scoped>
.mobile-account-detail {
  --detail-bg: var(--bg);
  --detail-card: var(--card);
  --detail-quiet: light-dark(var(--muted), #929292);
  --detail-line: light-dark(var(--line), #3b3b3d);
  --detail-control: light-dark(#e9e9ec, #303030);
  --detail-left: max(18px, env(safe-area-inset-left));
  --detail-right: max(18px, env(safe-area-inset-right));
  padding: 0 var(--detail-right) calc(24px + env(safe-area-inset-bottom)) var(--detail-left);
  color: light-dark(var(--text), #f8f8f8);
}
.account-detail-header {
  position: sticky;
  top: 0;
  z-index: 3;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  margin-left: calc(-1 * var(--detail-left));
  margin-right: calc(-1 * var(--detail-right));
  padding: max(8px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 10px max(16px, env(safe-area-inset-left));
  align-items: center;
  margin-bottom: 15px;
  background: var(--detail-bg);
}
.account-detail-header h1 { margin: 0; text-align: center; font-size: 17px; font-weight: 650; line-height: 1.25; }
.account-detail-header h1:focus { outline: none; }
.wide-top-up-detail { --detail-left: 0px; --detail-right: 0px; }
.revolving-detail-page { --detail-bg: light-dark(var(--bg), #111); --detail-card: light-dark(var(--card), #1c1c1e); background: var(--detail-bg); }
.wide-top-up-detail .account-detail-header { grid-template-columns: minmax(0, 1fr) 44px; }
.wide-top-up-detail .account-detail-header h1 { text-align: start; }
.account-detail-header button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  min-height: 44px;
  padding: 0;
  border: 1px solid light-dark(rgb(0 0 0 / 10%), rgb(255 255 255 / 11%));
  border-radius: 50%;
  background: var(--detail-control);
}
.account-balance-card, .account-period { background: var(--detail-card); }
.account-balance-card { margin: 0 0 20px; padding: 15px 18px 10px; border-radius: 24px; }
.account-balance-identity { display: flex; gap: 10px; align-items: center; }
.account-balance-identity .account-badge { width: 34px; height: 34px; flex-basis: 34px; }
.account-balance-identity .asset-row-excluded { display: inline-block; vertical-align: middle; margin-left: 5px; font-size: 10px; }
.account-balance-identity h2 { display: block; flex: 1; min-width: 0; margin: 0; font-size: 17px; line-height: 1.3; overflow-wrap: anywhere; }
.account-balance-identity :slotted(.account-detail-more), .account-detail-top-up {
  flex: none;
  position: relative;
  min-height: 22px;
  padding: 2px 11px;
  border-radius: 99px;
  background: light-dark(#e9e9ec, #252525);
  font-size: 12px;
}
.account-balance-identity :slotted(.account-detail-more)::after, .account-detail-top-up::after { content: ""; position: absolute; inset: -11px 0; }
.account-balance-caption { margin-top: 12px; color: light-dark(var(--muted), #7f7f7f); font-size: 14px; font-weight: 600; line-height: 20px; }
.account-balance-display { display: flex; align-items: center; gap: 2px; }
.account-balance-display strong {
  display: flex;
  align-items: center;
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--amount-font);
  font-size: clamp(29px, 9.2vw, 38px);
  line-height: 1.08;
  letter-spacing: -.04em;
  font-weight: 700;
}
.account-balance-display button { display: grid; align-items: end; justify-items: start; flex: none; min-width: 44px; min-height: 44px; padding: 0 0 7px; background: transparent; color: var(--detail-quiet); }
.account-balance-meta { margin-top: 9px; color: var(--detail-quiet); font-size: 12px; overflow-wrap: anywhere; }
.account-balance-meta p { margin: 2px 0; }
.account-balance-meta button { margin-top: 6px; background: var(--detail-control); color: light-dark(var(--text), #f8f8f8); }
.account-flow-empty { margin: 32px 0; text-align: center; color: var(--detail-quiet); }
.account-period { margin: 0 0 10px; border-radius: 20px; }
.account-period-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, max-content) 15px;
  align-items: center;
  gap: 9px;
  min-height: 64px;
  padding: 9px 15px;
  border-radius: inherit;
  list-style: none;
}
.account-period-heading::-webkit-details-marker { display: none; }
.account-period-heading > svg { color: var(--detail-quiet); transform: rotate(-90deg); }
.account-period[open] > .account-period-heading > svg { transform: none; }
.account-period-date { display: grid; justify-items: start; gap: 3px; font-size: 16px; line-height: 21px; }
.account-period-date small { padding: 1px 7px; line-height: 16px; border-radius: 5px; background: var(--detail-control); color: var(--detail-quiet); font-size: 11px; }
.account-period-totals { display: grid; gap: 1px; text-align: right; font-size: 12px; font-weight: 600; }
.account-flow-out { color: light-dark(#aa332a, #ff756b); }
.account-flow-in { color: light-dark(#237543, #72d69c); }
.account-flow-day { padding-inline: 18px; border-top: 1px solid var(--detail-line); }
.account-day-heading { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 3px 8px; padding: 6px 0 5px; border-bottom: 1px solid light-dark(var(--line), #252525); }
.account-day-heading h3 { margin: 0; font-size: 10px; font-weight: 400; color: var(--detail-quiet); }
.account-day-totals { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 1px 7px; margin-left: auto; color: var(--detail-quiet); font-size: 10px; }
.account-flow-error { color: var(--coral); }
</style>