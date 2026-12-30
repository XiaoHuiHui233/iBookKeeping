<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import CreditDetailNav from "./CreditDetailNav.vue";
import CreditGroupRepaymentForm from "./CreditGroupRepaymentForm.vue";
import { detailMoney } from "./creditDetailSummary";
import RevolvingCreditCards from "./RevolvingCreditCards.vue";
import RevolvingCreditActivity from "./RevolvingCreditActivity.vue";
import { accountInBook, assetGroupQuotaAmounts } from "./assetPreferences";
import { compareCreditGroupPostings, creditBalance, creditGroupRepaymentLabel, creditGroupRepaymentReceipt, creditRoute, creditTime,
  creditTone, projectedCny, type CreditActivityRow, type CreditGroupPosting, type CreditGroupProjection, type CreditGroupRepaymentFields } from "./creditGroupDetail";
import { creditPostingBadge, creditRowDecorations, positive, type CreditMinor } from "./revolvingCredit";
import { unassignedTransferRoute } from "./transferProjection";
import { transferBenefitTitle, transferLegs } from "./topUpAccount";
import { benefitParentId, transferBenefit } from "./transferBenefitPosting";
import { book, s, timePrefs, type Row } from "./store";

type Action = "entry" | "repayment" | "archive" | "adjust";
const props = defineProps<{
  members: Row[]; asOf: string; debt: string; quota?: Row; fallbackSchedule?: Row;
  projection?: CreditGroupProjection; loadFailed: boolean; rows: CreditGroupPosting[];
  masked: boolean; archived: boolean; transactionError?: string;
  choices: Record<Action, string[]>;
  repaymentPayers?: Row[];
  confirmRepayment?: (fields: CreditGroupRepaymentFields, key: string) => Promise<void>;
  accountName: (id: number) => string | undefined;
  nativeMoney: (amount: number, code: string) => string;
  cnyMoney: (amount: bigint) => string;
}>();
const emit = defineEmits<{
  back: []; transaction: [id: number, button: HTMLButtonElement];
  edit: [button: HTMLButtonElement];
  entry: [kind: "entry" | "repayment", currency: string, button?: HTMLButtonElement];
  adjust: [currency: string, button?: HTMLButtonElement];
  manageArchive: [currency: string, button?: HTMLButtonElement];
}>();
const nav = ref<InstanceType<typeof CreditDetailNav>>();
const chooserTitle = ref<HTMLElement>();
const action = ref<Action>();
const more = ref<HTMLButtonElement>();
const moreOpen = ref(false);
let actionTrigger: HTMLButtonElement | undefined;
const repaymentForm = ref<InstanceType<typeof CreditGroupRepaymentForm>>();
const repaymentTrigger = ref<HTMLButtonElement>();
const showingRepayment = ref(false);
const repaymentAllowed = computed(() => !!props.confirmRepayment && !props.archived && !props.masked);
watch(repaymentAllowed, allowed => {
  if (!allowed && showingRepayment.value) {
    showingRepayment.value = false;
    void nextTick(focusBack);
  }
});
function openRepayment() {
  if (!repaymentAllowed.value) return;
  closeChoice(false);
  moreOpen.value = false;
  showingRepayment.value = true;
}
function closeRepayment() {
  showingRepayment.value = false;
  void nextTick(() => repaymentTrigger.value?.focus({preventScroll:true}));
}
function focusBack() { nav.value?.focusBack(); }
function choose(next: Action, trigger: HTMLButtonElement) {
  if (!props.choices[next].length) return;
  action.value = next;
  moreOpen.value = false;
  actionTrigger = trigger;
  void nextTick(() => chooserTitle.value?.focus({preventScroll:true}));
}
function adjust(event: MouseEvent) { choose("adjust", event.currentTarget as HTMLButtonElement); }
function repay(event: MouseEvent) { choose("repayment", event.currentTarget as HTMLButtonElement); }

function closeChoice(restore = true) {
  const target = actionTrigger;
  action.value = undefined;
  actionTrigger = undefined;

  if (restore) void nextTick(() => target?.focus({preventScroll:true}));
}
function confirmChoice(code: string) {
  if (!action.value || !props.choices[action.value].includes(code)) return;
  if (action.value === "archive") emit("manageArchive", code, actionTrigger);
  else if (action.value === "adjust") emit("adjust", code, actionTrigger);
  else emit("entry", action.value, code, actionTrigger);
  closeChoice(false);
}
function back() {
  if (repaymentForm.value) repaymentForm.value.close();
  else if (action.value) closeChoice();
  else if (moreOpen.value) { moreOpen.value = false; more.value?.focus({preventScroll:true}); }
  else emit("back");
}
function editAccount() {
  if (!more.value || props.archived || !props.projection?.configuration) return;
  moreOpen.value = false;
  emit("edit", more.value);
}
defineExpose({focusBack, back, editAccount});
const availability = computed(() => assetGroupQuotaAmounts(props.quota, props.asOf, props.cnyMoney));
const summaryAvailable = computed(() => props.masked ? '••••' : detailMoney(props.quota?.availableCny, 'CNY',
  props.projection?.pendingInstallments?.total === null || positive(props.projection?.pendingInstallments?.total), availability.value.availableText));
const summaryDebt = computed(() => {
  if (props.masked) return '••••';
  if (props.projection?.debt === undefined) return props.loadFailed ? '—' : props.debt;
  return detailMoney(props.projection.debt, 'CNY');
});
const decorations = computed(() => creditRowDecorations(props.projection, new Set(props.rows.map(row => row.event.id))));
const shownEvents = computed(() => new Map(props.rows.filter(row => row.event.book === book.value).map(({event}) => [event.id, event])));
const scopedAccounts = computed(() => new Map(s.accounts.filter(account => accountInBook(book.value, account)).map(account => [account.id, account])));
function cny(cents: CreditMinor | bigint | undefined) {
  if (props.masked) return "••••";
  return cents == null ? "—" : props.cnyMoney(BigInt(cents));
}

const activity = computed<CreditActivityRow[]>(() => props.rows.slice().sort(compareCreditGroupPostings).map(({event, legs}) => {
  const nativeBenefit = transferBenefit(event);
  const parentId = benefitParentId(event);
  const account = (id: number) => event.book === book.value ? scopedAccounts.value.get(id) : undefined;
  const groupRepayment = !legs.length ? creditGroupRepaymentReceipt(event) : undefined;
  const title = groupRepayment ? creditGroupRepaymentLabel : transferBenefitTitle(event, account, parentId === undefined ? undefined : shownEvents.value.get(parentId));
  const name = nativeBenefit ? (id: number) => account(id)?.name : props.accountName;
  const debit = (nativeBenefit && transferLegs(event)?.source) ?? event.postings.find(([, n]: number[]) => n < 0);
  const credit = event.postings.find(([, n]: number[]) => n > 0);
  const pair = ["transfer", "repayment"].includes(event.kind) && event.postings.length === 2 && debit && credit;
  const context = unassignedTransferRoute(event, name, props.archived ? "[外部账户]" : "") ??
    (groupRepayment ? name(groupRepayment.payer)
      : pair ? [name(debit[0]), name(credit[0])].filter(Boolean).join(" → ") : undefined);
  const native = (n: number, code: string) => props.masked ? "••••" : props.nativeMoney(n, code);
  const incoming = !!groupRepayment || legs.some(leg => leg.amount > 0), outgoing = legs.some(leg => leg.amount < 0);
  const internal = !!pair && props.members.some(a => a.id === debit[0]) && props.members.some(a => a.id === credit[0]);
  const inbound = incoming && !outgoing && !internal;
  const sign = event.kind !== "opening";
  const flow = projectedCny(props.projection?.flowsCny?.[event.id])?.toString() ?? null;
  const balance = projectedCny(props.projection?.balancesCny?.[event.id]);
  const extra = creditPostingBadge(title ? {...event, operationLabel:title} : event, inbound && !title, decorations.value, native);
  const bonus = decorations.value.benefits.get(event.id)?.bonus;
  const bonusCny = bonus === undefined ? null : projectedCny(props.projection?.flowsCny?.[bonus]);
  const repaymentCny = groupRepayment?.amount ?? projectedCny(props.projection?.repaymentsCny?.[event.id]);
  // Flow conversions are not booked amounts. Only a separately evidenced
  // actual CNY repayment replaces the original card-side amount.
  const legText = ({amount, account}: CreditGroupPosting["legs"][number]) =>
    `${legs.length > 1 ? account.currency + " " : ""}${amount < 0 ? "−" : sign && amount > 0 ? "+" : ""}${native(Math.abs(amount), account.currency)}`;
  const amount = props.masked ? "••••" : repaymentCny !== null && repaymentCny > 0n
    ? "+" + cny(repaymentCny) : legs.map(legText).join(" / ") || "—";
  const figures = balance === null ? {balanceTitle:"", balance:cny(null)} : creditBalance(balance, cny);
  return {event, incoming, outgoing, flow,
    posting:{...extra, ...figures, amount, creditTone:creditTone(extra.event, outgoing), route:creditRoute(context),
      time:creditTime(event, timePrefs.value.billTime !== false),
      discount:nativeBenefit ? native(nativeBenefit.amount, nativeBenefit.currency) : bonusCny == null ? extra.discount : cny(bonusCny),
    }};
}));
const titles: Record<Action, string> = {entry:"选择金额币种", repayment:"选择外币入账币种", archive:"管理归档记录", adjust:"选择要调整的原币余额"};
</script>

<template>
  <article class="credit-group-detail mobile-account-detail">
    <CreditDetailNav ref="nav" :archived="archived" :entry-disabled="archived || showingRepayment || !choices.entry.length" @back="back"
      @entry="choose('entry', $event.currentTarget as HTMLButtonElement)" />
    <CreditGroupRepaymentForm v-if="showingRepayment && confirmRepayment && !masked" ref="repaymentForm"
      :payers="repaymentPayers ?? []" :confirm="confirmRepayment" @close="closeRepayment" />
    <div v-show="!showingRepayment">
      <section v-if="action" class="credit-group-entry" aria-label="选择金额币种">
        <h2 ref="chooserTitle" tabindex="-1">{{ titles[action] }}</h2>
        <p v-if="action === 'repayment'">按实际外币付款和卡端入账金额记账；人民币扣款请用人民币整卡还款。</p>
        <p v-if="action === 'adjust'">仅调整所选币种的实际账面余额，不按折合人民币金额改账。</p>
        <button v-for="code in choices[action]" :key="code" type="button" @click="confirmChoice(code)">{{ code }}</button>
        <button type="button" @click="closeChoice()">取消</button>
      </section>
      <RevolvingCreditCards :account="{ ...members[0], name: projection?.configuration?.name ?? quota?.name ?? members[0].name }" :members="members" :view="projection" :as-of="asOf" currency="CNY"
        :debt="summaryDebt" :available="summaryAvailable" :schedule="projection?.schedule ?? fallbackSchedule ?? {}"
        :available-title="availability.availableTitle" :repay="!!choices.repayment.length" repayment-label="原币还款"
        :blocked="archived" :adjust-blocked="!choices.adjust.length" :archived="archived" :masked="masked" @adjust="adjust" @repayment="repay">
        <template #more>
          <button v-if="repaymentAllowed" ref="repaymentTrigger" type="button" @click="openRepayment">{{ creditGroupRepaymentLabel }}</button>
          <slot name="more">
            <button v-if="archived" type="button" aria-label="管理归档" @click="choose('archive', $event.currentTarget as HTMLButtonElement)">更多</button>
            <button v-else ref="more" type="button" aria-label="更多" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">更多</button>
          </slot>
        </template>
      </RevolvingCreditCards>
      <section v-if="moreOpen" class="credit-group-entry" aria-label="账户操作">
        <button type="button" :disabled="!choices.adjust.length" @click="more && choose('adjust', more)">调整原币余额</button>
        <button type="button" aria-label="修改账户" :disabled="!projection?.configuration" @click="editAccount">修改账户</button>
      </section>
      <p v-if="loadFailed" role="status">暂无法读取整卡账单；下方仍显示原币流水。</p>
      <p v-else-if="!projection" role="status">正在读取整卡账单…</p>
      <p v-else-if="!projection.billingCycle" role="status">暂无已核实的统一账期，流水按自然月排列。</p>
      <p v-if="transactionError" role="alert">{{ transactionError }}</p>
      <RevolvingCreditActivity chronological :rows="activity" :statements="projection?.statements" :as-of="asOf" :money="cny"
        @transaction="(id, button) => emit('transaction', id, button)" />
    </div>
  </article>
</template>

<style scoped>
.credit-group-detail { --detail-bg: light-dark(var(--bg), #111); --detail-card: light-dark(var(--card), #1c1c1e); --detail-quiet: var(--muted); --detail-line: var(--line); }
.credit-group-entry { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:10px 0; padding:14px; border-radius:17px; background:var(--card); }
.credit-group-entry h2, .credit-group-entry p { flex-basis:100%; margin:0; }
.credit-group-entry button { min-height:34px; padding-inline:10px; }
@media (max-width: 420px) {
  .credit-group-detail :deep(.credit-summary-identity) { flex-wrap:wrap; }
  .credit-group-detail :deep(.credit-summary-actions) { margin-inline-start:auto; flex-wrap:wrap; }
}
</style>
