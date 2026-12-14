export type RevolvingStatement = {
  statementDate: string;
  repaymentDate: string | null;
  start: string;
  end: string;
  total: number;
  remaining: number;
  hasCharges: boolean;
};

export type RevolvingCredit = {
  debt: number;
  available: number | null;
  billingCycle?: { statementDate: string };
  statementAsOf?: string;
  statements?: Record<string, RevolvingStatement>;
};

export const statementMonth = (key: string) => `${key.slice(0, 4)}年${Number(key.slice(5, 7))}月`;

export function statementCovering(periods: readonly RevolvingStatement[], date: string) {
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