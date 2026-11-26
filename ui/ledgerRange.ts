import type { Row } from "./store";

export const ranges = ["按周查看", "按月查看", "按年查看"] as const;
export const types = [
  "仅显示支出",
  "仅显示收入",
  "显示收支",
  "显示全部",
] as const;
export type Range = (typeof ranges)[number];
export type DataType = (typeof types)[number];

export function moveDate(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function monthAnchor(month: string, start = 1, offset = 0) {
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + offset + 1, 0);
  d.setUTCDate(Math.min(start, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
export function bounds(date: string, range: Range, prefs: {weekStart?: number; monthStart?: number} = {}) {
  const d = new Date(date + "T00:00:00Z");
  if (range === "按周查看") {
    const start = moveDate(date, -(d.getUTCDay() + 7 - (prefs.weekStart ?? 1)) % 7);
    return [start, moveDate(start, 6)];
  }
  const year = date.slice(0, 4);
  if (range === "按年查看") return [year + "-01-01", year + "-12-31"];
  const month = date.slice(0, 7);
  const offset = date < monthAnchor(month, prefs.monthStart) ? -1 : 0;
  return [monthAnchor(month, prefs.monthStart, offset), moveDate(monthAnchor(month, prefs.monthStart, offset + 1), -1)];
}
export function includesType(e: Row, type: DataType) {
  if (type === "显示全部") return true;
  // Accounting amounts include signed refunds and migrated adjustments.
  const expense = Boolean(e.expense) || e.kind === "expense";
  const income = Boolean(e.income) || e.kind === "income";
  return type === "仅显示支出"
    ? expense
    : type === "仅显示收入"
      ? income
      : expense || income;
}
