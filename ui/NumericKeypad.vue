<script setup lang="ts">
import { padRows, operators } from "./deviceAppearance";

defineProps<{
  finish: () => void | Promise<void>;
  embedded?: boolean;
  disabled?: boolean;
  finishDisabled?: boolean;
  finishLabel?: string;
}>();
const emit = defineEmits<{ press: [key: string] }>();
</script>
<template>
  <div class="numeric-keypad" :class="embedded ? 'entry-pad' : 'rule-pad'">
    <template v-for="(row, i) in padRows" :key="i">
      <button
        v-for="key in row"
        :key="key"
        type="button"
        :aria-label="key"
        :disabled="disabled"
        @click="emit('press', key)"
      >
        {{ key === "删除" ? "⌫" : key }}
      </button>
      <div v-if="i < 2" :class="embedded ? 'entry-ops' : 'operators'">
        <button
          v-for="op in operators[i]"
          :key="op"
          type="button"
          :disabled="disabled"
          @click="emit('press', op)"
        >
          {{ op }}
        </button>
      </div>
      <button
        v-if="i === 2"
        type="button"
        :class="embedded ? 'entry-done' : 'equals'"
        :aria-label="finishLabel"
        :disabled="finishDisabled"
        @click="finish()"
      >
        <slot>完成</slot>
      </button>
    </template>
  </div>
</template>

<style>
.numeric-keypad {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(var(--numeric-action-min, 0px), 1fr);
  gap: 6px;
}
.numeric-keypad button {
  padding: 0;
  min-width: 0;
}
.numeric-keypad.entry-pad button[aria-label="删除"] {
  font-size: 0;
  position: relative;
}
.numeric-keypad.entry-pad button[aria-label="删除"]::before {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 24px;
  height: 20px;
  background: currentColor;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 20'%3E%3Cpath fill-rule='evenodd' d='M1.4 8.7 7.7 2.5Q8.3 2 9.2 2H20Q23 2 23 5V15Q23 18 20 18H9.2Q8.3 18 7.7 17.5L1.4 11.3Q.1 10 1.4 8.7ZM10 7.4 12.6 10 10 12.6 10.9 13.5 13.5 10.9 16.1 13.5 17 12.6 14.4 10 17 7.4 16.1 6.5 13.5 9.1 10.9 6.5Z'/%3E%3C/svg%3E") center/contain no-repeat;
}
.numeric-keypad :is(.entry-done, .equals) {
  grid-column: 4;
  grid-row: 3 / span 2;
}
</style>
