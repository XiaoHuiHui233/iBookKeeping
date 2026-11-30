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
  write, reload,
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
  ["", props.plan ? ["date"] : ["date", "startOrdinal"]],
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
const initial = JSON.parse(JSON.stringify(f));
const openedParams = JSON.stringify(props.plan?.params);
const openedGeneration = props.plan?.generation;
const openedStopped = props.plan?.rows.some((r: Row) => r.stopped);
function paidPrefix(rows: Row[]) {
  const end = rows.findIndex(r => !r.posted && !r.skipped);
  return end === -1 ? rows.length : end;
}
const inheritedPaid = ref(paidPrefix(props.plan?.rows ?? []));
const paidCount = ref(inheritedPaid.value), generatePaid = ref(false);
const paidEdited = ref(false);
const reopen = ref(false);
const refresh = ref<{version: number; paid: number}>();
const blocked = computed(() => pending.value || reopen.value || !!refresh.value);
function acceptRefresh() {
  if (!refresh.value) return;
  inheritedPaid.value = refresh.value.paid;
  if (!paidEdited.value) paidCount.value = inheritedPaid.value;
  version.value = refresh.value.version;
  refresh.value = undefined;
  message.value = "";
}
const forceRebuild = ref(false);
const rebuilding = computed(() => !!props.plan && (forceRebuild.value || paidCount.value !== inheritedPaid.value || generatePaid.value ||
  Object.keys(initial).some(k => !["name", "note"].includes(k) && JSON.stringify(initial[k]) !== JSON.stringify(f[k])) ||
  flags.some(k => !!f[k] !== !!initial[k])));
const version = ref(props.plan?.version ?? 1);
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
    if (props.plan) { message.value = "首期日期不能早于关联消费"; return; }
    f.event = null;
    f.amount = "";
  }
  if (k === "event")
    f.amount = (original.value.find((e) => e.id === v)!.expense / 100).toFixed(
      2,
    );
  if (!props.plan && k === "count" && f.startOrdinal > v) f.startOrdinal = 1;
  f[k] = v;
  preview.value = undefined;
  message.value = "";
}
let trigger: HTMLElement | null = null;
function openField(k: string, event: MouseEvent) {
  trigger = event.currentTarget as HTMLElement;
  field.value = k === "amount" && !purchase && !props.plan ? "event" : k;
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
  if (blocked.value) return;
  pending.value = true;
  message.value = "";
  const action = rebuilding.value ? "rebuildInstallment" : props.plan ? "renameInstallment" : "createInstallment";
  const data: Row = {
    ...(props.plan && !rebuilding.value ? { book: f.book, name: f.name, note: f.note } : f),
    owner,
    ...((!props.plan || rebuilding.value) && tagVersion.value ? {tagVersion: tagVersion.value} : {}),
    ...(props.plan ? { id: props.plan.id, version: version.value } : {}),
    ...(rebuilding.value ? { paidCount: paidCount.value, generatePaid: generatePaid.value } : {}),
  };
  try {
    if (rebuilding.value && (!save || !preview.value?.confirmation)) {
      preview.value = await api("preview", { action, data });
      await nextTick();
      panel.value?.querySelector<HTMLElement>(".replacement")?.focus();
      return;
    }
    if (rebuilding.value) data.confirmation = preview.value!.confirmation;
    if (save) {
      await write(action, data, requestKey);
      if (multiBookEnabled.value) book.value = f.book;
      currency.value = f.currency;
      dismiss();
    } else preview.value = await api("preview", { action, data });
  } catch (e) {
    message.value = String(e);
    if (props.plan && (e as { status?: number }).status === 400) {
      preview.value = undefined;
      try { await reload(false, owner); } catch { return; }
      const latest = s.installments.find(p => p.id === props.plan!.id);
      if (!latest || latest.archived || JSON.stringify(latest.params) !== openedParams ||
          latest.generation !== openedGeneration || latest.rows.some((r: Row) => r.stopped) !== openedStopped) {
        reopen.value = true;
      } else if ((latest.version ?? 1) !== version.value) {
        refresh.value = { version: latest.version ?? 1, paid: paidPrefix(latest.rows) };
      }
    }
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
      ><button aria-label="保存分期" :disabled="blocked" @click="submit(!rebuilding)">
        {{ rebuilding ? "预览" : "✓" }}
      </button>
    </header>
    <div class="body" :class="{ bill: !purchase }">
      <p v-if="help">
        消费分期将一笔新消费拆成多期；账单分期将已记录的信用卡消费分期，保留原消费记录。
      </p>

      <p v-if="reopen" role="alert">计划配置已变更、归档或删除。请关闭并重新打开。</p>
      <div v-else-if="refresh" role="alert">
        当前连续已入账或跳过 {{ refresh.paid }} 期。
        {{ paidEdited ? '你已手动设置期数，刷新将保留输入值，请核对后重新预览。' : '刷新将继承最新期数，请重新预览。' }}
        <button @click="acceptRefresh">刷新计划版本</button>
      </div>
      <p v-else-if="message" role="alert">{{ message }}</p>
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
                  (k === 'reimbursable' && !s.settings.claims)
                "
                v-model="f[k]"
                @change="preview = undefined"
            /></label>
            <button
              v-else
              class="line"
              :disabled="
                (!!plan && ['account','currency'].includes(k)) ||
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
      <fieldset v-if="plan" :disabled="pending">
        <legend>已入账期次</legend>
        <p>仅保存名称和备注会保留现有账单。</p>
        <label><input type="checkbox" v-model="forceRebuild" @change="preview = undefined">按当前配置重建</label>
        <label>已入账期数 <input type="number" min="0" :max="f.count" v-model.number="paidCount" @input="paidEdited = true; preview = undefined"></label>
        <label><input type="checkbox" v-model="generatePaid" @change="preview = undefined">生成已入账账单</label>
        <p>开关适用于前面全部所选期数。关闭会将其中已有的本地账单替换为跳过标记；开启会补写原先跳过的期次。已关联的真实历史流水保留。</p>
      </fieldset>
      <section class="replacement" v-if="preview?.confirmation" tabindex="-1">
        <h2>确认重建整条分期</h2>
        <p>原期表</p>
        <p v-for="r in preview.oldRows">{{ r.date }} · 本金 {{ fmt(r.principal, f.currency) }} · 利息 {{ fmt(r.interest, f.currency) }} {{ r.posted ? '#' + r.posted : r.skipped ? '已跳过' : '未生成' }}</p>
        <p>替换 {{ preview.removed.length }} 笔流水</p>
        <p v-for="e in preview.removed">#{{ e.id }} {{ e.date }} {{ e.kind === 'principal' ? '一次性本金' : '分期账单' }} · 账户变动 {{ fmt(e.postings[0][1], f.currency) }}</p>
        <p v-for="e in preview.added">生成 {{ e.date }} {{ e.kind === 'principal' ? '一次性本金' : '分期账单' }} · 账户变动 {{ fmt(e.postings[0][1], f.currency) }}</p>
        <p>下一期 {{ preview.next || '已完成' }}。<strong v-if="preview.next && preview.next <= today()">下一期已到期，确认后可能立即补入。</strong></p>
        <p v-if="preview.reactivated">确认后将重新启用剩余排期</p>
        <p>新期表本金合计 {{ fmt(preview.rows.reduce((n: number, r: Row) => n + r.principal, 0), f.currency) }} · 利息合计 {{ fmt(preview.rows.reduce((n: number, r: Row) => n + r.interest, 0), f.currency) }}</p>
        <p>一次性本金{{ preview.added.some((e: Row) => e.kind === 'principal') ? '重新生成' : '不生成' }} · {{ fmt(-(preview.added.find((e: Row) => e.kind === 'principal')?.postings[0][1] || 0), f.currency) }}</p>
        <p v-for="(value, month) in preview.expenseBefore">{{ month }} · {{ f.currency }} 统计支出 {{ fmt(Number(value), f.currency) }} → {{ fmt(preview.expenseAfter[month], f.currency) }} · 变化 {{ fmt(preview.expenseAfter[month] - Number(value), f.currency) }}</p>
        <p>统计支出变化 {{ fmt(preview.expenseDelta, f.currency) }}</p>
        <p v-for="(previous, month) in preview.before">{{ month }} · 当期应还 {{ fmt(previous.statement, f.currency) }} → {{ fmt(preview.after[month].statement, f.currency) }}</p>
        <p v-if="Object.keys(preview.before).length">欠款 {{ fmt(Object.values<Row>(preview.before)[0].debt, f.currency) }} → {{ fmt(Object.values<Row>(preview.after)[0].debt, f.currency) }}
          <template v-if="Object.values<Row>(preview.before)[0].available != null"> · 可用额度 {{ fmt(Object.values<Row>(preview.before)[0].available, f.currency) }} → {{ fmt(Object.values<Row>(preview.after)[0].available, f.currency) }}</template></p>
        <h3>新期表</h3>
      </section>
      <button v-if="!preview?.confirmation" :disabled="blocked" @click="submit(false)">预览期表</button>
      <p v-for="(r, i) in preview?.rows">
        第 {{ Number(i) + 1 }} 期 ·
        {{ r.date }} · 本金 {{ fmt(r.principal, f.currency) }} · 利息
        {{ fmt(r.interest, f.currency) }}
        {{
          r.stopped ? "已停止" : r.skipped ? "已标记，不生成账单" : r.posted ? (preview?.retainedIds?.includes(r.posted) ? "保留历史流水 #" + r.posted : "重新生成账单") : "待入账"
        }}
      </p>
      <div v-if="preview?.confirmation" class="confirm-actions">
        <button :disabled="pending" @click="dismiss">取消</button>
        <button :disabled="blocked" @click="submit(true)">确认替换并保存</button>
      </div>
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
      :existing-tags-only="!!plan"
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
  font-size: 16px;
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
fieldset { margin: 16px 0; border: 1px solid #666; border-radius: 14px; }
fieldset label { display: block; padding: 8px 0; }
fieldset input[type="number"] { width: 6em; }
.confirm-actions { display: flex; justify-content: space-between; gap: 12px; }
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
