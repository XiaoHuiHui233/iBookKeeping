<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import {
  acct,
  api,
  book,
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
import Note from "./RuleNoteSheet.vue";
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
  ["", ["account", "currency", ...(purchase ? [] : ["event"])]],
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
  date: "一般为信用卡申请分期的时间，非还款时间",
  releaseAmount: "向银行申请分期后立即恢复的额度",
  upfront: "分期本金计入欠款的方式",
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
  account: accounts.value.map((a) => [a.id, a.name]),
  event: original.value.map((e) => [
    e.id,
    e.date +
      " · " +
      (e.note || e.category) +
      " · " +
      fmt(e.expense, e.currency),
  ]),
  tags: tagCatalog(f.book)
    .tags.filter((t) => !t.archived && tagCatalog(f.book).enabled)
    .map((t) => [t.name, t.name]),
  count: [3, 6, 9, 12, 18, 24, 36].map((n) => [n, n + " 期"]),
  startOrdinal: [1, 2, 3, 6, 12]
    .filter((n) => n <= (f.count || 1))
    .map((n) => [n, "第 " + n + " 期"]),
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
    tagVersion.value = tagCatalog(v).version;
  }
  if (k === "account") {
    f.currency = accounts.value.find((a) => a.id === v)?.currency;
    f.event = null;
    if (!purchase) f.amount = "";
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
      book.value = f.book;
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
          ⓘ
        </button></strong
      ><button aria-label="保存分期" :disabled="pending" @click="submit(true)">
        ✓
      </button>
    </header>
    <div class="body">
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
                :disabled="hasEntries"
                v-model="f[k]"
            /></label>
            <button
              v-else
              class="line"
              :disabled="
                (hasEntries && !['name', 'note'].includes(k)) ||
                (k === 'book' && !!plan)
              "
              :aria-label="labels[k]"
              @click="field = k === 'amount' && !purchase ? 'event' : k"
            >
              <span
                >{{ labels[k]
                }}<small v-if="tips[k]">{{ tips[k] }}</small></span
              ><span class="value">{{ display(k) }} ›</span>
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
      :title="field === 'releaseAmount' ? '额度恢复' : undefined"
      :hint="
        field === 'releaseAmount'
          ? '请输入恢复的额度（不能超过分期金额）'
          : undefined
      "
      :digits="fractionDigits(f.currency)"
      :value="f[field]"
      :allow-zero="field !== 'amount'"
      @close="field = ''"
      @confirm="set(field, $event)"
    />
    <DatePicker
      v-else-if="field === 'date'"
      mode="start"
      :start="f.date"
      clock="00:00"
      end=""
      timezone="Asia/Shanghai"
      @close="field = ''"
      @confirm="set(field, $event)"
    />
    <Catalog
      v-else-if="field === 'book' || field === 'category'"
      :mode="field"
      :draft="f"
      @close="field = ''"
      @select="set"
    />
    <Currency
      v-else-if="field === 'currency'"
      :value="f.currency"
      :locked="!!f.account"
      :owner="owner"
      @close="field = ''"
      @confirm="set(field, $event)"
    />
    <Note
      v-else-if="field === 'note'"
      :value="f.note"
      @close="field = ''"
      @confirm="set(field, $event)"
    />
    <Picker
      v-else-if="field"
      :key="field"
      :title="labels[field]"
      :value="f[field]"
      :choices="choices[field]"
      :multiple="field === 'tags'"
      :numeric="['count', 'startOrdinal'].includes(field)"
      :max="field === 'count' ? 600 : f.count || 1"
      @close="field = ''"
      @confirm="set(field, $event)"
    />
  </dialog>
</template>
<style scoped>
.inst-form {
  color-scheme: dark;
  background: #111;
  color: #fafafa;
  box-sizing: border-box;
  width: min(100%, 580px);
  height: min(100dvh, 920px);
  max-height: 100dvh;
  max-width: 100vw;
  padding: 0;
  border: 0;
  border-radius: 18px;
  overflow: hidden;
}
header {
  display: grid;
  grid-template-columns: 48px 1fr 48px;
  text-align: center;
  align-items: center;
  height: 54px;
  padding: 0 12px;
}
header button {
  font-size: 24px;
  color: #62adff;
  background: transparent;
}
header button[aria-label="保存分期"] {
  border-radius: 50%;
  background: #2789ea;
  color: white;
  width: 38px;
  height: 38px;
  padding: 0;
}
header strong button {
  padding: 0;
  font-size: 17px;
}
.body {
  height: calc(100% - 54px);
  overflow: auto;
  box-sizing: border-box;
  padding: 0 16px max(24px, env(safe-area-inset-bottom));
}
.group {
  border-radius: 18px;
  overflow: hidden;
  background: #202020;
  margin: 12px 0;
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: left;
  gap: 12px;
  width: 100%;
  padding: 12px 16px;
  min-height: 50px;
  margin: 0;
  background: transparent;
  color: inherit;
  border: 0;
  border-radius: 0;
  font-size: 15px;
  box-sizing: border-box;
}
.line + .line {
  border-top: 1px solid #303030;
}
.line small,
.value,
h3 {
  color: #aaa;
}
.line small {
  display: block;
  font-size: 11px;
}
.value {
  max-width: 47%;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
.line input {
  appearance: none;
  width: 48px;
  height: 28px;
  border-radius: 20px;
  background: #555;
  position: relative;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.line input:before {
  content: "";
  position: absolute;
  left: 3px;
  top: 3px;
  width: 26px;
  height: 22px;
  border-radius: 16px;
  background: white;
}
.line input:checked {
  background: #30a663;
}
.line input:checked:before {
  left: 19px;
}
.line input[role="switch"] {
  appearance: none;
  position: relative;
  flex: none;
  width: 52px;
  height: 27px;
  padding: 0;
  background: #555;
  border: 0;
  border-radius: 18px;
  cursor: pointer;
}
.line input[role="switch"]::before {
  content: "";
  position: absolute;
  left: 3px;
  top: 3px;
  background: white;
  width: 27px;
  height: 21px;
  border-radius: 16px;
}
.line input[role="switch"]:checked {
  background: #24884c;
}
.line input[role="switch"]:checked::before {
  left: 22px;
}
h3 {
  font-size: 12px;
  font-weight: 400;
  margin: 16px 0 -5px;
}
.inst-form::backdrop {
  background: #000a;
}
[role="alert"] {
  position: sticky;
  top: 0;
  background: #452622;
  color: white;
  padding: 8px;
}
</style>
