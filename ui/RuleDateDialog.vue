<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";

import { useRulePicker } from "./useRulePicker";

const props = defineProps<{
  mode: "start" | "end";
  start: string;
  clock: string;
  end: string;
  endClock?: string;
  timezone: string;
  dateOnly?: boolean;
  requiredEnd?: boolean;
}>();
const emit = defineEmits<{
  close: [];
  confirm: [date: string, time: string];
}>();
const choosing = ref(props.mode === "end" && !props.requiredEnd);
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));

function localToday() {
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: props.timezone,
    }).format(new Date());
  } catch {
    return props.start;
  }
}
const today = localToday();
const selected = ref(
  props.mode === "start"
    ? props.start
    : props.end || (today > props.start ? today : props.start),
);
const initialTime =
  props.mode === "start" ? props.clock : props.endClock || "23:59:59";
const clock = ref(initialTime);
const year = ref(selected.value.slice(0, 4));
const month = ref(Number(selected.value.slice(5, 7)));
const validYear = computed(
  () => /^\d{4}$/.test(year.value) && Number(year.value) >= 1,
);
function monthDate(day: number, civilMonth = month.value) {
  const d = new Date(0);
  d.setUTCFullYear(Number(year.value), civilMonth - 1, day);
  return d;
}
const offset = computed(() =>
  validYear.value ? (monthDate(1).getUTCDay() + 6) % 7 : 0,
);
const daysInMonth = computed(() =>
  validYear.value ? monthDate(0, month.value + 1).getUTCDate() : 0,
);
const dateFor = (n: number) =>
  [
    year.value,
    String(month.value).padStart(2, "0"),
    String(n).padStart(2, "0"),
  ].join("-");
function shift(by: number) {
  const idx = Number(year.value) * 12 + month.value - 1 + by;
  if (!validYear.value || idx < 12 || idx >= 120000) return;
  year.value = String(Math.floor(idx / 12)).padStart(4, "0");
  month.value = (idx % 12) + 1;
}
function unavailable(day: string) {
  return props.mode === "end"
    ? day < props.start
    : !!props.end && day > props.end;
}
const normalized = (time: string) =>
  (time.length === 5 ? time + ":00" : time).replace(".", "").padEnd(14, "0");
const savedTime = computed(() =>
  props.mode === "end" &&
  !props.endClock &&
  props.end &&
  clock.value === initialTime
    ? ""
    : clock.value,
);
const valid = computed(() => {
  if (
    !validYear.value ||
    !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/.test(clock.value) ||
    unavailable(selected.value)
  )
    return false;
  if (props.mode === "end")
    return (
      selected.value > props.start ||
      !savedTime.value ||
      normalized(clock.value) >= normalized(props.clock)
    );
  return (
    selected.value !== props.end ||
    !props.endClock ||
    normalized(clock.value) <= normalized(props.endClock)
  );
});
const title = computed(() => (props.mode === "end" ? "结束时间" : "开始时间"));
function finish(values?: [string, string]) {
  if (values) emit("confirm", ...values);
  dismiss();
}
function focusDay() {
  panel.value
    ?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    ?.focus();
}
async function concrete() {
  choosing.value = false;
  await nextTick();
  focusDay();
}
onMounted(() => {
  if (!choosing.value) focusDay();
});
</script>
<template>
  <dialog
    ref="panel"
    :aria-label="title"
    class="rule-date-dialog"
    :class="{ 'schedule-menu': choosing }"
    @cancel.prevent="finish()"
    @click="backdrop"
  >
    <template v-if="choosing">
      <button type="button" @click="finish(['', ''])">永不结束</button>
      <button type="button" @click="concrete">选择具体时间</button>
      <button type="button" @click="finish()">取消</button>
    </template>
    <template v-else>
      <div class="month-nav">
        <div class="month-jump">
          <input
            v-model="year"
            aria-label="年份"
            inputmode="numeric"
            maxlength="4"
          />年
          <select v-model="month" aria-label="月份">
            <option v-for="n in 12" :value="n">{{ n }}月</option>
          </select>
        </div>
        <button type="button" aria-label="上个月" @click="shift(-1)">‹</button>
        <button type="button" aria-label="下个月" @click="shift(1)">›</button>
      </div>
      <div class="week">
        <span v-for="day in '一二三四五六日'">周{{ day }}</span>
      </div>
      <div class="days">
        <span v-for="n in offset" :key="'space' + n"></span>
        <button
          v-for="n in daysInMonth"
          :key="n"
          type="button"
          :aria-label="dateFor(n)"
          :aria-pressed="dateFor(n) === selected"
          :disabled="unavailable(dateFor(n))"
          @click="selected = dateFor(n)"
        >
          {{ n }}
        </button>
      </div>
      <label v-if="!dateOnly" class="clock"
        >时间<input
          aria-label="24 小时时间"
          :style="clock.length > 5 ? { width: '16ch' } : undefined"
          v-model="clock"
          inputmode="text"
          maxlength="15"
          spellcheck="false"
      /></label>
      <div class="actions">
        <button type="button" @click="finish()">取消</button
        ><button
          type="button"
          :disabled="!valid"
          @click="finish([selected, savedTime])"
        >
          确定
        </button>
      </div>
    </template>
  </dialog>
</template>
<style scoped>
.rule-date-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  box-sizing: border-box;
  width: min(345px, calc(100vw - 24px));
  max-width: none;
  height: 444px;
  max-height: calc(100dvh - 20px);
  overflow: auto;
  padding: 16px 19px;
  border: 0;
  border-radius: 24px;
  background: var(--card);
  color: var(--text);
  font-size: 17px;
  box-shadow: 0 12px 55px #0005;
}
.rule-date-dialog[open]:not(.schedule-menu) {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rule-date-dialog:not(.schedule-menu)::backdrop {
  background: #0005;
}
.rule-date-dialog button,
.rule-date-dialog input,
.rule-date-dialog select {
  font: inherit;
  color: inherit;
  min-height: 0;
  border: 0;
  margin: 0;
}
.month-nav,
.month-jump,
.clock,
.actions {
  display: flex;
  align-items: center;
}
.month-nav {
  gap: 4px;
  height: 40px;
  font-weight: 600;
}
.month-jump {
  margin-right: auto;
}
.month-jump input,
.month-jump select,
.month-nav button {
  background: transparent;
  padding: 3px;
}
.month-jump input {
  width: 5.2ch;
  text-align: right;
}
.month-jump select {
  margin-left: 6px;
}
.month-nav button {
  width: 36px;
  height: 36px;
  color: #0391ff;
  font-size: 27px;
}
.week,
.days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  text-align: center;
}
.week {
  color: var(--muted);
  font-size: 13px;
}
.days {
  grid-template-rows: repeat(6, 38px);
  margin-inline: -6px;
  font-size: 19px;
  align-items: center;
  justify-items: center;
}
.days button {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  padding: 0;
  background: transparent;
}
.days button[aria-pressed="true"] {
  background: #0391ff;
  color: white;
}
.days button:disabled {
  color: #929298;
  opacity: 0.5;
}
.clock {
  font-size: 16px;
  justify-content: space-between;
  padding-top: 4px;
  margin-top: auto;
}
.clock input {
  width: 7ch;
  text-align: center;
  background: light-dark(var(--cell), #38373b);
  border-radius: 20px;
  padding: 5px 2px;
  font-variant-numeric: tabular-nums;
}
.actions {
  gap: 12%;
  margin-top: 12px;
}
.actions button {
  flex: 1;
  background: light-dark(var(--cell), #313035);
  border-radius: 14px;
  padding: 10px;
}
.actions button:last-child {
  background: #0391ff;
  color: white;
}
/* Keep the complete time visible for seconds and fractional-second schedules. */
.clock input:focus { width: 16ch; }
</style>
