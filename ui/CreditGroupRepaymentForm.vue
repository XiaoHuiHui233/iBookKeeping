<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { calendarDaysBetween } from "./creditSchedule";
import { type CreditGroupRepaymentFields } from "./creditGroupDetail";
import { today, type Row } from "./store";
import { randomUUID } from "./uuid";

const props = defineProps<{
  payers: Row[];
  confirm: (fields: CreditGroupRepaymentFields, key: string) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const title = ref<HTMLElement>();
const account = ref("");
const amount = ref("");
const date = ref(today());
const time = ref(new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Shanghai", hour:"2-digit", minute:"2-digit", hourCycle:"h23"}).format(new Date()));
const note = ref("");
const busy = ref(false);
const error = ref("");
const attempt = ref<{key:string; fields:CreditGroupRepaymentFields}>();
let active = true;
onBeforeUnmount(() => { active = false; });
onMounted(() => { void nextTick(() => title.value?.focus({preventScroll:true})); });
function close() { if (!busy.value) emit("close"); }
defineExpose({close});

async function submit() {
  if (!active || busy.value) return;
  error.value = "";
  try {
    if (!attempt.value) {
      const payer = props.payers.find(a => String(a.id) === account.value);
      if (!payer) throw Error("请选择可记账的人民币付款账户");
      const entered = amount.value.trim();
      if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(entered) || !/[1-9]/.test(entered)) throw Error("请输入大于零、精确到分的实际扣款金额");
      const [whole, fraction = ""] = entered.split(".");
      if (calendarDaysBetween(date.value, date.value) === undefined || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)) throw Error("请填写有效日期和时间");
      attempt.value = {key:randomUUID(), fields:{account:payer.id, amount:`${BigInt(whole!)}.${fraction.padEnd(2, "0")}`,
        date:date.value, time:time.value, note:note.value}};
    }
    busy.value = true;
    await props.confirm(attempt.value.fields, attempt.value.key);
    if (active) emit("close");
  } catch (err) {
    if (active) {
      const failure = err as Error & {status?:number};
      // An explicit validation rejection didn't post; a network or readback
      // failure may have posted. Keep its payload and key for a safe retry.
      if (failure.status === 400 || failure.status === 422) attempt.value = undefined;
      error.value = failure.message || "还款未能确认，请使用原请求重试";
    }
  } finally { busy.value = false; }
}
</script>

<template>
  <form class="credit-group-repayment" aria-label="人民币整卡还款" @submit.prevent="submit">
    <h2 ref="title" tabindex="-1">人民币整卡还款</h2>
    <p>只记录银行实际扣款，不向外币子账户记入款项，也不向银行发起还款。</p>
    <fieldset :disabled="busy || !!attempt">
      <label>付款账户
        <select aria-label="付款账户" :value="account" @change="account = ($event.target as HTMLSelectElement).value">
          <option value="" disabled>请选择人民币付款账户</option>
          <option v-for="payer in payers" :key="payer.id" :value="String(payer.id)">{{ payer.name }}</option>
        </select>
      </label>
      <label>银行实际扣款（元）
        <input aria-label="银行实际扣款" inputmode="decimal" :value="amount" @input="amount = ($event.target as HTMLInputElement).value" />
      </label>
      <label>日期<input type="date" aria-label="日期" :value="date" @input="date = ($event.target as HTMLInputElement).value" /></label>
      <label>时间<input type="time" aria-label="时间" :value="time" @input="time = ($event.target as HTMLInputElement).value" /></label>
      <label>备注<textarea aria-label="备注" rows="2" :value="note" @input="note = ($event.target as HTMLTextAreaElement).value" /></label>
    </fieldset>
    <p v-if="!payers.length" role="status">当前没有可用于记账的卡外人民币账户。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="credit-repayment-actions">
      <button type="button" :disabled="busy" @click="close">取消</button>
      <button type="submit" :disabled="busy || !payers.length">{{ busy ? '正在核对…' : attempt ? '核对并重试' : '确认还款' }}</button>
    </div>
  </form>
</template>

<style scoped>
.credit-group-repayment { display:grid; gap:12px; margin:0 0 15px; padding:18px; border-radius:17px; background:var(--detail-card, var(--card)); }
.credit-group-repayment h2, .credit-group-repayment p { margin:0; }
.credit-group-repayment p { font-size:.85rem; }
.credit-group-repayment fieldset { min-inline-size:0; border:0; padding:0; margin:0; display:grid; gap:10px; }
.credit-group-repayment label { display:grid; gap:4px; min-inline-size:0; }
.credit-group-repayment input, .credit-group-repayment select, .credit-group-repayment textarea { box-sizing:border-box; width:100%; min-width:0; min-height:38px; font:inherit; }
.credit-repayment-actions { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px; }
.credit-repayment-actions button { min-height:38px; padding-inline:12px; }
</style>
