<script setup lang="ts">
import { computed, ref } from "vue";
import AccountPostingRow from "./AccountPostingRow.vue";
import CreditActivityPeriod from "./CreditActivityPeriod.vue";
import { groupPeriods, type CreditActivityRow } from "./creditGroupDetail";
import type { RevolvingStatement, CreditMinor } from "./revolvingCredit";

const props = defineProps<{
  rows: CreditActivityRow[]; asOf: string; statements?: Record<string, RevolvingStatement>;
  money: (n: CreditMinor | bigint | undefined) => string;
  blocked?: boolean; chronological?: boolean;
}>();
const emit = defineEmits<{ transaction: [id: number, trigger: HTMLButtonElement] }>();
const groups = computed(() => groupPeriods(props.rows, props.statements, props.chronological));
const expanded = ref(new Map<string, boolean>());

function bill(statement?: RevolvingStatement) {
  if (!statement) return {text: props.chronological ? "—" : "未核对", issued: false};
  const issued = statement.statementDate <= props.asOf;
  return {text: issued ? props.money(statement.total) : "未出账", issued};
}
</script>

<template>
  <p v-if="!groups.length" class="revolving-empty" role="status">暂无交易</p>
  <div v-else class="revolving-activity">
    <CreditActivityPeriod v-for="(group, index) in groups" :key="group.key" :period="group.key"
      :statement-date="group.statement?.statementDate" :range="group.statement ? [group.statement.start, group.statement.end] : undefined"
      :bill="bill(group.statement)" :open="expanded.get(group.key) ?? index === 0" :days="group.days"
      :incoming="group.incoming" :outgoing="group.outgoing" :format="money" @toggle="expanded.set(group.key, $event)">
      <template #day="{date}">
        <AccountPostingRow v-for="row in group.days.find(day => day.date === date)?.rows" :key="row.event.id"
          v-bind="row.posting" :disabled="blocked || row.posting.disabled"
          @transaction="(id, trigger) => emit('transaction', id, trigger)" />
      </template>
    </CreditActivityPeriod>
  </div>
</template>

<style scoped>
.revolving-activity { display: grid; gap: 15px; }
.revolving-empty { margin: 30px 0; color: var(--muted); text-align: center; }
</style>
