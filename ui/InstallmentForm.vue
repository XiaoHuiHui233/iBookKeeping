<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import {
  api,
  book, multiBookEnabled,
  currency,
  fmt,
  fractionDigits,
  profileId,
  s,
  today,
  write,
  type Row,
} from "./store";
import { describe } from "./currencyCatalog";
import { randomUUID } from "./uuid";
import { bookAccounts } from "./assetPreferences";
import { catalog as tagCatalog } from "./tagCatalog";
import { paramsCategoryLabel } from "./categoryCatalog";
import Amount from "./RuleAmountSheet.vue";
import DatePicker from "./RuleDateDialog.vue";
import Catalog from "./RuleCatalogSheet.vue";
import Currency from "./RuleCurrencySheet.vue";
import "./rule-field-sheets.css";
import { useRulePicker } from "./useRulePicker";
import Picker from "./InstallmentPicker.vue";
const props = defineProps<{ mode: string; plan?: Row }>();
const emit = defineEmits<{ close: [] }>();
const owner = profileId.value,
  requestKey = randomUUID();
const f = reactive<Row>({
  name: "",
  book: book.value,
  currency: currency.value,
  account: null,
  amount: "",
  mode: props.mode,
  count: null,
  startOrdinal: 1,
  date: today(),
  releaseAmount: "0",
  interest: "0",
  upfront: false,
  interestFirst: false,
  interestQuotaFirst: false,
  rounding: "half",
  digits: 2,
  roundFirst: true,
  category: "",
  note: "",
  tags: [],
  ...(props.plan ? JSON.parse(JSON.stringify(props.plan.params)) : {}),
  operation: "expense",
});
const tagVersion = ref(tagCatalog(f.book).version);
const labels: Record<string, string> = {
  name: "分期名称",
  amount: "分期本金",
  account: "分期账户",
  currency: "账单币种",
  book: "所属账本",
  category: "账单分类",
  note: "账单备注",
  reimbursable: "是否报销",
  excludeStats: "不计收支",
  excludeBudget: "不计预算",
  tags: "标签",
  count: "分期总期数",
  date: "首期入账时间",
  startOrdinal: "开始生成账单的期数",
  releaseAmount: "额度恢复（分期专项额度）",
  upfront: "欠款计入方式",
  interest: "利息总额",
  interestFirst: "利息入账方式",
  interestQuotaFirst: "利息占用额度方式",
  rounding: "计算方式",
  digits: "计算精度",
  roundFirst: "分期后差额纳入",
  event: "关联原消费",
};
const purchase = f.mode === "purchase",
  flags = ["reimbursable", "excludeStats", "excludeBudget"];
const groups = [
  ["", ["name"]],
  ["账单信息", ["amount"]],
  ["", ["account", "currency"]],
  ["", ["book", ...(purchase ? ["category"] : []), "note"]],
  ...(purchase ? [["", flags]] : []),
  ["", ["tags"]],
  ["分期设置", ["count"]],
  ["", ["date", "startOrdinal"]],
  ["", ["releaseAmount"]],
  ["", ["upfront"]],
  ["利息", ["interest", "interestFirst", "interestQuotaFirst"]],
  ["余数计算规则", ["rounding", "digits", "roundFirst"]],
] as [string, string[]][];
const tips: Record<string, string> = {
  date: "一般为信用卡申请分期的日期，执行时分固定",
  releaseAmount: "向银行申请分期后立即恢复的额度",
  upfront: "分期本金计入欠款的方式",
  interestFirst: "选择利息分摊至各期或全部记入首期",
  interestQuotaFirst: "选择利息占用账户额度的时点",
  roundFirst: "将按所选精度分摊后的差额计入指定期次",
};
type Choices = [any, string][];
const accounts = computed(() =>
  bookAccounts(f.book, true).filter((a) => purchase || a.kind === "信贷"),
);
const original = computed(() =>
  s.events.filter(
    (e) =>
      e.kind === "expense" &&
      e.book === f.book &&
      e.date <= f.date &&
      e.postings.length === 1 &&
      e.postings[0][0] === f.account &&
      e.expense > 0 &&
      e.postings[0][1] === -e.expense &&
      !s.claims.some((c) => c.event === e.id) &&
      !s.events.some((x) => x.original === e.id) &&
      !s.installments.some(
        (p) => p.id !== props.plan?.id && p.params.event === e.id,
      ),
  ),
);
const choices = computed<Record<string, Choices>>(() => ({
  event: original.value.map((e) => [
    e.id,
    e.date +
      " · " +
      (e.note || e.category) +
      " · " +
      fmt(e.expense, e.currency),
  ]),
  upfront: [
    [false, "分期计入"],
    [true, "创建时一次性计入"],
  ],
  interestFirst: [
    [false, "分期入账"],
    [true, "全部入账到首期"],
  ],
  interestQuotaFirst: [
    [false, "分期占用"],
    [true, "创建时一次性占用"],
  ],
  rounding: [
    ["half", "四舍五入"],
    ["up", "向上进位"],
    ["down", "向下舍去"],
  ],
  digits: [0, 1, 2, 3].map((n) => [n, n ? "小数点后 " + n + " 位" : "整数"]),
  roundFirst: [
    [true, "首期"],
    [false, "尾期"],
  ],
}));
const help = ref(false);
const field = ref(""),
  message = ref(""),
  pending = ref(false),
  preview = ref<Row>();
const { panel, dismiss } = useRulePicker(
  () => emit("close"),
  () => Boolean(field.value),
);
const hasEntries = computed(
  () =>
    props.plan &&
    (!props.plan.next || s.events.some((e) => e.plan === props.plan!.id)),
);
function display(k: string) {
  if (k === "account")
    return s.accounts.find((a) => a.id === f.account)?.name || "点此选择";
  if (["count", "startOrdinal"].includes(k) && f[k]) return f[k] + " 期";
  if (k === "book") return s.books.find((b) => b.id === f.book)?.name;
  if (k === "category") return paramsCategoryLabel(f) || "点此选择";
  if (k === "currency")
    return describe(f.currency).name + " (" + f.currency + ")";
  if (k === "tags") return f.tags.join("、") || "点此选择";
  if (k === "date") return f.date.replaceAll("-", "/");
  if (k === "releaseAmount" && Number(f[k]) === 0) return "点此设置（可选）";
  return (
    choices.value[k]?.find(([v]) => v === f[k])?.[1] ||
    f[k] ||
    (["account", "event"].includes(k) ? "点此选择" : "点此设置")
  );
}
function set(k: string, v: any) {
  if (k === "book" && v !== f.book) {
    Object.assign(f, { account: null, event: null, category: "", tags: [] });
    if (!purchase) f.amount = "";
    tagVersion.value = tagCatalog(v).version;
  }
  if (k === "account") {
    if (f.account === v) return;
    f.currency = accounts.value.find((a) => a.id === v)?.currency ?? f.currency;
    f.event = null;
    if (!purchase) f.amount = "";
  }
  if (
    k === "date" &&
    !purchase &&
    original.value.find((e) => e.id === f.event)?.date > v
  ) {
    f.event = null;
    f.amount = "";
  }
  if (k === "event")
    f.amount = (original.value.find((e) => e.id === v)!.expense / 100).toFixed(
      2,
    );
  if (k === "count" && f.startOrdinal > v) f.startOrdinal = 1;
  f[k] = v;
  preview.value = undefined;
  message.value = "";
}
let trigger: HTMLElement | null = null;
function openField(k: string, event: MouseEvent) {
  trigger = event.currentTarget as HTMLElement;
  field.value = k === "amount" && !purchase ? "event" : k;
}
async function closeField() {
  field.value = "";
  await nextTick();
  trigger?.focus({ preventScroll: true });
}
function dateOnly() {
  const clock = panel.value?.querySelector<HTMLInputElement>(
    ".rule-date-dialog .clock input",
  );
  if (clock) {
    clock.readOnly = true;
    clock.setAttribute("aria-label", "分期执行时分（只读）");
  }
}
async function submit(save: boolean) {
  if (pending.value) return;
  pending.value = true;
  message.value = "";
  const action = props.plan ? "editInstallment" : "createInstallment";
  const data = {
    ...(hasEntries.value ? { book: f.book, name: f.name, note: f.note } : f),
    owner,
    ...(!hasEntries.value && tagVersion.value
      ? { tagVersion: tagVersion.value }
      : {}),
    ...(props.plan ? { id: props.plan.id, version: props.plan.version } : {}),
  };
  try {
    if (save) {
      await write(action, data, requestKey);
      if (multiBookEnabled.value) book.value = f.book;
      currency.value = f.currency;
      dismiss();
    } else preview.value = await api("preview", { action, data });
  } catch (e) {
    message.value = String(e);
  } finally {
    pending.value = false;
  }
}
</script>
<template>
  <dialog
    ref="panel"
    aria-label="分期"
    class="inst-form"
    @cancel.prevent="!pending && dismiss()"
  >
    <header>
      <button aria-label="返回" :disabled="pending" @click="dismiss">‹</button
      ><strong
        >{{ purchase ? "消费分期" : "账单分期" }}
        <button
          aria-label="分期帮助"
          :aria-expanded="help"
          @click="help = !help"
        >
          ?</button
        ><small>{{ plan ? "编辑分期" : "新增分期" }}</small></strong
      ><button aria-label="保存分期" :disabled="pending" @click="submit(true)">
        ✓
      </button>
    </header>
    <div class="body" :class="{ bill: !purchase }">
      <p v-if="help">
        消费分期将一笔新消费拆成多期；账单分期将已记录的信用卡消费分期，保留原消费记录。
      </p>
      <p v-if="hasEntries">仅可修改名称与备注。</p>
      <p v-if="message" role="alert">{{ message }}</p>
      <template v-for="([heading, keys], index) in groups" :key="index">
        <h3 v-if="heading">{{ heading }}</h3>
        <div class="group">
          <template v-for="k in keys" :key="k">
            <label v-if="flags.includes(k)" class="line"
              >{{ labels[k]
              }}<input
                type="checkbox"
                role="switch"
                :disabled="
                  hasEntries || (k === 'reimbursable' && !s.settings.claims)
                "
                v-model="f[k]"
                @change="preview = undefined"
            /></label>
            <button
              v-else
              class="line"
              :disabled="
                (hasEntries && !['name', 'note'].includes(k)) ||
                (k === 'book' && (!!plan || !multiBookEnabled))
              "
              :aria-label="labels[k] + '，' + display(k)"
              @click="openField(k, $event)"
            >
              <span
                >{{ labels[k]
                }}<small v-if="tips[k]">{{ tips[k] }}</small></span
              ><span class="value" :class="{'bookkeeping-number':['amount','interest','releaseAmount'].includes(k)}">{{ display(k) }}</span
              ><span aria-hidden="true" class="chevron">›</span>
            </button>
          </template>
        </div></template
      >
      <button @click="submit(false)">预览期表</button>
      <p v-for="r in preview?.rows">
        {{ r.date }} · 本金 {{ fmt(r.principal, f.currency) }} · 利息
        {{ fmt(r.interest, f.currency) }}
        {{
          r.stopped ? "已停止" : r.skipped ? "跳过" : r.posted ? "已入账" : ""
        }}
      </p>
    </div>
    <Amount
      v-if="['amount', 'interest', 'releaseAmount'].includes(field)"
      :title="labels[field]"
      :hint="
        field === 'releaseAmount'
          ? '请输入恢复的额度（不能超过分期金额）'
          : undefined
      "
      :digits="fractionDigits(f.currency)"
      :value="f[field]"
      :allow-zero="field !== 'amount'"
      @close="closeField"
      @confirm="set(field, $event)"
    />
    <DatePicker
      v-else-if="field === 'date'"
      mode="start"
      :start="f.date"
      :clock="f.time || '00:00'"
      end=""
      timezone="Asia/Shanghai"
      @vue:mounted="dateOnly"
      @close="closeField"
      @confirm="set(field, $event)"
    />
    <Catalog
      v-else-if="field === 'book' || field === 'category'"
      :mode="field"
      :draft="f"
      @close="closeField"
      @select="set"
    />
    <Currency
      v-else-if="field === 'currency'"
      :value="f.currency"
      :locked="!!f.account"
      :owner="owner"
      @close="closeField"
      @confirm="set(field, $event)"
    />
    <Picker
      v-else-if="field"
      :key="field"
      :title="labels[field]"
      :value="f[field]"
      :choices="choices[field]"
      :field="field"
      :book="f.book"
      :owner="owner"
      :credit-only="!purchase"
      :currency="f.currency"
      :date="f.date"
      @tag-version="tagVersion = $event"
      :accounts="accounts"
      :max="field === 'count' ? 600 : f.count || 1"
      @close="closeField"
      @confirm="set(field, $event)"
    />
  </dialog>
</template>
<style scoped>
.inst-form {
  --card: #1c1c1c;
  --text: #fafafa;
  --cell: #343434;
  --muted: #999;
  --blue: #408ff7;
  box-sizing: border-box;
  position: fixed;
  inset: 0;
  margin: 0;
  width: 100%;
  height: 100dvh;
  max-height: none;
  max-width: none;
  border: 0;
  border-radius: 0;
  padding: env(safe-area-inset-top) 0 0;
  background: #111;
  color: var(--text);
  color-scheme: dark;
  overflow: hidden;
  font: inherit;
}
.inst-form[open] {
  display: flex;
  flex-direction: column;
}
header {
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  text-align: center;
  padding: 0 16px;
  flex: none;
}
header > button {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #2a2a2a;
  color: white;
  padding: 0;
  font-size: 26px;
}
header > button:last-child {
  background: #408ff7;
}
header strong {
  font-size: 17px;
}
header strong button {
  padding: 0;
  width: 18px;
  height: 18px;
  min-height: 0;
  border-radius: 50%;
  background: #363636;
  color: #ddd;
  font-size: 12px;
}
header small {
  display: block;
  font-weight: 400;
  color: #929292;
  font-size: 11px;
}
.body {
  overflow: auto;
  flex: 1;
  min-height: 0;
  padding: 20px 16px max(24px, env(safe-area-inset-bottom));
}
.body.bill {
  padding-bottom: calc(34px + max(24px, env(safe-area-inset-bottom)));
}
.group {
  border-radius: 23px;
  overflow: hidden;
  background: #1c1c1c;
  margin: 0 0 15px;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 52.5px;
  box-sizing: border-box;
  margin: 0;
  padding: 10px 20px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  font-size: 16px;
}
.line + .line {
  border-top: 1px solid #2b2b2b;
}
.line small {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: #999;
}
.value {
  margin-left: auto;
  max-width: 52%;
  text-align: right;
  color: #909090;
  overflow-wrap: anywhere;
}
.chevron {
  color: #777;
}
.line input {
  appearance: none;
  flex: none;
  position: relative;
  width: 63px;
  height: 28px;
  min-height: 0;
  margin: 0 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: 18px;
  background: #59595c;
}
.line input:before {
  content: "";
  position: absolute;
  left: 3px;
  top: 2px;
  width: 37px;
  height: 24px;
  border-radius: 16px;
  background: white;
  transition: transform 0.16s;
}
.line input:checked {
  background: #24884c;
}
.line input:checked:before {
  transform: translateX(20px);
}
h3 {
  font-size: 12px;
  line-height: 16px;
  font-weight: 400;
  color: #999;
  margin: 0 0 9px 20px;
}
[role="alert"] {
  position: sticky;
  top: 0;
  background: #452622;
  padding: 8px;
  z-index: 1;
}
.inst-form :deep(.amount-sheet) {
  padding-inline: 4px;
}
.inst-form :deep(.amount-display),
.inst-form :deep(.field-bar) {
  margin-inline: 12px;
}
.inst-form :deep(.equals) {
  background: #ffbd1d;
  color: #191919;
  font-size: 19px;
}
.inst-form :deep(.rule-catalog[data-mode="book"] .sheet-handle) {
  height: 3px;
  margin-block: 5px;
}
.inst-form :deep(.rule-catalog[data-mode="book"] .sheet-bar button) { padding: 0; }
.inst-form :deep(.rule-catalog[data-mode="book"] .sheet-choices) { padding: 1px 0; }
.inst-form :deep(.currency-sheet) {
  max-height: calc(100dvh - env(safe-area-inset-top));
}
.inst-form :deep(.currency-sheet p:not([role="alert"])) {
  background: #1f1f1f;
  line-height: 20px;
}
.inst-form :deep(.currency-list button) {
  min-height: 65px;
}
.inst-form :deep(.currency-list button[aria-pressed="true"] .quote)::after {
  content: " ✓";
  color: #408ff7;
}
.inst-form::backdrop {
  background: #0006;
}
@media (min-width: 768px) {
  .inst-form {
    left: 50%;
    width: 50%;
  }
  .inst-form :deep(dialog) {
    left: 50%;
    right: 0;
    max-width: calc(50% - 16px);
    margin-inline: auto;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .inst-form[open],
  .inst-form :deep(dialog[open]) {
    animation: appear 0.14s ease-out;
  }
  @keyframes appear {
    from {
      opacity: 0.45;
    }
    to {
      opacity: 1;
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .line input:before {
    transition: none;
  }
}
</style>
