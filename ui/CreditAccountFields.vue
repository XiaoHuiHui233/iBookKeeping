<script setup lang="ts">
import { computed } from "vue";
import type { Row } from "./store";

const props = defineProps<{profile: "revolving" | "loan"; fields: Row; amount: string}>();
const emit = defineEmits<{ amount: [event: Event] }>();
const days = Array.from({length: 31}, (_, i) => i + 1);
const methods = ["等额本息", "等额本金"];
const legacyMethod = computed(() => props.fields.repaymentMethod && !methods.includes(props.fields.repaymentMethod)
  ? props.fields.repaymentMethod : undefined);
const value = (event: Event) => (event.target as HTMLInputElement).value;
function optionalNumber(key: string, event: Event) {
  const raw = value(event);
  props.fields[key] = raw === "" ? undefined : Number(raw);
}
function statementMode(event: Event) {
  const mode = value(event);
  props.fields.statementMode = mode === "monthEnd" ? mode : undefined;
  if (mode === "monthEnd") props.fields.statementDay = undefined;
}
function repaymentMode(event: Event) {
  const mode = value(event);
  props.fields.repaymentMode = mode === "afterStatement" ? mode : undefined;
  if (mode === "afterStatement") props.fields.repaymentDay = undefined;
  else props.fields.repaymentOffsetDays = undefined;
}
</script>

<template>
  <section :data-credit-fields="profile" aria-label="账户还款配置">
    <slot name="balance" />
    <template v-if="profile === 'revolving'">
      <button type="button" @click="emit('amount', $event)">总额度<span class="tail arrow" :class="{muted: !amount}">{{ amount || '未设置' }}</span></button>
      <label>账单日<select aria-label="账单日" :value="fields.statementMode ?? 'fixed'" @change="statementMode">
        <option value="fixed">每月固定日</option><option value="monthEnd">每月最后一天</option>
      </select></label>
      <label v-if="fields.statementMode !== 'monthEnd'">每月出账日<select aria-label="每月出账日" :value="fields.statementDay ?? ''" @change="optionalNumber('statementDay', $event)">
        <option value="">未设置</option><option v-for="n in days" :key="n" :value="n">{{ n }} 日</option>
      </select></label>
      <label>还款日期<select aria-label="还款日期" :value="fields.repaymentMode ?? 'fixed'" @change="repaymentMode">
        <option value="fixed">每月固定日</option><option value="afterStatement">账单日后</option>
      </select></label>
      <label v-if="fields.repaymentMode === 'afterStatement'">账单后天数<input type="number" min="0" max="366" step="1" required
        aria-label="账单后天数" :value="fields.repaymentOffsetDays ?? ''" @change="optionalNumber('repaymentOffsetDays', $event)"></label>
      <label v-else>每月还款日<select aria-label="每月还款日" :value="fields.repaymentDay ?? ''" @change="optionalNumber('repaymentDay', $event)">
        <option value="">未设置</option><option v-for="n in days" :key="n" :value="n">{{ n }} 日</option>
      </select></label>
      <label class="long-setting">出账日账单计入当期<input type="checkbox" role="switch" aria-label="出账日账单计入当期"
        :checked="fields.statementIncludesDay !== false" @change="fields.statementIncludesDay = ($event.target as HTMLInputElement).checked"></label>
    </template>
    <template v-else>
      <button type="button" @click="emit('amount', $event)">本金<span class="tail arrow" :class="{muted: !amount}">{{ amount || '未设置' }}</span></button>
      <label>年利率 (%)<input aria-label="年利率" inputmode="decimal" v-model.trim="fields.loanRate" maxlength="120" placeholder="未设置"></label>
      <label>还款方式<select aria-label="还款方式" :value="fields.repaymentMethod ?? ''" @change="fields.repaymentMethod = value($event)">
        <option value="">未设置</option><option v-if="legacyMethod" :value="legacyMethod">{{ legacyMethod }}</option>
        <option v-for="method in methods" :key="method">{{ method }}</option>
      </select></label>
      <label v-if="fields.loanTerm != null">原贷款期<input aria-label="原贷款期" v-model.trim="fields.loanTerm" maxlength="120"></label>
      <label>总期数<input type="number" min="1" max="600" step="1" aria-label="总期数"
        :value="fields.loanTotalPeriods ?? ''" @change="optionalNumber('loanTotalPeriods', $event)"></label>
      <label>已还期数<input type="number" min="0" :max="fields.loanTotalPeriods ?? 600" step="1" aria-label="已还期数"
        title="记录实际已还期数，不会创建还款流水" :value="fields.loanPaidPeriods ?? ''" @change="optionalNumber('loanPaidPeriods', $event)"></label>
      <label>首次还款日<input type="date" aria-label="首次还款日" v-model="fields.firstRepaymentDate"></label>
    </template>
  </section>
  <section aria-label="还款提醒设置">
    <label>还款提醒<input type="checkbox" role="switch" aria-label="还款提醒" :checked="fields.repaymentReminder === true"
      @change="fields.repaymentReminder = ($event.target as HTMLInputElement).checked"></label>
    <label>提醒时间<input type="time" aria-label="提醒时间" v-model="fields.reminderTime"></label>
    <p class="account-field-note">提前三天及当天 · 仅保存设置，不发送通知</p>
  </section>
</template>
