<script setup lang="ts">
import { computed, ref, watch, nextTick } from "vue";
import { api, book, month, fmt, write, type Row } from "./store";
import {
  accountGroup,
  accountIcon,
  accountTemplate,
  bookAccounts,
  groups,
  preferences,
  switches,
} from "./assetPreferences";
import { describe } from "./currencyCatalog";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: number; masked: boolean; panel: string }>();
const emit = defineEmits<{ open: [panel: string]; back: [] }>();
const prefs = computed(() => preferences(book.value));
const saving = ref(false),
  message = ref("");
async function save(changes: Row) {
  if (saving.value) return false;
  saving.value = true;
  message.value = "";
  try {
    await write("assetPreferences", {
      owner: props.owner,
      book: book.value,
      changes,
    });
    return true;
  } catch (e) {
    message.value = String(e);
    return false;
  } finally {
    saving.value = false;
    if (!props.panel && trigger?.matches(":disabled") && document.activeElement === document.body) {
      await nextTick();
      trigger?.focus({ preventScroll: true });
    }
  }
}
const labels: Record<string, string> = {
  ...switches,
  accountOrder: "记账账户排序",
  groups: "资产分组排序",
  expense: "优先支出账户",
  income: "优先收入账户",
};
const subtitles: Record<string, string> = {
  remind: "开启后，记账时会提示选择账户",
  expense: "优先支出账户，具有较高优先级",
  income: "优先收入账户，具有较高优先级",
  throughToday: "开启后，资产仅统计今天及之前记录的账单",
  hiddenBills: "开启后，账本和统计页将显示隐藏账户的账单",
  repayment: "开启后，信用账户详情里将显示本期还款入口",
  loans: "开启后，资产首页将显示借入/借出管理入口",
  assignBook: "开启后，账户可选择仅在指定账本中显示",
};
const cards = [
  ["enabled"],
  ["remind"],
  ["accountOrder"],
  ["groups"],
  ["expense", "income"],
  ["byCategory", "byLast"],
  ["throughToday"],
  ["chooseHidden", "hiddenBills"],
  ["repayment"],
  ["loans"],
  ["assignBook"],
];
const choices = computed(() => bookAccounts(book.value, true));
const sheet = computed(() => ["expense", "income"].includes(props.panel));
const groupSort = computed(() => props.panel === "groups");
const title = computed(() =>
  sheet.value
    ? "选择默认账户"
    : groupSort.value
      ? "分组排序"
      : labels[props.panel],
);
const dialog = ref<HTMLDialogElement>(),
  heading = ref<HTMLElement>(),
  query = ref("");
let trigger: HTMLElement | null = null;
function open(key: string, event: MouseEvent) {
  trigger = event.currentTarget as HTMLElement;
  emit("open", key);
}
watch(
  () => props.panel,
  async (panel) => {
    query.value = "";
    message.value = "";
    await nextTick();
    if (sheet.value && !dialog.value?.open) dialog.value?.showModal();
    if (panel) heading.value?.focus({ preventScroll: true });
    else trigger?.focus({ preventScroll: true });
  },
  { immediate: true },
);
const credits = ref<Row>({});
watch(
  () => [props.panel, book.value, month.value, props.owner],
  async (_, __, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    credits.value = {};
    if (!props.panel || groupSort.value || !book.value) return;
    try {
      const result = await api("credit", {
        book: book.value,
        month: month.value,
        owner: props.owner,
      });
      if (active) credits.value = result;
    } catch (e) {
      if (active) message.value = String(e);
    }
  },
  { immediate: true },
);
const visibleGroups = computed(() => {
  const existing = new Set(bookAccounts(book.value).map(a => accountGroup(a.kind)));
  return prefs.value.groups.filter((name: string) =>
    prefs.value.loans || existing.has(name) || !["应收账户", "应付账户"].includes(name)
  );
});
const rows = computed<Row[]>(() =>
  groupSort.value
    ? visibleGroups.value.map((name: string) => ({ id: name, name }))
    : sheet.value
      ? choices.value.filter((a) => a.name.includes(query.value.trim()))
      : bookAccounts(book.value),
);
function amount(a: Row, n: number) {
  return (
    a.currency +
    " " +
    describe(a.currency).symbol +
    " " +
    (props.masked ? "••••" : fmt(n, a.currency))
  );
}
async function choose(id: number | null) {
  const panel = props.panel;
  if (!sheet.value) return;
  if ((await save({ [panel]: id })) && props.panel === panel) emit("back");
}
async function move(from: number, to: number, focus?: HTMLElement) {
  if (
    saving.value ||
    !prefs.value.enabled ||
    from === to ||
    to < 0 ||
    to >= rows.value.length
  )
    return;
  const order = rows.value.map((a) => a.id);
  order.splice(to, 0, order.splice(from, 1)[0]);
  const panel = props.panel;
  if (panel !== "groups" && panel !== "accountOrder") return;
  let index = 0;
  const fullOrder = groupSort.value
    ? prefs.value.groups.map((name: string) => visibleGroups.value.includes(name) ? order[index++] : name)
    : order;
  await save({ [panel]: fullOrder });
  await nextTick();
  if (panel === props.panel) focus?.focus({ preventScroll: true });
}
function drop(e: PointerEvent, from: number) {
  const row = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-order]");
  if (row) move(from, Number(row.dataset.order));
}
</script>
<template>
  <div class="asset-screen">
    <div class="asset-home" :inert="!!panel">
      <header class="asset-nav">
        <button aria-label="返回" @click="emit('back')">
          <Icon name="back" />
        </button>
        <h1>资产设置</h1>
      </header>
      <div class="cards">
        <div class="card" v-for="card in cards" :key="card[0]">
          <component
            v-for="key in card"
            :is="switches[key] ? 'label' : 'button'"
            :key="key"
            class="setting"
            :class="{ sub: subtitles[key] }"
            :aria-label="switches[key] ? undefined : labels[key]"
            :disabled="(key !== 'enabled' && !prefs.enabled) || saving"
            @click="!switches[key] && open(key, $event)"
          >
            <span
              >{{ labels[key]
              }}<small v-if="subtitles[key]">{{ subtitles[key] }}</small></span
            >
            <input
              v-if="switches[key]"
              role="switch"
              type="checkbox"
              :aria-label="labels[key]"
              :checked="prefs[key]"
              :disabled="saving || (key !== 'enabled' && !prefs.enabled)"
              @click.prevent="save({ [key]: !prefs[key] })"
            />
            <template v-else
              ><span
                class="choice"
                v-if="key === 'income' || key === 'expense'"
                >{{
                  choices.find((a) => a.id === prefs[key])?.name || "不设置"
                }}</span
              ><Icon name="right" :size="16"
            /></template>
          </component>
        </div>
      </div>
    </div>
    <component
      :is="sheet ? 'dialog' : 'div'"
      v-if="panel"
      ref="dialog"
      :class="sheet ? 'picker' : 'sorting'"
      aria-labelledby="asset-title"
      @cancel.prevent="emit('back')"
    >
      <div v-if="sheet" class="grabber"></div>
      <header class="asset-nav">
        <button :aria-label="sheet ? '关闭' : '返回'" @click="emit('back')">
          <span v-if="sheet">×</span><Icon v-else name="back" />
        </button>
        <h1 id="asset-title" ref="heading" tabindex="-1">{{ title }}</h1>
        <button
          v-if="sheet"
          class="action"
          :disabled="saving || !prefs.enabled"
          @click="choose(null)"
        >
          不设置
        </button>
        <button
          v-else-if="!groupSort"
          class="action"
          :disabled="saving || !prefs.enabled"
          @click="save({ accountOrder: [] })"
        >
          重置
        </button>
      </header>
      <input
        v-if="sheet"
        type="search"
        v-model="query"
        aria-label="输入账户名称搜索"
        placeholder="输入账户名称搜索"
      />
      <div class="accounts">
        <component
          :is="sheet ? 'button' : 'div'"
          class="account"
          :class="{ group: groupSort }"
          v-for="(a, i) in rows"
          :key="a.id"
          :aria-pressed="sheet ? prefs[panel] === a.id : undefined"
          :data-order="i"
          :disabled="sheet && (saving || !prefs.enabled)"
          @click="sheet && choose(a.id)"
        >
          <span
            v-if="!groupSort"
            class="badge"
            :style="{ background: accountTemplate(a)?.color || 'var(--blue)' }"
            ><Icon :name="accountIcon(a)"
          /></span>
          <span class="name"
            >{{ a.name
            }}<small v-if="!groupSort">{{ a.subtype || a.kind }}</small></span
          >
          <span v-if="sheet && prefs[panel] === a.id" aria-hidden="true">✓</span>
          <span class="amount" v-if="!groupSort"
            >{{ amount(a, a.balance)
            }}<small v-if="a.limit != null">信用额度 {{ amount(a, a.limit) }}</small><small v-if="credits[a.id]?.available != null"
              >可用额度 {{ amount(a, credits[a.id].available) }}</small
            ></span
          >
          <button
            v-if="!sheet"
            class="order-handle"
            :aria-label="'拖动排序 ' + a.name + '，上下方向键调整'"
            :disabled="!prefs.enabled || saving"
            @pointerdown="
              ($event.currentTarget as HTMLElement).setPointerCapture(
                $event.pointerId,
              )
            "
            @pointerup="drop($event, i)"
            @keydown.up.prevent="
              move(i, i - 1, $event.currentTarget as HTMLElement)
            "
            @keydown.down.prevent="
              move(i, i + 1, $event.currentTarget as HTMLElement)
            "
          >
            <svg aria-hidden="true" width="20" height="16" viewBox="0 0 20 16"><path d="M2 3h16 M2 8h16 M2 13h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
        </component>
        <button
          v-if="groupSort"
          class="group-reset"
          :disabled="saving || !prefs.enabled"
          @click="save({ groups })"
        >
          重置分组排序
        </button>
      </div>
      <p role="alert" v-if="message">{{ message }}</p>
    </component>
    <p role="alert" v-if="message && !panel">{{ message }}</p>
  </div>
</template>
<style scoped>
.asset-screen,
.asset-home,
.sorting {
  position: fixed;
  inset: 0;
  background: var(--bg);
  color: var(--text);
}
.asset-home,
.sorting {
  overflow: auto;
  overscroll-behavior: contain;
  padding-bottom: env(safe-area-inset-bottom);
}
.asset-nav {
  position: sticky;
  top: 0;
  z-index: 1;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  height: calc(68px + env(safe-area-inset-top));
  padding: env(safe-area-inset-top) max(16px, env(safe-area-inset-right)) 0
    max(16px, env(safe-area-inset-left));
  align-items: center;
  background: color-mix(in srgb, var(--bg) 83%, transparent);
  backdrop-filter: blur(18px);
}
.asset-nav h1 {
  font-size: 19px;
  text-align: center;
  margin: 0;
  grid-column: 2;
  outline: none;
}
.asset-nav button {
  justify-self: start;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border-radius: 50%;
  background: light-dark(var(--card), #303030);
}
.asset-nav .action {
  justify-self: end;
  color: var(--blue);
  background: none;
  width: auto;
  padding: 0 4px;
}
.cards {
  max-width: 740px;
  margin: auto;
  padding: 15px max(16px, env(safe-area-inset-right)) 24px
    max(16px, env(safe-area-inset-left));
  display: grid;
  gap: 22px;
}
.card {
  background: var(--card);
  border-radius: 26px;
  overflow: hidden;
}
.setting,
.account {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
  margin: 0;
  border-radius: 0;
  background: none;
  text-align: left;
}
.setting {
  padding: 0 18px 0 20px;
  min-height: 52px;
  font-size: 16px;
}
.setting.sub {
  min-height: 65px;
}
.setting > :first-child,
.name {
  flex: 1;
  min-width: 0;
}
.setting small,
.account small {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.35;
}
.setting + .setting,
.account + .account {
  border-top: 1px solid var(--line);
}
.setting .choice {
  max-width: 32%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}
.setting input {
  appearance: none;
  flex: none;
  width: 63px;
  height: 28px;
  min-height: 0;
  margin: 0;
  padding: 2px;
  border: 0;
  border-radius: 20px;
  background: #666;
}
.setting input:before {
  display: block;
  content: "";
  width: 39px;
  height: 24px;
  background: white;
  border-radius: 12px;
  transition: transform 0.15s;
}
.setting input:checked {
  background: light-dark(#419e60, #2fd159);
}
.setting input:checked:before {
  transform: translateX(20px);
}
.setting input:disabled {
  opacity: 0.45;
}
.accounts {
  margin: 8px auto 0;
}
.account {
  min-height: 65px;
  padding: 4px 16px;
  background: var(--card);
}
.account.group {
  padding-block: 2px;
  min-height: 50px;
}
.name {
  font-weight: 650;
  overflow-wrap: anywhere;
}
.group .name {
  font-weight: 500;
}
.badge {
  flex: none;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  color: white;
  border-radius: 50%;
}
.amount {
  text-align: right;
  font-weight: 600;
}
.order-handle {
  background: transparent;
  color: var(--muted);
  width: 44px;
  height: 44px;
  touch-action: none;
  user-select: none;
  cursor: grab;
}
.group-reset:not(:focus) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.group-reset {
  margin: 24px 16px;
  color: var(--blue);
}
.picker {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 680px);
  max-width: 100%;
  height: 75dvh;
  max-height: 100dvh;
  padding: 8px 0 env(safe-area-inset-bottom);
  border: 0;
  border-radius: 38px 38px 0 0;
  background: var(--card);
  color: var(--text);
  overflow: hidden;
}
.picker[open] {
  display: flex;
  flex-direction: column;
}
.picker::backdrop {
  background: rgb(0 0 0 / 30%);
}
.grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  margin: 0 auto;
  background: var(--muted);
  flex: none;
}
.picker .asset-nav {
  position: static;
  flex: none;
  height: 50px;
  padding: 0 20px;
  background: transparent;
}
.picker .asset-nav button:first-child {
  font-size: 26px;
  background: var(--cell);
}
.picker input[type="search"] {
  margin: 4px 16px 11px;
  min-height: 43px;
  border-radius: 24px;
  padding: 0 18px;
  background: light-dark(color-mix(in srgb, var(--card) 95%, var(--text)), #262626);
}
.picker .accounts {
  width: 100%;
  margin: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.asset-screen p[role="alert"] {
  position: fixed;
  bottom: 12px;
  background: var(--card);
  padding: 12px;
  color: var(--text);
}
</style>
