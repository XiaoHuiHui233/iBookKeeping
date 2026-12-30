<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from "vue";
import CreditDetailIdentity from "./CreditDetailIdentity.vue";
import Icon from "./Icon.vue";
import { nextRevolvingCalendar } from "./creditSchedule";
import { billLabel, billRepayment, detailBills, detailMoney, type BillRepayment, type DetailCreditView } from "./creditDetailSummary";
import { positive, type CreditMinor } from "./revolvingCredit";
import type { Row } from "./store";

const props = defineProps<{
  account: Row; members?: Row[]; view?: DetailCreditView; schedule?: Row; asOf: string; currency: string;
  debt: string; available: string; availableTitle?: string;
  repay?: boolean; repaymentLabel?: string; blocked?: boolean; adjustBlocked?: boolean; archived?: boolean; masked?: boolean;
}>();
const emit = defineEmits<{adjust: [event: MouseEvent]; repayment: [event: MouseEvent];
  billRepayment: [event: MouseEvent, cap: BillRepayment]}>();
const scheduleFields = computed(() => props.schedule ?? props.account.accountDisplay ?? {});
const bills = computed(() => detailBills(props.view, props.asOf, scheduleFields.value));
const chosen = ref<string>();
const choosing = ref(false);
const switcher = ref<HTMLButtonElement>();
const activeOption = ref<HTMLButtonElement>();
const optionsId = useId();
watch(() => [props.account.id, props.asOf, props.currency], () => { chosen.value = undefined; choosing.value = false; });
const selected = computed(() => bills.value.find(bill => bill.month === chosen.value) ?? bills.value[0]);
const countdown = computed(() => nextRevolvingCalendar(scheduleFields.value, props.asOf));
const pending = computed(() => !!props.view?.pendingInstallments &&
  (props.view.pendingInstallments.total === null || positive(props.view.pendingInstallments.total)));
function money(amount: CreditMinor | undefined, symbol = true) {
  if (props.masked) return "••••";
  return detailMoney(amount, props.currency, symbol);
}
function closeOptions(restore = true) {
  choosing.value = false;
  if (restore) void nextTick(() => switcher.value?.focus({preventScroll:true}));
}
function dismissOptions(event: KeyboardEvent) {
  if (!choosing.value) return;
  event.preventDefault();
  event.stopPropagation();
  closeOptions();
}
function toggleOptions() {
  if (bills.value.length < 2) return;
  if (choosing.value) { closeOptions(); return; }
  choosing.value = true;
  void nextTick(() => activeOption.value?.focus({preventScroll:true}));
}
function selectMonth(month: string) {
  if (!bills.value.some(bill => bill.month === month)) return;
  chosen.value = month === bills.value[0]?.month ? undefined : month;
  closeOptions();
}
function optionFocus(event: Element | null, month: string) {
  if (month === selected.value?.month) activeOption.value = event as HTMLButtonElement | undefined;
}
const payable = computed(() => {
  // An aggregate CNY remainder cannot be used as an original-currency cap.
  if (!props.blocked && !props.archived && props.repay && !props.members) return billRepayment(selected.value);
});
</script>

<template>
  <section class="revolving-card revolving-debt" :class="{'revolving-with-pending':pending}" aria-label="信用账户欠款">
    <CreditDetailIdentity :account="account" :members="members">
      <button v-if="repay" type="button" :disabled="blocked" @click="!blocked && emit('repayment', $event)">{{ repaymentLabel ?? '还款' }}</button>
      <slot name="more" />
    </CreditDetailIdentity>
    <p class="revolving-caption">{{ archived && !members ? '账户余额' : '当前欠款' }} ({{ currency }})</p>
    <div class="revolving-amount">
      <strong class="asset-row-balance">{{ debt }}</strong>
      <button type="button" aria-label="调整余额" :disabled="blocked || adjustBlocked" :title="archived ? '请先恢复账户' : undefined" @click="!blocked && !adjustBlocked && emit('adjust', $event)"><Icon name="edit" :size="15" /></button>
    </div>
    <div class="revolving-meta">
      <span class="asset-row-secondary" :title="masked ? undefined : availableTitle"><b>可用额度</b> {{ available }}</span>
      <span v-if="countdown"><b>{{ countdown.kind === 'statement' ? '出账日' : '还款日' }}</b> {{ countdown.hint }}</span>
    </div>
    <p v-if="pending && view?.pendingInstallments" class="revolving-pending">分期待入账金额：{{ money(view.pendingInstallments.total) }} (含利息：{{ money(view.pendingInstallments.interest) }})</p>
  </section>
  <section class="revolving-card revolving-statement" aria-label="当期账单" @keydown.esc="dismissOptions"
    @focusout="choosing && $event.relatedTarget && !($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && closeOptions(false)">
    <div class="revolving-statement-copy" aria-live="polite">
      <div class="revolving-statement-title">
        <span aria-hidden="true">🏦</span>
        <span class="revolving-statement-label">{{ selected ? billLabel(selected.month) : '当期账单' }}<template v-if="selected?.remaining !== undefined"> ({{ masked ? '已遮蔽' : selected.remaining === null ? '剩余应还' : positive(selected.remaining) ? '剩余应还' : '已还清' }})</template></span>
        <button ref="switcher" class="revolving-switch" type="button" aria-label="切换账单月份" :aria-expanded="choosing" :aria-controls="choosing ? optionsId : undefined"
          :disabled="bills.length < 2" @click="toggleOptions"><Icon name="transfer" :size="15" /></button>
      </div>
      <strong class="revolving-statement-amount">{{ money(selected?.remaining) }}</strong>
    </div>
    <button type="button" class="revolving-bill-pay" :disabled="!payable" :title="members && repay ? '无法核对本期各原币应还上限，请使用主卡还款' : undefined"
      @click="payable && emit('billRepayment', $event, payable)">本期还款</button>
    <div v-if="choosing" :id="optionsId" class="revolving-options" role="group" aria-label="账单月份">
      <button v-for="(bill, index) in bills" :key="bill.month" :ref="el => optionFocus(el as Element | null, bill.month)" type="button"
        :aria-pressed="bill.month === selected?.month" :data-bill-month="bill.month" @click="selectMonth(bill.month)">{{ billLabel(bill.month) }}{{ index === 0 ? ' · 当前' : '' }}</button>
    </div>
  </section>
</template>

<style scoped>
.revolving-card { background: var(--detail-card, light-dark(var(--card), #1c1c1e)); box-sizing: border-box; margin: 0 0 15px; color: light-dark(var(--text), #f8f8f8); }
.revolving-debt { min-height: 175px; padding: 18px; border-radius: 24px; }
.revolving-with-pending { min-height: 200px; }
.revolving-caption { margin: 14px 0 1px; color: var(--detail-quiet, var(--muted)); font-size: 14px; font-weight: 650; line-height: 19px; }
.revolving-amount { display: flex; align-items: center; gap: 3px; }
.revolving-amount strong { min-width: 0; font: 550 34px/1.16 var(--amount-font, system-ui); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.revolving-amount button { display: grid; place-items: center start; flex: 0 0 44px; min-height: 44px; padding: 0 0 0 3px; border: 0; background: transparent; color: var(--detail-quiet, var(--muted)); }
.revolving-meta { display: flex; flex-wrap: wrap; gap: 5px 13px; margin-top: 5px; color: var(--detail-quiet, var(--muted)); font-size: 12.5px; line-height: 19px; }
.revolving-meta > span { min-width: 0; overflow-wrap: anywhere; }
.revolving-meta b { font-weight: 650; }
.revolving-pending { color: var(--blue); font-size: 12.5px; margin: 6px 0 0; line-height: 19px; overflow-wrap: anywhere; }
.revolving-statement { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; min-height: 65px; border-radius: 17px; padding: 9px 15px; }
.revolving-statement-copy { display: grid; gap: 1px; }
.revolving-statement-title { display: flex; align-items: center; gap: 4px; color: var(--detail-quiet, var(--muted)); font-size: 12.5px; line-height: 17px; }
.revolving-statement-label { min-width: 0; overflow-wrap: anywhere; }
.revolving-statement-amount { font: 550 18px/22px var(--amount-font, system-ui); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.revolving-bill-pay, .revolving-switch { position: relative; min-height: 23px; padding: 2px 9px; border: 0; border-radius: 99px; background: light-dark(#ebebed, #262626); color: inherit; font-size: 12.5px; line-height: 19px; }
.revolving-switch { display: grid; place-items: center; flex: 0 0 27px; padding: 0; background: transparent; }
.revolving-bill-pay::after, .revolving-switch::after { position: absolute; inset: -7px 0; content: ""; }
.revolving-options {
  position: absolute; inset: calc(100% + 4px) 15px auto 15px; z-index: 2;
  display: grid; gap: 4px; max-height: min(40dvh, 280px); overflow: auto; padding: 6px;
  border-radius: 14px; background: var(--detail-card, var(--card)); border: 1px solid var(--detail-line, var(--line));
  box-shadow: 0 6px 24px rgb(0 0 0 / 22%); animation: reveal-bills .15s ease-out;
}
.revolving-options button { min-height: 44px; padding: 6px 10px; text-align: start; color: inherit; }
.revolving-options button[aria-pressed=true] { color: var(--blue); font-weight: 650; }
@keyframes reveal-bills { from { opacity: 0; transform: translateY(-3px); } }
@media (prefers-reduced-motion: reduce) { .revolving-options { animation: none; } }
</style>
