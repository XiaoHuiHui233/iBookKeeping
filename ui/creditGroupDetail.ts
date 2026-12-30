import { statementCovering, type CreditMinor, type RevolvingStatement, type RevolvingView } from "./revolvingCredit";
import type { Row } from "./store";

type Period = { statementDate: string; repaymentDate: string | null; start: string; end: string };
export type CreditGroupProjection = RevolvingView<string | null> & {
  book: number; members: number[]; asOf: string; currency: "CNY"; schedule: Row;
  configuration: CreditGroupConfiguration;
  billingCycle: Period | null; statements: Record<string, RevolvingStatement<string | null>>; flowsCny: Record<number, string | null>;
  balancesCny?: Record<number, string | null>;
  repaymentsCny?: Record<number, string>;
};
export type CreditGroupConfiguration = {
  book: number; members: number[]; currency: "CNY"; revision: number; name: string; note: string;
  included: boolean | null; limitCny: string | null; schedule: Row;
  repaymentReminderMode: "off" | "threeAndDue" | "sevenAndDue" | null; reminderTime: string | null;
};
export type CreditGroupPosting = { event: Row; legs: {account: Row; amount: number}[] };
export function projectedCny(value: unknown) {
  return typeof value === "string" && /^-?\d+$/.test(value) ? BigInt(value) : null;
}
const postingClock = (event: Row) => String(event.time || "00:00:00").replace(/^(\d{2}:\d{2})$/, "$1:00");
export function compareCreditGroupPostings(a: CreditGroupPosting, b: CreditGroupPosting) {
  return b.event.date.localeCompare(a.event.date) || postingClock(b.event).localeCompare(postingClock(a.event)) || b.event.id - a.event.id;
}
export type CreditGroupSurface = "visible" | "hidden" | "archive";
export type CreditGroupEntry = {members: number[]; surface: Exclude<CreditGroupSurface, "archive">; currency: string; side: "from" | "to"};
export type CreditGroupRepaymentFields = {account: number; amount: string; date: string; time: string; note: string};
export const creditGroupRepaymentLabel = "人民币整卡还款";
export function isForeignGroupPayer(account: Row | undefined, members: readonly number[]) {
  return !!account?.currency && account.currency !== "CNY" && !members.includes(account.id);
}

export function isCreditGroupRepayment(event?: Row) {
  return event?.kind === "repayment" && event.cardRepayment != null;
}
export function sameCreditGroupMembers(actual: unknown, expected: readonly number[]) {
  return Array.isArray(actual) && expected.length === actual.length && expected.every((id, i) => id === actual[i]);
}
function repaymentMinor(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) ? BigInt(value) : projectedCny(value);
}
export function creditGroupRepaymentReceipt(event: Row) {
  if (!isCreditGroupRepayment(event) || event.currency !== "CNY" || !Array.isArray(event.postings) || event.postings.length !== 1) return;
  const members: unknown = event.cardRepayment.members;
  if (!Array.isArray(members) || members.length < 2 || !members.every((id, i) => Number.isSafeInteger(id) && id > (members[i - 1] ?? 0))) return;
  const amount = repaymentMinor(event.cardRepayment.amount), payment = event.postings[0];
  if (amount === null || amount <= 0n || repaymentMinor(event.gross) !== amount || !Array.isArray(payment) || payment.length !== 2) return;
  const [payer, debit] = payment;
  if (!Number.isSafeInteger(payer) || payer <= 0 || members.includes(payer) || typeof debit !== "number" || repaymentMinor(debit) !== -amount) return;
  return {members:members as number[], amount, payer:payer as number};
}

export type CreditFlowMinor = bigint | number | null;
export type Flow = { incoming: bigint | null; outgoing: bigint | null };
export type CreditPostingTone = "expense" | "payment" | "benefit" | "income";
export type CreditPosting = {
  event: Row; time: string; amount: string; balance: string; balanceTitle: string;
  creditTone: CreditPostingTone; route?: string; progress?: string; discount?: string;
  initialBalance?: string; originalAmount?: string; unverified?: boolean; disabled?: boolean;
};
export type CreditActivityRow = {
  event: Row; flow: CreditMinor; incoming: boolean; outgoing: boolean;
  posting: CreditPosting; bonus?: number;
};

export function creditBalance(value: bigint, format: (n: bigint) => string): { balanceTitle: string; balance: string };
export function creditBalance(value: number, format: (n: number) => string): { balanceTitle: string; balance: string };
export function creditBalance<T extends number | bigint>(value: T, format: (n: T) => string) {
  return {balanceTitle: value < 0 ? "欠款" : "余额", balance: format((value < 0 ? -value : value) as T)};
}
export function creditTone(event: Row, outgoing = false): CreditPostingTone {
  if (event.operationLabel === "还款优惠") return "benefit";
  if (["还款", "贷款还款"].includes(event.operationLabel) || ["transfer", "repayment", "adjust", "opening", "metadata"].includes(event.kind)) return "payment";
  return outgoing || ["expense", "installment"].includes(event.kind) ? "expense" : "income";
}
export const creditRoute = (route?: string) => route?.replace(/(^| )→(?= |$)/, "$1➜");
export const creditTime = (event: Row, showClock: boolean) =>
  [event.date.slice(5), showClock && event.time?.slice(0, 5)].filter(Boolean).join(" ");

function pairBenefits(rows: CreditActivityRow[]) {
  const byId = new Map(rows.map(row => [row.event.id, row]));
  const above = new Map<number, CreditActivityRow>();
  for (const row of rows) {
    const bonus = row.bonus === undefined ? undefined : byId.get(row.bonus);
    if (bonus) above.set(row.event.id, bonus);
  }
  const paired = new Set(above.values());
  return rows.flatMap(row => {
    const bonus = above.get(row.event.id);
    return paired.has(row) ? [] : bonus ? [bonus, row] : [row];
  });
}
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

export function groupPeriods(rows: CreditActivityRow[], statements?: Record<string, RevolvingStatement>, chronological = false) {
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
  return [...groups].sort(([a], [b]) => b.localeCompare(a)).map(([key, group]) => ({
    key, ...group, days: [...group.days].sort(([a], [b]) => b.localeCompare(a))
      .map(([date, day]) => ({date, ...day, rows: chronological ? day.rows : pairBenefits(day.rows)})),
  }));
}

export function calendarMonthRange(day: string): [string, string] {
  const month = day.slice(0, 7);
  const end = new Date(`${month}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return [`${month}-01`, end.toISOString().slice(0, 10)];
}
