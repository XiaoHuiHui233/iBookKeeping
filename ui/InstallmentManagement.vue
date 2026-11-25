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
    ? batch.cards.filter(
        (card) =>
          card.archived === archived.value &&
          !s.installments.some(
            (plan) =>
              plan.params.book === batch.book && plan.sourceKey === card.key,
          ),
      )
    : [];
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
  const event = s.events.find((row) => row.id === id);
  if (event) {
    panel.value?.close();
    emit("transaction", event);
  }
}
async function archiveView(value: boolean) {
  archived.value = value;
  listPanel.value?.scrollTo(0, 0);
  active.value = 0;
  message.value = "";
  await nextTick();
  (value ? backButton.value : archiveButton.value)?.focus();
}
const listPanel = ref<HTMLElement>();
const addButton = ref<HTMLButtonElement>();
const archiveButton = ref<HTMLButtonElement>();
const backButton = ref<HTMLButtonElement>();
let formTrigger: HTMLButtonElement | null = null;
async function closeForm() {
  showForm.value = false;
  await nextTick();
  (formTrigger?.isConnected ? formTrigger : addButton.value)?.focus({
    preventScroll: true,
  });
}
function deletionBlocked(p: Row) {
  return (
    !p.next ||
    p.format !== 2 ||
    !!p.continuationVersion ||
    s.events.some((e) => e.plan === p.id)
  );
}
// RuleSwipe exposes one shared edit/delete flag. Apply the stricter delete rule separately.
function disableRemove(shell: HTMLElement, binding: { value: boolean }) {
  const button = shell.querySelector<HTMLButtonElement>(
    ".rule-tray button:last-child",
  );
  if (button) button.disabled = binding.value;
}
const vDisableRemove = { mounted: disableRemove, updated: disableRemove };
function openForm(p?: Row) {
  message.value = "";
  if (p && (p.format !== 2 || p.continuationVersion || p.archived)) {
    message.value = "历史分期及已归档分期保留原期表";
    return;
  }
  formTrigger = p
    ? (listPanel.value?.querySelector<HTMLButtonElement>(
        ".revealed .rule-item",
      ) ?? null)
    : (addButton.value ?? null);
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
  <main class="inst-page" :class="{ editing: showForm }">
    <header>
      <button
        ref="backButton"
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
      <button
        v-if="!archived"
        ref="addButton"
        aria-label="添加"
        @click="openForm()"
      >
        +
      </button>
      <span v-else />
    </header>
    <div
      class="list"
      ref="listPanel"
      role="region"
      :aria-label="archived ? '已归档分期' : '分期列表'"
    >
      <p v-if="message" role="alert">{{ message }}</p>
      <p v-if="!plans.length && !historical.length" class="empty">暂无数据</p>
      <div class="cards" :class="{ archive: archived }">
        <Swipe
          v-for="p in plans"
          :key="p.id"
          v-disable-remove="busy || deletionBlocked(p)"
          :class="{ revealed: active === p.id }"
          installment
          :readonly="archived"
          :disable-edit-delete="
            busy || p.format !== 2 || !!p.continuationVersion
          "
          :finish="!!p.next"
          :disable-toggle="!!p.next && p.format !== 2"
          :paused="false"
          :pending="busy"
          :active="active === p.id"
          @reveal="active = $event ? p.id : 0"
          @select="inspect(p)"
          @edit="openForm(p)"
          @remove="!deletionBlocked(p) && inspect(p, '删除')"
          @toggle="
            p.next ? inspect(p, '完结') : change('archiveInstallment', p)
          "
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
                  amount(
                    p,
                    Math.round(Number(p.params.releaseAmount || 0) * 100),
                  )
                }}</small
              >
              <small
                >分期金额计入欠款：{{
                  p.params.upfront ? "一次性计入" : "分期计入"
                }}</small
              >
              <small>{{
                p.next
                  ? "下一次将在 " +
                    p.next +
                    (p.params.time ? " " + p.params.time : "") +
                    " 执行"
                  : "不再执行"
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
        <HistoricalCard
          v-for="card in historical"
          :key="card.key"
          :card="card"
          @transaction="$emit('transaction', $event)"
        />
      </div>
    </div>
    <footer v-if="!archived">
      <button ref="archiveButton" @click="archiveView(true)">
        已归档分期 ›
      </button>
    </footer>
    <Form v-if="showForm" :plan="editing" :mode="mode" @close="closeForm" />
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
          <button
            v-if="detail.continuationVersion && r.posted"
            @click="openPosted(r.posted)"
          >
            查看流水 #{{ r.posted }}
          </button>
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
  --card: #1c1c1c;
  position: relative;
  box-sizing: border-box;
  margin: auto;
  width: 100%;
  height: 100dvh;
  padding: env(safe-area-inset-top) 16px env(safe-area-inset-bottom);
  display: flex;
  flex-direction: column;
  background: #111;
  color: #f6f6f6;
  color-scheme: dark;
  font-family:
    -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif;
}
.inst-page :deep(button),
.inst-page :deep(input),
.inst-page :deep(textarea) {
  font-family: inherit;
}
header {
  display: grid;
  grid-template-columns: 44px auto 44px;
  justify-content: space-between;
  align-items: center;
  flex: none;
}
header > button {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  font-size: 26px;
  background: #2a2a2a;
  color: white;
  border-radius: 50%;
  padding: 0;
}
header div {
  display: flex;
  padding: 3px;
  border-radius: 24px;
  background: #2a2a2a;
}
header div button {
  min-height: 32px;
  padding: 0 8px;
  background: transparent;
  color: #aaa;
  border-radius: 20px;
  font-size: 14px;
}
header div button[aria-pressed="true"] {
  background: #131313;
  color: white;
}
.list {
  position: relative;
  flex: 1;
  overflow: auto;
  padding-top: 28px;
  min-height: 0;
}
.cards {
  display: grid;
  gap: 8px;
}
.archive {
  border-radius: 22px;
  overflow: hidden;
  gap: 0;
}
.archive > :deep(button),
.archive :deep(.rule-item),
.archive :deep(.rule-shell) {
  border-radius: 0;
}
.archive > :deep(button),
.archive :deep(.rule-shell) {
  position: relative;
}
.archive > :deep(button:not(:last-of-type))::after,
.archive :deep(.rule-shell:not(:last-child))::after {
  content: "";
  position: absolute;
  inset: auto 0 0 20px;
  height: 1px;
  z-index: 1;
  background: #2b2b2b;
  pointer-events: none;
}
.empty {
  position: absolute;
  top: 54%;
  left: 0;
  right: 0;
  margin: 0;
  text-align: center;
  color: #5e5e5e;
}
footer {
  text-align: center;
  padding: 6px 0;
}
footer button {
  color: #999;
  background: transparent;
  min-height: 44px;
}
.inst-page :deep(.rule-item),
.inst-page :deep(.history-card) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) fit-content(47%) 8px;
  align-items: center;
  column-gap: 8px;
  width: 100%;
  height: 176px;
  box-sizing: border-box;
  grid-template-rows: 22px 1fr;
  padding: 12px 16px 12px 20px;
  border-radius: 22px;
  background: var(--card);
  color: inherit;
  text-align: left;
}
.inst-page :deep(.rule-shell) {
  border-radius: 22px;
}
.inst-page .archive :deep(.rule-shell),
.inst-page .archive :deep(.rule-item),
.inst-page .archive :deep(.history-card) {
  border-radius: 0;
}
.inst-row {
  display: contents;
}
.inst-page :deep(.title) {
  grid-column: 1;
  align-self: end;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
  font-size: 16px;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.inst-page :deep(.chips) {
  grid-column: 1;
  display: grid;
  align-self: start;
  justify-items: start;
  gap: 3.5px;
}
.inst-page :deep(.chips small),
.inst-page :deep(.title small) {
  font-size: 10.5px;
  line-height: 18px;
  padding: 0 5px;
  background: #2a2a2a;
  color: #c2c2c2;
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.inst-page :deep(.money) {
  grid-column: 2;
  grid-row: 1/3;
  text-align: right;
  font-size: 16px;
  max-width: 10em;
  overflow-wrap: anywhere;
}
.inst-page :deep(.money small),
dialog small {
  display: block;
  font-size: 12px;
  color: #999;
}
.inst-page :deep(.chevron),
.inst-row > span:last-child {
  grid-column: 3;
  grid-row: 1/3;
  color: #777;
}
.inst-page :deep(.chips small),
.inst-page :deep(.title strong) {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.inst-page :deep(.title small) {
  color: #999;
  flex: none;
}
.inst-page :deep(.chips) {
  min-width: 0;
}
.inst-page :deep(.money small) {
  color: #aaa;
}
.inst-page :deep(.rule-tray) {
  width: 190px !important;
  justify-content: center;
}
.revealed :deep(.rule-item:not(.dragging)) {
  transform: translateX(-190px) !important;
}
.inst-page :deep(.rule-tray button) {
  width: 60px;
}
.inst-page :deep(.rule-tray button span) {
  width: 50px;
  height: 50px;
}
.inst-page :deep(.rule-tray button:first-child span) {
  background: #4682b4;
}
.inst-page :deep(.rule-tray button:nth-child(2) span) {
  background: #444;
}
.inst-page :deep(.rule-tray button:last-child span) {
  background: #ff4245;
}
.inst-page > dialog:not(.inst-form) {
  color: white;
  background: #262626;
  border: 0;
  border-radius: 20px;
  max-height: 80dvh;
  overflow: auto;
}
@media (min-width: 768px) {
  .inst-page.editing {
    max-width: none;
    padding-right: calc(50% + 16px);
  }
}
</style>
