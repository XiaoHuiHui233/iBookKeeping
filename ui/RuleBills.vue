<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import RuleBillSortMenu from "./RuleBillSortMenu.vue";
import Icon from "./Icon.vue";
import LedgerRow from "./LedgerRow.vue";
import { fmt, s, type Row } from "./store";
const props = defineProps<{
  rule?: Row;
  categoryEvents?: Row[];
  tools?: HTMLElement;
}>();
defineEmits<{
  details: [Row, HTMLElement?];
  action: ["refund" | "correct" | "deleteEntry", Row];
}>();
const openId = ref<number>();
const trigger = ref<HTMLButtonElement>();
const menuOpen = ref(false);
const field = ref<"time" | "amount">("time");
const direction = ref<"asc" | "desc">("desc");
async function closeMenu() {
  menuOpen.value = false;
  await nextTick();
  trigger.value?.focus();
}
function compareTime(a: Row, b: Row) {
  return (
    a.date.localeCompare(b.date) ||
    (a.time || "").localeCompare(b.time || "") ||
    a.id - b.id
  );
}
function signedAmount(row: Row): number {
  if (row.kind === "transfer" && row.missingTransferSide === "both") return 0;
  return row.postings[0]?.[1] ?? row.income - row.expense;
}
const weekday = new Intl.DateTimeFormat("zh-CN", {
  weekday: "long",
  timeZone: "UTC",
});
const groups = computed(() => {
  const rule = props.rule;
  const history = new Set(rule?.history);
  const groups = new Map<
    string,
    { rows: Row[]; totals: Map<string, number> }
  >();
  if (!rule && !props.categoryEvents) return groups;
  const rows = (
    props.categoryEvents?.slice() ??
    s.events.filter(
      (e) => e.rule === rule?.id || (e.rule == null && history.has(e.id)),
    )
  ).sort((a, b) => {
    const sign = direction.value === "asc" ? 1 : -1;
    if (field.value === "time") return sign * compareTime(a, b);
    return (
      a.currency.localeCompare(b.currency) ||
      sign * (Math.abs(signedAmount(a)) - Math.abs(signedAmount(b))) ||
      compareTime(b, a)
    );
  });
  for (const row of rows) {
    const key = field.value === "time" ? row.date : row.currency;
    const group = groups.get(key) ?? {
      rows: [] as Row[],
      totals: new Map<string, number>(),
    };
    group.rows.push(row);
    if (field.value === "time") {
      group.totals.set(
        row.currency,
        (group.totals.get(row.currency) ?? 0) + signedAmount(row),
      );
    }
    groups.set(key, group);
  }
  return groups;
});
const showYear = computed(() => {
  if (field.value !== "time") return false;
  const firstYear = groups.value.keys().next().value?.slice(0, 4);
  for (const date of groups.value.keys()) {
    if (date.slice(0, 4) !== firstYear) return true;
  }
  return false;
});
const closed = ref(new Set<string>());
</script>
<template>
  <Teleport defer :to="tools || '#rule-bills-tools'">
    <button
      ref="trigger"
      class="round"
      aria-label="账单排序"
      aria-haspopup="dialog"
      :aria-expanded="menuOpen"
      @click="menuOpen = true"
    >
      <Icon name="more" />
    </button>
    <RuleBillSortMenu
      v-if="menuOpen && trigger"
      :anchor="trigger"
      :field="field"
      :direction="direction"
      @select="
        (f, d) => {
          field = f;
          direction = d;
        }
      "
      @close="closeMenu"
    />
  </Teleport>
  <p v-if="!groups.size">暂无已入账账单</p>
  <section
    v-for="[key, group] in groups"
    :key="key"
    :class="categoryEvents ? 'category-day' : 'rule-day'"
  >
    <button
      class="date-heading"
      :aria-expanded="!closed.has(key)"
      @click="closed.has(key) ? closed.delete(key) : closed.add(key)"
    >
      <span :title="key">{{
        field === "time"
          ? key.slice(showYear ? 0 : 5).replaceAll("-", "/") + " " + weekday.format(new Date(key))
          : key
      }}</span>
      <span
        ><small v-for="[code, total] in group.totals" :key="code"
          >{{ (categoryEvents ? "" : "合计 ") + fmt(total, code) + " " + code }} </small
        >⌄</span
      >
    </button>
    <div v-if="!closed.has(key)" class="transaction-list">
      <LedgerRow
        v-for="row in group.rows"
        :key="row.id"
        :event="row"
        :active="openId === row.id"
        :show-currency="!!categoryEvents"
        :show-date-and-currency="!categoryEvents"
        @details="$emit('details', row, $event)"
        @reveal="openId = $event ? row.id : undefined"
        @action="$emit('action', $event, row)"
      />
    </div>
  </section>
</template>

<style scoped>
.rule-day,
.category-day {
  padding: 0;
  background: none;
}
.rule-day .transaction-list,
.category-day .transaction-list {
  background: var(--card);
  padding: 0 12px;
  border-radius: 24px;
}
.date-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 8px 0;
  background: none;
  color: var(--muted);
  font-weight: 600;
}
.date-heading span {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.rule-day {
  margin: 0 0 17px;
}
.rule-day .date-heading {
  font-size: 12px;
  font-weight: 400;
  min-height: 38px;
  padding: 6px 0;
  text-align: left;
}
.rule-day .date-heading span:last-child { justify-content: end; }
.rule-day .transaction-list {
  padding: 0 16px;
  overflow: hidden;
}
.rule-day :deep(.row) { min-height: 84px; align-items: flex-start; padding-block: 10px; }
.rule-day :deep(.amount) { font-size: 15px; font-weight: 400; }
</style>
