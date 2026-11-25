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
  details: [Row];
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
    :class="{ 'category-day': categoryEvents }"
  >
    <button
      v-if="categoryEvents"
      class="date-heading"
      :aria-expanded="!closed.has(key)"
      @click="closed.has(key) ? closed.delete(key) : closed.add(key)"
    >
      {{
        field === "time"
          ? key.slice(5).replace("-", "/") + " " + weekday.format(new Date(key))
          : key
      }}
      <span
        ><small v-for="[code, total] in group.totals" :key="code"
          >{{ fmt(total, code) }} {{ code }} </small
        >⌄</span
      >
    </button>
    <h3 v-else>
      {{ field === "time" ? key + " " + weekday.format(new Date(key)) : key }}
    </h3>
    <small
      v-if="!categoryEvents"
      v-for="[code, total] in group.totals"
      :key="code"
      >合计 {{ fmt(total) }} {{ code }}
    </small>
    <div v-if="!categoryEvents || !closed.has(key)" class="transaction-list">
      <LedgerRow
        v-for="row in group.rows"
        :key="row.id"
        :event="row"
        :active="openId === row.id"
        :show-tags="!!categoryEvents"
        :show-date-and-currency="!categoryEvents"
        @details="$emit('details', row)"
        @reveal="openId = $event ? row.id : undefined"
        @action="$emit('action', $event, row)"
      />
    </div>
  </section>
</template>

<style scoped>
.category-day {
  padding: 0;
  background: none;
}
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
</style>
