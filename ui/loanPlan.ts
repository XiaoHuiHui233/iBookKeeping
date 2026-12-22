import { monthlyDayCountdown, nextCreditDates, repaymentHint, upcomingCalendarDay } from "./creditSchedule";
import type { Row } from "./store";

export type LoanPosting = { event: Row; delta: number; balance: number };
export type LoanValuation = { balance: number; verified: boolean };
export type LoanFlows = Record<string, LoanPosting[]>;
export type LoanPayment = {
  date: string; principal: number; interest: number; principalEvent: number;
  interestEvent: number | null; balanceBefore: number; balanceAfter: number; periods?: number[];
  remainingInterestAfter?: number;
};
export type LoanInstallment = {
  period: number; date: string; status: "paid" | "remaining" | "waived";
  principal: number | null; interest: number | null; rate: string | null;
};
export type LoanAdjustment = {
  id: string; kind: "rate" | "custom" | "settlement"; date: string; period?: number;
  principal?: number; interest?: number; rateBefore?: string; rateAfter?: string;
  balanceBefore?: number; balanceAfter?: number; principalEvent?: number;
};
export type HistoricalLoanPlan = {
  book: number; account: number; currency: string; principal: number;
  totalPeriods: number; paidPeriods: number; settledOn: string | null;
  installments: LoanInstallment[]; payments: LoanPayment[]; adjustments: LoanAdjustment[];
  totals: { paidPrincipal: number; paidInterest: number; paidComplete: boolean;
    remainingPrincipal: number; remainingInterest: number | null; total: number | null };
} & ({version: 1; stage?: never; nextPeriod?: never} | {
  version: 2; nextPeriod: number | null;
  stage: {stageKey: string; firstRepaymentDate: string; rate: string; method: "等额本息" | "等额本金"};
});
export const adjustmentTitles = {rate: "利率调整", custom: "自定义贷款", settlement: "提前结清"} as const;
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;

export function loanCalendarDay(first: unknown, fallback?: unknown) {
  if (typeof first === "string" && /^\d{4}-\d{2}-\d{2}$/.test(first)) {
    const date = new Date(`${first}T00:00:00Z`);
    if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === first) return date.getUTCDate();
  }
  return integer(fallback, 1, 31) ? fallback : undefined;
}

export function nativeMortgageTotal(plan: Row) {
  const { original, remaining, rows, history } = plan;
  if (!integer(original, 1, Number.MAX_SAFE_INTEGER) || !integer(remaining, 0, original) ||
      !Array.isArray(rows) || !Array.isArray(history)) return;
  const posted = history.filter(row => row.kind === "payment" || row.kind === "prepay");
  const all = [...posted, ...rows];
  if (!all.every(row => integer(row.principal, 0, original) && integer(row.interest, 0, Number.MAX_SAFE_INTEGER))) return;
  const principal = (items: Row[]) => items.reduce((sum, row) => sum + row.principal, 0);
  if (principal(posted) !== original - remaining || principal(rows) !== remaining) return;
  const full = all.reduce((sum, row) => sum + row.principal + row.interest, 0);
  return Number.isSafeInteger(full) ? full : undefined;
}

function configuredPrincipal(value: unknown) {
  if (typeof value !== "string" || !/^\+?(?:\d{1,12}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
  const [main, cents = ""] = value.replace(/^\+/, "").split(".");
  const amount = Number(main) * 100 + Number(cents.padEnd(2, "0"));
  return integer(amount, 1, 10 ** 14 - 1) ? amount : null;
}

export function loanView(account: Row, plan?: HistoricalLoanPlan) {
  const fields = account.accountDisplay ?? {};
  const totals = plan?.totals;
  const principal = plan?.principal ?? configuredPrincipal(fields.loanPrincipal);
  const periods = plan?.totalPeriods ?? (integer(fields.loanTotalPeriods, 1, 600) ? fields.loanTotalPeriods : null);
  const paid = plan?.paidPeriods ?? (periods !== null && integer(fields.loanPaidPeriods, 0, periods) ? fields.loanPaidPeriods : null);
  const remainingPrincipal = totals?.remainingPrincipal ?? Math.max(0, -account.balance);
  const settled = remainingPrincipal === 0 && (!!plan?.settledOn || (periods !== null && paid === periods));
  const paidPrincipal = totals?.paidPrincipal ?? null;
  const paidInterest = totals?.paidInterest ?? null;
  const remainingInterest = totals?.remainingInterest ?? (settled ? 0 : null);
  return { plan, principal, periods, paid, settled, remainingPrincipal, remainingInterest,
    remainingTotal: remainingInterest === null ? null : remainingPrincipal + remainingInterest,
    paidPrincipal, paidInterest, paidTotal: totals?.paidComplete ? totals.paidPrincipal + totals.paidInterest : null,
    paidComplete: totals?.paidComplete ?? false, total: totals?.total ?? null };
}
export type LoanView = ReturnType<typeof loanView>;

export function stageDue(view: LoanView) {
  const plan = view.plan;
  if (plan?.version !== 2 || view.settled || view.remainingPrincipal <= 0 || plan.nextPeriod == null) return;
  const row = plan.installments.find(row => row.period === plan.nextPeriod && row.status === "remaining");
  return {period: plan.nextPeriod, date: row?.date,
    amount: row?.principal == null || row.interest == null ? null : row.principal + row.interest};
}

function loanCalendarPrompt(asOf: string, dates: Iterable<unknown>, fallback?: number) {
  const known = upcomingCalendarDay(asOf, dates);
  const days = known?.days ?? fallback;
  if (days === undefined) return;
  const hint = repaymentHint(days);
  return known ? {days, hint, text:`下次还款日 ${known.date} · ${hint}`, title:"按已核对的贷款期表查看还款日历"}
    : {days, hint, text:`还款日历 · ${hint}`, title:"每月约定还款日，仅作日历参考，不是实际待还"};
}

export function mortgageRepaymentCalendar(plan: Row, asOf: string) {
  if (!(plan.remaining > 0)) return;
  const dates = Array.isArray(plan.rows) ? plan.rows.map(row => row.date) : [];
  const fallback = upcomingCalendarDay(asOf, [plan.firstDue])?.days ?? monthlyDayCountdown(asOf, loanCalendarDay(plan.firstDue));
  return loanCalendarPrompt(asOf, dates, fallback);
}

// Read-only reminder. The next date need not belong to stageDue's first unpaid
// period; using the date to select an amount, settle a period or edit the plan is wrong.
export function loanRepaymentCalendar(view: LoanView, account: Row, asOf: string) {
  if (view.settled || (view.plan && view.remainingPrincipal <= 0)) return;
  const fields = account.accountDisplay ?? {}, plan = view.plan;
  const first = plan?.stage?.firstRepaymentDate ?? fields.firstRepaymentDate;
  const dates = plan?.installments.filter(row => row.status === "remaining").map(row => row.date) ?? [];
  const configured = nextCreditDates({firstRepaymentDate:first, loanTotalPeriods:view.periods, loanPaidPeriods:view.paid}, asOf, "loan").repayment;
  const noMorePeriods = view.periods !== null && view.paid === view.periods;
  const fallback = noMorePeriods ? undefined
    : configured ?? upcomingCalendarDay(asOf, [first])?.days ?? monthlyDayCountdown(asOf, loanCalendarDay(first, fields.repaymentDay));
  return loanCalendarPrompt(asOf, dates, fallback);
}

export function loanReminder(view: LoanView, account: Row, asOf: string) {
  if (view.settled || view.remainingPrincipal === 0) return "";
  const plan = view.plan;
  if (plan?.version === 2) return stageDue(view)?.date ?? "";
  if (plan) return plan.installments.find(row => row.status === "remaining" && row.date >= asOf)?.date ?? "";
  const {repayment} = nextCreditDates(account.accountDisplay ?? {}, asOf, "loan");
  return repayment === undefined ? "" : repayment === 0 ? "今日" : `${repayment} 天后`;
}

export function loanMonths(flows: LoanFlows, plan: HistoricalLoanPlan | undefined) {
  type Day = { date: string; rows: { posting: LoanPosting; payment?: LoanPayment }[]; adjustments: LoanAdjustment[];
    incoming: number; outgoing: number };
  const months = new Map<string, Map<string, Day>>();
  const add = (date: string) => {
    const period = date.slice(0, 7);
    let days = months.get(period);
    if (!days) months.set(period, days = new Map());
    let day = days.get(date);
    if (!day) days.set(date, day = {date, rows: [], adjustments: [], incoming: 0, outgoing: 0});
    return day;
  };
  const payments = new Map(plan?.payments.map(row => [row.principalEvent, row]));
  for (const postings of Object.values(flows)) for (const posting of postings) {
    const {event, delta} = posting;
    const day = add(event.date), payment = payments.get(event.id);
    day.rows.push({posting, payment});
    // No money is moved by an opening balance or a plan-only change. A verified
    // interest leg is shown as part of the debit's account-side inflow only.
    if (!["opening", "adjust", "metadata"].includes(event.kind)) {
      day.incoming += payment ? payment.principal + payment.interest : Math.max(0, delta);
      day.outgoing -= payment ? 0 : Math.min(0, delta);
    }
  }
  for (const adjustment of plan?.adjustments ?? []) add(adjustment.date).adjustments.push(adjustment);
  return [...months.keys()].sort().reverse().map(period => {
    const days = [...months.get(period)!.values()].sort((a, b) => b.date.localeCompare(a.date));
    return {period, days, hasPostings: days.some(day => day.rows.length > 0), incoming: days.reduce((n, d) => n + d.incoming, 0), outgoing: days.reduce((n, d) => n + d.outgoing, 0)};
  });
}
