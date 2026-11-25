<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { acct, book, fmt, names, profileId, s, write, type Row } from "./store";
import { randomUUID } from "./uuid";
import { paramsCategoryLabel } from "./categoryCatalog";
import Form from "./InstallmentForm.vue";
import Swipe from "./RuleSwipe.vue";
import HistoricalCard from "./HistoricalInstallmentCard.vue";
const emit = defineEmits<{ back: []; transaction: [event: Row] }>();
const owner = profileId.value,
  mode = ref("purchase"),
  archived = ref(false),
  active = ref(0),
  editing = ref<Row>(),
  showForm = ref(false);
const detail = ref<Row>(),
  confirmation = ref(""),
  panel = ref<HTMLDialogElement>(),
  message = ref(""),
  busy = ref(false);
const plans = computed(() =>
  s.installments
    .filter(
      (p) =>
        p.params.mode === mode.value &&
        p.params.book === book.value &&
        Boolean(p.archived) === archived.value,
    )
    .slice()
    .reverse(),
);
const historical = computed(() => {
  const batch = s.historicalInstallments;
  return mode.value === "purchase" && batch?.book === book.value
    ? batch.cards.filter(card => card.archived === archived.value &&
        !s.installments.some(plan => plan.params.book === batch.book && plan.sourceKey === card.key)) : [];
});
function categoryName(plan: Row) {
  const source =
    plan.params.mode === "bill" &&
    s.events.find((e) => e.id === plan.params.event);
  return paramsCategoryLabel(source || plan.params) || "未分类";
}
function terms(p: Row, posted: boolean) {
  return p.rows.filter(
    (r: Row) => !r.skipped && !r.stopped && Boolean(r.posted) === posted,
  );
}
function sum(rows: Row[], principalOnly = false) {
  return rows.reduce(
    (n, r) => n + r.principal + (principalOnly ? 0 : r.interest),
    0,
  );
}
function amount(p: Row, value: number) {
  const code =
    s.accounts.find((a) => a.id === p.params.account)?.currency ||
    p.params.currency ||
    "CNY";
  return code + " " + fmt(value, code);
}
function openPosted(id: number) {
  const event = s.events.find(row => row.id === id);
  if (event) {
    panel.value?.close();
    emit("transaction", event);
  }
}
function archiveView(value: boolean) {
  archived.value = value;
  active.value = 0;
  message.value = "";
}
function openForm(p?: Row) {
  message.value = "";
  if (p && (!p.format || p.archived)) {
    message.value = "历史分期及已归档分期保留原期表";
    return;
  }
  editing.value = p;
  showForm.value = true;
  active.value = 0;
}
async function inspect(p: Row, action = "") {
  detail.value = p;
  confirmation.value = action;
  message.value = "";
  await nextTick();
  panel.value?.showModal();
}
let lastMutation: { command: string; key: string } | undefined;
async function change(action: string, p: Row) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    const command = [action, p.id, p.version || 1].join("/");
    if (lastMutation?.command !== command)
      lastMutation = { command, key: randomUUID() };
    await write(
      action,
      {
        owner,
        id: p.id,
        book: p.params.book,
        version: p.version || 1,
      },
      lastMutation.key,
    );
    lastMutation = undefined;
    panel.value?.close();
    active.value = 0;
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <main class="inst-page">
    <header>
      <button
        aria-label="返回"
        @click="archived ? archiveView(false) : $emit('back')"
      >
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
          <path
            d="m15 3-9 9 9 9"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <div role="group" aria-label="分期类型">
        <button
          v-for="k in ['purchase', 'bill']"
          :aria-pressed="k === mode"
          @click="
            mode = k;
            active = 0;
            message = '';
          "
        >
          {{ names[k] }}
        </button>
      </div>
      <button v-if="!archived" aria-label="添加" @click="openForm()">+</button>
      <span v-else />
    </header>
    <h2 v-if="archived">已归档分期</h2>
    <p v-if="message" role="alert">{{ message }}</p>
    <p v-if="!plans.length && !historical.length" class="empty">暂无数据</p>
    <Swipe
      v-for="p in plans"
      :key="p.id"
      installment
      :readonly="archived"
      :disable-edit-delete="!!p.continuationVersion"
      :finish="!!p.next"
      :disable-toggle="!!p.next && p.format !== 2"
      :paused="false"
      :pending="busy"
      :active="active === p.id"
      @reveal="active = $event ? p.id : 0"
      @select="inspect(p)"
      @edit="openForm(p)"
      @remove="inspect(p, '删除')"
      @toggle="p.next ? inspect(p, '完结') : change('archiveInstallment', p)"
    >
      <span class="title"
        ><strong>{{ p.params.name || names[p.params.mode] }}</strong>
        <small>{{
          p.next
            ? "第 " +
              (p.rows.findIndex(
                (r: Row) => !r.skipped && !r.posted && !r.stopped,
              ) +
                1) +
              " / " +
              p.rows.length +
              " 期"
            : "完成"
        }}</small></span
      >
      <span class="inst-row"
        ><span class="chips">
          <small>分类：{{ categoryName(p) }}</small
          ><small>账户：{{ acct(p.params.account) }}</small>
          <small>待入账金额：{{ amount(p, sum(terms(p, false))) }}</small>
          <small
            >分期后额度恢复：{{
              amount(p, Math.round(Number(p.params.releaseAmount || 0) * 100))
            }}</small
          >
          <small
            >分期金额计入欠款：{{
              p.params.upfront ? "一次性计入" : "分期计入"
            }}</small
          >
          <small>{{
            p.next ? "下一次将在 " + p.next + (p.params.time ? " " + p.params.time : "") + " 执行" : "不再执行"
          }}</small> </span
        ><span class="money"
          ><strong>{{ amount(p, sum(p.rows, true)) }}</strong>
          <small>{{
            p.rows.some((r: Row) => r.interest)
              ? "利息 " + amount(p, sum(p.rows) - sum(p.rows, true))
              : "无利息"
          }}</small></span
        ><span>›</span></span
      >
    </Swipe>
    <HistoricalCard v-for="card in historical" :key="card.key" :card="card"
      @transaction="$emit('transaction', $event)" />
    <footer v-if="!archived">
      <button @click="archiveView(true)">已归档分期 ›</button>
    </footer>
    <Form
      v-if="showForm"
      :plan="editing"
      :mode="mode"
      @close="showForm = false"
    />
    <dialog
      v-if="detail"
      ref="panel"
      :aria-label="confirmation ? confirmation + '分期' : '逐期明细'"
      @close="detail = undefined"
    >
      <h2>
        {{
          confirmation
            ? confirmation + "分期？"
            : detail.params.name || "逐期明细"
        }}
      </h2>
      <p v-if="confirmation === '删除'">
        确认删除此分期计划？已产生流水的计划须保留。
      </p>
      <p v-else-if="confirmation === '完结'">
        从 {{ detail.next }} 起剩余
        {{ terms(detail, false).length }}
        期停止执行。不会发生资金变动或生成新账单，已有流水不会删除，已产生的欠款和已占用额度保持不变。
      </p>
      <p v-if="!confirmation">
        已入账 {{ terms(detail, true).length }} 期 ·
        {{ amount(detail, sum(terms(detail, true))) }}　剩余待入账本金
        {{ amount(detail, sum(terms(detail, false), true)) }}
      </p>
      <template v-if="!confirmation"
        ><p v-for="(r, i) in detail.rows">
          第 {{ Number(i) + 1 }} 期 · {{ r.date
          }}<small
            >本金 {{ amount(detail, r.principal) }}　利息
            {{ amount(detail, r.interest) }}　{{
              r.stopped
                ? "已停止"
                : r.skipped
                  ? "跳过"
                  : r.posted
                    ? "已入账"
                    : "未入账"
            }}</small
          >
          <button v-if="detail.continuationVersion && r.posted"
            @click="openPosted(r.posted)">查看流水 #{{ r.posted }}</button>
        </p>
      </template>
      <p v-if="message" role="alert">{{ message }}</p>
      <button autofocus @click="panel?.close()">
        {{ confirmation ? "取消" : "关闭" }}</button><button
        v-if="confirmation"
        :disabled="busy"
        @click="
          change(
            confirmation === '完结' ? 'finishInstallment' : 'deleteInstallment',
            detail,
          )
        "
      >
        确认{{ confirmation }}
      </button>
    </dialog>
  </main>
</template>
<style scoped>
.inst-page {
  color-scheme: dark;
  background: #101011;
  color: #f4f4f6;
  padding: 0 max(16px, calc((100vw - 660px) / 2))
    max(40px, env(safe-area-inset-bottom));
  height: 100dvh;
  width: 100%;
  box-sizing: border-box;
  overflow: auto;
  --card: #212122;
}
header {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #101011;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 0;
}
header button {
  background: transparent;
  color: #61aaff;
  min-height: 44px;
}
header > button:first-child {
  font-size: 26px;
}
header div {
  background: #29292a;
  border-radius: 12px;
  padding: 3px;
}
header div button {
  min-height: 34px;
  color: #bbb;
}
header button[aria-pressed="true"] {
  background: #515153;
  color: white;
  border-radius: 9px;
}
header {
  display: grid;
  grid-template-columns: 44px auto 44px;
  justify-content: space-between;
}
header > button {
  display: grid;
  place-items: center;
  border-radius: 50%;
  width: 44px;
  background: #292929;
  color: white;
  font-size: 26px;
  padding: 0;
}
header div,
header button[aria-pressed="true"] {
  border-radius: 999px;
}
header button[aria-pressed="true"] {
  background: #161616;
}
.empty {
  position: absolute;
  top: 48%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: #888;
}
.inst-page {
  padding-bottom: calc(72px + env(safe-area-inset-bottom));
}
footer {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  text-align: center;
  background: #101011;
  padding: 8px 0 calc(8px + env(safe-area-inset-bottom));
  z-index: 2;
}
footer button {
  color: #aaa;
  background: transparent;
}
.title,
.inst-row {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}
.title {
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.title small,
.chips small {
  background: #353537;
  color: #ccc;
  padding: 2px 6px;
  border-radius: 5px;
  font-size: 11px;
}
.chips {
  display: grid;
  justify-items: start;
  gap: 4px;
  flex: 1;
}
.money {
  text-align: right;
}
.money small,
dialog small {
  display: block;
  color: #aaa;
}
.inst-page :deep(.rule-item) {
  width: 100%;
  display: block;
  padding: 16px;
}
.inst-page :deep(.rule-shell) {
  margin: 8px 0;
}
.inst-page dialog:not(.inst-form) {
  background: #272728;
  color: white;
  border: 0;
  border-radius: 18px;
  max-height: 80dvh;
  overflow: auto;
}
</style>
