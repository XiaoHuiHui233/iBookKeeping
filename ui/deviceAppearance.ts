import { computed, ref, watch, watchEffect } from "vue";
import { profileId } from "./store";
import { readPreference, writePreference } from "./appearance";
import {
  choices,
  fonts,
  keypad,
  resolvePreferences,
  type Preferences,
} from "./appearanceOptions";

const memory = new Map<number, Preferences>();
const current = ref(resolvePreferences(null));
const storageKey = (id: number) => "appearance:profile:" + id;
watch(
  profileId,
  (id) => {
    let saved = memory.get(id);
    if (!saved && id) {
      try {
        saved = JSON.parse(readPreference(storageKey(id)) || "null");
      } catch {}
    }
    current.value = resolvePreferences(saved ?? null);
  },
  { immediate: true, flush: "sync" },
);
export const prefs = computed(() => current.value);
export function choose<K extends keyof Preferences>(
  key: K,
  value: Preferences[K],
) {
  const id = profileId.value;
  if (!id || current.value[key] === value) return;
  const next = resolvePreferences({ ...current.value, [key]: value });
  memory.set(id, next);
  current.value = next;
  writePreference(storageKey(id), JSON.stringify(next));
}
export const padRows = computed(() =>
  keypad(prefs.value.order, prefs.value.deletion),
);
export const operators = computed(() =>
  prefs.value.operators
    ? [
        ["+", "×"],
        ["−", "÷"],
      ]
    : [["+"], ["−"]],
);
watchEffect(() => {
  const root = document.documentElement;
  root.style.setProperty("--amount-font", fonts[prefs.value.font]);
  root.dataset.largePad = String(prefs.value.size === "较大");
  const red = "light-dark(#aa3335,#f58685)",
    green = "light-dark(#167446,#70c79c)";
  const [expense, income] =
    prefs.value.palette === choices.palette[1]
      ? [green, red]
      : prefs.value.palette === choices.palette[2]
        ? ["light-dark(#a9500a,#ffac65)", "light-dark(#1765ad,#79baff)"]
        : [red, green];
  root.style.setProperty("--expense-ink", expense);
  root.style.setProperty("--income-ink", income);
});
