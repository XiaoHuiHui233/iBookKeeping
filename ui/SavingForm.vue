<script setup lang="ts">
import AmountCalculator from "./AmountCalculator.vue";
import { currencyLabel } from "./currencyCatalog";
import { computed } from "vue";
import Icon from "./Icon.vue";
import { s, type Row, currencies } from "./store";
const { f } = defineProps<{ f: Row }>();
const cadence = computed(
  () => ({ day: "天", week: "周", month: "月" })[String(f.period)],
);
const accounts = computed(() =>
  s.accounts.filter((a) => a.currency === f.currency),
);
</script>
<template>
  <div class="saving-fields" :data-kind="f.kind">
    <div class="plan-name">
      <span class="plan-icon"
        ><b v-if="f.kind.includes('-')">{{ f.kind.split("-")[0] }}</b
        ><Icon v-else :name="f.kind === 'fixed' ? 'calendar' : 'drop'"
      /></span>
      <input
        aria-label="计划名称"
        placeholder="计划名称"
        v-model="f.name"
        required
      />
    </div>
    <div class="plan-group">
      <label>开始时间<input type="date" v-model="f.date" required /></label>
      <label v-if="f.kind === 'flexible'"
        >结束时间<input type="date" v-model="f.end" :min="f.date" required
      /></label>
      <label v-else
        ><span>起始金额<small>计划开始前已存的金额</small></span
        ><input
          type="number" inputmode="decimal"
          min="0"
          step=".01"
          v-model="f.initial"
          required
        /><AmountCalculator v-model="f.initial"/>{{ f.currency }}</label
      >
    </div>
    <template v-if="f.kind === 'flexible'">
      <div class="plan-group">
        <label
          >起始金额<input
            type="number" inputmode="decimal"
            min="0"
            step=".01"
            v-model="f.initial"
            required
          /><AmountCalculator v-model="f.initial"/>{{ f.currency }}</label
        >
      </div>
      <div class="plan-group">
        <label
          >目标金额<input
            type="number" inputmode="decimal"
            min=".01"
            step=".01"
            v-model="f.target"
            required
          /><AmountCalculator v-model="f.target"/>{{ f.currency }}</label
        >
      </div>
    </template>
    <div v-else class="plan-group">
      <label v-if="f.kind === 'fixed'"
        >计划周期<select v-model="f.period">
          <option value="day">每天</option>
          <option value="week">每周</option>
          <option value="month">每月</option>
        </select></label
      >
      <label
        >{{ f.kind === "fixed" ? "每" + cadence + "存钱" : "首期金额"
        }}<input
          type="number" inputmode="decimal"
          min=".01"
          step=".01"
          v-model="f.amount"
          required
        /><AmountCalculator v-model="f.amount"/>{{ f.currency }}</label
      >
      <label v-if="f.kind === 'fixed'"
        >持续时长<input
          type="number"
          min="1"
          max="1200"
          v-model="f.count"
          required
        />{{ cadence }}</label
      >
      <label v-else
        >递增金额<input
          type="number" inputmode="decimal"
          min="0"
          step=".01"
          :value="f.increment ?? f.amount"
          @input="f.increment = ($event.target as HTMLInputElement).value"
          required
        /><AmountCalculator :model-value="f.increment ?? f.amount" @update:modelValue="f.increment=$event"/>{{ f.currency }}</label
      >
    </div>
    <div class="plan-group">
      <label
        >货币单位<select v-model="f.currency">
          <option v-for="c in currencies" :key="c" :value="c">{{ currencyLabel(c) }}</option>
        </select></label
      >
      <template v-if="f.kind !== 'flexible'">
        <label
          >打卡后记录转账<input type="checkbox" v-model="f.recordTransfer"
        /></label>
        <template v-if="f.recordTransfer">
          <label
            >转出账户<select required v-model="f.account">
              <option v-for="a in accounts" :value="a.id">{{ a.name }}</option>
            </select></label
          >
          <label
            >转入账户<select required v-model="f.to">
              <option
                v-for="a in accounts.filter((a) => a.id !== f.account)"
                :value="a.id"
              >
                {{ a.name }}
              </option>
            </select></label
          >
        </template>
      </template>
    </div>
  </div>
</template>
<style scoped>
.saving-fields {
  display: grid;
  gap: 16px;
}
.saving-fields[data-kind="fixed"] {
  gap: 18px;
}
.saving-fields[data-kind="flexible"] {
  gap: 20px;
}
.saving-fields[data-kind$="-week"],
.saving-fields[data-kind$="-day"] {
  gap: 20px;
}
.plan-name {
  display: flex;
  gap: 12px;
  height: 56px;
}
.plan-icon,
.plan-name input,
.plan-group {
  border-radius: 15px;
  background: var(--card);
}
.plan-icon {
  width: 56px;
  display: grid;
  place-items: center;
  color: var(--blue);
}
.plan-name input {
  flex: 1;
  min-width: 0;
}
.plan-group {
  padding: 0 15px;
}
.plan-group label {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 52px;
}
.plan-group label + label {
  border-top: 1px solid var(--line);
}
.plan-group label:has(small) {
  height: 66px;
}
.plan-group input,
.plan-group select {
  margin-left: auto;
  min-width: 0;
  max-width: 42%;
  text-align: right;
  background: transparent;
  color: var(--muted);
  padding: 0;
}
.plan-group input[type="checkbox"] {
  appearance: none;
  width: 46px;
  height: 27px;
  min-height: 0;
  border-radius: 18px;
  background:
    radial-gradient(circle at 14px center, white 10px, transparent 11px),
    var(--line);
}
.plan-group input[type="checkbox"]:checked {
  background:
    radial-gradient(circle at 32px center, white 10px, transparent 11px),
    var(--switch);
}
</style>
