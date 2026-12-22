<script setup lang="ts">
import { ref } from "vue";
import Icon from "./Icon.vue";

const props = defineProps<{ titleId?: string; entryDisabled?: boolean; archived?: boolean }>();
const emit = defineEmits<{back: []; entry: [event: MouseEvent]}>();
const title = ref<HTMLElement>();
const back = ref<HTMLButtonElement>();
defineExpose({
  focusTitle: () => title.value?.focus({preventScroll:true}),
  focusBack: () => back.value?.focus({preventScroll:true}),
});
</script>

<template>
  <header class="credit-detail-nav">
    <button ref="back" type="button" aria-label="返回" @click="emit('back')"><Icon name="back" :size="22" /></button>
    <h1 :id="titleId" ref="title" tabindex="-1">账户详情</h1>
    <button type="button" :aria-label="archived ? '归档账户不可记账' : '记一笔'" :disabled="entryDisabled"
      :title="archived ? '请先恢复账户' : props.entryDisabled ? '此账户当前不可用于记账' : undefined"
      @click="!entryDisabled && emit('entry', $event)"><Icon name="plus" :size="22" /></button>
  </header>
</template>

<style scoped>
.credit-detail-nav {
  position: sticky;
  inset-block-start: 0;
  z-index: 3;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
  column-gap: 8px;
  padding-block: max(8px, env(safe-area-inset-top)) 12px;
  margin-block-end: 13px;
  background: var(--detail-bg, light-dark(var(--bg), #111));
}
.credit-detail-nav h1 { margin: 0; text-align: center; font-size: 17px; font-weight: 650; line-height: 1.25; }
.credit-detail-nav h1:focus { outline: none; }
.credit-detail-nav button {
  display: grid;
  place-items: center;
  inline-size: 44px;
  block-size: 44px;
  min-block-size: 44px;
  padding: 0;
  border: 1px solid light-dark(rgb(0 0 0 / 10%), rgb(255 255 255 / 12%));
  border-radius: 50%;
  background: light-dark(rgb(0 0 0 / 5%), rgb(255 255 255 / 8%));
}
</style>
