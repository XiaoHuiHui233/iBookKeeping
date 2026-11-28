<script setup lang="ts">
defineProps<{ label: string }>();
</script>
<template>
  <button type="button" :aria-label="label" class="reorder-handle"><slot/></button>
</template>
<style scoped>
.reorder-handle {
  touch-action: none;
  user-select: none;
  cursor: grab;
}
</style>
