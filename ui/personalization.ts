import { computed, shallowReactive, type ComputedRef } from "vue";

export const choices = {
  completionHaptic: ["none", "single", "double"],
  minimumDecimals: [0, 1, 2],
  entryTimeStyle: ["calendar", "compact"],
  categoryStyle: ["popup", "inline"],
  homeButtonStyle: ["floating", "inline"],
  entryOptionsStyle: ["standard", "compact"],
} as const;
const tabs = ["books", "assets", "savings", "reports"] as const;
export type Tab = (typeof tabs)[number];
const switches = {
  haptics: true,
  backgroundBlur: true,
  groupThousands: true,
  showSigns: true,
  recommendNotes: true,
  notesFirst: false,
  rememberEntryType: false,
  copyCurrentTime: true,
  copyCurrentLocation: true,
  billFlags: true,
  expenseDiscount: true,
  hideRootCategories: false,
  fuzzyAmount: false,
  retainSearchFilters: false,
};
export type Personalization = typeof switches & {
  [K in keyof typeof choices]: (typeof choices)[K][number];
} & { tabOrder: Tab[] };
const defaults: Personalization = {
  ...switches,
  completionHaptic: "double",
  minimumDecimals: 2,
  entryTimeStyle: "calendar",
  categoryStyle: "popup",
  homeButtonStyle: "floating",
  entryOptionsStyle: "standard",
  tabOrder: [...tabs],
};
const cache = shallowReactive(new Map<string, Personalization>());
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null) cache.clear();
    else if (cache.has(event.key)) cache.delete(event.key);
  });
}
function validate(input: any): Personalization {
  const result = { ...defaults, tabOrder: [...tabs] };
  for (const key of Object.keys(switches) as (keyof typeof switches)[])
    if (typeof input?.[key] === "boolean") result[key] = input[key];
  for (const key of Object.keys(choices) as (keyof typeof choices)[])
    if ((choices[key] as readonly unknown[]).includes(input?.[key]))
      Object.assign(result, { [key]: input[key] });
  const order = input?.tabOrder;
  if (
    Array.isArray(order) &&
    order.length === tabs.length &&
    tabs.every((tab) => order.includes(tab))
  )
    result.tabOrder = [...order];
  return result;
}
export function usePersonalization(
  owner: () => number | string | null | undefined,
) {
  const key = computed(() => {
    const id = owner();
    return id == null ? null : "ibook.personalization." + id;
  });
  const prefs: ComputedRef<Personalization> = computed(() => {
    if (!key.value) return validate(null);
    if (!cache.has(key.value)) {
      let input;
      try {
        input = JSON.parse(localStorage.getItem(key.value) || "null");
      } catch {}
      cache.set(key.value, validate(input));
    }
    return cache.get(key.value)!;
  });
  function set<K extends keyof Personalization>(
    field: K,
    value: Personalization[K],
  ): void {
    if (!key.value) return;
    const next = validate({ ...prefs.value, [field]: value });
    cache.set(key.value, next);
    try {
      localStorage.setItem(key.value, JSON.stringify(next));
    } catch {}
  }
  return { prefs, set };
}

export type EntryMode = "expense" | "income" | "transfer";
const recentModes = new Map<number,EntryMode>();
export function lastEntryMode(owner:number):EntryMode {
  try {
    const saved=localStorage.getItem("ibook.entryMode."+owner);
    if (saved==="expense" || saved==="income" || saved==="transfer") return saved;
  } catch {}
  return recentModes.get(owner) ?? "expense";
}
export function rememberEntryMode(owner:number, mode:EntryMode) {
  recentModes.set(owner,mode);
  try {localStorage.setItem("ibook.entryMode."+owner,mode)} catch {}
}
