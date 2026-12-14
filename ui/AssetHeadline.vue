<script setup lang="ts">
import { computed } from "vue";
import { prefs } from "./deviceAppearance";

// Shared display lettering for phone summaries and budgets. Use the formatted
// string as-is for accessibility, other font choices and unsupported glyphs.
const props = defineProps<{ text: string }>();
const strokes: Record<string, string> = {
  '*': 'M15 5v18M7 9l16 10M7 19 23 9',
  '0': 'M3 6a4 4 0 0 1 8 0v16a4 4 0 0 1-8 0Z',
  '1': 'M3 6l5-4v26',
  '2': 'M3 8V6a4 4 0 0 1 8 0c0 3-1 5-2 7L3 25v1h10',
  '3': 'M3 8V6a4 4 0 0 1 8 0v4q0 4-4 4H6h1q4 0 4 4v4a4 4 0 0 1-8 0v-2',
  '4': 'M8 0 2 19h11M10 12v16',
  '5': 'M13 2H3v12q1-3 4-3 4 0 4 4v7a4 4 0 0 1-8 0v-2',
  '6': 'M10 0 4 13q-1 2-1 4v5a4 4 0 0 0 8 0v-6a4 4 0 0 0-8 0',
  '7': 'M3 7V2h8v2L5 28',
  '8': 'M3 6a4 4 0 0 1 8 0v4a4 4 0 0 1-8 0ZM3 18a4 4 0 0 1 8 0v4a4 4 0 0 1-8 0Z',
  '9': 'M4 28l6-13q1-2 1-4V6a4 4 0 0 0-8 0v6a4 4 0 0 0 8 0',
  '¥': 'M2 0l5.5 15L13 0M7.5 15v13',
  '.': 'M3.5 24v4', ',': 'M3.5 24v5',
};
const extra: Record<string, string> = {
  '¥': 'M1 15h13M1 20h13', '-': 'M1 14h11', ',': 'M2 30l3-2',
};
const lettering = computed(() => {
  if (props.text === '* * *') return {width: 90, letters: [0, 30, 60].map(x => ({x, c: '*'}))};
  if (prefs.value.font !== 'DIN' || !/^(-?¥|¥ ?-?)\d[\d,.]*$/.test(props.text)) return;
  const value = props.text.replace(/^¥ ?(-?)/, '$1¥');
  let width = 0;
  const letters = Array.from(value, c => {
    const x = width;
    width += c === '¥' ? 17 : c === ',' || c === '.' ? 7 : 14;
    return { c, x };
  });
  return { width, letters };
});
</script>

<template>
  <template v-if="lettering">
    <span class="sr-only">{{ text }}</span>
    <svg class="asset-lettering" aria-hidden="true" :viewBox="`0 0 ${lettering.width} 32`"
      :width="lettering.width" height="32" fill="none" stroke="currentColor" stroke-linejoin="bevel">
      <g v-for="({c,x},i) in lettering.letters" :key="i" :transform="`translate(${x} 0)`">
        <path v-if="strokes[c]" :d="strokes[c]" stroke-width="3.8" />
        <path v-if="extra[c]" :d="extra[c]" stroke-width="2.2" />
      </g>
    </svg>
  </template>
  <template v-else>{{ text }}</template>
</template>

<style scoped>
.asset-lettering { display: block; max-width: 100%; overflow: hidden; }
</style>
