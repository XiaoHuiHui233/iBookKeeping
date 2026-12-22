<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import Icon from "./Icon.vue";
import { randomUUID } from "./uuid";
import { mortgageRepaymentCalendar } from "./loanPlan";
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import {
  multiBookEnabled,
  acct,
  api,
  book,
  currency,
  fmt,
  s,
  today,
  write,
  type Row,
} from "./store";

const props = defineProps<{asOf?: string}>();
const loaded = ref(false);
onMounted(async () => {
  try {
    const state = await api("state");
    Object.assign(s, { mortgages: state.mortgages || [] });
    loaded.value = true;
  } catch (e) {
    message.value = String(e);
  }
});
const plans = computed(() =>
  ((s as typeof s & { mortgages?: Row[] }).mortgages || []).filter(
    (m) => m.book === book.value && m.currency === currency.value,
  ),
);
const isDebt = (a: Row) => ["借入", "信贷"].includes(a.kind);
const debts = computed(() =>
  s.accounts.filter((a) => isDebt(a) && a.currency === currency.value),
);
const assets = computed(() =>
  s.accounts.filter((a) => !isDebt(a) && a.currency === currency.value),
);
const selected = ref(0);
const plan = computed(
  () => plans.value.find((m) => m.id === selected.value) || plans.value[0],
);
watch(
  plans,
  (list) => {
    if (!list.some((m) => m.id === selected.value))
      selected.value = list[0]?.id || 0;
  },
  { immediate: true },
);
const next = computed(() => plan.value?.rows[0]);
const calendar = computed(() => plan.value && mortgageRepaymentCalendar(plan.value, props.asOf ?? today()));
const mode = ref(""),
  busy = ref(false),
  message = ref("");
const f = reactive<Row>({});
let key: string;
let previous = "";
watch([book, currency, selected], () => {
  mode.value = "";
  message.value = "";
});
const formTitles: Record<string, string> = {
  mortgageCreate: "建立贷款期表",
  mortgagePay: "登记本期还款",
  mortgagePrepay: "提前还本金",
  mortgageReprice: "调整利率",
};
const loanForm = ref<HTMLFormElement>();
let opener: HTMLElement | null;
watch(mode, async (value) => {
  await nextTick();
  if (value) loanForm.value?.querySelector("button")?.focus();
  else opener?.focus();
});
function trap(event: KeyboardEvent) {
  const controls = Array.from(
    loanForm.value?.querySelectorAll<HTMLElement>(
      "button:not(:disabled),input,select",
    ) || [],
  );
  const first = controls[0],
    last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  }
  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
function open(action: string) {
  opener = document.activeElement as HTMLElement;
  mode.value = action;
  message.value = "";
  for (const k of Object.keys(f)) delete f[k];
  Object.assign(
    f,
    action === "mortgageCreate"
      ? {
          book: book.value,
          name: "",
          date: today(),
          firstDue: today(),
          amount: "",
          rate: "",
          count: 240,
          method: "annuity",
          opening: "existing",
          liability: debts.value[0]?.id,
        }
      : {
          id: plan.value?.id,
          version: plan.value?.version,
          due: next.value?.date,
          date: action === "mortgageReprice" ? next.value?.date : today(),
          account: assets.value[0]?.id,
          amount: "",
          strategy: "shorten",
          rate: plan.value?.rate,
        },
  );
  previous = "";
}
async function save() {
  if (busy.value) return;
  busy.value = true;
  const data = { ...f };
  const signature = JSON.stringify([mode.value, data]);
  if (signature !== previous) {
    key = randomUUID();
    previous = signature;
  }
  try {
    await write(mode.value, data, key);
    if (mode.value === "mortgageCreate")
      selected.value = plans.value.at(-1)?.id || 0;
    mode.value = "";
    message.value = "已保存";
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="mortgages">
    <p v-if="!loaded" role="status">{{ message || "正在读取房贷…" }}</p>
    <template v-else>
      <div class="toolbar">
        <label v-if="multiBookEnabled"
          >账本<select v-model="book">
            <option v-for="b in s.books" :value="b.id">{{ b.name }}</option>
          </select></label
        >
        <button @click="open('mortgageCreate')">新增房贷</button>
      </div>
      <p v-if="message" role="status">{{ message }}</p>
      <Teleport to="body" v-if="mode">
        <div
          class="loan-window"
          role="dialog"
          aria-modal="true"
          aria-labelledby="loan-title"
          @keydown.esc.stop.prevent="mode = ''"
          @keydown.tab="trap"
        >
          <form ref="loanForm" @submit.prevent="save">
            <header>
              <button aria-label="返回" type="button" @click="mode = ''">
                <Icon name="back" />
              </button>
              <h2 id="loan-title">{{ formTitles[mode] }}</h2>
              <button
                :disabled="busy"
                :aria-label="
                  mode === 'mortgageCreate'
                    ? '建立期表'
                    : mode === 'mortgageReprice'
                      ? '确认调整'
                      : '确认入账'
                "
              >
                <Icon name="check" />
              </button>
            </header>
            <div class="loan-fields">
              <template v-if="mode === 'mortgageCreate'">
                <label
                  >贷款名称<input
                    v-model.trim="f.name"
                    required
                    maxlength="120"
                /></label>
                <label
                  >专用负债账户<select v-model="f.liability" required>
                    <option v-for="a in debts" :value="a.id">
                      {{ a.name }} · {{ fmt(a.balance) }}
                    </option>
                  </select></label
                >
                <p v-if="!debts.length">
                  请先在资产页添加本币种的借入或信贷账户。
                </p>
                <label
                  >本金来源<select v-model="f.opening">
                    <option value="existing">关联已有负债余额</option>
                    <option value="new">在零余额账户登记欠款</option>
                  </select></label
                >
                <label
                  >起始本金（{{ currency }}）<input
                    v-model="f.amount"
                    required
                    inputmode="decimal"
                /><AmountCalculator v-model="f.amount"/></label>
                <label
                  >贷款开始日期<input v-model="f.date" type="date" required
                /></label>
                <label
                  >首期还款日期<input
                    v-model="f.firstDue"
                    :min="f.date"
                    type="date"
                    required
                /></label>
                <label
                  >还款方式<select v-model="f.method">
                    <option value="annuity">等额本息</option>
                    <option value="equalPrincipal">等额本金</option>
                  </select></label
                >
                <label
                  >年利率（%）<input
                    v-model="f.rate"
                    required
                    inputmode="decimal"
                /><AmountCalculator v-model="f.rate" rate="percent"/></label>
                <label
                  >期数（月）<input
                    v-model="f.count"
                    required
                    type="number"
                    min="1"
                    max="600"
                /></label> </template
              ><template v-else-if="plan && next">
                <template v-if="mode === 'mortgageReprice'"
                  ><label
                    >调息登记日期<input
                      type="date"
                      v-model="f.date"
                      :min="plan.lastDate"
                      :max="next.date"
                      required /></label
                  ><label
                    >从 {{ next.date }} 起的新年利率（%）<input
                      v-model="f.rate"
                      inputmode="decimal"
                      required /><AmountCalculator v-model="f.rate" rate="percent"/></label
                ></template>
                <template v-else
                  ><label
                    >实际还款日期<input
                      type="date"
                      v-model="f.date"
                      :min="plan.lastDate"
                      required
                  /></label>
                  <label
                    >付款账户<select v-model="f.account" required>
                      <option v-for="a in assets" :value="a.id">
                        {{ a.name }}
                      </option>
                    </select></label
                  >
                  <template v-if="mode === 'mortgagePrepay'"
                    ><label
                      >提前归还本金<input
                        v-model="f.amount"
                        inputmode="decimal"
                        required
                    /><AmountCalculator v-model="f.amount"/></label>
                    <label
                      >重算方式<select v-model="f.strategy">
                        <option value="shorten">
                          维持每期还款标准，缩短期限
                        </option>
                        <option value="lower">保留剩余期限，降低月供</option>
                      </select></label
                    ></template
                  ></template
                >
              </template>
            </div>
            <p v-if="message" role="status">{{ message }}</p>
          </form>
        </div>
      </Teleport>
      <template v-if="plan">
        <label
          >查看贷款<select v-model="selected">
            <option v-for="m in plans" :value="m.id">{{ m.name }}</option>
          </select></label
        >
        <article class="hero">
          <small>{{ acct(plan.liability) }} · 剩余本金（{{ currency }}）</small
          ><strong>{{ fmt(plan.remaining) }}</strong>
          <div>
            {{ plan.method === "annuity" ? "等额本息" : "等额本金" }} · 年利率
            {{ plan.rate }}% · 已还本金
            {{ fmt(plan.original - plan.remaining) }}
          </div>
        </article>
        <section v-if="next">
          <h2>第 {{ next.number }} 期应还</h2>
          <p>
            应还 {{ fmt(next.principal + next.interest) }}（本金
            {{ fmt(next.principal) }}，利息 {{ fmt(next.interest) }}）
          </p>
          <p v-if="calendar" :title="calendar.title">{{ calendar.text }}</p>
          <div class="toolbar">
            <button @click="open('mortgagePay')">登记本期还款</button
            ><button @click="open('mortgagePrepay')">提前还本金</button
            ><button @click="open('mortgageReprice')">调整利率</button>
          </div>
        </section>
        <p v-else>贷款已结清</p>
        <details>
          <summary>剩余期表（{{ plan.rows.length }} 期）</summary>
          <div v-for="r in plan.rows" :key="r.number" class="period">
            <b>第 {{ r.number }} 期 · {{ r.date }}</b
            ><span
              >应还 {{ fmt(r.principal + r.interest) }} · 期后本金
              {{ fmt(r.balance) }}</span
            ><small
              >本金 {{ fmt(r.principal) }}　利息 {{ fmt(r.interest) }}</small
            >
          </div>
        </details>
        <details>
          <summary>已还与调息记录（{{ plan.history.length }} 笔）</summary>
          <div class="period" v-for="(h, i) in plan.history" :key="i">
            <template v-if="h.kind === 'reprice'"
              >{{ h.due }} 起调息 · {{ h.before }}% → {{ h.rate }}%</template
            >
            <template v-else
              ><b
                >{{ h.date }} ·
                {{
                  h.kind === "prepay"
                    ? "提前还本金"
                    : "第 " + h.number + " 期还款"
                }}</b
              ><span
                >本金 {{ fmt(h.principal) }}　利息 {{ fmt(h.interest) }}</span
              ><small
                >还款后本金 {{ fmt(h.balance) }} · 流水 #{{ h.event }}</small
              ></template
            >
          </div>
        </details>
      </template>
      <p v-else>本账本在 {{ currency }} 下暂无房贷。</p>
    </template>
  </div>
</template>
<style scoped>
.mortgages {
  color: var(--text, #eee);
}
.mortgages form,
.mortgages section,
.mortgages details,
.mortgages .hero {
  background: var(--card, #1c1c1c);
  color: inherit;
  border: 0;
  border-radius: 20px;
  padding: 16px;
  margin: 14px 0;
}
.mortgages label,
.period {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
  border-bottom: 1px solid var(--line, #292929);
  padding: 7px 0;
  margin: 0;
  min-height: 48px;
}
.mortgages label input,
.mortgages label select {
  min-width: 0;
  width: 45%;
  margin: 0;
  background: transparent;
  border: 0;
  color: inherit;
  text-align: right;
}
.mortgages select option {
  background: var(--cell, #232323);
}
.period {
  flex-wrap: wrap;
}
.period small,
.hero small {
  color: var(--muted, #999);
}
.mortgages button {
  border: 0;
  background: var(--cell, #232323);
  color: var(--blue, #55b0f9);
  border-radius: 12px;
}
.mortgages .primary {
  background: var(--blue, #3f8ef7);
  color: light-dark(var(--text), white);
  margin: 12px 8px 0 0;
}
summary {
  cursor: pointer;
}

.loan-window {
  position: fixed;
  inset: 0;
  z-index: 100;
  overflow: auto;
  overscroll-behavior: contain;
  color-scheme: inherit;
  background: var(--bg, #111);
  color: var(--text, #eee);
}
.loan-window form {
  max-width: 640px;
  margin: auto;
  padding: 0 16px 32px;
}
.loan-window header {
  position: sticky;
  top: 0;
  padding: 14px 0;
  background: var(--bg, #111);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.loan-window h2 {
  font-size: 17px;
  margin: 0;
}
.loan-window header button {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  min-height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--cell, #232323);
  color: inherit;
}
.loan-window header button:last-child {
  background: var(--blue, #3f8ef7);
  color: light-dark(var(--text), white);
}
.loan-fields {
  background: var(--card, #1c1c1c);
  padding: 0 15px;
  border-radius: 20px;
  margin-top: 12px;
}
.loan-fields label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 52px;
  border-bottom: 1px solid var(--line, #292929);
  margin: 0;
}
.loan-fields label:last-child {
  border: 0;
}
.loan-fields input,
.loan-fields select {
  flex: 1;
  min-width: 0;
  width: 0;
  margin: 0;
  background: transparent;
  border: 0;
  text-align: right;
  color: inherit;
}
.loan-fields option {
  background: var(--cell, #232323);
}
</style>
