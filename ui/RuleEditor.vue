<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import { catalog as tagCatalog, type TagChange } from "./tagCatalog";
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { multiBookEnabled, book, fractionDigits, draftTransferTitle, names, s, today, write, reload, type Row } from "./store";
import { describe, converted, entryCurrency, useQuotes } from "./currencyCatalog";
import RuleTagSheet from "./RuleTagSheet.vue";
import RuleCountDialog from "./RuleCountDialog.vue";
import RuleDateDialog from "./RuleDateDialog.vue";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import RuleCurrencySheet from "./RuleCurrencySheet.vue";
import RuleNoteSheet from "./RuleNoteSheet.vue";
import RuleCatalogSheet from "./RuleCatalogSheet.vue";
import EntryPicker from "./EntryPicker.vue";
import Icon from "./Icon.vue";
import { available, catalog, categoryLabel } from "./categoryCatalog";
import { randomUUID } from "./uuid";
import { bookAccounts } from "./assetPreferences";
const props = defineProps<{ rule?: Row; owner: number }>();
const emit = defineEmits<{ close: [] }>();
const owner = props.owner;
const r = props.rule,
  p = r?.params || {},
  start = p.date || today();
const defaultAccount = !r ? bookAccounts(book.value, true)[0] : undefined;
const f = reactive<Row>({
  name: "",
  book: book.value,
  operation: "expense",
  category: r ? "其他" : available(book.value, "expense")[0]?.[0] || "",
  account: defaultAccount?.id ?? null,
  amount: "",
  currency: entryCurrency(defaultAccount?.id,book.value),
  note: "",
  tags: [],
  reimbursable: false,
  date: start,
  time: "00:00",
  timezone: "Asia/Shanghai",
  endDate: "",
  period: "month",
  interval: 1,
  ...JSON.parse(JSON.stringify(p)),
  count: r?.remaining ?? null,
  weekdays: p.weekdays || [new Date(start + "T12:00").getDay()],
  monthDays: p.monthDays || [Number(start.slice(-2))],
});
if (!r && defaultAccount?.currency !== f.currency) f.account=null;
const tagVersion = ref(tagCatalog(f.book).version);
const createdTags = ref<string[]>([]);
function catalogChanged(change: TagChange) {
  if (tagVersion.value !== change.before) return;
  tagVersion.value = change.after;
  const rename = change.rename;
  if (rename) f.tags = f.tags.map((name: string) => name === rename.from ? rename.to : name);
}
watch(() => f.book, id => {
  tagVersion.value = tagCatalog(id).version;
  f.tags = [];
  createdTags.value = [];
});
if (f.operation === "repayment") f.operation = "transfer";
const retained = computed(() => r && p.book === f.book && p.operation === f.operation ? p.category ?? "其他" : undefined);
const cats = computed(() => available(f.book, f.operation));
const transfer = computed(() => f.operation === "transfer");
const optionalTransfer = p.operation !== "repayment";
const account = computed(() => s.accounts.find((a) => a.id === f.account));
const destinationAccount = computed(() => transfer.value ? s.accounts.find(a => a.id === f.to) : undefined);
const unit = computed(() => account.value?.currency || (f.account === null ? destinationAccount.value?.currency : undefined) || f.currency);
const quoteTarget = computed(() => transfer.value && account.value && destinationAccount.value ? destinationAccount.value.currency : "");
const {rows:ruleQuotes}=useQuotes(()=>owner,()=>quoteTarget.value!==unit.value?quoteTarget.value:"",()=>f.date);
const manualReceived=ref(!!r);
watch([unit,quoteTarget],()=>{if(!r) manualReceived.value=false});
watch([ruleQuotes,unit,()=>f.amount],()=>{
  if(r || manualReceived.value || !transfer.value)return;
  const rate=ruleQuotes.value[unit.value]?.rate;
  f.received=rate ? converted(String(f.amount),rate,fractionDigits(quoteTarget.value)===0) : "";
});
const dialog = ref<HTMLDialogElement>(),
  busy = ref(false),
  message = ref("");
onMounted(() => dialog.value?.showModal());
watch(
  () => [f.book, f.operation],
  () => {
    f.category = cats.value[0]?.[0] || "";
  },
);
watch(cats, rows => {
  if (f.category !== retained.value && !rows.some(([path]) => path === f.category))
    f.category = rows[0]?.[0] ?? "";
});
watch(() => f.operation, (operation) => {
  if (operation !== "expense") f.reimbursable = false;
  if (operation === "transfer" && optionalTransfer) {
    f.account = f.to = undefined;
    f.received = "";
  }
});
watch(
  () => f.date,
  (value, prior) => {
    if (!value || !prior) return;
    const weekday = (day: string) => new Date(day + "T12:00").getDay();
    if (f.weekdays.length === 1 && f.weekdays[0] === weekday(prior))
      f.weekdays = [weekday(value)];
    if (f.monthDays.length === 1 && f.monthDays[0] === Number(prior.slice(-2)))
      f.monthDays = [Number(value.slice(-2))];
  },
);

type Picker = "amount" | "currency" | "note" | "book" | "category" | "account" | "to" | "tags" | "start" | "end" | "count";
const picker = ref<Picker>();
const pointerFocus = ref(false);
let trigger: HTMLButtonElement;
function openPicker(mode: Picker, event: MouseEvent) {
  trigger = event.currentTarget as HTMLButtonElement;
  picker.value = mode;
}
async function closePicker() {
  picker.value = undefined;
  await nextTick();
  trigger.focus({preventScroll:true});
}
function applyDate(date: string, time: string) {
  if (picker.value === "start") {
    f.date = date;
    f.time = time;
  } else {
    f.endDate = date;
    f.endTime = time;
  }
}
let requestKey = "",
  signature = "";
async function save() {
  if (busy.value) return;
  if (!transfer.value && !f.category) {
    message.value = "请先添加分类";
    return;
  }
  if (!f.amount) {
    message.value = "请输入金额";
    return;
  }
  const destination = s.accounts.find(a => a.id === f.to)?.currency;
  for (const [code, value] of [[unit.value, f.amount], [transfer.value && destination !== unit.value && destination, f.received]]) {
    if ((code && fractionDigits(code) === 0) && /\.\d*[1-9]/.test(String(value))) {
      message.value = code + " 金额须为整数";
      return;
    }
  }
  if (transfer.value) {
    if (f.account === undefined || f.to === undefined || (!optionalTransfer && (!account.value || !f.to))) {
      message.value = optionalTransfer ? "请分别选择账户或未指定账户" : "请选择转出和转入账户";
      return;
    }
    if (f.account !== null && f.account === f.to) {
      message.value = "请选择两个不同的转出和转入账户";
      return;
    }
  }
  const data: Row = {
    ...f,
    operation: transfer.value && p.operation === "repayment" ? "repayment" : f.operation,
    ...(tagVersion.value ? {tagVersion:tagVersion.value} : createdTags.value.length ? {newTags:createdTags.value} : {}),
    count: f.count ?? 0,
    owner,
    ...(!r ? { backfill: false } : {}),
    amount: String(f.amount),
    currency: unit.value,
    ...(r
      ? {
          id: r.id,
          version: r.version,
          expectedNext: r.next,
          expectedPaused: r.paused,
        }
      : {}),
  };
  if (r) {
    delete data.timezone;
    delete data.paused;
    if (!r.next || f.count === (r.remaining ?? null)) delete data.count;
  }
  if (transfer.value) {
    delete data.category;
    delete data.categoryPath;
    if (!quoteTarget.value || quoteTarget.value === unit.value) data.received = "";
  }
  const current = JSON.stringify(data);
  if (signature !== current) {
    requestKey = randomUUID();
    signature = current;
  }
  busy.value = true;
  try {
    await write(r ? "editRule" : "rule", data, requestKey);
    emit("close");
  } catch (e) {
    message.value = String(e);
    if(message.value.includes("标签已更新")) await reload(true,owner).catch(()=>{});
  } finally {
    busy.value = false;
  }
}
function toggle(key: string, n: number) {
  f[key] = f[key].includes(n)
    ? f[key].filter((x: number) => x !== n)
    : [...f[key], n].sort((a, b) => a - b);
}
</script>
<template>
  <dialog
    ref="dialog"
    class="rule-editor"
    :class="{ 'rule-pointer-focus': pointerFocus }"
    @pointerdown.capture="pointerFocus = true"
    @keydown.capture="pointerFocus = false"
    aria-modal="true"
    aria-labelledby="rule-editor-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <form @submit.prevent="save">
      <header>
        <button
          type="button"
          class="round"
          :disabled="busy"
          aria-label="返回"
          @click="emit('close')"
        >
          <Icon name="back" :size="25" />
        </button>
        <h2 id="rule-editor-title">{{ r ? "修改" : "新增" }}周期入账</h2>
        <button class="round check" aria-label="保存" :disabled="busy">
          <Icon name="check" :size="25" />
        </button>
      </header>
      <div class="rule-columns">
        <div>
          <div class="rule-group">
            <label
              >周期名称<input aria-label="周期名称" v-model="f.name" placeholder="输入名称"
            /></label>
          </div>
          <h3>账单信息</h3>
          <div class="rule-group">
            <label
              >账单类型<select v-model="f.operation">
                <option
                  v-for="k in ['expense', 'income', 'transfer']"
                  :value="k"
                >
                  {{ names[k] }}
                </option>
              </select></label
            >
          </div>
          <div class="rule-group">
            <button v-if="multiBookEnabled" type="button" class="rule-date-row" aria-label="关联账本" @click="openPicker('book',$event)">关联账本 <span>{{ s.books.find(b => b.id === f.book)?.name }}</span></button>
            <button v-if="!transfer" type="button" class="rule-date-row" aria-label="分类" @click="openPicker('category',$event)">分类 <span>{{ categoryLabel(catalog(f.book,f.operation),f.category || '') }}</span></button>
          </div>
          <div class="rule-group">
            <button type="button" class="rule-date-row" :aria-label="transfer ? '转出账户' : names[f.operation]+'账户'" @click="openPicker('account',$event)">
              {{ transfer ? '转出账户' : names[f.operation]+'账户' }} <span>{{ account?.name || (transfer ? (optionalTransfer && f.account === null ? '未指定账户' : '请选择') : '不选择账户') }}</span>
            </button>
            <button v-if="transfer" type="button" class="rule-date-row" aria-label="转入账户" @click="openPicker('to',$event)">转入账户 <span>{{ destinationAccount?.name || (optionalTransfer && f.to === null ? '未指定账户' : '请选择') }}</span></button>
            <div v-if="transfer && f.account && f.to" class="rule-direction">{{ draftTransferTitle(f.account,f.to) }}</div>
            <button type="button" class="rule-date-row" aria-label="账单金额" aria-haspopup="dialog" @click="openPicker('amount',$event)">账单金额 <span class="rule-field-summary bookkeeping-number">{{ f.amount || '未填写' }}</span></button>
            <label
              v-if="
                transfer && quoteTarget && quoteTarget !== unit
              "
              >到账金额<input required inputmode="decimal" @input="manualReceived=true" v-model="f.received"
            /><AmountCalculator v-model="f.received" @update:modelValue="manualReceived=true"/></label>
            <button type="button" class="rule-date-row" aria-label="账单币种" aria-haspopup="dialog" @click="openPicker('currency',$event)">账单币种 <span class="rule-field-summary">{{ unit ? describe(unit).name + ' (' + unit + ')' : '未填写' }}</span></button>
          </div>
          <div class="rule-group">
            <button type="button" class="rule-date-row" aria-label="账单备注" aria-haspopup="dialog" @click="openPicker('note',$event)">账单备注 <span class="rule-field-summary">{{ f.note || '未填写' }}</span></button>
            <label>是否报销<input type="checkbox" v-model="f.reimbursable"
              :disabled="f.operation !== 'expense' || !s.settings.claims"
            /></label>
            <label
              >不计收支<input type="checkbox" v-model="f.excludeStats" /></label
            ><label
              >不计预算<input type="checkbox" v-model="f.excludeBudget"
            /></label>
          </div>
          <div class="rule-group">
            <button type="button" :disabled="!tagCatalog(f.book).enabled" class="rule-date-row rule-tag-row" aria-label="标签" aria-describedby="rule-tag-summary" aria-haspopup="dialog" @click="openPicker('tags',$event)">
              标签 <span id="rule-tag-summary">{{ f.tags.join("、") || "点此选择" }}</span>
            </button>
          </div>
        </div>
        <div>
          <h3>执行条件</h3>
          <div class="rule-group">
            <button type="button" class="rule-date-row" aria-label="开始时间" @click="openPicker('start',$event)">
              <span class="rule-count-label">开始时间<small>按 {{ f.timezone }} 执行</small></span>
              <span>{{ f.date.replaceAll('-', '/') }} {{ f.time }}</span>
            </button>
            <button type="button" class="rule-date-row" aria-label="结束时间" @click="openPicker('end',$event)">
              <span class="rule-count-label">结束时间<small>该周期最后执行时间</small></span>
              <span>{{ f.endDate ? [f.endDate,f.endTime || '全天'].join(' ') : '永不结束' }}</span></button>
            <button type="button" class="rule-date-row rule-count-row" aria-label="执行次数"
              aria-describedby="count-description count-value" :disabled="!!r && !r.next" @click="openPicker('count', $event)">
              <span class="rule-count-label">执行次数<small id="count-description">该周期剩余执行的次数</small></span>
              <span id="count-value">{{ f.count === null ? '不限制' : f.count + '次' }}</span>
            </button>
          </div>
          <h3>重复</h3>
          <div class="rule-group">
            <template
              v-for="[key, text] in [
                ['day', '天'],
                ['week', '周'],
                ['month', '月'],
              ]"
              :key="key"
            >
              <div class="rule-period">
                <input
                  type="radio"
                  name="period"
                  :id="'period-' + key"
                  :value="key"
                  :aria-label="'每 ' + f.interval + ' ' + text"
                  v-model="f.period"
                />
                <label :for="'period-' + key">每</label>
                <input
                  v-if="f.period === key"
                  type="number"
                  min="1"
                  max="999"
                  required
                  aria-label="间隔"
                  v-model.number="f.interval"
                />
                <label v-else class="interval-value" :for="'period-' + key">{{
                  f.interval
                }}</label>
                <label :for="'period-' + key">{{ text }}</label>
                <label class="period-link" :for="'period-' + key" :aria-label="'选择每' + text"><Icon name="right" :size="19" /></label>
              </div>
              <div
                class="rule-chips"
                v-if="key === 'week' || (key === 'month' && f.period === key)"
              >
                <button
                  v-for="n in key === 'week'
                    ? [0, 1, 2, 3, 4, 5, 6]
                    : [...Array.from({ length: 31 }, (_, i) => i + 1), -1]"
                  type="button"
                  :disabled="key !== f.period"
                  :aria-pressed="
                    f[key === 'week' ? 'weekdays' : 'monthDays'].includes(n)
                  "
                  @click="toggle(key === 'week' ? 'weekdays' : 'monthDays', n)"
                >
                  {{
                    key === "week"
                      ? "日一二三四五六"[n]
                      : n === -1
                        ? "最后一天"
                        : n
                  }}
                </button>
              </div></template
            >
          </div>
        </div>
      </div>
      <p role="alert" v-if="message">{{ message }}</p>
    </form>
    <RuleAmountSheet v-if="picker === 'amount'" class="schedule-amount"
      :class="{ 'rule-pointer-focus': pointerFocus }" @keydown.capture="pointerFocus = false" :value="String(f.amount)" @confirm="f.amount=$event" @close="closePicker"/>
    <RuleCurrencySheet v-else-if="picker === 'currency'" :owner="owner" :date="f.date" :value="unit" :locked="!!(account || destinationAccount)" @confirm="f.currency=$event" @close="closePicker"/>
    <RuleNoteSheet v-else-if="picker === 'note'" :value="f.note || ''" @confirm="f.note=$event" @close="closePicker"/>
    <RuleCatalogSheet v-else-if="picker === 'book' || picker === 'category'" :mode="picker" :draft="f" :retained="retained" @select="(key,value) => f[key] = value" @close="closePicker"/>
    <EntryPicker v-else-if="picker === 'account' || picker === 'to'" recurring
      :tool="transfer ? (picker === 'to' ? '转入账户' : '转出账户') : '账户'"
      :draft="{...f, account:f[picker],currency:unit}" :other="transfer ? (picker === 'to' ? f.account : f.to) : undefined"
      :files="[]" :owner="owner" :unassigned-transfer="optionalTransfer" @apply="change => { if (picker) f[picker] = change.account }" @close="closePicker"/>
    <RuleTagSheet @changed="catalogChanged" :book="f.book" v-else-if="picker === 'tags'" :owner="owner" :tags="f.tags" :created="createdTags" @confirm="(tags, created) => { f.tags = tags; createdTags = created }" @close="closePicker" />
    <RuleCountDialog v-else-if="picker === 'count'" :count="f.count" @confirm="f.count = $event" @close="closePicker" />
    <RuleDateDialog v-else-if="picker" :mode="picker" :start="f.date" :clock="f.time" :end="f.endDate" :end-clock="f.endTime" :timezone="f.timezone" @close="closePicker" @confirm="applyDate" />
  </dialog>
</template>
