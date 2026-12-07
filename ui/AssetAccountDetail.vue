<script setup lang="ts">
import { computed, ref } from "vue";
import AccountBadge from "./AccountBadge.vue";
import Icon from "./Icon.vue";
import LedgerCategory from "./LedgerCategory.vue";
import PostingBadges from "./PostingBadges.vue";
import { describe } from "./currencyCatalog";
import { bounds } from "./ledgerRange";
import { billClock, month, s, timePrefs, type Row } from "./store";

type Posting = { event: Row; delta: number; balance: number };
const props = defineProps<{
  account: Row;
  flows: Record<string, Posting[]>;
  display: (amount: number, currency: string) => string;
  credit?: Row;
  compact?: boolean;
  editable?: boolean;
  repay?: boolean;
  daily?: boolean;
  showSigns: boolean;
  mobile?: boolean;
  titleId?: string;
  canEnter?: boolean;
  blocked?: boolean;
  masked?: boolean;
  transactionError?: string;
}>();
const emit = defineEmits<{
  edit: []; adjust: [trigger: EventTarget | null]; repayment: [trigger: EventTarget | null];
  back: []; entry: [trigger: EventTarget | null]; transaction: [id: number, trigger: HTMLButtonElement];
}>();
const summary = ref<HTMLElement>();
defineExpose({ focusTitle: () => summary.value?.focus({ preventScroll: true }) });
function viewTransaction(id: number, event: MouseEvent) {
  if (!props.blocked) emit("transaction", id, event.currentTarget as HTMLButtonElement);
}
function openEditor(action: "adjust" | "entry" | "repayment", event: MouseEvent) {
  if (props.blocked || (action === "entry" && !props.canEnter)) return;
  const button = event.currentTarget as HTMLButtonElement;
  button.focus({ preventScroll: true });
  if (action === "adjust") emit("adjust", button);
  else if (action === "entry") emit("entry", button);
  else emit("repayment", button);
}
const symbol = computed(() => describe(props.account.currency).symbol);
function money(amount: number, positiveSign = false) {
  const text = props.display(amount, props.account.currency);
  if (props.masked) return text;
  return text.startsWith("-") ? `-${symbol.value}${text.slice(1)}`
    : `${positiveSign && amount > 0 ? "+" : ""}${symbol.value}${text}`;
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
const incoming = (rows: Posting[]) => rows.reduce((sum, row) => sum + Math.max(row.delta, 0), 0);
const outgoing = (rows: Posting[]) => rows.reduce((sum, row) => sum - Math.min(row.delta, 0), 0);
const flowIn = (rows: Posting[]) => props.display(incoming(rows), props.account.currency);
const flowOut = (rows: Posting[]) => props.display(outgoing(rows), props.account.currency);
const monthRange = (date: string) => bounds(date, "按月查看", timePrefs.value)
  .map(d => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`).join(" - ");
function dayHeading(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `${date.slice(5)} 星期${"日一二三四五六"[day]}`;
}
const monthExpanded = ref(new Map<string, boolean>());
const isOpen = (period: string, index: number) => monthExpanded.value.get(period) ?? index === 0;
function saveToggle(period: string, index: number, event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== isOpen(period, index)) monthExpanded.value.set(period, open);
}
const accountNames = computed(() => new Map(s.accounts.filter(a => !a.placeholder && a.name).map(a => [a.id, a.name])));
function transferRoute(event: Row) {
  // Follow signed postings (not array order, global report totals or notes).
  if (!["transfer", "repayment", "principal"].includes(event.kind) || event.postings?.length !== 2) return;
  const source = event.postings.find(([, delta]: number[]) => delta < 0)?.[0];
  const target = event.postings.find(([, delta]: number[]) => delta > 0)?.[0];
  if (source === target) return;
  const from = accountNames.value.get(source), to = accountNames.value.get(target);
  if (from && to) return `${from} → ${to}`;
}
</script>

<template>
  <div v-if="mobile" class="mobile-account-detail">
    <header class="account-detail-header">
      <button type="button" aria-label="返回" @click="emit('back')"><Icon name="back" :size="23" /></button>
      <h1 :id="titleId" ref="summary" tabindex="-1">账户详情</h1>
      <button type="button" aria-label="记一笔" :disabled="!canEnter || blocked"
        :title="canEnter ? '记一笔' : '此账户当前不可用于记账'" @click="openEditor('entry', $event)"><Icon name="plus" :size="23" /></button>
    </header>
    <section class="account-balance-card">
      <div class="account-balance-identity">
        <AccountBadge :account="account" />
        <h2>{{ account.name }}</h2>
        <slot name="more" />
      </div>
      <div class="account-balance-caption">账户余额 ({{ account.currency }})
        <span v-if="account.included === false" class="asset-row-excluded" title="不计入总资产">不计入</span>
      </div>
      <div class="account-balance-display">
        <strong>{{ money(account.balance) }}</strong>
        <button type="button" aria-label="调整余额" :disabled="blocked" @click="openEditor('adjust', $event)"><Icon name="edit" :size="17" /></button>
      </div>
      <div v-if="account.subtype || account.note || account.accountDisplay || credit || repay" class="account-balance-meta">
        <p v-if="account.subtype">{{ account.subtype }} {{ account.accountDisplay?.bank }}</p>
        <p v-if="account.note">{{ account.note }}</p>
        <p v-if="account.accountDisplay?.statementDay">账单日 {{ account.accountDisplay.statementDay }}</p>
        <p v-if="account.accountDisplay?.reminderTime">提醒时间（仅记录） {{ account.accountDisplay.reminderTime }}</p>
        <p v-if="account.accountDisplay?.repaymentDay">还款日期 {{ account.accountDisplay.repaymentDay }}</p>
        <p v-if="credit">欠款 {{ money(credit.debt) }} · {{ month }} 账单 {{ money(credit.statement) }}</p>
        <p v-if="credit?.available != null">可用额度 {{ money(credit.available) }}</p>
        <p v-if="account.accountDisplay?.loanRate">利率 {{ account.accountDisplay.loanRate }}</p>
        <p v-if="account.accountDisplay?.repaymentMethod">还款方式 {{ account.accountDisplay.repaymentMethod }}</p>
        <p v-if="account.accountDisplay?.loanTerm">贷款期 {{ account.accountDisplay.loanTerm }}</p>
        <button v-if="repay" type="button" :disabled="blocked" @click="openEditor('repayment', $event)">本期还款</button>
      </div>
    </section>
    <slot name="actions" />
    <p v-if="transactionError" class="account-flow-error" role="alert">{{ transactionError }}</p>
    <p v-if="!months.length" class="account-flow-empty" role="status">暂无交易</p>
    <details v-for="({month: period, rows, days}, index) in months" :key="period" class="account-period"
      :open="isOpen(period, index)" @toggle="saveToggle(period, index, $event)">
      <summary class="account-period-heading">
        <span class="account-period-date">
          <strong>{{ period.slice(0, 4) }}年 {{ period.slice(5) }}月</strong>
          <small>{{ monthRange(rows[0].event.date) }}</small>
        </span>
        <span class="account-period-totals">
          <span class="account-flow-out">流出 {{ money(outgoing(rows)) }}</span>
          <span class="account-flow-in">流入 {{ money(incoming(rows)) }}</span>
        </span>
        <Icon name="down" :size="15" />
      </summary>
      <div v-for="[date, postings] in days" :key="date" class="account-flow-day">
        <div class="account-day-heading">
          <h3>{{ dayHeading(date) }}</h3>
          <div class="account-day-totals">
            <span>流入 {{ money(incoming(postings)) }}</span>
            <span>流出 {{ money(outgoing(postings)) }}</span>
          </div>
        </div>
        <button v-for="row in postings" :key="row.event.id" type="button" class="account-posting account-transaction"
          :data-event-id="row.event.id" aria-haspopup="dialog" :disabled="blocked" @click="viewTransaction(row.event.id, $event)">
          <LedgerCategory :event="row.event" v-slot="{ title }">
            <small>{{ date.slice(5) }} {{ billClock(row.event.time) }}</small>
            <small v-if="transferRoute(row.event)">{{ transferRoute(row.event) }}</small>
            <small v-if="row.event.note && row.event.note !== title">{{ row.event.note }}</small>
            <PostingBadges :event="row.event" />
          </LedgerCategory>
          <span class="account-posting-amount">
            <b>{{ money(row.delta, showSigns) }}</b>
            <small>余额 {{ money(row.balance) }}</small>
          </span>
        </button>
      </div>
    </details>
  </div>
  <template v-else>
  <section class="hero"><AccountBadge :account="account" />
    <small tabindex="-1" ref="summary">{{ account.name }} · 当前余额 · {{ account.currency }}
      <span v-if="account.included === false" class="asset-row-excluded" title="不计入总资产">不计入</span>
    </small>
    <strong>{{ display(account.balance, account.currency) }}</strong>
    <p v-if="account.subtype">{{ account.subtype }} {{ account.accountDisplay?.bank }}</p>
    <p v-if="account.note">{{ account.note }}</p>
    <p v-if="account.accountDisplay?.statementDay">账单日 {{ account.accountDisplay.statementDay }}</p>
    <p v-if="account.accountDisplay?.reminderTime">提醒时间（仅记录） {{ account.accountDisplay.reminderTime }}</p>
    <p v-if="account.accountDisplay?.repaymentDay">还款日期 {{ account.accountDisplay.repaymentDay }}</p>
    <p v-if="compact && credit">欠款 {{ display(credit.debt, account.currency) }} · {{ month }} 账单 {{ display(credit.statement, account.currency) }}</p>
    <p v-if="credit?.available != null">可用额度 {{ display(credit.available, account.currency) }}</p>
    <p v-if="account.accountDisplay?.loanRate">利率 {{ account.accountDisplay.loanRate }}</p>
    <p v-if="account.accountDisplay?.repaymentMethod">还款方式 {{ account.accountDisplay.repaymentMethod }}</p>
    <p v-if="account.accountDisplay?.loanTerm">贷款期 {{ account.accountDisplay.loanTerm }}</p>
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
      <button v-for="row in postings" :key="row.event.id" type="button" class="row account-transaction"
        :data-event-id="row.event.id" aria-haspopup="dialog" :disabled="blocked" @click="viewTransaction(row.event.id, $event)">
        <LedgerCategory :event="row.event">
          <small>{{ billClock(row.event.time) || (timePrefs.billTime ? "—" : "") }}</small>
          <small v-if="daily && row.event.note">{{ row.event.note }}</small>
          <PostingBadges :event="row.event" />
        </LedgerCategory>
        <b>{{ showSigns && row.delta>0 ? '+' : '' }}{{ display(row.delta, account.currency) }}<small>余额 {{ display(row.balance, account.currency) }} {{ account.currency }}</small></b>
      </button>
    </template>
  </details></section></template>
</template>

<style scoped>
.mobile-account-detail {
  --detail-bg: light-dark(var(--bg), #000);
  --detail-card: light-dark(var(--card), #232323);
  --detail-quiet: light-dark(var(--muted), #aaaab0);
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
  padding: max(8px, env(safe-area-inset-top)) var(--detail-right) 10px var(--detail-left);
  background: var(--detail-bg);
}
.account-detail-header h1 { margin: 0; text-align: center; font-size: 17px; font-weight: 650; line-height: 1.25; }
.account-detail-header h1:focus { outline: none; }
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
.account-balance-card { margin: 0 0 12px; padding: 16px; border-radius: 24px; }
.account-balance-identity { display: flex; gap: 10px; align-items: center; }
.account-balance-identity h2 { flex: 1; min-width: 0; margin: 0; font-size: 17px; line-height: 1.3; overflow-wrap: anywhere; }
.account-balance-identity :slotted(.account-detail-more) {
  flex: none;
  min-height: 36px;
  padding: 3px 13px;
  border-radius: 99px;
  background: light-dark(#e9e9ec, #3a3a3c);
  font-size: 13px;
}
.account-balance-caption { margin-top: 12px; color: var(--detail-quiet); font-size: 13px; }
.account-balance-display { display: flex; align-items: center; gap: 4px; }
.account-balance-display strong {
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--amount-font);
  font-size: clamp(29px, 9.2vw, 38px);
  line-height: 1.08;
  letter-spacing: -.04em;
  font-weight: 700;
}
.account-balance-display button { display: grid; place-items: center; flex: none; min-width: 44px; min-height: 44px; padding: 0; background: transparent; color: var(--detail-quiet); }
.account-balance-meta { margin-top: 9px; color: var(--detail-quiet); font-size: 12px; overflow-wrap: anywhere; }
.account-balance-meta p { margin: 2px 0; }
.account-balance-meta button { margin-top: 6px; background: var(--detail-control); color: light-dark(var(--text), #f8f8f8); }
.account-flow-empty { margin: 32px 0; text-align: center; color: var(--detail-quiet); }
.account-period { margin: 0 0 10px; border-radius: 18px; }
.account-period-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, max-content) 15px;
  align-items: center;
  gap: 9px;
  padding: 12px 14px;
  border-radius: inherit;
  list-style: none;
}
.account-period-heading::-webkit-details-marker { display: none; }
.account-period-heading > svg { color: var(--detail-quiet); transform: rotate(-90deg); }
.account-period[open] > .account-period-heading > svg { transform: none; }
.account-period-date { display: grid; justify-items: start; gap: 3px; font-size: 17px; }
.account-period-date small { padding: 1px 7px; border-radius: 5px; background: var(--detail-control); color: var(--detail-quiet); font-size: 11px; }
.account-period-totals { display: grid; gap: 1px; text-align: right; font-size: 13px; font-weight: 600; }
.account-flow-out { color: light-dark(#aa332a, #ff756b); }
.account-flow-in { color: light-dark(#237543, #72d69c); }
.account-flow-day { margin-inline: 12px; border-top: 1px solid var(--detail-line); }
.account-day-heading { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 3px 8px; padding: 7px 2px 3px; }
.account-day-heading h3 { margin: 0; font-size: 12px; font-weight: 650; }
.account-day-totals { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 1px 7px; margin-left: auto; color: var(--detail-quiet); font-size: 11px; }
.account-posting {
  --symbol-size: 32px;
  display: grid;
  grid-template-columns: var(--symbol-size) minmax(0, 1fr) minmax(0, max-content);
  align-items: center;
  column-gap: 8px;
  min-height: 55px;
  padding: 7px 2px;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.3;
}
.account-posting + .account-posting { border-top: 1px solid var(--detail-line); }
.account-posting small { color: var(--detail-quiet); font-size: 11px; }
.account-posting-amount { text-align: right; font-family: var(--amount-font); }
.account-posting-amount small { margin-top: 2px; }
.account-transaction { width: 100%; border-radius: 0; background: transparent; color: inherit; text-align: start; }
.account-transaction:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.account-flow-error { color: var(--coral); }
</style>
