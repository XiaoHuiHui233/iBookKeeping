<script setup lang="ts">
import { ref } from "vue";
import { locationPreferences, write } from "./store";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: number }>();
defineEmits<{ back: [] }>();
const rows = [
  ["enabled", "记账位置"],
  ["auto", "记账时自动记录位置"],
  ["display", "账单列表展示位置"],
] as const;
const busy = ref(false),
  error = ref("");
async function toggle(key: keyof typeof locationPreferences.value) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await write("settings", {
      owner: props.owner,
      location: { [key]: !locationPreferences.value[key] },
    });
  } catch (e) {
    error.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <main class="location-settings">
    <header>
      <button aria-label="返回" @click="$emit('back')">
        <Icon name="back" :size="21" />
      </button>
      <h1>记账位置</h1>
    </header>
    <section>
      <label v-for="[key, name] in rows" :key="key">
        <span
          >{{ name
          }}<small v-if="key === 'enabled'"
            >开启后记录账单可添加位置</small
          ></span
        >
        <input
          type="checkbox"
          role="switch"
          :aria-label="name"
          :checked="locationPreferences[key]"
          :disabled="
            busy || (key !== 'enabled' && !locationPreferences.enabled)
          "
          @click.prevent="toggle(key)"
        />
      </label>
    </section>
    <p v-if="error" role="alert">{{ error }}</p>
  </main>
</template>
<style scoped>
.location-settings {
  --u: clamp(0.9px, 0.277778vw, 1.1px);
  --shell: #111;
  --row: #1c1c1c;
  --back: #303030;
  --text: white;
  --secondary: #aaa;
  min-height: 100dvh;
  padding: calc(env(safe-area-inset-top) + 11 * var(--u)) calc(15 * var(--u))
    max(16px, env(safe-area-inset-bottom));
  color: var(--text);
  background: var(--shell);
}
:global(html[data-theme="light"] .location-settings) {
  --shell: #f4f4f4;
  --row: white;
  --text: #191919;
  --back: white;
  --secondary: #666;
}
header {
  position: relative;
  display: grid;
  grid-template-columns: 1fr;
  place-items: center;
  height: calc(40 * var(--u));
}
header button {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(40 * var(--u));
  height: 100%;
  border-radius: 50%;
  padding: 0;
  display: grid;
  place-items: center;
  background: var(--back);
  color: inherit;
  box-shadow: inset 0 1px 1px #ffffff24;
}
h1 {
  margin: 0;
  font-size: calc(16 * var(--u));
  font-weight: 600;
}
section {
  display: grid;
  gap: calc(14 * var(--u));
  background: transparent;
  padding: 0;
  margin: calc(19 * var(--u)) 0 0;
}
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding: 0 calc(16 * var(--u));
  height: calc(48 * var(--u));
  border-radius: 100px;
  background: var(--row);
  font-size: calc(15.5 * var(--u));
}
label:first-child {
  height: calc(59 * var(--u));
}
small {
  display: block;
  font-size: calc(10.5 * var(--u));
  color: var(--secondary);
}
input {
  appearance: none;
  position: relative;
  width: calc(58 * var(--u));
  height: calc(26 * var(--u));
  margin: 0;
  border: 0;
  border-radius: 100px;
  background: #59585d;
  cursor: pointer;
}
input:checked {
  background: #2fd159;
}
input::before {
  content: "";
  position: absolute;
  inset: calc(2 * var(--u)) auto calc(2 * var(--u)) calc(2 * var(--u));
  width: calc(32 * var(--u));
  border-radius: 100px;
  background: white;
}
input:checked::before {
  left: auto;
  right: calc(2 * var(--u));
}
input:disabled {
  opacity: 0.55;
}
</style>
