<script setup lang="ts">
import { ref } from "vue";
import type { Row } from "./store";
import AnchoredActionMenu from "./surfaces/AnchoredActionMenu.vue";

defineProps<{ account: Row; mode: "menu" | "archive" | "delete"; archived?: boolean; anchor?: HTMLElement; busy: boolean; error: string; loan?: boolean; repay?: boolean }>();
const emit = defineEmits<{
  change: [mode: "" | "archive" | "delete"];
  confirm: [operation: "archive" | "delete" | "hide" | "unhide"];
  edit: [];
  restore: [];
  loanEntry: [action: "repayment" | "adjust"];
}>();
const menu = ref<InstanceType<typeof AnchoredActionMenu>>();
const first = ref<HTMLButtonElement>();
defineExpose({
  focusFirst: () => first.value?.focus({preventScroll: true}),
  closeMenu: () => menu.value?.close(),
});
</script>

<template>
  <AnchoredActionMenu v-if="mode === 'menu' && anchor" ref="menu" :anchor="anchor" :archive-bubble="archived" label="账户操作" @dismiss="!busy && emit('change', '')">
    <button ref="first" type="button" class="action-pill" :autofocus="archived" :disabled="busy" @click="emit('edit')">修改</button>
    <template v-if="loan && !archived">
      <button v-if="repay" class="action-pill" type="button" :disabled="busy" @click="emit('loanEntry', 'repayment')">还款</button>
      <button class="action-pill" type="button" :disabled="busy" @click="emit('loanEntry', 'adjust')">调整余额</button>
    </template>
    <button v-if="archived" type="button" class="action-pill" :disabled="busy" @click="emit('restore')">取消归档</button>
    <button v-else type="button" class="action-pill" :disabled="busy" @click="emit('confirm', account.visible === false ? 'unhide' : 'hide')">
      {{ account.visible === false ? '取消隐藏' : '隐藏' }}
    </button>
    <button v-if="!archived" type="button" class="action-pill" :disabled="busy" @click="emit('change', 'archive')">归档账户</button>
    <button type="button" class="action-pill destructive" :disabled="busy" @click="emit('change', 'delete')">删除账户</button>
    <p v-if="error" class="action-error" role="alert">{{ error }}</p>
  </AnchoredActionMenu>
  <section v-else-if="mode !== 'menu'" class="account-detail-actions" aria-label="账户操作">
    <h3>{{ mode === 'archive' ? '确认归档' : '确认删除' }}：{{ account.name }} · {{ account.currency }}</h3>
    <p v-if="mode === 'archive'">归档后可在资产设置中恢复，不会删除该账户的流水。</p>
    <p v-else>删除不可撤销。已有交易或其他引用的账户不能删除；共享账户会从所有账本移除。</p>
    <button ref="first" type="button" :disabled="busy" @click="emit('change', '')">取消</button>
    <button type="button" :class="{destructive: mode === 'delete'}" :disabled="busy" @click="emit('confirm', mode)">{{ mode === 'archive' ? '确认归档' : '确认删除' }}</button>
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
.action-pill {
  width: 100%;
  min-height: 48px;
  padding: 5px 12px;
  border: 0;
  border-radius: 999px;
  background: light-dark(rgb(0 0 0 / 6%), rgb(255 255 255 / 15%));
  color: inherit;
  font-size: 16px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.archive-action-bubble .action-pill { color: #fff; background: rgb(255 255 255 / 14%); }
.archive-action-bubble .action-pill.destructive { color: #ff797b; }
.archive-action-bubble .action-pill:active:not(:disabled) { background: rgb(255 255 255 / 22%); }
.action-pill:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.action-pill:active:not(:disabled) { background: light-dark(rgb(0 0 0 / 12%), rgb(255 255 255 / 18%)); }
.action-error { padding: 2px 6px; }
.destructive, [role="alert"] { color: light-dark(#a52227, #ff797b); }
</style>
