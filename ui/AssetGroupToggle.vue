<script setup lang="ts">
import Icon from "./Icon.vue";

defineProps<{ name: string; count: number; total?: string; expanded: boolean; controls?: string }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button type="button" class="asset-group-toggle" :aria-controls="controls" :aria-expanded="expanded" @click="$emit('toggle')">
    <span class="asset-group-label">{{ name }} <span class="asset-group-count">({{ count }})</span></span>
    <span v-if="total !== undefined" class="asset-group-total" :title="total">{{ total }}</span>
    <Icon name="down" :size="14" />
  </button>
</template>

<style scoped>
.asset-group-toggle {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-height: 28px;
  padding: 0 6px;
  text-align: start;
  background: none;
  font-size: 15px;
  line-height: 20px;
  font-weight: 650;
}
.asset-group-toggle::after { content: ""; position: absolute; inset: -7px 0; }
.asset-group-label { min-width: 0; overflow-wrap: anywhere; }
.asset-group-count { white-space: nowrap; font-size: 12px; font-weight: 400; color: light-dark(var(--muted), #929292); }
.asset-group-total {
  margin-inline-start: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: end;
  color: light-dark(var(--muted), #919191);
  font-size: 12px;
  font-weight: 400;
}
.asset-group-toggle svg { flex: none; color: light-dark(var(--muted), #a6a6aa); }
.asset-group-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
</style>