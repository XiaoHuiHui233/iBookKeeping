<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import Icon from "./Icon.vue";
import RevolvingCreditCards from "./RevolvingCreditCards.vue";
import RevolvingCreditActivity from "./RevolvingCreditActivity.vue";
import { assetGroupQuotaAmounts } from "./assetPreferences";
import { creditBalance, creditRoute, creditTime, creditTone, type CreditActivityRow, type CreditGroupPosting, type CreditGroupProjection } from "./creditGroupDetail";
import { creditPostingBadge, creditRowDecorations, type CreditMinor } from "./revolvingCredit";
import { unassignedTransferRoute } from "./transferProjection";
import { timePrefs, type Row } from "./store";

type Action = "entry" | "repayment" | "archive" | "adjust";
const props = defineProps<{
  members: Row[]; asOf: string; debt: string; quota?: Row; fallbackHint?: string;
  projection?: CreditGroupProjection; loadFailed: boolean; rows: CreditGroupPosting[];
  masked: boolean; archived: boolean; transactionError?: string;
  choices: Record<Action, string[]>;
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
const backButton = ref<HTMLButtonElement>();
const chooserTitle = ref<HTMLElement>();
const action = ref<Action>();
const more = ref<HTMLButtonElement>();
const moreOpen = ref(false);
let actionTrigger: HTMLButtonElement | undefined;
function focusBack() { backButton.value?.focus({preventScroll:true}); }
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
  if (action.value) closeChoice();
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
const decorations = computed(() => creditRowDecorations(props.projection, new Set(props.rows.map(row => row.event.id))));
function cny(cents: CreditMinor | bigint | undefined) {
  if (props.masked) return "••••";
  if (cents === undefined) return "—";
  return cents === null ? "缺少汇率" : props.cnyMoney(BigInt(cents));
}

const activity = computed<CreditActivityRow[]>(() => props.rows.map(({event, legs}) => {
  const name = props.accountName;
  const debit = event.postings.find(([, n]: number[]) => n < 0);
  const credit = event.postings.find(([, n]: number[]) => n > 0);
  const pair = ["transfer", "repayment"].includes(event.kind) && event.postings.length === 2 && debit && credit;
  const context = unassignedTransferRoute(event, name, props.archived ? "[外部账户]" : "") ??
    (pair ? [name(debit[0]), name(credit[0])].filter(Boolean).join(" → ") : undefined);
  const native = (n: number, code: string, sign = false) =>
    props.masked ? "••••" : (sign && n > 0 ? "+" : "") + props.nativeMoney(n, code);
  const incoming = legs.some(leg => leg.amount > 0), outgoing = legs.some(leg => leg.amount < 0);
  const internal = !!pair && props.members.some(a => a.id === debit[0]) && props.members.some(a => a.id === credit[0]);
  const inbound = incoming && !outgoing && !internal;
  const sign = event.kind !== "opening";
  const exactNativeFlow = legs.every(leg => leg.account.currency === "CNY" || leg.amount === 0)
    ? String(legs.reduce((sum, leg) => sum + BigInt(leg.amount), 0n)) : null;
  const flow = props.projection?.flowsCny?.[event.id] ?? exactNativeFlow;
  const balance = props.projection?.balancesCny?.[event.id];
  const extra = creditPostingBadge(event, inbound, decorations.value, native);
  const bonus = decorations.value.benefits.get(event.id)?.bonus;
  const bonusCny = bonus === undefined ? undefined : props.projection?.flowsCny?.[bonus];
  // An internal exchange's net flow is zero (or a fee): show its original legs, not a fictional settlement.
  const legText = (leg: CreditGroupPosting["legs"][number]) =>
    `${legs.length > 1 ? leg.account.currency + " " : ""}${native(leg.amount, leg.account.currency, sign)}`;
  const amount = props.masked ? "••••" : internal || flow === null || (flow === "0" && legs.some(leg => leg.account.currency !== "CNY"))
    ? legs.map(legText).join(" / ") : (sign && BigInt(flow) > 0n ? "+" : "") + cny(flow);
  const figures = balance != null ? creditBalance(BigInt(balance), cny) : legs.length === 1
    ? creditBalance(legs[0].balance, n => native(n, legs[0].account.currency))
    : {balanceTitle:"", balance:props.masked ? "••••" : legs.map(leg => {
      const line = creditBalance(leg.balance, n => native(n, leg.account.currency));
      return `${line.balanceTitle}：${leg.account.currency} ${line.balance}`;
    }).join(" / ")};
  return {event, incoming, outgoing, flow, bonus,
    posting:{...extra, ...figures, amount, creditTone:creditTone(extra.event, outgoing), route:creditRoute(context),
      time:creditTime(event, timePrefs.value.billTime !== false),
      discount:bonusCny == null ? extra.discount : cny(bonusCny),
      unverified:!props.masked && (balance == null || flow === null || (bonus !== undefined && bonusCny == null)),
    }};
}));
const titles: Record<Action, string> = {entry:"选择金额币种", repayment:"选择入账金额币种", archive:"管理归档记录", adjust:"选择要调整的原币余额"};
</script>

<template>
  <article class="credit-group-detail mobile-account-detail">
    <header class="account-detail-header">
      <button type="button" ref="backButton" aria-label="返回" @click="back"><Icon name="back" :size="23" /></button>
      <h1>账户详情</h1>
      <button type="button" :aria-label="archived ? '归档账户不可记账' : '记一笔'" :disabled="archived || !choices.entry.length"
        @click="choose('entry', $event.currentTarget as HTMLButtonElement)"><Icon name="plus" :size="23" /></button>
    </header>
    <section v-if="action" class="credit-group-entry" aria-label="选择金额币种">
      <h2 ref="chooserTitle" tabindex="-1">{{ titles[action] }}</h2>
      <p v-if="action === 'repayment'">请选择这笔还款在信用账户上的实际入账币种。</p>
      <p v-if="action === 'adjust'">仅调整所选币种的实际账面余额，不按折合人民币金额改账。</p>
      <button v-for="code in choices[action]" :key="code" type="button" @click="confirmChoice(code)">{{ code }}</button>
      <button type="button" @click="closeChoice()">取消</button>
    </section>
    <RevolvingCreditCards :account="{ ...members[0], name: projection?.configuration?.name ?? quota?.name ?? members[0].name }" :members="members" :view="projection" :as-of="asOf" currency="CNY"
      :debt="projection?.debt === undefined ? (loadFailed ? cny(undefined) : debt) : cny(projection.debt)" :available="masked ? '••••' : availability.availableText"
      :available-title="availability.availableTitle" :hint="fallbackHint" :money="cny" :repay="!!choices.repayment.length"
      :blocked="archived" :adjust-blocked="!choices.adjust.length" :archived="archived" :masked="masked" @adjust="adjust" @repayment="repay">
      <template #more>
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
    <RevolvingCreditActivity :rows="activity" :statements="projection?.statements" :as-of="asOf" :money="cny"
      @transaction="(id, button) => emit('transaction', id, button)" />
  </article>
</template>

<style scoped>
.credit-group-detail { --detail-quiet: var(--muted); --detail-line: var(--line); }
.account-detail-header { position:sticky; top:0; z-index:3; display:grid; grid-template-columns:44px minmax(0, 1fr) 44px; gap:10px; align-items:center; margin-bottom:12px; padding:6px 0 10px; background:var(--detail-bg, var(--bg)); }
.account-detail-header h1 { margin:0; text-align:center; font-size:17px; font-weight:650; }
.account-detail-header button { display:grid; place-items:center; width:44px; height:44px; min-height:44px; padding:0; border:1px solid var(--line); border-radius:50%; }
.credit-group-entry { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:10px 0; padding:14px; border-radius:17px; background:var(--card); }
.credit-group-entry h2, .credit-group-entry p { flex-basis:100%; margin:0; }
.credit-group-entry button { min-height:34px; padding-inline:10px; }
</style>
