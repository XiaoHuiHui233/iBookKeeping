import type { Category } from "./categoryCatalog";
import type { Row } from "./store";
import { glyphs } from "./iconTokens";
import { linearIcon } from "./linearIcons";
import { artwork, drawings, fallbackEmojiFamily } from "./categoryArt";
import { maskPath, categoryIcons, colorfulChoices } from "./entryCategoryMetadata";
import { onBeforeUnmount, ref } from "vue";

export function usePhoneSavingsWidth() {
  const media = matchMedia("(max-width: 767px)");
  const phone = ref(media.matches);
  const resize = () => {
    phone.value = media.matches;
  };
  media.addEventListener("change", resize);
  onBeforeUnmount(() => media.removeEventListener("change", resize));
  return phone;
}

export const phoneSavingTitles: Record<string, string> = {
  fixed: "定额存钱计划",
  flexible: "灵活存钱计划",
  "52-week": "52周存钱法",
  "365-day": "365存钱法",
};

/** Only resolve tokens supported by the local category renderer. */
export function savingSymbol(params?: Row): Category | undefined {
  if (params?.iconImage || typeof params?.icon !== "string") return;
  let icon = params.icon;
  const native = linearIcon(icon) || artwork(icon) || drawings.has(icon) ||
    fallbackEmojiFamily(icon) || maskPath(icon) || Object.hasOwn(categoryIcons, icon) ||
    (icon.startsWith("color:") && Object.hasOwn(colorfulChoices, icon.slice(6))) ||
    (icon.startsWith("legacy:") && Object.hasOwn(glyphs, icon.slice(7)));
  if (!native) {
    if (!Object.hasOwn(glyphs, icon)) return;
    icon = "legacy:" + icon;
  }
  return { icon, color: /^#[0-9a-f]{6}$/i.test(params.iconColor) ? params.iconColor : "#ffa238",
    parent: "", name: "", hidden: false };
}
