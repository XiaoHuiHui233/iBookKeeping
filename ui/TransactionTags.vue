<script setup lang="ts">
import { computed } from "vue";
import { s, type Row } from "./store";

const props = defineProps<{ event: Row; relatedEvent?: Row }>();
// The journal owns membership; even disabled catalogs and archived tags can
// describe a saved transaction. The event's book supplies only its colors.
const tags = computed(() => {
  const { event, relatedEvent } = props;
  const related = relatedEvent?.book === event.book ? relatedEvent?.tags : undefined;
  const names: string[] = [...(event.tags ?? []), ...(related ?? [])];
  const catalog = s.tagCatalogs?.[props.event.book]?.tags;
  return [...new Set(names)].filter(Boolean).map(name => ({
    name,
    color: catalog?.find(tag => tag.name === name)?.color ?? undefined,
  }));
});
</script>

<template>
  <span v-if="tags.length" class="transaction-tags">
    <span v-for="tag in tags" :key="tag.name" class="transaction-tag"
      :style="{ '--transaction-tag-color': tag.color }">{{ tag.name.startsWith('#') ? tag.name : '#' + tag.name }}</span>
  </span>
</template>

<style scoped>
.transaction-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
  margin-top: 4px;
}
.transaction-tag {
  min-width: 0;
  max-width: 100%;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  white-space: normal;
  overflow-wrap: anywhere;
  color: var(--transaction-tag-color, light-dark(#806000, #ffcc42));
  background: light-dark(rgb(0 0 0 / 6%), rgb(255 255 255 / 9%));
}
</style>
