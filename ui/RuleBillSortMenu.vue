<script setup lang="ts">
import { useSurfacePlacement } from "./surfaces/placement";
import { nextTick, ref } from "vue";
import { useRulePicker } from "./useRulePicker";

type Field = "time" | "amount";
type Direction = "asc" | "desc";
const props = defineProps<{
  anchor: HTMLElement;
  field: Field;
  direction: Direction;
}>();
const emit = defineEmits<{ close: []; select: [Field, Direction] }>();
const pending = ref<Field>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
function position() {
  if (!panel.value) return;
  const rect = props.anchor.getBoundingClientRect();
  panel.value.style.right =
    Math.max(8, document.documentElement.clientWidth - rect.right) + "px";
  panel.value.style.top =
    Math.min(
      props.anchor.closest("#rule-bills-tools") ? rect.top : rect.bottom + 6,
      window.innerHeight - panel.value.offsetHeight - 8,
    ) + "px";
}
useSurfacePlacement(position, "anchor");
async function submenu(field: Field) {
  pending.value = field;
  await nextTick();
  panel.value?.querySelector("button")?.focus();
}
function choose(direction: Direction) {
  if (pending.value) emit("select", pending.value, direction);
  dismiss();
}
</script>
<template>
  <dialog
    ref="panel"
    class="rule-sort"
    :class="{ schedule: !!anchor.closest('#rule-bills-tools') }"
    :aria-label="
      pending ? (pending === 'time' ? '按时间排序' : '按金额排序') : '账单排序'
    "
    @click="backdrop"
    @cancel.prevent="dismiss"
    @keydown.esc.stop.prevent="dismiss"
  >
    <template v-if="!pending">
      <button @click="submenu('time')">
        按时间排序<span aria-hidden="true">›</span>
      </button>
      <button @click="submenu('amount')">
        按金额排序<span aria-hidden="true">›</span>
      </button>
    </template>
    <template v-else>
      <button
        v-for="d in ['asc', 'desc'] as const"
        :key="d"
        :aria-pressed="pending === field && direction === d"
        @click="choose(d)"
      >
        {{ d === "asc" ? "升序" : "降序"
        }}<span v-if="pending === field && direction === d" aria-hidden="true"
          >✓</span
        >
      </button>
    </template>
  </dialog>
</template>
<style scoped>
dialog.rule-sort {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 4px 12px;
  width: min(190px, calc(100vw - 16px));
  color: var(--text);
  background: color-mix(in srgb, var(--card) 83%, transparent);
  backdrop-filter: blur(20px);
  border: 1px solid color-mix(in srgb, var(--text) 14%, transparent);
  border-radius: 16px;
  box-shadow: 0 6px 24px #0003;
}
.rule-sort::backdrop {
  background: transparent;
}
.rule-sort button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 44px;
  background: transparent;
  color: inherit;
  border: 0;
  border-radius: 0;
  font: inherit;
  padding: 0 5px;
}
.rule-sort button + button {
  border-top: 1px solid var(--line);
}
.rule-sort span {
  color: var(--muted);
}
.rule-sort button:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: -2px;
}
dialog.rule-sort.schedule {
  width: min(248px, calc(100vw - 32px));
  padding: 7px 20px;
  border-radius: 30px;
  background: light-dark(#ffffffe0, #343434d9);
}
.schedule button { font-size: 16px; }
.schedule span { color: inherit; font-size: 23px; }
</style>
