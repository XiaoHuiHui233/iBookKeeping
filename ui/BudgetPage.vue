<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  api,
  book,
  currency,
  day,
  month,
  fractionDigits,
  write,
  type Row,
} from "./store";
import { groupCategories } from "./categoryCatalog";
import CategorySymbol from "./CategorySymbol.vue";
import AssetHeadline from "./AssetHeadline.vue";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import Icon from "./Icon.vue";
import { moveDate } from "./ledgerRange";
const props = defineProps<{ owner: number; route: string }>();
const emit = defineEmits<{ navigate: [route: string]; back: [] }>();
const period = ref<string>(history.state?.budgetPeriod || "month");
const date = ref<string>(
  history.state?.budgetDate ||
    (day.value.startsWith(month.value) ? day.value : month.value + "-01"),
);
const root = ref<string>(history.state?.budgetRoot || "");
const view = ref<Row>(),
  issue = ref(""),
  notice = ref(""),
  edit = ref<string>(),
  busy = ref(false);
const confirm = ref<HTMLDialogElement>(),
  more = ref<HTMLDialogElement>();
const periods: Record<string, string> = { week: "周", month: "月", year: "年" };
const groups = computed(() => groupCategories(book.value, "expense"));
const detail = computed(
  () => props.route === "budgetDetail" && !!root.value && view.value?.enabled,
);
const settings = computed(
  () => props.route === "budget" || !view.value?.enabled,
);
const context = () => ({
  owner: props.owner,
  book: book.value,
  currency: currency.value,
  period: period.value,
  date: date.value,
});
let request = 0;
async function load() {
  const id = ++request;
  const result = await api("budgetView", context());
  if (id === request) view.value = result;
}
watch(
  [period, date],
  () => {
    notice.value = "";
    view.value = undefined;
    load().catch((e) => (issue.value = e.message));
  },
  { immediate: true },
);
function remember() {
  history.replaceState(
    {
      ...history.state,
      budgetPeriod: period.value,
      budgetDate: date.value,
      budgetRoot: root.value,
    },
    "",
  );
}
function navigate(route: string) {
  remember();
  emit("navigate", route);
  remember();
}
function shift(n: number) {
  const start = view.value!.start;
  if (period.value === "week") date.value = moveDate(start, n * 7);
  else {
    const d = new Date(start + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + n * (period.value === "year" ? 12 : 1));
    date.value = d.toISOString().slice(0, 10);
  }
  remember();
}
async function save(op: string, fields: Row = {}) {
  if (busy.value) throw Error("正在保存");
  busy.value = true;
  issue.value = "";
  notice.value = "";
  try {
    await write("manageBudget", {
      ...context(),
      version: view.value!.version,
      expectedTotal: view.value!.total,
      op,
      ...fields,
    });
    await load();
    if (op === "default") notice.value = "已设为默认预算";
  } catch (e) {
    await load();
    throw e;
  } finally {
    busy.value = false;
  }
}
function act(op: string, fields: Row = {}) {
  save(op, fields).catch((e) => (issue.value = e.message));
}
const formatter = computed(
  () =>
    new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: currency.value,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: fractionDigits(currency.value),
      maximumFractionDigits: fractionDigits(currency.value),
    }),
);
const money = (n: number) => formatter.value.format(n / 100);
const items = computed(() =>
  detail.value
    ? [
        ...(groups.value.get("") || []).filter(([k]) => k === root.value),
        ...(groups.value.get(root.value) || []),
      ]
    : groups.value.get("") || [],
);
function openAmount(path: string, event: MouseEvent) {
  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
  edit.value = path;
}
function choose(path: string, event: MouseEvent) {
  if (!detail.value && groups.value.get(path)?.length) {
    root.value = path;
    navigate("budgetDetail");
  } else openAmount(path, event);
}
const editing = computed(() =>
  edit.value ? view.value?.amounts[edit.value] : view.value?.total,
);
const periodLabel = computed(() =>
  period.value === "week"
    ? view.value?.start + " 至 " + view.value?.end
    : date.value.slice(0, 4) +
      "年" +
      (period.value === "month" ? Number(date.value.slice(5, 7)) + "月" : ""),
);
</script>
<template>
  <div class="budget-screen" :class="{ detail }">
    <header>
      <button class="round" aria-label="返回" @click="emit('back')">
        <Icon name="back" />
      </button>
      <strong v-if="settings">预算设置</strong
      ><strong v-else-if="detail">{{ items[0]?.[1].name }}</strong>
      <div v-else class="segments">
        <button
          v-for="(label, k) in periods"
          :aria-pressed="period === k"
          @click="
            period = String(k);
            remember();
          "
        >
          {{ label }}
        </button>
      </div>
      <button
        v-if="!settings"
        class="round" :class="{ sum: detail }"
        :aria-label="detail ? '合计' : '更多'"
        @click="detail ? confirm?.showModal() : more?.showModal()"
      >
        {{ detail ? "合计" : "•••" }}
      </button>
    </header>
    <p v-if="issue" role="alert">{{ issue }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="view">
      <template v-if="settings">
        <button
          class="budget-setting"
          role="switch"
          :aria-checked="view.enabled"
          :disabled="busy"
          @click="act('toggle', { enabled: !view.enabled })"
        >
          <span>开启预算<small>开启后，可设置总预算和分类预算</small></span
          ><i :class="{ on: view.enabled }"></i>
        </button>
        <button
          v-if="view.enabled"
          class="budget-setting"
          @click="navigate('budgetManage')"
        >
          预算管理<Icon name="right" />
        </button>
      </template>
      <template v-else>
        <template v-if="!detail">
          <div class="budget-period">
            <button aria-label="上一期" @click="shift(-1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 12H7m4-4-4 4 4 4"/></svg></button
            >{{ periodLabel
            }}<button aria-label="下一期" @click="shift(1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 12h10m-4-4 4 4-4 4"/></svg></button>
          </div>
          <div class="budget-total">
            <div>
              支出总预算
              <span
                ><button
                  :disabled="busy || view.total == null"
                  @click="act('default')"
                >
                  设为默认</button
                ><button @click="confirm?.showModal()">合计预算</button></span
              >
            </div>
            <button
              class="budget-value"
              aria-label="编辑总预算"
              @click="openAmount('', $event)"
            >
              <span><AssetHeadline :text="view.total == null ? '未设置' : money(view.total)" /></span>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M4 17l1-5L16 1l4 4L9 16zM13 4l4 4"/></svg>
            </button>
            <footer>
              已用 {{ money(view.used) }}　　 可用
              {{ view.total == null ? "—" : money(view.total - view.used) }}
            </footer>
          </div>
        </template>
        <template v-for="([path, row], i) in items" :key="path">
          <h3 v-if="detail && i === 1">二级分类</h3>
          <button
            class="budget-row"
            :class="{
              first: i === 0 || (detail && i === 1),
              last: i === items.length - 1 || (detail && i === 0),
            }"
            :aria-label="row.name"
            @click="choose(path, $event)"
          >
            <CategorySymbol
              :path="path"
              :row="row"
              :has-children="!!groups.get(path)?.length"
            />
            <span class="budget-line"
              ><strong>{{ row.name }}</strong
              ><small v-if="view.amounts[path] != null"
                >可用
                {{
                  money(view.amounts[path] - (view.spending[path] || 0))
                }}</small
              >
              <span class="track"
                ><i
                  :style="{
                    width:
                      (view.amounts[path] == null
                        ? 0
                        : Math.min(
                            100,
                            Math.max(
                              0,
                              ((view.spending[path] || 0) /
                                (view.amounts[path] || 1)) *
                                100,
                            ),
                          )) + '%',
                  }"
              /></span>
              <small
                >预算
                {{
                  view.amounts[path] == null
                    ? "未设置"
                    : money(view.amounts[path])
                }}
                | 支出 {{ money(view.spending[path] || 0) }}</small
              ></span
            ><Icon name="right" :size="16" />
          </button>
        </template> </template
    ></template>
    <dialog ref="confirm" class="budget-confirm" aria-labelledby="sum-budget-title">
      <strong id="sum-budget-title">{{ detail ? "合计分类预算" : "合计预算" }}</strong>
      <p>
        {{
          detail
            ? "将二级分类预算合计为一级分类预算？"
            : "将一级分类预算合计为支出总预算？"
        }}
      </p>
      <div>
        <button autofocus @click="confirm?.close()">取消</button
        ><button
          @click="
            confirm?.close();
            act('sum', detail ? { path: root } : {});
          "
        >
          确定
        </button>
      </div>
    </dialog>
    <dialog ref="more" class="budget-confirm" aria-label="更多">
      <button
        @click="
          more?.close();
          navigate('budget');
        "
      >
        预算设置</button
      ><button @click="more?.close()">取消</button>
    </dialog>
    <RuleAmountSheet
      v-if="edit !== undefined"
      :value="editing == null ? '' : String(editing / 100)"
      :digits="fractionDigits(currency)"
      title="设置预算" hint="请输入预算" input-label="请输入预算" allow-empty allow-zero
      :commit="(value) => save('set', { path: edit, amount: value || null })"
      @close="edit = undefined"
    />
  </div>
</template>
<style scoped>
@media not all and (min-width: 960px) and (orientation: landscape) {
  :global(main.page:has(> .budget-screen)) {
    background: var(--bg);
    padding-top: max(16px, env(safe-area-inset-top));
  }
}
.budget-screen {
  max-width: 680px;
  --caption: light-dark(var(--muted), #868689);
  margin: auto;
}
header,
.budget-period,
.budget-setting,
.budget-total > div,
.budget-row,
.budget-confirm div {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
header {
  position: relative;
  height: 44px;
  margin-bottom: 26px;
}
header > strong,
.segments {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
}
header > .round:last-child {
  margin-left: auto;
}
header .round {
  width: 44px;
  height: 44px;
  border-radius: 24px;
  background: light-dark(var(--card), #303030);
  border: 1px solid var(--line);
  font-size: 17px;
}
header .round.sum { width: 65px; }
header > strong { font-size: 17px; font-weight: 500; }
.segments {
  display: flex;
  width: min(180px, calc(100% - 98px));
  height: 36px;
  justify-content: space-between;
  border-radius: 22px;
  background: light-dark(var(--card), #303030);
  padding: 4px;
}
.segments button {
  border-radius: 18px;
  padding: 0;
  width: 30%;
  min-height: 28px;
  font-size: 13px;
  background: transparent;
}
.segments [aria-pressed="true"] {
  background: var(--bg);
  font-weight: 700;
}
.budget-setting,
.budget-total,
.budget-row {
  width: 100%;
  background: var(--card);
  text-align: left;
}
.budget-setting {
  padding: 10px 18px 10px 20px;
  min-height: 52px;
  font-size: 16px;
  border-radius: 26px;
  margin-bottom: 22px;
}
.budget-setting[role="switch"] { min-height: 65px; }
.budget-setting small { font-size: 11px; color: var(--caption); }
.budget-setting svg, .budget-row > svg { color: var(--caption); flex: none; }
.budget-setting i {
  flex: none;
  width: 64px;
  height: 28px;
  border-radius: 20px;
  background: var(--muted);
  padding: 2px;
}
.budget-setting i:after {
  content: "";
  display: block;
  height: 24px;
  width: 38px;
  border-radius: 15px;
  background: white;
}
.budget-setting .on {
  background: #30d158;
}
.on:after {
  margin-left: auto;
}
.budget-period {
  margin: -6px 7px 15px;
  color: var(--caption);
}
.budget-period button {
  position: relative;
  border-radius: 50%;
  background: #3478f6;
  color: white;
  padding: 0;
  width: 24px;
  height: 24px;
  min-height: 24px;
}
.budget-period button::after { content: ""; position: absolute; inset: -8px; }
.budget-period svg, .budget-value svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.budget-period svg { stroke-width: 3; }
.budget-total {
  padding: 11px 17px 10px 20px;
  margin: 0 2px 15px;
  width: auto;
  min-height: 125px;
  border-radius: 24px;
  color: var(--caption);
}
.budget-total > div { font-size: 13px; }
.budget-total span button {
  font-size: 11px;
  min-height: 20px;
  padding: 2px 6px;
  margin-left: 7px;
  color: var(--text);
  border-radius: 6px;
  background: light-dark(var(--cell), #292929);
}
.budget-value {
  display: flex;
  max-width: 100%;
  align-items: center;
  font: 700 36px/40px var(--amount-font);
  color: var(--text);
  background: transparent;
  padding: 0;
}
.budget-value span { display: flex; min-width: 0; align-items: center; min-height: 40px; overflow-wrap: anywhere; letter-spacing: -1px; }
.budget-value svg { flex: none; margin-left: 5px; color: var(--caption); }
.budget-total footer { margin-top: 23px; font-size: 14px; }
.budget-row {
  position: relative;
  padding: 8px 12px 8px 20px;
  gap: 9px;
  border-radius: 0;
  min-height: 75px;
}
.detail .budget-row { min-height: 70px; }
.budget-row:not(.last)::after {
  content: "";
  position: absolute;
  inset: auto 0 0 20px;
  border-bottom: 1px solid light-dark(var(--line), #404040);
}
.budget-row.first {
  border-radius: 22px 22px 0 0;
}
.budget-row.last {
  border-radius: 0 0 22px 22px;
  border: 0;
}
.budget-row.first.last {
  border-radius: 22px;
}
.category-symbol {
  flex: none;
  width: 36px;
  height: 36px;
}
.budget-line {
  flex: 1;
  min-width: 0;
  margin-left: 5px;
  overflow-wrap: anywhere;
  display: grid;
  grid-template-columns: minmax(30%, 1fr) auto;
}
.budget-line strong { font-size: 14px; font-weight: 600; }
.budget-line small {
  color: var(--caption);
  align-self: center;
}
.budget-line small:last-child,
.track {
  grid-column: 1/-1;
}
.track {
  height: 3px;
  background: var(--line);
  margin: 4px 0;
}
.track i {
  display: block;
  height: 100%;
  background: var(--coral);
}
h3 {
  font-size: 14px;
  margin: 24px 4px 8px;
  font-weight: 500;
}
.budget-confirm {
  border: 1px solid var(--line);
  border-radius: 34px;
  padding: 19px 15px 15px;
  background: light-dark(#ffffffdf, #393939b8);
  backdrop-filter: blur(18px);
  color: var(--text);
  width: min(320px, 90vw);
  top: calc(env(safe-area-inset-top) - env(safe-area-inset-bottom));
}
.budget-confirm strong { margin-left: 14px; font-size: 17px; font-weight: 500; }
.budget-confirm p { color: var(--muted); margin: 5px 6px 19px 14px; font-size: 14px; }
.budget-confirm div { gap: 8px; }
.budget-confirm button {
  flex: 1;
  width: 100%;
  min-height: 48px;
  background: light-dark(var(--cell), #ffffff24);
  font-size: 17px;
  border-radius: 24px;
}
.budget-confirm > button + button { margin-top: 8px; }
.budget-confirm::backdrop { background: #0008; }
</style>
