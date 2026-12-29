import type { Row } from "./store";

// These fields are persisted by the transfer-benefit command; a matching
// category, amount or note is never evidence of a native benefit.
type Benefit = {
  mode: "credit" | "instant";
  amount: number;
  account: number;
  currency: string;
  incomeId: number | null;
};
const persistedId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

export function transferBenefit(event: Row): Benefit | undefined {
  const value = event.transferBenefit;
  if (event.kind !== "transfer" || !persistedId(event.id) || !value ||
      !persistedId(value.amount) || !persistedId(value.account) || typeof value.currency !== "string" || !value.currency) return;
  if (value.mode === "credit" ? persistedId(value.incomeId) : value.mode === "instant" && value.incomeId === null)
    return value;
}

export function benefitParentId(event: Row): number | undefined {
  if (event.kind === "income" && persistedId(event.id) && persistedId(event.benefitOf) && event.id !== event.benefitOf)
    return event.benefitOf;
}

export function isTransferBenefitPair(parent: Row, income: Row) {
  const benefit = transferBenefit(parent);
  return benefit?.mode === "credit" && parent.book === income.book && benefitParentId(income) === parent.id &&
    benefit.incomeId === income.id && income.postings?.some(([id, n]: [number, number]) => id === benefit.account && n > 0);
}
