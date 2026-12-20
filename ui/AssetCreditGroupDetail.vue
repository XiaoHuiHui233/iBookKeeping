<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import Icon from "./Icon.vue";
import { assetGroupQuotaAmounts } from "./assetPreferences";
import { calendarDaysBetween } from "./creditSchedule";
import { groupPeriods, type CreditGroupPosting, type CreditGroupProjection } from "./creditGroupDetail";
import { statementMonth } from "./revolvingCredit";
import { unassignedTransferRoute } from "./transferProjection";
import { billClock, type Row } from "./store";

type Action = "entry" | "repayment" | "archive";
const props = defineProps<{
  members: Row[]; asOf: string; debt: string; quota?: Row; fallbackHint?: string;
  projection?: CreditGroupProjection; loadFailed: boolean; rows: CreditGroupPosting[];
  masked: boolean; showSigns: boolean; archived: boolean; transactionError?: string;
  choices: Record<Action, string[]>;
  accountName: (id: number) => string | undefined;
  nativeMoney: (amount: number, code: string) => string;
  cnyMoney: (amount: bigint) => string;
}>();
const emit = defineEmits<{
  back: []; transaction: [id: number, button: HTMLButtonElement];
  entry: [kind: "entry" | "repayment", currency: string, button?: HTMLButtonElement];
  manageArchive: [currency: string, button?: HTMLButtonElement];
}>();
const backButton = ref<HTMLButtonElement>();
const chooserTitle = ref<HTMLElement>();
const action = ref<Action>();
let actionTrigger: HTMLButtonElement | undefined;
function focusBack() { backButton.value?.focus({preventScroll:true}); }
function choose(next: Action, trigger: HTMLButtonElement) {
  if (!props.choices[next].length) return;
  action.value = next;
  actionTrigger = trigger;
  void nextTick(() => chooserTitle.value?.focus({preventScroll:true}));
}
function closeChoice(restore = true) {
  const target = actionTrigger;
  action.value = undefined;
  actionTrigger = undefined;
  if (restore) void nextTick(() => target?.focus({preventScroll:true}));
}
function confirmChoice(code: string) {
  if (!action.value || !props.choices[action.value].includes(code)) return;
  if (action.value === "archive") emit("manageArchive", code, actionTrigger);
  else emit("entry", action.value, code, actionTrigger);
  closeChoice(false);
}
function back() {
  if (action.value) closeChoice();
  else emit("back");
}
defineExpose({focusBack, back});
const availability = computed(() => assetGroupQuotaAmounts(props.quota, props.asOf, props.cnyMoney));
const groups = computed(() => groupPeriods(props.rows, props.projection));
const expanded = ref(new Map<string, boolean>());
const isOpen = (key: string, i: number) => expanded.value.get(key) ?? i === 0;
function toggle(key: string, i: number, event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== isOpen(key, i)) expanded.value.set(key, open);
}
const issued = computed(() => Object.values(props.projection?.statements ?? {}).filter(p => p.statementDate <= props.asOf));
const current = computed(() => {
  const issuedSorted = issued.value.slice().sort((a, b) => b.statementDate.localeCompare(a.statementDate));
  return issuedSorted.find(p => p.hasCharges !== false && p.remaining !== "0") ?? issuedSorted[0] ??
    props.projection?.statements[props.projection.billingCycle?.statementDate ?? ""];
});
const scheduleHint = computed(() => {
  const cycle = props.projection?.billingCycle;
  if (!cycle) return props.fallbackHint;
  const pending = issued.value.filter(p => p.repaymentDate && p.remaining !== null && BigInt(p.remaining) > 0n)
    .map(p => p.repaymentDate!).sort()[0];
  const date = pending ?? cycle.statementDate;
  const days = calendarDaysBetween(props.asOf, date);
  if (days === undefined) return;
  if (pending && days < 0) return `还款已逾期 · ${date}`;
  return `${days === 0 ? "今日" : `${days}天后`}${pending ? "还款" : "出账"} · ${date}`;
});
function cny(cents: string | bigint | null | undefined) {
  if (props.masked) return "••••";
  if (cents === undefined) return "—";
  return cents === null ? "缺少汇率" : props.cnyMoney(BigInt(cents));
}
function posting(row: CreditGroupPosting) {
  const {event, legs} = row;
  const name = props.accountName;
  const debit = event.postings.find(([, n]: number[]) => n < 0);
  const credit = event.postings.find(([, n]: number[]) => n > 0);
  const pair = ["transfer", "repayment"].includes(event.kind) && event.postings.length === 2 && debit && credit;
  const context = unassignedTransferRoute(event, name, props.archived ? "[外部账户]" : "") ??
    (pair ? [name(debit[0]), name(credit[0])].filter(Boolean).join(" → ") : undefined);
  const money = ({account, amount}: CreditGroupPosting["legs"][number], n = amount, sign = false) =>
    `${account.currency} ${props.masked ? "••••" : (sign && n > 0 && props.showSigns ? "+" : "") + props.nativeMoney(n, account.currency)}`;
  return {
    event, mobile:true, route:context ?? [...new Set(legs.map(leg => leg.account.name))].join(" · "),
    time:[event.date.slice(5), billClock(event.time)].filter(Boolean).join(" "),
    amount:legs.map(leg => money(leg, leg.amount, event.kind !== "opening")).join(" / "),
    balance:legs.map(leg => money(leg, leg.balance)).join(" / "),
  };
}
</script>

<template>
  <article class="credit-group-detail mobile-account-detail">
    <header class="account-detail-header">
      <button type="button" ref="backButton" aria-label="返回" @click="back"><Icon name="back" :size="23" /></button>
      <h1>账户详情</h1>
      <button v-if="!archived" type="button" aria-label="记一笔" :disabled="!choices.entry.length"
        @click="choose('entry', $event.currentTarget as HTMLButtonElement)"><Icon name="plus" :size="23" /></button>
      <button v-else type="button" aria-label="管理归档" @click="choose('archive', $event.currentTarget as HTMLButtonElement)">管理</button>
    </header>
    <section v-if="action" class="credit-group-entry" aria-label="选择金额币种">
      <h2 ref="chooserTitle" tabindex="-1">{{ action === 'archive' ? '管理归档记录' : action === 'repayment' ? '选择入账金额币种' : '选择金额币种' }}</h2>
      <p v-if="action === 'repayment'">请选择这笔还款在信用账户上的实际入账币种。</p>
      <button v-for="code in choices[action]" :key="code" type="button" @click="confirmChoice(code)">{{ code }}</button>
      <button type="button" @click="closeChoice()">取消</button>
    </section>
    <section class="credit-group-summary">
      <AccountBadge :account="members[0]" :members="members" />
      <h2>{{ members[0].name }}</h2>
      <span>当前欠款 (CNY)</span><strong class="asset-row-balance">{{ debt }}</strong>
      <small class="asset-row-secondary" :title="masked ? undefined : availability.availableTitle">可用额度: {{ masked ? '••••' : availability.availableText }}</small>
      <small v-if="scheduleHint">{{ scheduleHint }}</small>
      <button v-if="!archived && choices.repayment.length" type="button" @click="choose('repayment', $event.currentTarget as HTMLButtonElement)">还款</button>
    </section>
    <p v-if="loadFailed" role="status">暂无法读取整卡账单；下方仍显示原币流水。</p>
    <p v-else-if="!projection" role="status">正在读取整卡账单…</p>
    <p v-else-if="!projection.billingCycle" role="status">暂无已核实的统一账期，流水按自然月排列。</p>
    <section v-if="current" class="credit-group-current" aria-label="整卡账单">
      <strong>{{ statementMonth(current.statementDate) }}账单</strong>
      <small>{{ current.start }} 至 {{ current.end }}</small>
      <span>{{ current.statementDate > asOf ? '未出账' : '账单金额' }} {{ cny(current.total) }}</span>
      <span v-if="current.statementDate <= asOf">{{ !masked && current.remaining === '0' ? '已还清' : `剩余应还 ${cny(current.remaining)}` }}</span>
    </section>
    <p v-if="transactionError" role="alert">{{ transactionError }}</p>
    <p v-if="!rows.length" role="status">暂无交易</p>
    <details v-for="([key, group], i) in groups" :key="key" class="revolving-period" :open="isOpen(key, i)"
      :data-statement-date="group.statement?.statementDate" @toggle="toggle(key, i, $event)">
      <summary>
        <strong>{{ statementMonth(key) }}{{ group.statement ? '账单' : '' }}</strong>
        <small v-if="group.statement">{{ group.statement.start }} 至 {{ group.statement.end }}</small>
        <small v-if="group.statement">{{ group.statement.statementDate > asOf ? '未出账' : '账单金额' }} {{ cny(group.statement.total) }}</small>
        <small>流出 {{ cny(projection ? group.outgoing : undefined) }} · 流入 {{ cny(projection ? group.incoming : undefined) }}</small>
      </summary>
      <section v-for="[date, postings] in group.days" :key="date" class="revolving-posting-day">
        <h3>{{ date }}</h3>
        <AccountPostingRow v-for="row in postings" :key="row.event.id" v-bind="posting(row)" @transaction="(id, button) => emit('transaction', id, button)" />
      </section>
    </details>
  </article>
</template>

<style scoped>
.credit-group-summary, .credit-group-current, .credit-group-entry { display:grid; justify-items:start; gap:6px; margin:10px 0; padding:14px; border-radius:17px; background:var(--card); }
.credit-group-summary h2 { margin:0; }
.credit-group-summary .asset-row-balance { font: 400 25px var(--amount-font); }
.credit-group-entry { display:flex; flex-wrap:wrap; align-items:center; }
.credit-group-entry h2, .credit-group-entry p { flex-basis:100%; margin:0; }
.credit-group-detail .revolving-period { margin:10px 0; border-radius:17px; background:var(--card); }
.revolving-period summary, .revolving-posting-day { padding:10px 14px; }
.revolving-period summary small { display:block; color:var(--muted); }
.revolving-posting-day { border-top:1px solid var(--line); }
.revolving-posting-day h3 { margin:0; font-size:13px; }
</style>
