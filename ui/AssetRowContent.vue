<script setup lang="ts">
import { computed, ref, useId } from "vue";
import AccountBadge from "./AccountBadge.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
import { accountCreditRowType, assetCreditGroup, assetGroupQuotaAmounts, assetRowExclusion, assetRowSchedule,
  currentCreditRow, isMultiCurrencyCreditGroup } from "./assetPreferences";
import type { Row } from "./store";

const props = defineProps<{
  members: Row[];
  typeFor: (account: Row) => string;
  asOf?: string;
  layout: "phone" | "hidden" | "wide" | "archive";
  opened?: boolean;
  pressed?: boolean;
  currencyPrompt?: boolean;
  credit?: Row;
  balance?: (members: Row[]) => string;
  money?: (amount: number, currency: string) => string;
  cnyMoney?: (cents: bigint) => string;
  masked?: boolean;
}>();
const emit = defineEmits<{open: [trigger: EventTarget | null]; openGroup: [members: Row[], trigger: EventTarget | null]}>();
const heading = ref<HTMLElement>();
const wideName = ref<HTMLElement>();
function openFrom(event?: MouseEvent) {
  const trigger = wideName.value ?? heading.value ?? event?.currentTarget ?? null;
  if (combinedCredit.value) emit("openGroup", props.members, trigger);
  else emit("open", trigger);
}
function openRowBackground(event: MouseEvent) {
  if (archived.value) {
    if (!event.defaultPrevented) {
      if (combinedCredit.value) emit("openGroup", props.members, event.currentTarget);
      else emit("open", event.currentTarget);
    }
    return;
  }
  // A child button owns its own action and, for currency members, its focus.
  // Both the card background and amounts without a member go to the name control.
  if (!event.defaultPrevented && !(event.target as Element | null)?.closest?.("button")) openFrom(event);
}
const first = computed(() => props.members[0]);
const grouped = computed(() => props.members.length > 1);
const wide = computed(() => props.layout === "wide");
const archived = computed(() => props.layout === "archive");
const combinedCredit = computed(() => isMultiCurrencyCreditGroup(props.members));
const creditGroup = computed(() => combinedCredit.value && props.asOf ? assetCreditGroup(props.members, props.asOf, props.credit) : undefined);
const label = computed(() => archived.value ? "" : assetRowExclusion(props.members));
const exclusionId = `${useId()}-asset-exclusion`;
const description = computed(() => label.value ? exclusionId : undefined);
const accountName = computed(() => creditGroup.value?.quota?.name ?? first.value.name);
const detailLabel = computed(() => `${accountName.value}${grouped.value && !combinedCredit.value ? ' 账户组' : ''}详情`);
const presentations = computed(() => {
  const asOf = props.asOf;
  return new Map(!archived.value && !combinedCredit.value && asOf ? props.members.map(member => [member.id, assetRowSchedule(member, asOf, props.credit?.[member.id])]) : []);
});
const firstPresentation = computed(() => presentations.value.get(first.value.id));
const creditType = computed(() => archived.value ? undefined : accountCreditRowType(first.value));
const typeLabel = computed(() => creditType.value ? `[${creditType.value}]` : props.typeFor(first.value));
const rowName = computed(() => creditType.value === "信用卡"
  ? String(accountName.value).replace(/^贷记卡\s*(\d{4})$/u, "贷记卡\u00a0$1") : accountName.value);
const scheduleFor = (member: Row) => {
  const presentation = presentations.value.get(member.id);
  return presentation?.hint || (presentation?.settled ? "已结清" : "");
};
const scheduleTitle = (member: Row) => presentations.value.get(member.id)?.title;
const amountsFor = (member: Row) => {
  const presentation = presentations.value.get(member.id);
  const summary = props.credit?.[member.id];
  const row = props.asOf ? currentCreditRow(member, props.asOf, summary) : undefined;
  return presentation?.loan ? { loan:true, loanTotal:presentation.total }
    : { available:summary?.assetDisplay ? row?.available : summary?.available,
        availableObserved:row?.observed === true,
        availableTitle:row?.observed ? `${row.asOf} 的核对值，非银行实时额度` : '按账本已知余额及占额计算' };
};
const hasSecondary = (member: Row) => {
  const amounts = amountsFor(member);
  return amounts.loan || amounts.available != null;
};
const combinedAmounts = computed(() => props.masked ? {} : assetGroupQuotaAmounts(creditGroup.value?.quota, props.asOf ?? "", props.cnyMoney));
const rowHint = computed(() => grouped.value ? creditGroup.value?.schedule?.hint : firstPresentation.value?.hint);
const rowHintTitle = computed(() => grouped.value ? creditGroup.value?.schedule?.title : scheduleTitle(first.value));
const rowSettled = computed(() => !grouped.value && firstPresentation.value?.settled);
const describeMember = (member: Row) => member.included === false ? description.value : undefined;
</script>

<template>
  <component :is="archived ? 'button' : 'div'" class="asset-row-content"
    :class="[`asset-row-${layout}`, { 'asset-row-credit-account': creditType }, archived ? undefined : layout === 'hidden' ? 'hidden-asset-row' : 'row']"
    :type="archived ? 'button' : undefined"
    :aria-label="archived && combinedCredit ? detailLabel : undefined" :aria-haspopup="archived && combinedCredit ? 'dialog' : undefined"
    @click="openRowBackground">
    <component :is="wide ? 'div' : archived ? 'span' : 'button'" ref="heading"
      class="asset-row-heading" :class="wide || archived ? undefined : layout === 'hidden' ? 'hidden-asset-open' : 'account-name'"
      :type="wide || archived ? undefined : 'button'" :data-asset-detail="wide || archived ? undefined : ''"
      :aria-label="wide || archived ? undefined : detailLabel" :aria-describedby="wide || archived ? undefined : description"
      :aria-description="wide || archived ? undefined : rowHintTitle"
      :aria-expanded="wide || archived ? undefined : opened"
      :aria-haspopup="!wide && combinedCredit ? 'dialog' : undefined"
      :aria-keyshortcuts="wide || archived ? undefined : 'ArrowLeft ArrowRight Escape'"
      :title="wide || archived ? undefined : layout === 'hidden' ? '左滑或按左方向键显示操作' : accountName"
      @click="!wide && !archived && openFrom($event)">
      <AccountBadge :account="first" :members="grouped ? members : undefined" :credit-row-type="creditType" />
      <component :is="wide ? 'div' : 'span'" class="asset-row-identity">
        <span class="asset-list-title">
          <button v-if="wide" ref="wideName" type="button" class="account-name asset-list-name" :title="accountName"
            :aria-label="detailLabel" :aria-pressed="grouped ? undefined : pressed" :aria-describedby="description"
            :aria-description="rowHintTitle" :aria-haspopup="combinedCredit ? 'dialog' : undefined" @click="openFrom">{{ rowName }}</button>
          <strong v-else class="asset-list-name" :class="layout === 'phone' ? 'asset-row-name' : layout === 'hidden' ? 'hidden-asset-name' : undefined"
            :title="accountName">{{ rowName }}</strong>
          <span v-if="label" :id="exclusionId" class="asset-row-excluded" title="不计入总资产">{{ label }}</span>
        </span>
        <span v-if="!wide || creditType || (currencyPrompt && grouped)" class="asset-row-meta">
          <span v-if="!wide || creditType" class="asset-row-type">{{ typeLabel }}</span>
          <small v-if="currencyPrompt && grouped && !combinedCredit" role="status">请选择账户币种</small>
          <span v-if="rowHint" class="asset-row-hint" :title="rowHintTitle">{{ rowHint }}</span>
          <small v-if="rowSettled" class="asset-loan-reference">已结清</small>
        </span>
        <slot v-if="!archived && !combinedCredit" name="under-name" :describe-member="describeMember" />
      </component>
    </component>
    <div v-if="combinedCredit" class="asset-row-combined">
      <AssetRowAmounts v-if="money && balance && (!masked || layout !== 'phone')" v-bind="combinedAmounts"
        :balance="balance(members)" currency="CNY" :money="money" :masked="masked" />
    </div>
    <slot v-else name="figures" :describe-member="describeMember" :schedule-for="scheduleFor" :schedule-title="scheduleTitle"
      :amounts-for="amountsFor" :has-secondary="hasSecondary" :credit-row="!!creditType" />
  </component>
</template>

<style scoped>
.asset-row-content { cursor: pointer; }
.asset-row-heading { text-align: start; min-width: 0; }
.asset-row-identity { display: grid; min-width: 0; gap: var(--asset-identity-gap, 0); }
.asset-list-title { display: grid; grid-template-columns: minmax(0, max-content); align-items: center; min-width: 0; }
.asset-list-title:has(> .asset-row-excluded) { grid-template-columns: minmax(0, max-content) max-content; gap: 5px; }
.asset-list-name { min-width: 0; overflow: hidden; text-align: start; text-overflow: ellipsis; white-space: nowrap; }
.asset-row-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 1px 4px;
  min-width: 0;
  color: light-dark(var(--muted), #a7a7a7);
  font-size: var(--asset-meta-size, 12px);
  line-height: var(--asset-meta-leading, inherit);
}
.asset-row-type { min-width: 0; overflow-wrap: anywhere; }
.asset-row-content :deep(.asset-row-hint) { color: light-dark(#666872, #b6b6ba); white-space: nowrap; }
.asset-loan-reference { font-size: inherit; white-space: nowrap; }
.asset-row-heading:has(.asset-row-excluded) { min-width: min-content; }
.asset-row-combined { display: grid; align-content: center; gap: 3px; min-width: 0; text-align: end; }
.asset-row-phone .asset-row-combined { max-width: 60%; }
.asset-row-hidden .asset-row-combined { max-width: min(43vw, 190px); }

.asset-row-phone { --asset-identity-gap: 3px; --asset-meta-size: 11.5px; --asset-meta-leading: 16px; }
.asset-row-phone .asset-row-excluded, .asset-row-hidden .asset-row-excluded {
  font-size: 10px;
  line-height: 16px;
  background: light-dark(#e6e6e8, #292929);
  color: light-dark(#54565e, #aaa);
}
.asset-row-phone .asset-row-meta, .asset-row-hidden .asset-row-meta,
.asset-row-content:not(.asset-row-wide) :deep(.asset-row-hint) { color: light-dark(var(--muted), #929292); }
.asset-row-phone .asset-row-heading {
  display: flex;
  align-items: center;
  gap: 11px;
  flex: 1 1 auto;
  padding: 6px 0;
  min-height: 44px;
  border-radius: 6px;
  background: none;
  line-height: 1.25;
}
.asset-row-phone .asset-row-name { font-size: 15px; line-height: 20px; font-weight: 600; }
.asset-row-phone .asset-row-meta { font-weight: 450; }
.asset-row-phone .account-badge { width: var(--asset-badge-size, 36px); height: var(--asset-badge-size, 36px); flex-basis: var(--asset-badge-size, 36px); }

.asset-row-hidden { --asset-identity-gap: 3px; --asset-meta-size: 11.5px; --asset-meta-leading: 16px; }
.asset-row-hidden:has(.asset-row-excluded) { grid-template-columns: minmax(min-content, 1fr) minmax(0, max-content) auto; }
.asset-row-hidden .asset-row-heading {
  display: grid;
  grid-template-columns: var(--asset-badge-size, 36px) minmax(0, 1fr);
  align-items: center;
  gap: 11px;
  color: inherit;
  padding: 0;
  border: 0;
  background: none;
}
.asset-row-hidden .asset-row-heading:has(.asset-row-excluded) { grid-template-columns: var(--asset-badge-size, 36px) minmax(min-content, 1fr); }
.asset-row-hidden .account-badge { width: var(--asset-badge-size, 36px); height: var(--asset-badge-size, 36px); }
.asset-row-hidden .hidden-asset-name { font-size: 15px; line-height: 20px; font-weight: 600; }

.asset-row-archive {
  --asset-identity-gap: 3px;
  --asset-meta-leading: 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) fit-content(48%);
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 65px;
  padding: 10px 18px;
  background: none;
  border-radius: 0;
  text-align: start;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.asset-row-archive:active { background: light-dark(rgb(0 0 0 / 5%), rgb(255 255 255 / 6%)); }
.asset-row-archive:focus-visible { outline-offset: -3px; border-radius: 10px; }
.asset-row-archive .asset-row-heading { display: flex; align-items: center; gap: 11px; }
.asset-row-archive .asset-list-name { font-size: 15px; font-weight: 600; line-height: 20px; }
.asset-row-archive .account-badge { border-width: 1px; }

.asset-row-wide .asset-row-heading { display: flex; align-items: center; gap: inherit; flex: 1; }
.asset-row-wide .asset-row-identity { flex: 1; }
.asset-row-wide .asset-row-meta { margin-block-start: 2px; }
.asset-row-wide :slotted(.asset-wide-amount) { display: flex; align-items: center; gap: 5px; min-width: 0; }
.asset-row-wide :slotted(.asset-wide-multi) { display: grid; gap: 3px; min-width: 0; text-align: end; }

.asset-row-credit-account { --asset-badge-size: 38px; }
.asset-row-credit-account .account-badge { border-width: 1px; }
.asset-row-credit-account .asset-list-name { color: light-dark(var(--text), white); white-space: normal; overflow-wrap: anywhere; }
.asset-row-credit-account .asset-row-meta, .asset-row-credit-account :deep(.asset-row-hint) {
  color: light-dark(var(--muted), #929292);
}
.asset-row-wide.asset-row-credit-account .asset-list-name { font-weight: 600; }

@media (max-width: 360px) {
  .asset-row-phone .asset-row-heading { gap: 8px; }
  .asset-row-hidden .asset-row-heading { gap: 8px; }
  .asset-row-archive { padding-inline: 12px; gap: 8px; }
  .asset-row-archive .asset-row-heading { gap: 8px; }
}
</style>
