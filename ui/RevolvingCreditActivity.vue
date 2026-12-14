<script setup lang="ts">
import { computed, ref } from "vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import { statementCovering, statementMonth, type RevolvingStatement } from "./revolvingCredit";
import type { Row } from "./store";

type Posting = { event: Row; delta: number; balance: number };
type Group = { statement?: RevolvingStatement; date: string; days: Map<string, Posting[]>; incoming: number; outgoing: number };
const props = defineProps<{
  flows: Record<string, Posting[]>;
  statements?: Record<string, RevolvingStatement>;
  money: (n: number) => string;
  fallbackRange: (day: string) => string;
  dayHeading: (day: string) => string;
  posting: (row: Posting) => InstanceType<typeof AccountPostingRow>["$props"];
}>();
const emit = defineEmits<{ transaction: [id: number, trigger: HTMLButtonElement] }>();
const groups = computed(() => {
  const periods = Object.values(props.statements ?? {}).sort((a, b) => a.start.localeCompare(b.start));
  const result = new Map<string, Group>();
  // The shared detail already computes balance and visibility on the original
  // postings. Re-bucket only the displayed rows; amounts come from the server.
  for (const [month, rows] of Object.entries(props.flows)) {
    for (const row of rows) {
      const date = row.event.date;
      const statement = statementCovering(periods, date);
      const key = statement?.statementDate ?? month;
      let group = result.get(key);
      if (!group) {
        group = { statement, date, days: new Map(), incoming: 0, outgoing: 0 };
        result.set(key, group);
      }
      let day = group.days.get(date);
      if (!day) { day = []; group.days.set(date, day); }
      day.push(row);
      group.incoming += Math.max(0, row.delta);
      group.outgoing -= Math.min(0, row.delta);
    }
  }
  return result;
});
const expanded = ref(new Map<string, boolean>());
const isOpen = (key: string, index: number) => expanded.value.get(key) ?? index === 0;
function toggle(key: string, index: number, event: Event) {
  const {open} = event.currentTarget as HTMLDetailsElement;
  if (open !== isOpen(key, index)) expanded.value.set(key, open);
}
</script>

<template>
  <p v-if="!groups.size" class="revolving-empty" role="status">暂无交易</p>
  <details v-for="([key, group], index) in groups" :key="key" class="revolving-period"
    :data-statement-date="group.statement?.statementDate" :open="isOpen(key, index)" @toggle="toggle(key, index, $event)">
    <summary class="revolving-period-heading">
      <span><strong>{{ statementMonth(key) }}{{ group.statement ? '账单' : '' }}</strong>
        <small>{{ group.statement ? `${group.statement.start} 至 ${group.statement.end}` : fallbackRange(group.date) }}</small>
      </span>
      <span class="revolving-period-totals">
        <span v-if="group.statement">账单金额 {{ money(group.statement.total) }}</span>
        <span>流出 {{ money(group.outgoing) }}</span>
        <span>流入 {{ money(group.incoming) }}</span>
      </span>
    </summary>
    <details v-for="[date, postings] in group.days" :key="date" class="revolving-posting-day" open>
      <summary>{{ dayHeading(date) }}</summary>
      <AccountPostingRow v-for="row in postings" :key="row.event.id" v-bind="posting(row)"
        @transaction="(id, trigger) => emit('transaction', id, trigger)" />
    </details>
  </details>
</template>

<style scoped>
.revolving-period { margin-block: 0 10px; background: var(--card); border-radius: 17px; }
.revolving-period-heading { padding: 12px 14px; overflow-wrap: anywhere; }
.revolving-period-heading > span:first-of-type { display: inline-grid; gap: 3px; vertical-align: middle; }
.revolving-period-heading small, .revolving-posting-day > summary { color: var(--muted); font-size: 11px; }
.revolving-period-totals { display: grid; gap: 2px; padding-top: 4px; text-align: end; font-size: 12px; }
.revolving-posting-day { margin: 0; padding: 5px 14px; border-top: 1px solid var(--line); }
.revolving-posting-day > summary { padding-block: 4px; }
.revolving-empty { margin: 30px 0; color: var(--muted); text-align: center; }
</style>