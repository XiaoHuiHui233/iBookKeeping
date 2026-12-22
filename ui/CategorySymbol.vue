<script setup lang="ts">
import { appBase } from "./appBase";
import { computed } from "vue";
import {
  categoryIcons,
  colorfulChoices,
  maskPath,
} from "./entryCategoryMetadata";
import { linearIcon } from "./linearIcons";
import { glyphs, type IconName } from "./iconTokens";
import { artwork, drawings } from "./categoryArt";
import type { Category } from "./categoryCatalog";
const props = defineProps<{
  row?: Category;
  path: string;
  hasChildren?: boolean;
  creditExpense?: boolean;
}>();
const token = computed(() => props.row?.icon || "");
const art = computed(() => artwork(token.value));
const drawing = computed(() => drawings.get(token.value));
const mask = computed(() => {
  const linear = linearIcon(token.value);
  if (linear) return linear.url;
  const path = maskPath(token.value);
  return path && appBase + "category-masks/" + path.split("/").map(encodeURIComponent).join("/") + ".png";
});
const colorful = computed(() => {
  const id = token.value.slice(6) as keyof typeof colorfulChoices;
  return Object.hasOwn(colorfulChoices, id) ? colorfulChoices[id] : undefined;
});
const geometry = computed(() => {
  if (Object.hasOwn(categoryIcons, token.value))
    return categoryIcons[token.value];
  const id = token.value.slice(7) as IconName;
  return token.value.startsWith("legacy:") && Object.hasOwn(glyphs, id)
    ? glyphs[id]
    : glyphs.tag;
});
</script>
<template>
  <span
    aria-hidden="true"
    class="category-symbol"
    :data-category-path="path"
    :style="{ backgroundColor: creditExpense ? '#eb6755' : row?.color }"
  >
    <img v-if="art" :src="art" alt="" draggable="false" />
    <svg v-else-if="drawing" viewBox="0 0 24 24" :class="{illustration: !creditExpense}"><path :d="drawing[1]" :fill="creditExpense ? 'none' : drawing[0]"/><path :d="drawing[2]" fill="none"/></svg>
    <span v-else-if="token.startsWith('emoji:')">{{ token.slice(6) }}</span>
    <span
      v-else-if="mask"
      class="reference-mask"
      :style="{
        maskImage: `url(${mask})`,
      }"
    />
    <svg v-else viewBox="0 0 24 24">
      <path
        v-if="token.startsWith('color:') && colorful"
        :fill="creditExpense ? 'none' : colorful[0]"
        :d="colorful[1]"
      />
      <path v-else :d="geometry" />
    </svg>
    <i v-if="hasChildren" class="child-badge">•••</i>
  </span>
</template>
<style scoped>
.category-symbol {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--symbol-size, 36px);
  height: var(--symbol-size, 36px);
  border-radius: 50%;
  background: #626268;
  color: white;
}
.category-symbol img { width: 74%; height: 74%; object-fit: contain; }
.illustration { stroke: #382c26; stroke-width: 1.4; }
.reference-mask {
  width: 100%;
  height: 100%;
  background: currentColor;
  mask-size: contain;
  mask-repeat: no-repeat;
}
.child-badge {
  position: absolute;
  right: -1px;
  bottom: -1px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  line-height: 8px;
  color: #222;
  background: white;
  font: 700 6px/8px sans-serif;
  border: 1px solid #202020;
}
svg {
  width: 60%;
  height: 60%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linejoin: round;
  stroke-linecap: round;
}
</style>
