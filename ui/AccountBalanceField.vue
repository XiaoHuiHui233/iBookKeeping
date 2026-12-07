<script setup lang="ts">
defineProps<{ label: string; value: string; blocked: boolean; archived: boolean }>();
const emit = defineEmits<{ open: [event: Event] }>();
</script>

<template>
  <div v-if="blocked">{{ label }}<span class="tail">{{ archived ? '已归档，不能调整' : '当前余额不可调整' }}</span></div>
  <button v-else type="button" @click="emit('open', $event)">{{ label }}<span class="tail arrow" :class="{ muted: !value }">{{ value || `请输入${label}` }}</span></button>
</template>
