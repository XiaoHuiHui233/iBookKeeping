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
.numeric-keypad :is(.entry-done, .equals) {
  grid-column: 4;
  grid-row: 3 / span 2;
}
</style>
