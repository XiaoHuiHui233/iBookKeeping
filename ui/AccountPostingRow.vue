<script setup lang="ts">
import LedgerCategory from "./LedgerCategory.vue";
import type { CreditPostingTone } from "./creditGroupDetail";
import PostingBadges from "./PostingBadges.vue";
import TransactionTags from "./TransactionTags.vue";
import type { Row } from "./store";
import { benefitParentId, transferBenefit } from "./transferBenefitPosting";
import { computed } from "vue";

const props = defineProps<{
  event: Row;
  time: string;
  route?: string;
  amount: string;
  balance: string;
  balanceTitle?: string;
  progress?: string;
  originalAmount?: string;
  discount?: string;
  initialBalance?: string;
  systemIcon?: string;
  mobile?: boolean;
  disabled?: boolean;
  creditTone?: CreditPostingTone;
  relatedEvent?: Row;
  unverified?: boolean;
}>();
const emit = defineEmits<{ transaction: [id: number, trigger: HTMLButtonElement] }>();
const transferIncome = computed(() => benefitParentId(props.event) !== undefined);
const transferPrincipal = computed(() => transferBenefit(props.event) !== undefined);
function open(event: MouseEvent) {
  if (!props.disabled) emit("transaction", props.event.id, event.currentTarget as HTMLButtonElement);
}
</script>

<template>
  <button v-if="creditTone" type="button" class="account-transaction credit-posting" :data-credit-tone="creditTone"
    :data-event-id="event.id" aria-haspopup="dialog" :disabled="disabled" @click="open">
    <LedgerCategory :event="event" :credit-tone="creditTone">
      <template #heading="{title}">
        <span class="credit-posting-heading"><strong>{{ title }}</strong><small v-if="progress">{{ progress }}</small></span>
      </template>
      <template #default="{title}">
        <small v-if="transferIncome || creditTone === 'benefit'" class="credit-posting-time">{{ [time, transferIncome ? '转账' : '还款'].filter(Boolean).join(' · ') }}</small>
        <small v-else-if="time || event.note" class="credit-posting-time">{{ [time, event.note !== title && event.note].filter(Boolean).join(' · ') }}</small>
        <small v-if="route" class="credit-posting-route">{{ route }}</small>
        <small v-if="discount" :class="transferPrincipal ? 'account-posting-discount' : 'credit-posting-discount'">优惠 {{ discount }}</small>
        <small v-if="initialBalance">初始余额为 {{ initialBalance }}</small>
        <TransactionTags :event="event" :related-event="relatedEvent" />
      </template>
    </LedgerCategory>
    <span class="credit-posting-figures">
      <del v-if="originalAmount">{{ originalAmount }}</del>
      <strong>{{ amount }}</strong>
      <small>{{ balanceTitle ? balanceTitle + '：' : '' }}{{ balance }}</small>
      <small v-if="unverified">待核对</small>
    </span>
  </button>
  <button v-else type="button" class="account-transaction" :class="mobile ? 'account-posting' : 'row'"
    :data-event-id="event.id" aria-haspopup="dialog" :disabled="disabled" @click="open">
    <LedgerCategory :event="event" :system-icon="systemIcon" v-slot="{ title }">
      <template v-if="transferIncome">
        <small class="transfer-posting-context">{{ [time, '转账'].filter(Boolean).join(' · ') }}</small>
        <small v-if="event.note && event.note !== title">{{ event.note }}</small>
      </template>
      <template v-else-if="route">
        <small v-if="time">{{ time }}</small>
        <small>{{ route }}</small>
        <small v-if="event.note && event.note !== title">{{ event.note }}</small>
      </template>
      <small v-else-if="time || (event.note && event.note !== title)">{{ [time, event.note !== title && event.note].filter(Boolean).join(' · ') }}</small>
      <TransactionTags :event="event" />
      <PostingBadges :event="event" />
      <small v-if="initialBalance">初始余额为 {{ initialBalance }}</small>
      <small v-if="discount" class="account-posting-discount">优惠 {{ discount }}</small>
      <small v-if="progress">{{ progress }}</small>
    </LedgerCategory>
    <b class="account-posting-amount"><del v-if="originalAmount">{{ originalAmount }}</del>{{ amount }}<small>{{ balanceTitle ?? '余额' }} {{ balance }}</small></b>
  </button>
</template>

<style scoped>
.account-transaction { width: 100%; border-radius: 0; background: transparent; color: inherit; text-align: start; }
.account-transaction:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.account-posting-amount { text-align: end; }
.account-posting {
  --symbol-size: 36px;
  display: grid;
  grid-template-columns: var(--symbol-size) minmax(0, 1fr) minmax(0, max-content);
  align-items: start;
  column-gap: 8px;
  min-height: 64px;
  padding: 13px 0 14px;
  overflow-wrap: anywhere;
  font-size: 15px;
  line-height: 1.3;
}
.account-posting + .account-posting { border-top: 1px solid var(--detail-line); }
.account-posting :deep(small) { color: var(--detail-quiet); font-size: 11.5px; margin-top: 4px; }
.account-posting .account-posting-amount { font-family: var(--amount-font); font-weight: 400; }
.account-posting-amount small { font-weight: 400; }
.account-posting .account-posting-amount small { margin-top: 2px; }
.account-posting-amount del { display: block; color: var(--detail-quiet, var(--muted)); font-size: .8em; }
.account-posting-discount {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: light-dark(var(--detail-control, var(--line)), #2c2c2c);
  color: var(--detail-quiet, var(--muted));
}
.credit-posting {
  --symbol-size: 35px;
  position: relative;
  display: grid;
  grid-template-columns: 35px minmax(0, 1fr) fit-content(45%);
  align-items: start;
  gap: 8px;
  min-block-size: 55px;
  padding: 10px 0;
  font-size: 15px;
  line-height: 1.25;
  color: var(--text);
}
.credit-posting + .credit-posting::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 43px;
  border-top: 1px solid var(--detail-line, var(--line));
}
.credit-posting :deep(.grow), .credit-posting-figures { min-width: 0; overflow-wrap: anywhere; }
.credit-posting-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 5px; }
.credit-posting-heading strong, .credit-posting-figures strong { font-weight: 600; }
.credit-posting-heading small { padding: 0 4px; border-radius: 4px; background: light-dark(#eaeaf0, #2d2d2f); }
.credit-posting-time, .credit-posting-route { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.credit-posting :deep(small), .credit-posting-figures del { color: var(--detail-quiet, var(--muted)); font-size: 11.5px; }
.credit-posting-time, .credit-posting-route, .credit-posting-discount { margin-block-start: 3px; }
.credit-posting-figures { text-align: end; font-variant-numeric: tabular-nums; }
.credit-posting-figures small { margin-block-start: 2px; }
.credit-posting-figures del { display: block; }

</style>