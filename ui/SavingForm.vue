<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import SavingIconPicker from "./SavingIconPicker.vue";
import CategorySymbol from "./CategorySymbol.vue";
import { archivePeriods, savingSymbol } from "./savingTitles";
import { describe, currencyLabel } from "./currencyCatalog";
import { fractionDigits, s, type Row } from "./store";
import RuleAmountSheet from "./RuleAmountSheet.vue";
import RuleCurrencySheet from "./RuleCurrencySheet.vue";
import RuleDateDialog from "./RuleDateDialog.vue";
import ChoiceDialog from "./surfaces/ChoiceDialog.vue";
import FieldSheet from "./surfaces/FieldSheet.vue";
import type { ChoiceDialogHandle } from "./surfaces/dialog";

const { f, owner } = defineProps<{ f: Row; owner: number; archived?: boolean }>();
const units: Record<string, string> = {
  day: "天",
  week: "周",
  month: "月",
  year: "年",
};
const cadence = computed(() => units[f.period]);
const accounts = computed(() =>
  s.accounts.filter((a) => a.currency === f.currency),
);
const sheet = ref("");
const periods = ref<ChoiceDialogHandle>();
const duration = ref("");
function openAmount(key: string, event: MouseEvent) {
  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
  sheet.value = key;
}
const amountTitles = computed<Record<string, string>>(() => ({
  initial: "起始金额",
  target: "目标金额",
  increment: "递增金额",
  amount: f.kind === "fixed" ? "每" + cadence.value + "存钱" : "首期金额",
}));
const archivedFields = computed(() => {
  const period = f.kind === "52-week" ? "week" : f.kind === "365-day" ? "day" : f.period;
  const count = f.kind === "52-week" ? 52 : f.kind === "365-day" ? 365 : f.count;
  const transfer = "sourceRecordTransfer" in f ? f.sourceRecordTransfer : f.recordTransfer;
  const fields = [
    ["开始时间", [f.date, f.time].filter(Boolean).join(" ")],
    ["结束时间", [f.end, f.endClock].filter(Boolean).join(" ")],
    ["起始金额", f.initial], ["目标金额", f.target],
  ];
  if (f.kind !== "flexible") {
    fields.push(["计划周期", archivePeriods[period]], ["持续时长", count == null ? undefined : count + (units[period] || "期")],
      [amountTitles.value.amount, f.amount]);
    if (f.kind !== "fixed") fields.push(["递增金额", f.increment ?? f.amount]);
  }
  fields.push(["货币单位", currencyLabel(f.currency)]);
  if (transfer != null) fields.push(["打卡后记录转账", transfer ? "开启" : "关闭"]);
  return fields.filter(([, value]) => value != null && value !== "");
});
function currencyChanged(code: string) {
  if (code === f.currency) return;
  f.currency = code;
  f.account = "";
  f.to = "";
}
function setDate(date: string, time: string) {
  if (sheet.value === "start") {
    f.date = date;
    if (f.kind === "flexible") f.time = time;
  } else {
    f.end = date;
    f.endClock = time;
  }
}
const choosingAccounts = ref(false);
const source = ref<HTMLSelectElement>();
const icons = ref<ChoiceDialogHandle>();
const filePicker = ref<HTMLInputElement>();
const symbol = computed(() => savingSymbol(f));
// Preview only: opening the editor must not select or persist a custom glyph.
const weeklyIcon = savingSymbol({ icon: "linear:7875-3-1", iconColor: "#f182c9" });
function applyIcon(icon: string, color: string) {
  f.icon = icon;
  f.iconColor = color;
  f.iconImage = "";
}
const imageError = ref("");
async function pickImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  imageError.value = "";
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const size = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 112;
      const context = canvas.getContext("2d");
      if (!context) throw Error();
      context.drawImage(
        bitmap,
        (bitmap.width - size) / 2,
        (bitmap.height - size) / 2,
        size,
        size,
        0,
        0,
        112,
        112,
      );
      f.iconImage = canvas.toDataURL("image/png");
    } finally {
      bitmap.close();
    }
  } catch {
    imageError.value = "无法读取图片";
  }
}
function validate() {
  const required = f.kind === "flexible" ? "target" : "amount";
  if (!Number(f[required])) {
    sheet.value = required;
    return false;
  }
  if (!f.recordTransfer || (f.account && f.to && f.account !== f.to))
    return true;
  choosingAccounts.value = true;
  nextTick(() => source.value?.closest("form")?.reportValidity());
  return false;
}
defineExpose({ validate });
</script>
<template>
  <div class="saving-fields" :data-kind="f.kind">
    <div class="plan-name">
      <button
        type="button"
        class="plan-icon"
        aria-label="选择计划图标"
        @click="archived ? sheet = 'icons' : icons?.open($event.currentTarget as HTMLElement)"
      >
        <img v-if="f.iconImage?.startsWith('data:image/png;base64,')" :src="f.iconImage" alt="" />
        <CategorySymbol v-else-if="symbol || f.kind==='52-week'" :row="symbol || weeklyIcon" path="" />
        <svg v-else class="plan-preview" viewBox="0 0 32 32" aria-hidden="true">
          <path v-if="f.kind==='flexible'" d="M2 5h13q3 0 5 2l6 5M3 9l9 8q2 2 4 0t0-4l-5-4M6 12v13q0 3 3 3h18q3 0 3-3V15q0-3-3-3h-7M6 23h24"/>
          <path v-else-if="f.kind==='365-day'" d="M6 3v10m-3 0h6v11H3zM16 24v5M13 8h6v16h-6zM26 2v5m-3 0h6v7h-6zm3 7v12"/>
          <g v-else><circle cx="16" cy="16" r="13"/><path d="m9 5 5 2q3 1 0 3l-3 2-1 5-4-3-3 1m1 6 5-1 4 4v4m11-22-4 5 6 1q3 2-1 3l-5 1q-3 1 0 4l3 3-2 5"/></g>
        </svg>
      </button>
      <input
        hidden
        ref="filePicker"
        type="file"
        accept="image/png,image/jpeg"
        @change="pickImage"
      />
      <input
        aria-label="计划名称"
        placeholder="计划名称"
        v-model.trim="f.name"
        required
      />
    </div>
    <p v-if="imageError" role="alert">{{ imageError }}</p>
    <template v-if="archived">
      <p>仅名称和图标可编辑</p>
      <div class="plan-group">
        <label v-for="[key, value] in archivedFields" :key="key">{{ key }}<span>{{ value }}</span></label>
      </div>
    </template>
    <template v-else>
    <div class="plan-group">
      <button type="button" @click="sheet = 'start'">
        开始时间<span
          >{{ f.date }} {{ f.kind === "flexible" ? f.time : "" }}</span
        >
      </button>
      <button v-if="f.kind === 'flexible'" type="button" @click="sheet = 'end'">
        结束时间<span>{{ f.end }} {{ f.endClock }}</span>
      </button>
      <button v-else type="button" @click="openAmount('initial',$event)">
        <strong>起始金额<small>创建计划前已经存入的金额</small></strong
        ><span>{{ Number(f.initial) ? f.initial : "请输入金额" }}</span>
      </button>
    </div>
    <div v-if="f.kind === 'flexible'" class="plan-group">
      <button type="button" @click="openAmount('initial',$event)">
        <strong>起始金额<small>创建计划前已经存入的金额</small></strong
        ><span>{{ Number(f.initial) ? f.initial : "请输入金额" }}</span>
      </button>
    </div>
    <div class="plan-group">
      <button
        v-if="f.kind === 'fixed'"
        type="button"
        @click="periods?.open($event.currentTarget as HTMLElement)"
      >
        计划周期<span>每{{ cadence }}</span>
      </button>
      <button
        v-for="key in f.kind === 'flexible' ? ['target'] : ['amount']"
        :key="key"
        type="button"
        @click="openAmount(key,$event)"
      >
        <strong
          >{{ amountTitles[key]
          }}<small v-if="key === 'amount' && f.kind !== 'fixed'"
            >首笔存入的金额</small
          ></strong
        ><span>{{ f[key] || "请输入金额" }}</span>
      </button>
      <button
        v-if="f.kind === 'fixed'"
        type="button"
        @click="
          duration = String(f.count);
          sheet = 'count';
        "
      >
        持续时长<span>{{ f.count }} {{ cadence }}</span>
      </button>
      <button
        v-else-if="f.kind !== 'flexible'"
        type="button"
        @click="openAmount('increment',$event)"
      >
        递增金额<span>{{ f.increment ?? "请输入金额" }}</span>
      </button>
    </div>
    <div class="plan-group">
      <button type="button" aria-haspopup="dialog" @click="($event.currentTarget as HTMLElement).focus({ preventScroll: true }); sheet = 'currency'">
        货币单位<span>{{ f.currency ? describe(f.currency).name : "请选择" }}</span>
      </button>
      <template v-if="f.kind !== 'flexible'">
        <label
          >打卡后记录转账<input
            role="switch"
            type="checkbox"
            v-model="f.recordTransfer"
            @change="choosingAccounts = f.recordTransfer"
        /></label>
        <template v-if="f.recordTransfer && choosingAccounts">
          <label
            >转出账户<select
              ref="source"
              required
              v-model="f.account"
              @change="f.to === f.account && (f.to = '')"
            >
              <option value="" disabled>请选择</option>
              <option v-for="a in accounts" :key="a.id" :value="a.id">
                {{ a.name }}
              </option>
            </select></label
          >
          <label
            >转入账户<select required v-model="f.to">
              <option value="" disabled>请选择</option>
              <option
                v-for="a in accounts.filter((a) => a.id !== f.account)"
                :key="a.id"
                :value="a.id"
              >
                {{ a.name }}
              </option>
            </select></label
          >
        </template>
      </template>
    </div>
    </template>
    <Teleport to="body">
      <ChoiceDialog
        ref="icons"
        class="saving-periods"
        :options="['选择系统图标', '选择自定义图片']"
        :label="(s) => s"
        cancel-label="取消选择"
        @select="
          (s) =>
            s === '选择系统图标' ? (sheet = 'icons') : filePicker?.click()
        "
      />
      <SavingIconPicker v-if="sheet === 'icons'" :initial="symbol"
        @confirm="applyIcon" @close="sheet = ''" />
      <ChoiceDialog
        ref="periods"
        class="saving-periods"
        :options="Object.keys(units)"
        :label="(p) => '每' + units[p]"
        :selected="f.period"
        cancel-label="取消"
        @select="f.period = $event"
      />
      <RuleCurrencySheet
        v-if="sheet === 'currency'"
        :owner="owner"
        :date="f.date"
        :value="f.currency"
        :locked="false"
        @confirm="currencyChanged"
        @close="sheet = ''"
      />
      <RuleDateDialog
        v-else-if="sheet === 'start' || sheet === 'end'"
        :mode="sheet"
        :start="f.date"
        :end="f.kind === 'flexible' ? f.end : ''"
        :clock="f.time"
        :end-clock="f.endClock"
        :timezone="f.timezone"
        :date-only="f.kind !== 'flexible'"
        required-end
        @confirm="setDate"
        @close="sheet = ''"
      />
      <FieldSheet
        v-else-if="sheet === 'count'"
        title="持续时长"
        @close="sheet = ''"
      >
        <template #action="{ dismiss }"
          ><button
            type="button"
            :disabled="
              !/^\d+$/.test(duration) || +duration < 1 || +duration > 1200
            "
            @click="
              f.count = Number(duration);
              dismiss();
            "
          >
            完成
          </button></template
        >
        <input
          autofocus
          aria-label="持续时长"
          inputmode="numeric"
          v-model="duration"
        />
      </FieldSheet>
      <RuleAmountSheet
        v-else-if="amountTitles[sheet]"
        :title="amountTitles[sheet]"
        hint="请输入金额"
        :value="
          String(
            sheet === 'initial' && !Number(f.initial) ? '' : (f[sheet] ?? ''),
          )
        "
        :digits="fractionDigits(f.currency)"
        :allow-zero="sheet === 'initial' || sheet === 'increment'"
        @confirm="f[sheet] = $event"
        @close="sheet = ''"
      />
    </Teleport>
  </div>
</template>
<style scoped>
.saving-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 17px;
  font-size: 15px;
}
.plan-name {
  display: flex;
  gap: 10px;
  height: 50px;
  margin: 0 2px -2px;
}
.plan-icon, .plan-name input, .plan-group { background: var(--card); border-radius: 18px; }
.plan-icon { flex: 0 0 50px; padding: 0; --symbol-size: 50px; }
.plan-preview { width: 50px; height: 50px; padding: 10px; display: block; border-radius: inherit; background: #eb585f; stroke: white; stroke-linejoin: round; stroke-linecap: round; stroke-width: 2.2; fill: none; }
[data-kind="flexible"] .plan-preview { background: #00aef1; }
[data-kind="365-day"] .plan-preview { background: #f79c53; }
.plan-icon .category-symbol, .plan-icon img { border-radius: inherit; }
.plan-name input { flex: 1; min-width: 0; padding-inline: 15px; font-size: 16px; }
.plan-name input::placeholder { color: light-dark(var(--muted), #67676c); }
.plan-group { padding: 0 16px 0 19px; border-radius: 25px; }
.plan-group > :is(button, label) {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  width: 100%;
  min-height: 54px;
  text-align: left;
  border-radius: 0;
  background: transparent;
}
.plan-group > * + * { border-top: 1px solid var(--line); }
.plan-group strong { font-weight: 400; }
.plan-group small { font-size: 10px; }
.plan-group button:has(small) { min-height: 65px; }
.plan-group button > span, .plan-group select {
  margin-left: auto;
  text-align: right;
  color: light-dark(var(--muted), #8b8b91);
  overflow-wrap: anywhere;
}
.plan-group button > span::after {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin: 0 2px 1px 5px;
  transform: rotate(45deg);
  border: solid currentColor;
  border-width: 2px 2px 0 0;
}
.plan-group select { min-width: 0; max-width: 60%; padding: 0; background: transparent; }
.plan-group input[type="checkbox"] {
  appearance: none;
  margin: 0 2px 0 auto;
  width: 64px;
  height: 28px;
  min-height: 0;
  padding: 2px;
  border-radius: 18px;
  background: light-dark(#c9c9ce, #444);
}
.plan-group input[type="checkbox"]::before {
  content: "";
  display: block;
  background: white;
  border-radius: 18px;
  width: 38px;
  height: 24px;
}
.plan-group input[type="checkbox"]:checked { background: #30d158; }
.plan-group input[type="checkbox"]:checked::before { margin-left: auto; }
.saving-periods {
  width: min(320px, 86vw);
  padding: 14px;
  border: 0;
  border-radius: 24px;
  background: var(--card);
}
.saving-periods :deep(button) {
  display: block;
  width: 100%;
  min-height: 44px;
  margin: 5px 0;
  border-radius: 24px;
}
.plan-icon img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

</style>
