<script setup lang="ts">
import { billModalParent, billParentOpenOrSuspended, type BillModalParent } from "./surfaces/dialog";
import { computed, ref } from "vue";
import { paramsCategoryLabel } from "./categoryCatalog";
import { book, acct, fmt, s, type Row } from "./store";

import Icon from "./Icon.vue";
import Swipe from "./RuleSwipe.vue";

const props = defineProps<{ card: Row; active: boolean }>();
const emit = defineEmits<{ transaction: [event: Row, trigger: HTMLElement, parent: BillModalParent]; reveal: [boolean] }>();
const panel = ref<HTMLDialogElement>();
const money = (value: number) =>
  (props.card.currency === "CNY" ? "¥" : props.card.currency + " ") + fmt(value, props.card.currency);
const roles: Record<string, string> = {
  header: "首笔流水",
  principal: "本金",
  interest: "利息",
};
const groups = computed(() => {
  const events = new Map(s.events.filter(event => event.book === book.value).map(event => [event.id, event]));
  const rows = new Map<string, Row[]>();
  for (const link of props.card.links) {
    const label =
      link.role === "header"
        ? "首笔流水"
        : link.ordinal === null
          ? "期数未确认"
          : "第 " + link.ordinal + " 期";
    const event = events.get(link.event);
    if (!event) continue;
    const posting = event.postings.find(
      ([account]: number[]) => account === props.card.account,
    );
    const group = rows.get(label) || [];
    group.push({ event, role: roles[link.role], amount: posting?.[1] });
    rows.set(label, group);
  }
  return [...rows];
});
</script>

<template>
  <Swipe
    installment
    history
    links-only
    :links="!!groups.length"
    :readonly="!groups.length"
    :active="active"
    :paused="false"
    :pending="false"
    @reveal="emit('reveal', $event)"
    @links="panel?.showModal()"
  >
    <span class="title"
      ><strong>{{ card.name }}</strong
      ><small>历史记录</small></span
    >
    <span class="chips">
      <small
        >分类：{{
          paramsCategoryLabel({ ...card, book: book }) || "未分类"
        }}</small
      >
      <small>账户：{{ acct(card.account) }}</small>
      <small>含息总额：{{ money(card.total) }}</small>
      <small>待入账金额：{{ money(card.remaining) }}</small>
      <small v-if="card.progress"
        >已入账 {{ card.progress[0] }}/{{ card.progress[1] }} 期</small
      >
      <small v-else>期数未确认</small>
      <small>{{
        card.nextDisplay ? "历史下期：" + card.nextDisplay : "无下期记录"
      }}</small>
    </span>
    <span class="money bookkeeping-number"
      ><strong>{{ money(card.total) }}</strong
      ><small>利息 {{ money(card.interest) }}</small></span
    >
    <span class="chevron" aria-hidden="true"><Icon name="right" :size="19" /></span>
  </Swipe>
  <Teleport to="body">
    <dialog
      ref="panel"
      @close="!billParentOpenOrSuspended(panel) && emit('reveal', false)"
      :aria-label="card.name + '历史流水'"
    >
      <h2>{{ card.name }}</h2>

      <section v-for="[label, rows] in groups" :key="label">
        <h3>{{ label }}</h3>
        <button
          v-for="row in rows"
          :key="row.event.id"
          class="transaction"
          aria-haspopup="dialog"
          @click="panel?.open && emit('transaction', row.event, $event.currentTarget as HTMLElement,
            billModalParent(panel, () => emit('reveal', false)))"
        >
          {{ row.role }} · {{ row.event.date }}
          <template v-if="row.amount != null">
            · {{ money(row.amount) }}</template
          >
        </button>
      </section>
      <button @click="panel?.close()">关闭</button>
    </dialog>
  </Teleport>
</template>

<style scoped>
.transaction {
  display: grid;
  gap: 4px;
  width: 100%;
  margin: 8px 0;
  padding: 14px;
  border-radius: 12px;
  text-align: left;
  background: light-dark(var(--cell), #212122);
  color: light-dark(var(--blue), #8ac1ff);
}

dialog {
  background: light-dark(var(--card), #272728);
  color: var(--text);
  border: 0;
  border-radius: 22px;
  max-height: 80dvh;
  overflow: auto;
}

</style>
