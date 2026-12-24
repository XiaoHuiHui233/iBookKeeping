import type { Row } from "./store";

export const claimLabels = ["待报销", "已报销", "报销入账", "报销收入"];
export const flowLabels = ["还款", "收款", "转账", "充值", "借入", "借出"];
export const balanceLabels = (year: boolean) => [
  "支出", "收入", "结余", year ? "月均支出" : "日均支出", "退款", "退款收入", "优惠", "手续费",
];

function inScope(e: Row, report: Row) {
  const { books = [], accounts = [], tags = [] } = report.scope ?? {};
  return e.date >= report.start && e.date <= report.end &&
    (!books.length || books.includes(e.book)) &&
    (!accounts.length || e.postings.some(([id]: number[]) => accounts.includes(id))) &&
    (!tags.length || e.tags.some((tag: string) => tags.includes(tag)));
}

export function eventsInReport(events: Row[], report: Row) {
  return events.filter(e => !e.excludeStats && e.currency === report.currency && inScope(e, report));
}

const minorUnits = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : null;

const hasTotal = (report: Row, label: string) => Object.hasOwn(report.metricTotals ?? {}, label);

export function metricTotal(report: Row, label: string, averagePeriods: number): number | null {
  // The tile is actual cash received, including any excess; the legacy
  // components.refund is an expense offset, not evidence of cash received.
  if (label === "退款" && hasTotal(report, "退款入账")) return minorUnits(report.metricTotals["退款入账"]);
  if (hasTotal(report, label)) return minorUnits(report.metricTotals[label]);
  const canonical = (key: string, legacy: unknown) => minorUnits(report.metricTotals == null ? legacy : report.metricTotals[key]);
  const expense = canonical("支出", report.expense), income = canonical("收入", report.income);
  if (label === "结余") return expense === null || income === null ? null : income - expense;
  if (label === "月均支出" || label === "日均支出")
    return expense === null || averagePeriods <= 0 ? null : expense / averagePeriods;
  if (report.metricTotals != null) return null;
  // The legacy response can establish only these totals. Loaded transactions
  // are not a substitute for missing reconciliation/settlement information.
  switch (label) {
    case "支出": return expense;
    case "收入": return income;
    case "退款收入": return minorUnits(report.components?.refundIncome);
    case "优惠": return minorUnits(report.components?.discount);
    case "手续费": return minorUnits(report.components?.fee);
    case "报销入账": return minorUnits(report.receipts);
    default: return null;
  }
}

export type MetricContribution = { event: Row; amount: number };

export function metricEventRows(report: Row, label: string, authorized: Map<number, Row>): MetricContribution[] {
  const key = label === "退款" && Object.hasOwn(report.metricRows ?? {}, "退款入账") ? "退款入账" : label;
  const input: unknown = report.metricRows?.[key];
  if (!Array.isArray(input)) return [];
  const byId = new Map<number, number | null>();
  for (const row of input) {
    if (!row || !Number.isSafeInteger(row.eventId) || row.eventId <= 0) continue;
    const amount = minorUnits(row.amount);
    const id: number = row.eventId;
    byId.set(id, byId.has(id) && byId.get(id) !== amount ? null : amount);
  }
  const rows: MetricContribution[] = [];
  for (const [id, amount] of byId) {
    const event = authorized.get(id);
    if (amount === null || !event || event.excludeStats || !inScope(event, report)) continue;
    // Currency amounts are already verified by the report. Cross-currency
    // links can use a real receiving leg or a proved posting rate; never
    // reject by the original row's currency or convert on the client.
    rows.push({ event, amount });
  }
  return rows.sort((a, b) => b.event.date.localeCompare(a.event.date) ||
    (b.event.time ?? "").localeCompare(a.event.time ?? "") || b.event.id - a.event.id);
}
