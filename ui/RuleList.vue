<script setup lang="ts">
import RuleSwipe from "./RuleSwipe.vue";
import { ref } from "vue";
import { write, error, acct, currency, names, s, type Row } from "./store";
import CategorySymbol from "./CategorySymbol.vue";
import Icon from "./Icon.vue";
import { paramsCategoryLabel, catalog } from "./categoryCatalog";
defineProps<{ owner: number }>();
defineEmits<{ edit: [rule: Row]; toggle: []; bills: [number] }>();
const openId = ref<number>();
const pending = ref(new Set<number>());
async function change(rule: Row, action: string, owner: number) {
  if (pending.value.has(rule.id)) return;
  if (
    action === "deleteRule" &&
    !window.confirm("删除此周期规则？已入账的流水将保留。")
  )
    return;
  pending.value.add(rule.id);
  error.value = "";
  try {
    await write(action, {
      owner,
      id: rule.id,
      version: rule.version,
      expectedNext: rule.next,
      expectedPaused: rule.paused,
    });
  } catch (e) {
    error.value = String(e);
  } finally {
    pending.value.delete(rule.id);
  }
}
function effectiveNext(rule: Row) {
  return rule.effectiveNext === undefined ? rule.next : rule.effectiveNext;
}
function nextLabel(rule: Row) {
  if (rule.noMatchingDate) return "没有匹配的执行日期";
  const next = effectiveNext(rule);
  if (!next) return "已完成";
  if (rule.paused || !s.settings.recurring) return "暂停执行";
  return "下一次将在 " + next.replaceAll("-", "/") + " " + (rule.params.time || "00:00") + " 执行";
}
function amount(p: Row, accessible = false) {
  const code =
    p.currency ||
    s.accounts.find((a) => a.id === p.account)?.currency ||
    currency.value;
  try {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: code,
      currencyDisplay: accessible ? "code" : "narrowSymbol",
    }).format(Number(p.amount));
  } catch {
    return code + " " + p.amount;
  }
}
function repeat(p: Row) {
  const days =
    p.period === "month"
      ? (p.monthDays || [Number(p.date?.slice(-2))]).map((n: number) =>
          n === -1 ? "最后一天" : n,
        )
      : p.period === "week"
        ? p.weekdays?.map((n: number) => "日一二三四五六"[n])
        : [];
  return (
    "每" +
    (p.interval || 1) +
    ({ day: "天", week: "周", month: "月" }[p.period as string] || "") +
    (days?.length ? "(" + days.join("、") + ")" : "")
  );
}
</script>
<template>
  <label class="rule-switch"
    ><span
      >服务端执行周期记账<small class="rule-caption"
        >{{ s.settings.recurring ? "已启用" : "已停用" }} ·
        由服务端按设定时间入账</small
      ></span
    ><input
      type="checkbox"
      role="switch"
      :checked="s.settings.recurring"
      @change="$emit('toggle')"
  /></label>
  <div class="rule-list">
    <RuleSwipe
      v-for="r in s.rules"
      :key="r.id"
      :active="openId === r.id"
      :paused="r.paused"
      :pending="pending.has(r.id)"
      @reveal="openId = $event ? r.id : undefined"
      @bills="$emit('bills', r.id)"
      @toggle="change(r, r.paused ? 'resume' : 'pause', owner)"
      @remove="change(r, 'deleteRule', owner)"
      @edit="$emit('edit', r)"
    >
      <span class="rule-copy"
        ><span class="rule-title"
          ><CategorySymbol
            v-if="['income', 'expense'].includes(r.params.operation)"
            :path="r.params.category || ''"
            :row="catalog(r.params.book, r.params.operation)[r.params.category]"
          /><Icon v-else name="transfer" />
          <strong>{{
            r.params.name || paramsCategoryLabel(r.params) || r.operationLabel || names[r.params.operation]
          }}</strong><small v-if="!r.noMatchingDate && !effectiveNext(r)" class="rule-complete">完成</small></span
        >
        <span>{{
          ["transfer", "repayment"].includes(r.params.operation)
            ? (r.params.account == null ? "" : acct(r.params.account)) + " → " + (r.params.to == null ? "" : acct(r.params.to))
            : names[r.params.operation] + " · " + (paramsCategoryLabel(r.params) || "其他")
        }}</span>
        <span
          >{{ repeat(r.params) }} ·
          {{
            r.remaining === null
              ? r.params.endDate
                ? ["截至", r.params.endDate, r.params.endTime].filter(Boolean).join(" ")
                : "永不结束"
              : "剩余 " + r.remaining + " 次"
          }}</span
        >
        <span>{{ nextLabel(r) }}</span>
      </span>
      <b class="rule-amount" :aria-label="amount(r.params, true)">{{
        amount(r.params)
      }}</b>
      <span aria-hidden="true" class="rule-arrow"><Icon name="right" :size="19" /></span>
    </RuleSwipe>
  </div>
  <p v-if="!s.rules.length" class="rule-caption">还没有周期规则</p>
</template>
