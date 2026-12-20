<script setup lang="ts">
import { computed, ref } from "vue";
import Icon from "./Icon.vue";
import LoanAdjustmentRow from "./LoanAdjustmentRow.vue";
import type { LoanView } from "./loanPlan";

const props = defineProps<{ accountName: string; currency: string; model: LoanView; money: (amount: number | null) => string;
  titleId?: string; editable?: boolean; disabled?: boolean; masked?: boolean }>();
const emit = defineEmits<{ back: []; edit: [target: HTMLButtonElement] }>();
const title = ref<HTMLElement>();
defineExpose({focusTitle: () => { title.value?.scrollIntoView?.({block:"nearest"}); title.value?.focus({preventScroll:true}); }});
const metrics = computed(() => {
  const loan = props.model;
  return [
    {label:"已还本息", value:loan.paidTotal}, {label:"剩余本息", value:loan.remainingTotal},
    {label:"已还本金", value:loan.paidPrincipal}, {label:"剩余本金", value:loan.remainingPrincipal},
    {label:"已还利息", value:loan.paidInterest}, {label:"剩余利息", value:loan.remainingInterest},
  ];
});
const bases = ["本息", "本金", "利息", "期数"] as const;
const stage = computed(() => props.model.plan?.version === 2);
const basis = ref<typeof bases[number]>(stage.value ? "本金" : "本息");
const progress = computed(() => {
  const loan = props.model;
  if (basis.value !== "期数" && (props.masked || !loan.paidComplete)) return;
  const [paid, rest] = basis.value === "本息" ? [loan.paidTotal, loan.remainingTotal]
    : basis.value === "本金" ? [loan.paidPrincipal, loan.remainingPrincipal]
    : basis.value === "利息" ? [loan.paidInterest, loan.remainingInterest]
    : [loan.paid, loan.paid === null || loan.periods === null ? null : loan.periods - loan.paid];
  if (paid !== null && rest !== null && paid + rest > 0) return Math.round(paid * 1000 / (paid + rest)) / 10;
});
const status = { paid: "已还款", remaining: "待还（计划）", waived: "提前结清未扣款" } as const;
</script>

<template>
  <section class="loan-plan-page" @keydown.esc.stop.prevent="emit('back')">
    <header>
      <button type="button" aria-label="返回" @click="emit('back')"><Icon name="back" :size="23" /></button>
      <h1 :id="titleId" ref="title" tabindex="-1">贷款计划</h1>
      <button v-if="editable" type="button" aria-label="编辑贷款设置" :disabled="disabled" @click="emit('edit', $event.currentTarget as HTMLButtonElement)">编辑</button>
    </header>
    <section class="loan-plan-summary">
      <p>{{ accountName }} · {{ stage ? '贷款金额' : '贷款本金' }}（{{ currency }}）</p>
      <strong class="loan-plan-principal">{{ money(model.principal) }}</strong>
      <dl><div v-for="{label, value} in metrics" :key="label"><dt>{{ label }}</dt><dd>{{ money(value) }}</dd></div></dl>
      <p v-if="model.plan && !model.paidComplete" class="loan-plan-help">已还本金和利息仅包含已核对的原流水。</p>
      <div class="loan-plan-toggle" role="group" aria-label="进度口径">
        <button v-for="item in bases" :key="item" type="button" :aria-label="`按${item}`" :aria-pressed="basis === item" @click="basis = item">{{ item }}</button>
      </div>
      <div class="loan-plan-progress">
        <progress :class="{'stage-progress': stage}" :value="progress ?? 0" max="100" :aria-label="`${basis}还款进度`" :aria-hidden="progress === undefined || undefined" />
        <span>{{ progress === undefined ? '—' : `${progress}%` }}</span>
      </div>
      <p v-if="model.periods !== null" class="loan-plan-help">计划 {{ model.periods }} 期 · 已还 {{ model.paid ?? '未记录' }} 期<template v-if="model.plan"> · 已核对 {{ model.plan.payments.length }} 笔实际扣款</template></p>
    </section>
    <section class="loan-plan-sheet">
      <h2>分期明细</h2>
      <p v-if="!model.plan" class="loan-plan-help">暂无已核实期表，不会用账单或贷款参数补算历史。</p>
      <p v-else-if="model.plan.installments.length < model.plan.totalPeriods" class="loan-plan-help">仅显示已核实的期表，缺失期次不推算。</p>
      <article v-for="item in model.plan?.installments ?? []" :key="item.period" class="loan-plan-installment">
        <div>
          <strong>第 {{ item.period }} 期</strong> <span class="loan-plan-tag" :data-status="item.status">{{ status[item.status] }}</span>
          <small>{{ item.date }}</small>
          <small>本金 {{ money(item.principal) }} · 利息 {{ money(item.interest) }} · 年利率 {{ item.rate == null ? '—' : `${item.rate}%` }}</small>
        </div>
        <b>{{ money(item.principal === null || item.interest === null ? null : item.principal + item.interest) }}</b>
      </article>
      <template v-if="model.plan?.adjustments.length">
        <h2>计划调整</h2>
        <LoanAdjustmentRow v-for="adjustment in model.plan.adjustments" :key="adjustment.id" :adjustment="adjustment" :money="money" />
      </template>
    </section>
  </section>
</template>

<style scoped>
.loan-plan-page { display: grid; gap: 14px; color: var(--text); }
.loan-plan-page > header { position: sticky; inset-block-start: 0; z-index: 3; display: grid; align-items: center; grid-template-columns: 48px minmax(0, 1fr) 48px; background: var(--bg); padding: 6px 0; }
.loan-plan-page h1 { margin: 0; text-align: center; font-size: 17px; }
.loan-plan-page header button { display: grid; place-items: center; min-height: 44px; padding: 0; color: var(--blue); }
.loan-plan-summary, .loan-plan-sheet { border-radius: 20px; background: var(--card); padding: 14px; }
.loan-plan-summary p { margin: 0 0 7px; overflow-wrap: anywhere; }
.loan-plan-principal { font-size: clamp(25px, 7vw, 34px); overflow-wrap: anywhere; }
.loan-plan-summary dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 12px 0; }
.loan-plan-summary dd { margin: 2px 0; font-weight: 650; overflow-wrap: anywhere; }
.loan-plan-summary dt, .loan-plan-help, .loan-plan-installment small { color: var(--muted); font-size: 12px; }
.loan-plan-toggle { display: flex; gap: 4px; flex-wrap: wrap; }
.loan-plan-toggle button { min-height: 36px; padding: 4px 10px; }
.loan-plan-toggle button[aria-pressed=true] { color: var(--blue); box-shadow: inset 0 0 0 1px currentColor; }
.loan-plan-progress { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
.loan-plan-progress progress { flex: 1; min-width: 0; accent-color: var(--blue); }
.loan-plan-progress progress.stage-progress { accent-color: #dba500; }
.loan-plan-sheet > h2 { margin: 0 0 8px; font-size: 15px; }
.loan-plan-sheet > h2:not(:first-child) { margin-top: 18px; }
.loan-plan-installment { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; padding: 12px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
.loan-plan-installment small { display: block; margin-top: 3px; }
.loan-plan-installment b { text-align: end; font-variant-numeric: tabular-nums; }
.loan-plan-tag { font-size: 11px; color: var(--muted); }
.loan-plan-tag[data-status=paid] { color: var(--blue); }
</style>
