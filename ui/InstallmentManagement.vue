<script setup lang="ts">
import { billModalParent, billParentOpenOrSuspended, type BillModalParent } from "./surfaces/dialog";
import { computed, nextTick, ref } from "vue";
import { acct, book, fmt, names, profileId, s, write, type Row } from "./store";
import { randomUUID } from "./uuid";
import { paramsCategoryLabel } from "./categoryCatalog";
import Icon from "./Icon.vue";
import Form from "./InstallmentForm.vue";
import Swipe from "./RuleSwipe.vue";
import HistoricalCard from "./HistoricalInstallmentCard.vue";
const emit = defineEmits<{ back: []; transaction: [event: Row, trigger: HTMLElement, parent: BillModalParent] }>();
const owner = profileId.value,
  mode = ref("purchase"),
  archived = ref(false),
  active = ref<number | string>(0),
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
  return (code === "CNY" ? "¥" : code + " ") + fmt(value, code);
}
function resetPanel() {
  if (billParentOpenOrSuspended(panel.value)) return;
  detail.value = undefined;
  active.value = 0;
}
function openPosted(id: number, trigger: HTMLElement) {
  const dialog = panel.value;
  const event = s.events.find(row => row.id === id && row.book === detail.value?.params.book && row.book === book.value);
  if (dialog?.open && event) emit("transaction", event, trigger, billModalParent(dialog, resetPanel));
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
const eventIds = computed(() => new Set(s.events.filter(event => event.book === book.value).map(event => event.id)));
function linkedRows(p: Row): Row[] {
  return p.continuationVersion
    ? p.rows.filter((row: Row) => row.posted && eventIds.value.has(row.posted))
    : [];
}
function openForm(p?: Row) {
  message.value = "";
  if (p?.archived) {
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
async function inspect(p: Row, action: "完结" | "删除" | "查看关联流水") {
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
        <Icon name="plus" :size="26" />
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
          :disable-remove="busy || deletionBlocked(p)"
          :class="{ revealed: active === p.id }"
          installment
          :readonly="archived && !linkedRows(p).length"
          :links-only="archived"
          :links="!!linkedRows(p).length"
          :disable-edit-delete="
            busy
          "
          :finish="!!p.next"
          :disable-toggle="!!p.next && p.format !== 2"
          :paused="false"
          :pending="busy"
          :active="active === p.id"
          @reveal="active = $event ? p.id : 0"
          @links="inspect(p, '查看关联流水')"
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
                    p.next.replaceAll("-", "/") +
                    (p.params.time ? " " + p.params.time : "") +
                    " 执行"
                  : "不再执行"
              }}</small> </span
            ><span class="money bookkeeping-number"
              ><strong>{{ amount(p, sum(p.rows, true)) }}</strong>
              <small>{{
                p.rows.some((r: Row) => r.interest)
                  ? "利息 " + amount(p, sum(p.rows) - sum(p.rows, true))
                  : "无利息"
              }}</small></span
            ><span class="chevron"><Icon name="right" :size="19" /></span></span
          >
        </Swipe>
        <HistoricalCard
          v-for="card in historical"
          :key="card.key"
          :card="card"
          :active="active === 'history-' + card.key"
          @reveal="active = $event ? 'history-' + card.key : 0"
          @transaction="(row, trigger, parent) => emit('transaction', row, trigger, parent)"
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
      :aria-label="confirmation === '查看关联流水' ? confirmation : confirmation + '分期'"
      @close="resetPanel"
    >
      <h2>{{ confirmation === '查看关联流水' ? detail.params.name : confirmation + '分期？' }}</h2>
      <p v-if="confirmation === '删除'">
        确认删除此分期计划？已产生流水的计划须保留。
      </p>
      <p v-else-if="confirmation === '完结'">
        从 {{ detail.next }} 起剩余
        {{ terms(detail, false).length }}
        期停止执行。不会发生资金变动或生成新账单，已有流水不会删除，已产生的欠款和已占用额度保持不变。
      </p>
      <template v-if="confirmation === '查看关联流水'">
        <button v-for="(r, index) in linkedRows(detail)" :key="r.posted" aria-haspopup="dialog"
          @click="openPosted(r.posted, $event.currentTarget as HTMLElement)">
          查看账单 {{ r.number ?? index + 1 }}
        </button>
      </template>
      <p v-if="message" role="alert">{{ message }}</p>
      <button autofocus @click="panel?.close()">
        {{ confirmation === "查看关联流水" ? "关闭" : "取消" }}</button><button
        v-if="confirmation !== '查看关联流水'"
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
  position: relative;
  box-sizing: border-box;
  margin: auto;
  width: 100%;
  height: 100dvh;
  padding: max(10px, env(safe-area-inset-top)) 16px 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--text);
  font-family:
    -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif;
}
.inst-page :deep(button),
.inst-page :deep(input),
.inst-page :deep(textarea) {
  font-family: inherit;
  -webkit-tap-highlight-color: transparent;
}
header {
  display: grid;
  grid-template-columns: 44px auto 44px;
  justify-content: space-between;
  align-items: center;
  flex: none;
  padding-bottom: 10px;
}
header > button {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  font-size: 26px;
  background: light-dark(var(--card), #303030);
  color: inherit;
  border-radius: 50%;
  padding: 0;
}
header div {
  display: flex;
  padding: 3px;
  border-radius: 24px;
  background: light-dark(#e5e5ea, #2a2a2a);
}
header div button {
  min-height: 32px;
  padding: 0 8px;
  background: transparent;
  color: var(--muted);
  border-radius: 20px;
  font-size: 14px;
}
header div button[aria-pressed="true"] {
  background: light-dark(var(--card), #131313);
  color: var(--text);
  font-weight: 600;
}
.list {
  position: relative;
  flex: 1;
  overflow: auto;
  padding-top: 18px;
  overscroll-behavior: contain;
  min-height: 0;
}
.cards {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  border-radius: 23px;
  overflow: hidden;
}
.list:has(.archive) { padding-bottom: calc(env(safe-area-inset-bottom) + 7px); }
.cards :deep(.rule-shell) {
  background: var(--bg);
  border-radius: 0;
}
.cards :deep(.rule-shell:not(:last-child) > button)::after {
  content: "";
  position: absolute;
  inset: auto 0 0 20px;
  height: 1px;
  background: light-dark(var(--line), #2b2b2b);
  pointer-events: none;
}
.empty {
  position: absolute;
  top: 53%;
  left: 0;
  right: 0;
  margin: 0;
  text-align: center;
  color: var(--muted);
  font-size: 18px;
}
footer {
  text-align: center;
  padding: 6px 0 max(10px, calc(env(safe-area-inset-bottom) - 6px));
}
footer button {
  color: var(--muted);
  font-size: 11px;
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
  padding: 12px 15px 12px 20px;
  border-radius: 0;
  background: var(--card);
  color: inherit;
  text-align: left;
}
.cards :deep(.rule-shell > button:is([aria-expanded="true"], .dragging)) {
  border-radius: 0 22px 22px 0;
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
  margin-bottom: 2px;
  font-size: 16px;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.inst-page :deep(.chips) {
  grid-column: 1;
  display: grid;
  align-self: start;
  justify-items: start;
  gap: 4px;
}
.inst-page :deep(.chips small),
.inst-page :deep(.title small) {
  font-size: 10px;
  line-height: 18px;
  padding: 0 5px;
  background: light-dark(#e5e5ea, #2a2a2a);
  color: light-dark(#464649, #e1e1e1);
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.inst-page :deep(.money) {
  grid-column: 2;
  grid-row: 1/3;
  text-align: right;
  font-size: 16px;
  line-height: 1.25;
  max-width: 10em;
  overflow-wrap: anywhere;
}
.inst-page :deep(.money small),
dialog small {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
.inst-page :deep(.chevron),
.inst-row > span:last-child {
  grid-column: 3;
  justify-self: center;
  grid-row: 1/3;
  color: var(--muted);
}
.inst-page :deep(.chips small),
.inst-page :deep(.title strong) {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.inst-page :deep(.title small) {
  color: var(--muted);
  flex: none;
  font-size: 10px;
}
.inst-page :deep(.chips) {
  min-width: 0;
}
.inst-page :deep(.money strong) { font-weight: 400; }
.inst-page :deep(.rule-tray) {
  justify-content: center;
}
.inst-page :deep(.rule-tray button.linked) {
  width: auto;
  min-width: 80px;
}
.inst-page :deep(.rule-tray button.linked span) {
  background: #4984b5;
}
.inst-page :deep(.rule-tray button) {
  width: 60px;
  min-width: 0;
}
.inst-page :deep(.rule-tray button span) {
  width: 50px;
  height: 50px;
  max-width: 100%;
}
.inst-page :deep(.rule-tray button:first-child span) {
  background: #4984b5;
}
.inst-page :deep(.rule-tray button:nth-child(2) span) {
  background: #444;
}
.inst-page :deep(.rule-tray button:last-child span) {
  background: #ff4245;
}
.inst-page > dialog:not(.inst-form) {
  color: var(--text);
  background: light-dark(var(--card), #262626);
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
