<script setup lang="ts">
import { computed } from "vue";
import AccountBadge from "./AccountBadge.vue";
import type { Row } from "./store";

const props = defineProps<{account: Row; members?: Row[]; loan?: boolean}>();
const nameParts = computed(() => /^(.*贷记卡)(\d{4})$/.exec(props.account.name));
</script>

<template>
  <div class="credit-summary-identity">
    <AccountBadge :account="account" :members="members" :credit-row-type="loan ? '贷款' : undefined" />
    <h2><template v-if="nameParts">{{ nameParts[1] }}<span class="credit-name-tail">{{ nameParts[2] }}</span></template><template v-else>{{ account.name }}</template>
      <span v-if="account.included === false && !members" class="asset-row-excluded" title="不计入总资产">不计入</span></h2>
    <div class="credit-summary-actions"><slot /></div>
  </div>
</template>

<style scoped>
.credit-summary-identity { display: flex; align-items: center; gap: 10px; }
.credit-summary-identity .account-badge { width: 34px; height: 34px; flex-basis: 34px; border: 1px solid light-dark(rgb(0 0 0 / 14%), rgb(255 255 255 / 30%)); }
.credit-summary-identity h2 { flex: 1; min-width: 0; margin: 0; font-size: 16px; font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
.credit-name-tail { display: inline-block; margin-inline-start: .3em; }
.asset-row-excluded { display: inline-block; font-size: 10px; margin-inline-start: 5px; }
.credit-summary-actions { display: flex; flex: none; align-items: center; gap: 8px; }
.credit-summary-actions:empty { display: none; }
.credit-summary-actions > :deep(button) {
  position: relative; min-width: 45px; min-height: 23px; padding: 2px 5px;
  border: 0; border-radius: 99px; background: light-dark(#ebebed, #262626); color: inherit;
  font-size: 12.5px; font-weight: 500; line-height: 19px;
}
.credit-summary-actions > :deep(button)::after { content: ""; position: absolute; inset: -10.5px -3px; }
</style>
