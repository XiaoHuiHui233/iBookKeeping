<script setup lang="ts">
import Icon from "./Icon.vue";

defineProps<{
  group: string;
  title: string;
  icon: string;
  expanded: boolean;
  tiles: {label: string; amount: string; drillable: boolean}[];
}>();
const emit = defineEmits<{ toggle: []; open: [label: string, trigger: HTMLElement] }>();
</script>

<template>
  <section class="report-metric-group" :data-report-metric-group="group">
    <header class="metric-heading">
      <h2><span class="metric-icon" aria-hidden="true"><Icon :name="icon" :size="11" /></span>{{ title }}</h2>
      <button type="button" class="metric-toggle" :aria-label="`${expanded ? '收起' : '展开'}${title}`"
        :aria-expanded="expanded" @click="emit('toggle')">
        <Icon name="down" :size="16" aria-hidden="true" />
      </button>
    </header>
    <div class="metric-tiles">
      <component v-for="tile in (expanded ? tiles : tiles.slice(0, 2))" :key="tile.label"
        :is="tile.drillable ? 'button' : 'div'" :type="tile.drillable ? 'button' : undefined"
        class="metric-tile" :data-report-metric="tile.label" :aria-haspopup="tile.drillable ? 'dialog' : undefined"
        @click="tile.drillable && emit('open', tile.label, $event.currentTarget)">
        <span>{{ tile.label }}<Icon v-if="tile.drillable" name="right" :size="12" aria-hidden="true" /></span>
        <b>{{ tile.amount }}</b>
      </component>
    </div>
  </section>
</template>

<style scoped>
.report-metric-group {
  margin: 10px 0;
  border-radius: 20px;
  padding: 15px;
  background: light-dark(var(--card), #1c1c1e);
}
.metric-heading, .metric-heading h2 { display: flex; align-items: center; }
.metric-heading { justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.metric-heading h2 { gap: 8px; margin: 0; font-size: 15px; line-height: 20px; color: var(--text); }
.metric-icon {
  display: grid; place-items: center; flex: 0 0 16px; width: 16px; height: 16px;
  border-radius: 4px; background: #ffbf28; color: #2b1c04;
}
.metric-heading .metric-icon svg {
  width: 11px; height: 11px; margin: 0; padding: 0; color: inherit; background: none;
}
.metric-heading .metric-toggle {
  position: relative; min-height: 24px; width: 30px; padding: 0;
  display: grid; place-items: center; background: transparent; color: var(--muted);
}
.metric-toggle::before { content: ""; position: absolute; inset: -7px -7px 0; }
.metric-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
.metric-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.metric-tiles .metric-tile {
  min-width: 0; min-height: 56px; padding: 7px 11px; border-radius: 12px;
  display: flex; flex-direction: column; justify-content: center; align-items: flex-start;
  text-align: start; background: light-dark(var(--cell), #29292c); color: var(--text);
}
.metric-tile span { display: flex; align-items: center; gap: 2px; color: var(--muted); font-size: 13px; line-height: 18px; }
.metric-tile span svg { flex: none; }
.metric-tile b { max-width: 100%; overflow-wrap: anywhere; font: 500 18px/24px var(--amount-font); }
@media (max-width: 600px) {
  /* The existing report column bleeds 4px beyond the page gutter. */
  .report-metric-group { margin-inline: 4px; }
}
@media (min-width: 960px) and (orientation: landscape) {
  .metric-tiles .metric-tile { min-height: 62px; }
  .metric-tile b { font-size: clamp(18px, 1.54vw, 24px); line-height: 1.25; }
}
@media (prefers-reduced-motion: no-preference) {
  .metric-toggle svg { transition: transform .16s ease-out; }
}
</style>
