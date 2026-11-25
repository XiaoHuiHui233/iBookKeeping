<script setup lang="ts">
import { glyphs, type IconName } from './iconTokens';

withDefaults(defineProps<{ name: string; size?: number | string }>(), { size: 22 });
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="name === 'more' ? 3.7 : 1.85"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    style="flex-shrink: 0; vertical-align: middle"
  >
    <path :d="glyphs[name as IconName] ?? glyphs.receipt" />
  </svg>
</template>
