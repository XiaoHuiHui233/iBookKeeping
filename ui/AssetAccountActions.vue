<script setup lang="ts">
import { ref } from "vue";
import type { Row } from "./store";

defineProps<{ account: Row; mode: "menu" | "archive" | "delete"; busy: boolean; error: string }>();
const emit = defineEmits<{
  change: [mode: "" | "archive" | "delete"];
  confirm: [operation: "archive" | "delete" | "unhide"];
  edit: [];
}>();
const first = ref<HTMLButtonElement>();
defineExpose({ focusFirst: () => first.value?.focus({preventScroll: true}) });
</script>

<template>
  <section class="account-detail-actions" aria-label="账户操作">
    <template v-if="mode === 'menu'">
      <button ref="first" type="button" :disabled="busy" @click="emit('edit')">修改</button>
      <button v-if="account.visible === false" type="button" :disabled="busy" @click="emit('confirm', 'unhide')">取消隐藏</button>
      <button type="button" :disabled="busy" @click="emit('change', 'archive')">归档账户</button>
      <button v-if="account.visible === false" type="button" class="destructive" :disabled="busy" @click="emit('change', 'delete')">删除账户</button>
    </template>
    <template v-else>
      <h3>{{ mode === 'archive' ? '确认归档' : '确认删除' }}：{{ account.name }} · {{ account.currency }}</h3>
      <p v-if="mode === 'archive'">归档后可在资产设置中恢复，不会删除该账户的流水。</p>
      <p v-else>删除不可撤销。已有交易或其他引用的账户不能删除；共享账户会从所有账本移除。</p>
      <button ref="first" type="button" :disabled="busy" @click="emit('change', '')">取消</button>
      <button type="button" :class="{destructive: mode === 'delete'}" :disabled="busy" @click="emit('confirm', mode)">{{ mode === 'archive' ? '确认归档' : '确认删除' }}</button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.account-detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px;
  margin: 0 0 12px;
  border-radius: 18px;
  background: var(--detail-card, var(--card));
}
.account-detail-actions.hidden-asset-quick-actions { margin-inline: 16px; }
h3, p { flex-basis: 100%; margin: 0; overflow-wrap: anywhere; }
button { min-height: 44px; background: light-dark(#e9e9ec, #373739); }
.destructive, [role="alert"] { color: light-dark(#a52227, #ff797b); }
</style>
