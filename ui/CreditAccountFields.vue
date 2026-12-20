<script setup lang="ts">
import { computed } from "vue";
import type { Row } from "./store";

const props = defineProps<{profile: "revolving" | "loan"; fields: Row; amount: string; loanTerms?: Row; verifiedPaid?: number}>();
const emit = defineEmits<{ amount: [event: Event] }>();
const days = Array.from({length: 31}, (_, i) => i + 1);
const methods = ["等额本息", "等额本金"];
const terms = computed(() => props.loanTerms ?? props.fields);
const legacyMethod = computed(() => terms.value.repaymentMethod && !methods.includes(terms.value.repaymentMethod)
  ? terms.value.repaymentMethod : undefined);
const value = (event: Event) => (event.target as HTMLInputElement).value;
function optionalNumber(key: string, event: Event, fields = props.fields) {
  const raw = value(event);
  fields[key] = raw === "" ? undefined : Number(raw);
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
const statementCaption = computed(() => props.fields.statementMode === "monthEnd" ? "月末（31）"
  : props.fields.statementDay ? `每月${props.fields.statementDay}日` : "未设置");
const repaymentCaption = computed(() => props.fields.repaymentMode === "afterStatement"
  ? props.fields.repaymentOffsetDays != null ? `账单日后${props.fields.repaymentOffsetDays}天` : "账单日后"
  : props.fields.repaymentDay ? `每月${props.fields.repaymentDay}日` : "未设置");
const reminderModes = {off:"关闭", threeAndDue:"提前三天＋当天提醒", sevenAndDue:"提前七天＋当天提醒"} as const;
const reminderMode = computed(() => props.fields.repaymentReminderMode === null ? "" :
  (props.fields.repaymentReminderMode ?? (props.fields.repaymentReminder === true ? "threeAndDue" : "off")) as keyof typeof reminderModes);
function changeReminder(event: Event) {
  props.fields.repaymentReminderMode = value(event);
  delete props.fields.repaymentReminder;
}
</script>

<template>
  <section :data-credit-fields="profile" aria-label="账户还款配置">
    <template v-if="profile === 'revolving'">
      <slot name="balance" />
      <button type="button" @click="emit('amount', $event)">总信用额度<span class="tail arrow" :class="{muted: !amount}">{{ amount || '未设置' }}</span></button>
      <details class="schedule-choice">
        <summary>账单日<span class="tail arrow">{{ statementCaption }}</span></summary>
        <label>出账方式<select aria-label="账单日" :value="fields.statementMode ?? 'fixed'" @change="statementMode">
          <option value="fixed">每月固定日</option><option value="monthEnd">每月最后一天</option>
        </select></label>
        <label v-if="fields.statementMode !== 'monthEnd'">每月出账日<select aria-label="每月出账日" :value="fields.statementDay ?? ''" @change="optionalNumber('statementDay', $event)">
          <option value="">未设置</option><option v-for="n in days" :key="n" :value="n">{{ n }} 日</option>
        </select></label>
      </details>
      <details class="schedule-choice">
        <summary>还款日期<span class="tail arrow">{{ repaymentCaption }}</span></summary>
        <label>还款规则<select aria-label="还款日期" :value="fields.repaymentMode ?? 'fixed'" @change="repaymentMode">
          <option value="fixed">每月固定日</option><option value="afterStatement">账单日后</option>
        </select></label>
        <label v-if="fields.repaymentMode === 'afterStatement'">账单后天数<input type="number" min="0" max="366" step="1" required
          aria-label="账单后天数" :value="fields.repaymentOffsetDays ?? ''" @change="optionalNumber('repaymentOffsetDays', $event)"></label>
        <label v-else>每月还款日<select aria-label="每月还款日" :value="fields.repaymentDay ?? ''" @change="optionalNumber('repaymentDay', $event)">
          <option value="">未设置</option><option v-for="n in days" :key="n" :value="n">{{ n }} 日</option>
        </select></label>
      </details>
      <label class="long-setting">出账日账单计入当期<input type="checkbox" role="switch" aria-label="出账日账单计入当期"
        :checked="fields.statementIncludesDay !== false" @change="fields.statementIncludesDay = ($event.target as HTMLInputElement).checked"></label>
    </template>
    <template v-else>
      <label class="with-unit">贷款年利率<input aria-label="年利率" inputmode="decimal" v-model.trim="terms.loanRate" maxlength="120" placeholder="未设置"><span class="arrow">{{ terms.loanRate && !/[%％]$/.test(terms.loanRate) ? '%' : '' }}</span></label>
      <label class="with-unit">还款方式<select aria-label="还款方式" :value="terms.repaymentMethod ?? ''" @change="terms.repaymentMethod = value($event)">
        <option value="">未设置</option><option v-if="legacyMethod" :value="legacyMethod">{{ legacyMethod }}</option>
        <option v-for="method in methods" :key="method">{{ method }}</option>
      </select><span class="arrow"></span></label>
      <label v-if="!loanTerms && fields.loanTerm != null">原贷款期<input aria-label="原贷款期" v-model.trim="fields.loanTerm" maxlength="120"></label>
      <label class="with-unit">贷款期数<input type="number" :min="Math.max(verifiedPaid ?? 1, 1)" max="600" step="1" aria-label="总期数"
        :value="terms.loanTotalPeriods ?? ''" @change="optionalNumber('loanTotalPeriods', $event, terms)" placeholder="未设置"><span v-if="terms.loanTotalPeriods != null">期</span><span class="arrow"></span></label>
      <label v-if="verifiedPaid != null" class="with-unit">已还期数<input type="number" aria-label="已还期数" readonly :value="verifiedPaid"><span>期</span></label>
      <label v-else class="with-unit">已还期数<input type="number" min="0" :max="fields.loanTotalPeriods ?? 600" step="1" aria-label="已还期数"
        title="记录实际已还期数，不会创建还款流水" :value="fields.loanPaidPeriods ?? ''" @change="optionalNumber('loanPaidPeriods', $event)" placeholder="未设置"><span v-if="fields.loanPaidPeriods != null">期</span></label>
    </template>
  </section>
  <section v-if="profile === 'loan'">
    <label class="with-unit">首次还款日<input type="date" aria-label="首次还款日" v-model="terms.firstRepaymentDate"><span class="arrow"></span></label>
    <p v-if="loanTerms" class="stage-settings-note">设置不会改写已核实的期表、已还期数或还款流水。</p>
  </section>
  <section aria-label="还款提醒设置">
    <details class="schedule-choice">
      <summary><span>还款提醒<small class="reminder-note">仅保存设置，不发送通知</small></span><span class="tail arrow">{{ reminderMode ? reminderModes[reminderMode] : '尚未统一' }}</span></summary>
      <label>提醒模式<select aria-label="还款提醒" :value="reminderMode" @change="changeReminder">
        <option v-if="!reminderMode" value="" disabled>尚未统一</option>
        <option v-for="(label, mode) in reminderModes" :key="mode" :value="mode">{{ label }}</option>
      </select></label>
    </details>
    <label class="with-unit">提醒时间<input type="time" aria-label="提醒时间" v-model="fields.reminderTime"><span class="arrow"></span></label>
  </section>
</template>

<style scoped>
section > details.schedule-choice {display:block;height:auto;padding-right:0}
.schedule-choice summary,.schedule-choice label {
  display:flex;align-items:center;gap:8px;padding:0 18px 0 0;margin:0;height:55px;
}
.schedule-choice summary {list-style:none;padding-right:16px}
.schedule-choice summary::-webkit-details-marker {display:none}
.reminder-note {display:block;color:var(--muted);font-size:11px;line-height:15px;margin-top:2px}
.schedule-choice[open] .arrow::after {transform:rotate(135deg)}
.schedule-choice label {border-top:1px solid var(--form-divider);font-size:15px}
section > label.with-unit {gap:0;font-variant-numeric:tabular-nums}
.with-unit span {font-size:15px}
.with-unit select,.with-unit input[type=number] {appearance:none}
.with-unit input::-webkit-inner-spin-button {appearance:none;margin:0}
/* Retain the native picker hit area and keyboard editing under the chevron. */
.with-unit:has(input:is([type=date],[type=time])) {position:relative}
.with-unit input::-webkit-calendar-picker-indicator {
  position:absolute;inset:0 0 0 auto;width:44px;height:100%;margin:0;padding:0;opacity:0;cursor:pointer;
}
.with-unit .arrow {pointer-events:none}
.with-unit input::-webkit-datetime-edit {text-align:right;padding:0}
.with-unit input::-webkit-date-and-time-value {text-align:right}
.stage-settings-note { margin: 0; padding: 5px 12px 10px 0; color: var(--muted); font-size: 12px; }
</style>