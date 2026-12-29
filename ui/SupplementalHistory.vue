<script setup lang="ts">
import LedgerCategory from "./LedgerCategory.vue";
import TransactionTags from "./TransactionTags.vue";
import { computed, ref, watch } from "vue";
import { api, s, type Row } from "./store";

const emit = defineEmits<{ open: [event: Row, trigger: HTMLElement] }>();
const labels: Record<string, string> = {
  row: "原始记录",
  leg: "来源编号",
  header: "分期表头",
  ordinal: "已记期次",
  mortgage: "贷款与调期",
  payment: "历史还款",
  recast: "缩期复核",
  projection: "剩余月度模拟",
  card: "未入账分期汇总",
};
const kind = ref("row"),
  page = ref(1),
  count = ref(0),
  refs = ref<string[]>([]);
const query = ref(""),
  selected = ref(""),
  item = ref<Row>(),
  message = ref("");
const links = ref<Row[]>([]);
let revision = 0;
watch(
  [kind, page],
  async () => {
    const token = ++revision;
    refs.value = [];
    item.value = undefined;
    selected.value = "";
    message.value = "";
    count.value = 0;
    try {
      const result = await api(`history/${kind.value}?page=${page.value}`);
      if (token === revision) {
        refs.value = result.references;
        count.value = result.count;
      }
    } catch (e) {
      if (token === revision) message.value = String(e);
    }
  },
  { immediate: true },
);
async function detail(id: string) {
  if (!/^[\d-]+$/.test(id)) {
    message.value = "请输入记录编号";
    return;
  }
  const token = ++revision;
  message.value = "";
  item.value = undefined;
  try {
    const result = await api(`history/${kind.value}/${id}`);
    if (token === revision) {
      selected.value = id;
      item.value = result.data;
      links.value = result.links || [];
    }
  } catch (e) {
    if (token === revision) message.value = String(e);
  }
}
const events = computed(() => {
  const ids = new Set(links.value.map((link) => link.event_id));
  return s.events.filter((e) => ids.has(e.id));
});
const fields: Record<string, string> = {
  date: "日期",
  source_status: "原状态",
  source_amount: "原金额",
  currency: "币种",
  refund: "原退款",
  discount: "原优惠",
  fee: "原手续费",
  source_ids: "来源编号",
  disposition: "归档状态",
  amendments: "贷款与调期记录",
  payments: "实还笔数",
  approved_statistical_receipt_row: "已核对的收款行",
  month: "模拟月份",
  principal_minor: "本金（分）",
  interest_minor: "利息（分）",
  payment_minor: "还款额（分）",
  closing_principal_minor: "剩余本金（分）",
  firefly_journal: "原 Firefly 日记账编号",
  candidates: "候选扣款记录（未确认关联）",
  plan_only_remaining_interest_minor: "来源计划剩余利息（分）",
};
function display(v: unknown) {
  if (v === "history_only") return "仅历史凭证，无独立入账";
  if (v === "posted") return "已有账本记录";
  return v == null || v === ""
    ? "—"
    : typeof v === "object"
      ? JSON.stringify(v, null, 2)
      : String(v);
}
</script>
<template>
  <section>
    <p>只读历史凭证。候选分期和月度模拟均不会生成扣款。</p>
    <label
      >档案类型
      <select
        v-model="kind"
        @change="
          page = 1;
          query = '';
        "
      >
        <option v-for="(label, key) in labels" :value="key">{{ label }}</option>
      </select></label
    >
    <form @submit.prevent="detail(query.trim())">
      <label>记录编号 <input v-model="query" required /></label
      ><button>查看详情</button>
    </form>
    <p role="status">{{ message || "共 " + count + " 条" }}</p>
    <div class="toolbar">
      <button v-for="id in refs" :key="id" @click="detail(id)">{{ id }}</button>
    </div>
    <div class="toolbar">
      <button :disabled="page <= 1" @click="page--">上一页</button>第
      {{ page }} 页<button :disabled="page * 40 >= count" @click="page++">
        下一页
      </button>
    </div>
    <article v-if="item">
      <h2>{{ labels[kind] }} · {{ selected }}</h2>
      <dl>
        <template v-for="(value, key) in item" :key="key"
          ><dt>{{ fields[String(key)] || key }}</dt>
          <dd>{{ display(value) }}</dd></template
        >
      </dl>
      <p v-for="link in links" :key="link.source_id">
        来源 {{ link.source_id }} · 账本 {{ link.event_id ?? "无当前流水" }} · Firefly
        {{ link.firefly_journal ?? "无独立日记账" }}
      </p>
      <button
        v-for="event in events"
        :key="event.id"
        aria-haspopup="dialog" @click="emit('open', event, $event.currentTarget as HTMLElement)"
      >
        <LedgerCategory :event="event"><TransactionTags :event="event" /></LedgerCategory> 查看账本记录
      </button>
    </article>
  </section>
</template>
<style scoped>
dd {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0 0 0.7rem;
}
dt {
  font-weight: 600;
}
</style>
<style scoped>
section {
  background: var(--card, #1c1c1c);
  color: var(--text, #eee);
  border: 0;
  padding: 16px;
  border-radius: 20px;
}
section > p,
dt {
  color: var(--muted, #999);
  font-size: 14px;
}
label,
form {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
form label {
  flex: 1;
  min-width: 0;
}
label input,
label select {
  width: auto;
  min-width: 0;
  flex: 1;
  text-align: right;
  margin: 0;
}
input,
select,
button {
  background: var(--cell, #232323);
  color: inherit;
  border: 0;
}
button {
  color: var(--blue, #55b0f9);
}
article {
  border-top: 1px solid var(--line, #292929);
  padding-top: 12px;
}
</style>
