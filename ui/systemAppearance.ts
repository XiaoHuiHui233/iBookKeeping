import { computed, ref } from "vue";
import groups from "../ledger/systemIcons.json";

export const systemIcons = Object.fromEntries(groups.flatMap(group => group.items.map(icon => [icon.name, icon] as const)));
export interface Appearance {
  style: string;
  icons: Record<string, {color?: string; image?: string}>;
}
export const defaultAppearance = (): Appearance => ({style:"线性", icons:{}});
export const appearance = ref<Appearance>(defaultAppearance());
export const systemStyle = computed(() => {
  const [family, background] = appearance.value.style.split(":");
  return {family, background, label: background ? `${family}（${background}）` : family};
});
