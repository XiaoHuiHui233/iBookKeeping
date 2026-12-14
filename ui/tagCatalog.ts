import { s } from "./store";
import palette from "./tagColorCatalog.json";

export interface Tag {
  name: string;
  color: string | null;
  colorSource?: "system";
  group: number | null;
  archived: boolean;
}
export interface Group {
  id: number;
  name: string;
}
export interface TagCatalog {
  enabled: boolean;
  version: string;
  groups: Group[];
  tags: Tag[];
}
export const colors = palette;
export function catalog(book: number): TagCatalog {
  return (
    s.tagCatalogs?.[book] ?? {
      enabled: true,
      version: "",
      groups: [],
      tags: (s.settings.tags || []).map((name: string) => ({
        name,
        color: null,
        group: null,
        archived: false,
      })),
    }
  );
}
export function tagColor(book: number, tag: Pick<Tag, "name" | "color">) {
  if (tag.color && /^#[0-9a-f]{6}$/i.test(tag.color)) return tag.color;
  // Same read-time fallback the server freezes under the old name on rename.
  let value = 2166136261;
  for (const ch of `${book}:${tag.name}`) value = Math.imul(value ^ ch.codePointAt(0)!, 16777619);
  return colors[(value >>> 0) % colors.length];
}

function rgb(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(channels: number[]) {
  return channels.reduce((total, ch, i) => {
    const x = ch / 255;
    return total + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  }, 0);
}
function readableInk(source: number[], dark: boolean) {
  // Conservative theme surfaces, including a 12%-tinted bill chip.
  const surface = rgb(dark ? "#303034" : "#f0f0f0");
  const bg = luminance(surface.map((ch, i) => ch * 0.88 + source[i] * 0.12));
  const mix = (fraction: number) => source.map(ch => Math.round(ch + ((dark ? 255 : 0) - ch) * fraction));
  const legible = (ink: number[]) => {
    const fg = luminance(ink);
    return (dark ? (fg + 0.05) / (bg + 0.05) : (bg + 0.05) / (fg + 0.05)) >= 4.5;
  };
  let low = 0, high = legible(source) ? 0 : 100;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (legible(mix(mid / 100))) high = mid;
    else low = mid + 1;
  }
  return "#" + mix(high / 100).map(n => n.toString(16).padStart(2, "0")).join("");
}
const styles = new Map<string, {"--tag-color": string; "--tag-ink": string}>();
export function tagStyle(book: number, tag: Pick<Tag, "name" | "color">) {
  const color = tagColor(book, tag);
  const saved = styles.get(color);
  if (saved) return saved;
  const source = rgb(color);
  const style = {"--tag-color": color, "--tag-ink": `light-dark(${readableInk(source, false)}, ${readableInk(source, true)})`};
  if (styles.size >= 256) styles.clear();
  styles.set(color, style);
  return style;
}
export function sections(c: TagCatalog, selected: string[] = []) {
  const tags = c.tags.filter(
    (t) => (c.enabled && !t.archived) || selected.includes(t.name),
  );
  for (const name of selected)
    if (!tags.some((t) => t.name === name))
      tags.push({ name, color: null, group: null, archived: false });
  return [...c.groups, { id: null, name: "未分组" }].map((g) => ({
    ...g,
    tags: tags.filter((t) => t.group === g.id),
  }));
}

export interface TagChange {
  before: string;
  after: string;
  rename?: { from: string; to: string };
}
