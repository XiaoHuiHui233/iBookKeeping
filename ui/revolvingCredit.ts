import type { Row } from "./store";

export type CreditMinor = number | string | null;
export type RevolvingStatement<Minor extends CreditMinor = CreditMinor> = {
  statementDate: string;
  repaymentDate: string | null;
  start: string;
  end: string;
  total: Minor;
  remaining: Minor;
  hasCharges: boolean | null;
};
export type CreditDecorations = {
  installmentProgress?: Record<number, {ordinal: number; count: number}>;
  repaymentBenefits?: Record<number, {bonus: number; amount: number; currency: string}>;
};
export type RevolvingView<Minor extends CreditMinor = CreditMinor> = CreditDecorations & {
  debt?: Minor;
  nextIssue?: string | null;
  pendingInstallments?: {total: Minor; interest: Minor} | null;
  billingCycle?: {statementDate: string} | null;
  statements?: Record<string, RevolvingStatement<Minor>>;
};
export type RevolvingCredit = RevolvingView<number> & {
  debt: number;
  available: number | null;
  statementAsOf?: string;
  assetDisplay?: RevolvingView<number> & {asOf: string; available: number | null; observed?: boolean; schedule: Row};
};

export const statementMonth = (key: string) => `${key.slice(0, 4)}年${Number(key.slice(5, 7))}月`;
export const positive = (amount: CreditMinor | undefined) => amount != null && BigInt(amount) > 0n;

export function statementCovering<T extends Pick<RevolvingStatement, "start" | "end">>(periods: readonly T[], date: string) {
  // Sorted, disjoint windows supplied by the same projection as the card totals.
  let lo = 0, hi = periods.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (periods[mid].end < date) lo = mid + 1;
    else hi = mid;
  }
  const match = periods[lo];
  if (match && match.start <= date) return match;
}

export function creditRowDecorations(data: CreditDecorations | undefined, events: ReadonlySet<number>) {
  const benefits = new Map(Object.entries(data?.repaymentBenefits ?? {})
    .map(([id, item]) => [Number(id), item] as const)
    .filter(([id, item]) => events.has(id) && events.has(item.bonus)));
  return {benefits, bonuses: new Set(Array.from(benefits.values(), item => item.bonus)), progress: data?.installmentProgress};
}

export function creditPostingBadge(event: Row, inbound: boolean, data: ReturnType<typeof creditRowDecorations>,
  money: (n: number, code: string) => string) {
  const benefit = data.benefits.get(event.id);
  const bonus = data.bonuses.has(event.id);
  const repayment = !bonus && (benefit || (inbound && (event.kind === "repayment" || event.operationLabel === "还款")));
  const title = bonus ? "还款优惠" : repayment ? "还款" : undefined;
  const progress = data.progress?.[event.id];
  return {
    event: title ? {...event, operationLabel: title} : event,
    systemIcon: bonus ? "优惠" : repayment ? "转账" : undefined,
    discount: benefit && money(benefit.amount, benefit.currency),
    progress: progress && `分期 ${progress.ordinal}/${progress.count}`,
  };
}
