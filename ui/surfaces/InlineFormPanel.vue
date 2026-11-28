<script setup lang="ts">
import { onMounted, ref, watch } from "vue";

const props = defineProps<{ title: string }>();
const emit = defineEmits<{ collapse: [] }>();
const section = ref<HTMLElement>();
function focusPanel() {
  section.value?.querySelector<HTMLElement>("input,select,button")?.focus();
}
onMounted(focusPanel);
watch(() => props.title, focusPanel, { flush: "post" });
</script>
<template>
  <section ref="section" class="entry-options" :aria-label="title">
    <header>
      <strong>{{ title }}</strong><button type="button" @click="emit('collapse')">收起</button>
    </header>
    <slot/>
  </section>
</template>
