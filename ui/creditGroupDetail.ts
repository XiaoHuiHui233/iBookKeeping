import type { Row } from "./store";

type Period = { statementDate: string; repaymentDate: string | null; start: string; end: string };
export type GroupStatement = Period & { total: string | null; remaining: string | null; hasCharges: boolean | null };
export type CreditGroupProjection = {
  book: number; members: number[]; asOf: string; currency: "CNY"; schedule: Row;
  billingCycle: Period | null; statements: Record<string, GroupStatement>; flowsCny: Record<number, string | null>;
};
export type CreditGroupPosting = { event: Row; legs: {account: Row; amount: number; balance: number}[] };
export type CreditGroupSurface = "visible" | "hidden" | "archive";
export type CreditGroupEntry = {members: number[]; surface: Exclude<CreditGroupSurface, "archive">; currency: string; side: "from" | "to"};

export function groupPeriods(rows: CreditGroupPosting[], projection?: CreditGroupProjection) {
  const periods = Object.values(projection?.statements ?? {}).sort((a, b) => a.start.localeCompare(b.start));
  const groups = new Map<string, {
    statement?: GroupStatement; days: Map<string, CreditGroupPosting[]>; incoming: bigint | null; outgoing: bigint | null;
  }>();
  for (const row of rows) {
    const date = row.event.date;
    let lo = 0, hi = periods.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (periods[mid].end < date) lo = mid + 1;
      else hi = mid;
    }
    const statement = periods[lo]?.start <= date ? periods[lo] : undefined;
    const key = statement?.statementDate ?? date.slice(0, 7);
    let group = groups.get(key);
    if (!group) {
      group = {statement, days:new Map(), incoming:0n, outgoing:0n};
      groups.set(key, group);
    }
    const day = group.days.get(date);
    if (day) day.push(row);
    else group.days.set(date, [row]);
    if (row.event.kind === "opening") continue;
    const amount = projection?.flowsCny[row.event.id];
    if (amount == null) {
      // The sign of an inter-member fee or other composite row may be unknown.
      if (row.legs.some(leg => leg.amount > 0)) group.incoming = null;
      if (row.legs.some(leg => leg.amount < 0)) group.outgoing = null;
    } else {
      const cents = BigInt(amount);
      if (cents > 0n && group.incoming !== null) group.incoming += cents;
      if (cents < 0n && group.outgoing !== null) group.outgoing -= cents;
    }
  }
  return groups;
}
