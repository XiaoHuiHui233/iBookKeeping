import { s } from "./store";
export interface Category {
  name: string;
  parent: string;
  icon: string;
  color: string;
  hidden: boolean;
  order?: number;
}
export type Catalog = Record<string, Category>;
export function catalog(book: number, operation: string): Catalog {
  return s.catalogs?.[book]?.[operation] ?? {};
}
export function available(book: number, operation: string) {
  return Object.entries(catalog(book, operation))
    .filter(([, row]) => !row.hidden)
    .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0));
}
export function groupCategories(book: number, operation: string) {
  const groups = new Map<string, [string, Category][]>();
  for (const item of available(book, operation)) {
    const parent = item[1].parent;
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent)!.push(item);
  }
  return groups;
}
export function categoryLabel(rows: Catalog, path: string) {
  const row = rows[path];
  if (row?.parent) {
    const parent = rows[row.parent]?.name ?? row.parent;
    return parent + "-" + row.name;
  }
  return row?.name ?? path.split("/").join("-");
}
export function categoryOperation(kind: string) {
  return ["expense", "refund", "installment", "receipt"].includes(kind)
    ? "expense"
    : kind === "income"
      ? "income"
      : "";
}

export function eventCategoryLabel(event: import("./store").Row) {
  return categoryLabel(
    catalog(event.book, categoryOperation(event.kind)),
    event.categoryPath ?? event.category ?? "",
  );
}

export function paramsCategoryLabel(params?: import("./store").Row) {
  return params
    ? categoryLabel(
        catalog(params.book, params.operation ?? "expense"),
        params.category || "",
      )
    : "";
}
