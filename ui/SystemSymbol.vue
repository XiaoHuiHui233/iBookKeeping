<script setup lang="ts">
import { appBase } from "./appBase";
import { computed } from "vue";
import { appearance, systemIcons, systemStyle } from "./systemAppearance";
import SystemArtwork from "./SystemArtwork.vue";
const props = defineProps<{name: string}>();
const icon = computed(() => systemIcons[props.name]);
const override = computed(() => appearance.value.icons[props.name]);
const background = computed(() => {
  if (override.value?.color) return override.value.color;
  if (systemStyle.value.background === "透明") return "transparent";
  if (systemStyle.value.background === "系统") return icon.value?.pastel;
  return icon.value?.color;
});
</script>
<template>
  <span class="system-symbol" aria-hidden="true" :style="{backgroundColor:background}">
    <img v-if="override?.image" alt="" :src="override.image"/>
    <span v-else-if="systemStyle.family === 'Emoji'" class="emoji">{{icon?.emoji}}</span>
    <SystemArtwork v-else-if="systemStyle.family === '彩色' && icon" :motif="icon.motif" :mark="icon.mark"/>
    <img v-else alt="" :src="appBase + 'system-masks/' + encodeURIComponent(name) + '.png'"/>
  </span>
</template>
<style scoped>
.system-symbol {display:inline-grid;place-items:center;flex:none;width:var(--symbol-size,36px);height:var(--symbol-size,36px);border-radius:50%}
img,svg {width:100%;height:100%;display:block;object-fit:contain}
.emoji {font-size:calc(var(--symbol-size,36px) * .64);line-height:1}
</style>
