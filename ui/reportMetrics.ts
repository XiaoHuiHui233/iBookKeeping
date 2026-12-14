import type { Row } from "./store";
import { unassignedEndpoints } from "./transferProjection";

export const claimLabels = ["待报销", "已报销", "报销入账", "报销收入"];
export const flowLabels = ["还款", "收款", "转账", "充值", "借入", "借出"];

export function eventsInReport(events: Row[], report: Row) {
  const { books, accounts, tags } = report.scope;
  return events.filter(
    (e) =>
      !e.excludeStats &&
      e.currency === report.currency &&
      e.date >= report.start &&
      e.date <= report.end &&
      (!books.length || books.includes(e.book)) &&
      (!accounts.length ||
        e.postings.some(([id]: number[]) => accounts.includes(id))) &&
      (!tags.length || e.tags.some((tag: string) => tags.includes(tag))),
  );
}

type Contribution = { event: Row; amount: number | null };

export function reportMetrics(events: Row[], claims: Row[]) {
  const rows: Record<string, Contribution[]> = {};
  for (const label of [...claimLabels, ...flowLabels]) rows[label] = [];
  const balances = new Map(claims.map((c) => [c.event, c.remaining]));
  for (const event of events) {
    const add = (label: string, amount: number) => {
      if (amount !== 0)
        rows[label].push({
          event,
          amount: Number.isFinite(amount) ? amount : null,
        });
    };
    if (balances.has(event.id)) add("待报销", balances.get(event.id));
    if (event.kind === "receipt") {
      add("已报销", event.allocated);
      add("报销入账", event.postings.reduce((sum: number, [, change]: number[]) => sum + change, 0));
      add("报销收入", event.income);
    }
    const unassigned = unassignedEndpoints(event);
    if (unassigned) {
      if (event.kind === "transfer") add("转账", unassigned.principal);
      continue;
    }
    if (
      !["transfer", "principal", "repayment"].includes(event.kind) ||
      event.postings.length !== 2
    )
      continue;
    const debit = event.postings[0][1];
    const label =
      ({ 收回借款: "收款", 放款: "借入" } as Record<string, string>)[
        event.operationLabel
      ] ?? event.operationLabel;
    if (flowLabels.includes(label))
      add(label, event.gross ?? -debit - (event.fee || 0));
  }
  return rows;
}

export function metricTotal(label: string, rows: Contribution[]) {
  if (label === "充值" && !rows.length) return null;
  let sum = 0;
  for (const { amount } of rows) {
    if (amount === null) return null;
    sum += amount;
  }
  return sum;
}
