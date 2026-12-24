import { moveDate } from "./ledgerRange";
import type { Row } from "./store";

export type CategoryReportRequest = {
  owner: number;
  category: { book: number; metric: "expense" | "income"; operation: string; path: string; descendants: boolean };
  period: string;
  date: string;
  start?: string;
  end?: string;
  books: number[];
  accounts: number[];
  tags: string[];
  currency: string;
  convert: boolean;
};
export type CategoryReportSelection = { label: string; request: CategoryReportRequest };
export type CategoryRankContext = Omit<CategoryReportRequest, "owner" | "category" | "start" | "end"> & {
  label: string; metric: "expense" | "income"; start: string; end: string;
};
export type OpenCategoryRank = (id: string, descendants: boolean, event: MouseEvent, rank: CategoryRankContext) => void;
export type CategoryReportRow = { event: Row; amount: number };
type UnlinkedCategoryDay = { date: string; amount: number; count: number };
export type CategoryReportData = {
  start: string; end: string; today: string; currency: string; amount: number; rows: CategoryReportRow[];
  unlinkedDays?: UnlinkedCategoryDay[];
};

export const dayCount = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
export function shiftCategoryPeriod(request: CategoryReportRequest, start: string, end: string, direction: -1 | 1) {
  const date = moveDate(direction < 0 ? start : end, direction);
  if (!/^\d{4}-/.test(date) || date.startsWith("0000-")) return;
  if (request.period !== "custom") return { ...request, date };
  const length = direction * dayCount(start, end);
  const bounds = { start: moveDate(start, length), end: moveDate(end, length) };
  if (!Object.values(bounds).every(d => /^\d{4}-/.test(d) && !d.startsWith("0000-"))) return;
  return { ...request, date, ...bounds };
}

export function categoryPeriodTitle(start: string, end: string, period: string) {
  const [y, m, d] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  if (period === "year") return `${y}年`;
  if (period === "month" && d === 1 && y === ey && m === em) return `${y}年${m}月`;
  return `${y}年${m}月${d}日 ~ ${ey !== y ? `${ey}年` : ""}${em !== m || ey !== y ? `${em}月` : ""}${ed}日`;
}

export const dayOfWeek = (date: string) => "日一二三四五六"[new Date(date + "T00:00:00Z").getUTCDay()];
export function categoryDays(data: CategoryReportData) {
  const groups = new Map<string, CategoryReportRow[]>();
  const unlinkedDays = new Map(data.unlinkedDays?.map(day => [day.date, day]));
  for (const row of data.rows) {
    const date = row.event.date;
    const group = groups.get(date) ?? [];
    group.push(row);
    groups.set(date, group);
  }
  return Array.from({ length: dayCount(data.start, data.end) }, (_, i) => {
    const date = moveDate(data.start, i);
    const rows = groups.get(date) ?? [];
    const unlinked = unlinkedDays.get(date);
    return { date, rows, unlinked, count: rows.length + (unlinked?.count ?? 0),
      amount: rows.reduce((sum, row) => sum + row.amount, unlinked?.amount ?? 0) };
  });
}

export function categoryMeans(data: CategoryReportData, days: ReturnType<typeof categoryDays>) {
  const activeDays = days.filter(day => day.count > 0).length;
  const count = days.reduce((sum, day) => sum + day.count, 0);
  const elapsed = days.filter(day => day.date <= data.today);
  // Inferred from the provided example: the summary divides by active days;
  // the chart includes elapsed zero-activity days but never future days.
  return {
    count,
    perBill: count ? data.amount / count : 0,
    activeDay: activeDays ? data.amount / activeDays : 0,
    trend: elapsed.length ? elapsed.reduce((sum, day) => sum + day.amount, 0) / elapsed.length : 0,
  };
}
