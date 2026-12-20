<script setup lang="ts">
import LedgerCategory from "./LedgerCategory.vue";
import PostingBadges from "./PostingBadges.vue";
import TransactionTags from "./TransactionTags.vue";
import type { Row } from "./store";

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
}>();
const emit = defineEmits<{ transaction: [id: number, trigger: HTMLButtonElement] }>();
function open(event: MouseEvent) {
  if (!props.disabled) emit("transaction", props.event.id, event.currentTarget as HTMLButtonElement);
}
</script>

<template>
  <button type="button" class="account-transaction" :class="mobile ? 'account-posting' : 'row'"
    :data-event-id="event.id" aria-haspopup="dialog" :disabled="disabled" @click="open">
    <LedgerCategory :event="event" :system-icon="systemIcon" v-slot="{ title }">
      <template v-if="route">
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
  border-radius: 99px;
  background: var(--detail-control, var(--line));
  color: var(--detail-quiet, var(--muted));
}
</style>
