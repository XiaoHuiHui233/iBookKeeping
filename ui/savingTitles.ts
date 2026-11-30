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

export const archiveKinds: Record<string, string> = {
  flexible: "灵活存钱", fixed: "定额存钱", "52-week": "52周存钱", "365-day": "365存钱",
};
export const archivePeriods: Record<string, string> = {
  day: "每日", week: "每周", month: "每月", year: "每年",
};
export function chineseDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return year + "年" + month + "月" + day + "日";
}
export interface ArchiveCard { date: string; amount: number; check?: Row }
export function archiveCards(plan: Row): ArchiveCard[] {
  const checks: Row[] = plan.checks;
  if (plan.kind === "flexible") return checks.map(check => ({date: check.date, amount: check.amount, check}));
  const params = plan.parameters;
  const weekly = plan.kind === "52-week", daily = plan.kind === "365-day";
  const count = weekly ? 52 : daily ? 365 : Number(params.count ?? 12);
  const period = weekly ? "week" : daily ? "day" : params.period ?? "month";
  const unit = Math.round(Number(params.amount) * 100);
  const increment = weekly || daily ? Math.round(Number(params.increment ?? params.amount) * 100) : 0;
  const byDate = new Map<string, Row[]>();
  for (const check of checks) {
    const matches = byDate.get(check.date) ?? [];
    matches.push(check);
    byDate.set(check.date, matches);
  }
  const start = new Date(plan.start + "T00:00:00Z");
  return Array.from({length: count}, (_, index) => {
    const due = new Date(start);
    if (period === "week" || period === "day") due.setUTCDate(start.getUTCDate() + index * (period === "week" ? 7 : 1));
    else {
      due.setUTCMonth(start.getUTCMonth() + index * (period === "year" ? 12 : 1) + 1, 0);
      due.setUTCDate(Math.min(start.getUTCDate(), due.getUTCDate()));
    }
    const date = due.toISOString().slice(0, 10);
    const amount = unit + index * increment;
    const matches = byDate.get(date)?.filter(check => check.amount === amount);
    return { date, amount, check: matches?.length === 1 ? matches[0] : undefined };
  });
}
