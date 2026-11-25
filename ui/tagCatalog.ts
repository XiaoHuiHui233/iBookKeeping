import { s } from "./store";

export interface Tag {
  name: string;
  color: string | null;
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
export const colors = [
  "#ff982d",
  "#ffcc42",
  "#56aff1",
  "#0086ff",
  "#6558d3",
  "#ed497c",
  "#bd72cb",
  "#aa967b",
  "#99999d",
  "#68bc96",
];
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
export function tagColor(t: Tag) {
  return (
    t.color ||
    colors[
      Array.from(t.name).reduce((sum, ch) => sum + ch.codePointAt(0)!, 0) %
        colors.length
    ]
  );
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
