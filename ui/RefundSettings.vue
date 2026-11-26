<script setup lang="ts">
import { ref } from 'vue';
import { s, write } from './store';

const props = defineProps<{ owner: number; billImages?: boolean }>();
const refunds = [
  { key: 'refundEnabled', title: '开启退款', hint: '开启后，可以对消费账本执行退款操作' },
  { key: 'showRefundReceipts', title: '显示退款入账' },
] as const;
const images = [
  { key: 'billImagesEnabled', title: '账单图片', hint: '记录账单可添加图片' },
  { key: 'showBillImages', title: '账单列表展示图片' },
] as const;
type Key = (typeof refunds | typeof images)[number]['key'];
const enabled = (key: Key) => s.settings[key] ?? (key !== 'showBillImages');
const saving = ref(false);
const error = ref('');
async function toggle(key: Key) {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try { await write('settings', { owner: props.owner, [key]: !enabled(key) }); }
  catch (e) { error.value = e instanceof Error ? e.message : '保存失败，请重试'; }
  finally { saving.value = false; }
}
</script>

<template>
  <section role="group" :aria-label="billImages ? '账单图片设置' : '退款设置'" class="refund-options" :class="{ 'image-options': billImages }">
    <label v-for="option in billImages ? images : refunds" :key="option.key">
      <span>{{ option.title }}<small v-if="'hint' in option" :id="option.key + '-hint'">{{ option.hint }}</small></span>
      <input type="checkbox" role="switch" :aria-label="option.title"
        :aria-describedby="'hint' in option ? option.key + '-hint' : undefined" :checked="enabled(option.key)"
        :disabled="saving" @click.prevent="toggle(option.key)" />
    </label>
  </section>
  <p v-if="error" role="alert">{{ error }}</p>
</template>

<style scoped>
.refund-options { border-radius: 26px; padding: 0 0 0 20px; margin: 20px 0 0; background: var(--card); }
.refund-options label { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0; padding: 8px 18px 8px 0; min-height: 64px; cursor: pointer; font-size: 16px; }
.refund-options label + label { border-top: 1px solid var(--line); min-height: 56px; }
.image-options { padding: 0; background: transparent; }
.image-options label { background: var(--card); border-radius: 26px; padding-left: 20px; }
.image-options label + label { border: 0; margin-top: 16px; }
.refund-options small { margin-top: 2px; font-size: 11px; }
.refund-options input { appearance: none; flex: none; width: 63px; height: 28px; min-height: 28px; padding: 2px; margin: 0; border: 0; border-radius: 20px; background: var(--muted); cursor: pointer; }
.refund-options input:checked { background: #34c759; }
.refund-options input::before { content: ''; display: block; width: 36px; height: 24px; border-radius: 20px; background: white; }
.refund-options input:checked::before { transform: translateX(23px); }
@media not all and (min-width: 960px) and (orientation: landscape) {
  :global(main.refundSettings), :global(main.billImageSettings) { padding-top: max(59px, env(safe-area-inset-top)); }
  :global(.refundSettings > .topline), :global(.refundSettings .topline .round), :global(.billImageSettings > .topline), :global(.billImageSettings .topline .round) { height: 44px; }
  :global(.refundSettings .topline .round), :global(.billImageSettings .topline .round) { width: 44px; background: var(--cell); }
}
</style>
