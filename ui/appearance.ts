import { ref, watch, watchEffect } from "vue";

// These preferences remain usable in memory when the browser blocks persistence.
export function readPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The caller already holds the current value.
  }
}

const system = matchMedia("(prefers-color-scheme: dark)");
const dark = ref(system.matches);
system.addEventListener("change", (e) => (dark.value = e.matches));
export const appearance = ref(readPreference("appearance") || "system");
watch(appearance, value => writePreference("appearance", value), { flush: "sync" });
watchEffect(() => {
  document.documentElement.dataset.theme =
    appearance.value === "system"
      ? dark.value
        ? "dark"
        : "light"
      : appearance.value;
});
const landscape = matchMedia("(min-width: 960px) and (orientation: landscape)");
export const tablet = ref(landscape.matches);
landscape.addEventListener("change", (e) => (tablet.value = e.matches));

const phoneWidth = matchMedia("(max-width: 600px)");
export const phone = ref(phoneWidth.matches);
phoneWidth.addEventListener("change", (e) => (phone.value = e.matches));
