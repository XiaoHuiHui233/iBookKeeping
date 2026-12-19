import type { Row } from "./store";

const DAY = 86_400_000;
function dateOnly(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === value) return date;
}

export function calendarDaysBetween(from: string, to: unknown) {
  const start = dateOnly(from), end = dateOnly(to);
  if (start && end) return (+end - +start) / DAY;
}

function monthDay(anchor: Date, offset: number, day: number) {
  const date = new Date(+anchor);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return +date;
}

const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

function nextMonthly(anchor: Date, day: number) {
  const current = monthDay(anchor, 0, day);
  return current < +anchor ? monthDay(anchor, 1, day) : current;
}

// Calendar reference only. Do not add it to nextCreditDates: a finished plan
// has no payable period, regardless of its old calendar day or current balance.
export function monthlyDayCountdown(day: string, monthlyDay?: number) {
  const today = dateOnly(day);
  if (today && integer(monthlyDay, 1, 31)) return (nextMonthly(today, monthlyDay) - +today) / DAY;
}

export function nextCreditDates(fields: Row, day: string, profile: "loan" | "revolving") {
  const today = dateOnly(day);
  if (!today) return {};
  let statement: number | undefined;
  let repayment: number | undefined;
  if (profile === "loan") {
    const first = dateOnly(fields.firstRepaymentDate), count = fields.loanTotalPeriods;
    const paid = fields.loanPaidPeriods ?? 0;
    if (first && integer(count, 1, 600) && integer(paid, 0, count - 1)) {
      const age = (today.getUTCFullYear() - first.getUTCFullYear()) * 12 + today.getUTCMonth() - first.getUTCMonth();
      let index = Math.max(paid, age);
      if (monthDay(first, index, first.getUTCDate()) < +today) index++;
      if (index < count) repayment = monthDay(first, index, first.getUTCDate());
    }
  } else {
    const statementDay = fields.statementMode === "monthEnd" ? 31 : fields.statementDay;
    if (integer(statementDay, 1, 31)) statement = nextMonthly(today, statementDay);
    if (fields.repaymentMode === "afterStatement") {
      const offset = fields.repaymentOffsetDays;
      // The next repayment can belong to an earlier statement. Walk from
      // the day that would produce a repayment today, not from the next bill.
      if (integer(statementDay, 1, 31) && integer(offset, 0, 366))
        repayment = nextMonthly(new Date(+today - offset * DAY), statementDay) + offset * DAY;
    } else if (integer(fields.repaymentDay, 1, 31)) repayment = nextMonthly(today, fields.repaymentDay);
  }
  const until = (at: number | undefined) => at == null ? undefined : (at - +today) / DAY;
  return { statement: until(statement), repayment: until(repayment) };
}

export function creditScheduleLabels(fields: Row) {
  const statement = fields.statementMode === "monthEnd" ? "每月最后一天" :
    integer(fields.statementDay, 1, 31) ? `每月 ${fields.statementDay} 日` : "";
  const repayment = fields.repaymentMode === "afterStatement"
    ? integer(fields.repaymentOffsetDays, 0, 366) ? (fields.repaymentOffsetDays === 0
        ? "账单日当天" : `账单日后 ${fields.repaymentOffsetDays} 天`) : ""
    : integer(fields.repaymentDay, 1, 31) ? `每月 ${fields.repaymentDay} 日` : "";
  return { statement, repayment };
}
