import { ref, watchEffect } from "vue";

const system = matchMedia("(prefers-color-scheme: dark)");
const dark = ref(system.matches);
system.addEventListener("change", (e) => (dark.value = e.matches));
export const appearance = ref(localStorage.getItem("appearance") || "system");
watchEffect(() => {
  localStorage.setItem("appearance", appearance.value);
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
