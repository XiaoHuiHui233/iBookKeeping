import { statementCovering, type CreditMinor, type RevolvingStatement, type RevolvingView } from "./revolvingCredit";
import type { Row } from "./store";

type Period = { statementDate: string; repaymentDate: string | null; start: string; end: string };
export type CreditGroupProjection = RevolvingView<string | null> & {
  book: number; members: number[]; asOf: string; currency: "CNY"; schedule: Row;
  configuration: CreditGroupConfiguration;
  billingCycle: Period | null; statements: Record<string, RevolvingStatement<string | null>>; flowsCny: Record<number, string | null>;
};
export type CreditGroupConfiguration = {
  book: number; members: number[]; currency: "CNY"; revision: number; name: string; note: string;
  included: boolean | null; limitCny: string | null; schedule: Row;
  repaymentReminderMode: "off" | "threeAndDue" | "sevenAndDue" | null; reminderTime: string | null;
};
export type CreditGroupPosting = { event: Row; legs: {account: Row; amount: number; balance: number}[] };
export type CreditGroupSurface = "visible" | "hidden" | "archive";
export type CreditGroupEntry = {members: number[]; surface: Exclude<CreditGroupSurface, "archive">; currency: string; side: "from" | "to"};

export type Flow = { incoming: bigint | null; outgoing: bigint | null };
export type CreditActivityRow = { event: Row; flow: CreditMinor; incoming: boolean; outgoing: boolean; debt: string;
  posting: {event: Row; time: string; amount: string; balance: string; progress?: string;
    route?: string; discount?: string; originalAmount?: string; initialBalance?: string; systemIcon?: string; mobile?: boolean; disabled?: boolean} };
const emptyFlow = () => ({incoming:0n, outgoing:0n});
function addFlow(totals: Flow, row: CreditActivityRow) {
  if (row.event.kind === "opening") return;
  if (row.flow === null) {
    if (row.incoming) totals.incoming = null;
    if (row.outgoing) totals.outgoing = null;
  } else {
    const cents = BigInt(row.flow);
    if (cents > 0n && totals.incoming !== null) totals.incoming += cents;
    if (cents < 0n && totals.outgoing !== null) totals.outgoing -= cents;
  }
}

export function groupPeriods(rows: CreditActivityRow[], statements?: Record<string, RevolvingStatement>) {
  const periods = Object.values(statements ?? {}).sort((a, b) => a.start.localeCompare(b.start));
  const groups = new Map<string, Flow & {
    statement?: RevolvingStatement; date: string; days: Map<string, Flow & {rows: CreditActivityRow[]}>;
  }>();
  for (const row of rows) {
    const date = row.event.date;
    const statement = statementCovering(periods, date);
    const key = statement?.statementDate ?? date.slice(0, 7);
    let group = groups.get(key);
    if (!group) {
      group = {statement, date, days:new Map(), ...emptyFlow()};
      groups.set(key, group);
    }
    let day = group.days.get(date);
    if (!day) {
      day = {rows:[], ...emptyFlow()};
      group.days.set(date, day);
    }
    day.rows.push(row);
    addFlow(day, row);
    addFlow(group, row);
  }
  return groups;
}

export function calendarMonthRange(day: string) {
  const month = day.slice(0, 7);
  const end = new Date(`${month}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return `${month}-01 至 ${month}-${end.getUTCDate()}`;
}
