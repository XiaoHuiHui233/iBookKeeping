import { calendarDaysBetween, nextCreditDates } from "./creditSchedule";
import { describe } from "./currencyCatalog";
import type { CreditMinor, RevolvingStatement, RevolvingView } from "./revolvingCredit";
import type { Row } from "./store";

export function detailMoney(amount: CreditMinor | bigint | undefined, currency: string, withSymbol = true, unavailable = "—") {
  const minor = exactMinor(amount);
  if (minor === undefined) return unavailable;
  const abs = minor < 0n ? -minor : minor;
  return `${minor < 0n ? "-" : ""}${withSymbol ? describe(currency).symbol : ""}${(abs / 100n).toLocaleString("zh-CN")}.${String(abs % 100n).padStart(2, "0")}`;
}

function exactMinor(value: unknown) {
  if (typeof value === "bigint" || (typeof value === "number" && Number.isSafeInteger(value)) ||
      (typeof value === "string" && /^-?\d+$/.test(value))) return BigInt(value);
}

export type DetailCreditView = RevolvingView & {
  currentBill?: {month: string; remaining: CreditMinor} | null;
};
const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export const billLabel = (month: string) => `${month.slice(0, 4)}年${month.slice(5, 7)}月账单`;

function addDays(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function detailBills(view: DetailCreditView | undefined, asOf: string, schedule: Row) {
  if (calendarDaysBetween(asOf, asOf) === undefined) return [];
  const rows = Object.values(view?.statements ?? {}).filter(row => calendarDaysBetween(asOf, row.statementDate) !== undefined);
  const months = new Map(rows.map(row => [row.statementDate.slice(0, 7), row]));
  const projected = view?.currentBill;
  let month = asOf.slice(0, 7);
  if (projected && validMonth(projected.month)) month = projected.month;
  else {
    // Old API: derive the heading from the adjacent calendar window, never
    // from whichever historical statement still has a balance.
    const issueIn = (key: string) => {
      const first = `${key}-01`;
      const days = nextCreditDates(schedule, first, "revolving").statement;
      return days === undefined ? months.get(key)?.statementDate : addDays(first, days);
    };
    const issue = issueIn(month);
    if (issue && issue !== asOf) {
      const activeMonth = issue < asOf ? month : addDays(`${month}-01`, -1).slice(0, 7);
      const priorIssue = issueIn(activeMonth);
      let due = months.get(activeMonth)?.repaymentDate;
      if (!due && priorIssue) {
        if (schedule.repaymentMode === "afterStatement") {
          const n = schedule.repaymentOffsetDays;
          if (Number.isInteger(n) && n >= 0 && n <= 366) due = addDays(priorIssue, n);
        } else {
          const n = nextCreditDates(schedule, priorIssue, "revolving").repayment;
          if (n !== undefined) due = addDays(priorIssue, n);
        }
      }
      const elapsed = calendarDaysBetween(asOf, due);
      if (elapsed !== undefined && elapsed >= 0) month = activeMonth;
      else if (elapsed !== undefined && issue < asOf) month = addDays(`${month}-28`, 4).slice(0, 7);
    }
  }
  const issued = (row?: RevolvingStatement) => row && row.statementDate <= asOf ? row : undefined;
  const corresponding = months.get(month);
  const statement = issued(corresponding);
  const known = corresponding || view?.billingCycle || (view && nextCreditDates(schedule, asOf, "revolving").statement !== undefined);
  const used = rows.filter(row => row.statementDate <= asOf);
  // A legacy projection cannot certify historical carry or an opening, so do
  // not mark incomplete data as paid. Never include a future row's amount.
  let fallback: CreditMinor | undefined = undefined;
  if (known) fallback = used.some(row => row.remaining === null) ? null : used.reduce((sum, row) => sum + BigInt(row.remaining ?? 0), 0n).toString();
  const remaining = projected?.month === month ? projected.remaining : fallback;
  return [{month, remaining, statement, current: true}, ...rows.filter(row => row.statementDate <= asOf && row.statementDate.slice(0, 7) < month)
    .sort((left, right) => right.statementDate.localeCompare(left.statementDate))
    .map(statement => ({month: statement.statementDate.slice(0, 7), remaining:statement.remaining, statement, current: false}))];
}

export type BillRepayment = { month: string; current: boolean; maximum: number };
export function billRepayment(bill: ReturnType<typeof detailBills>[number] | undefined): BillRepayment | undefined {
  if (!bill) return;
  const native = exactMinor(bill.remaining);
  if (native !== undefined && native > 0n && native <= BigInt(Number.MAX_SAFE_INTEGER))
    return {month:bill.month, current:bill.current, maximum:Number(native)};
}
