import { accountGroup } from "./assetPreferences";
import type { Row } from "./store";
import { benefitParentId, isTransferBenefitPair, transferBenefit } from "./transferBenefitPosting";

export function isTopUpAccount(account: Row | undefined) {
  return !!account && !account.placeholder && accountGroup(account) === "充值账户";
}

type Leg = [id: number, delta: number];

export function transferLegs(event: Row) {
  const postings: Leg[] | undefined = event.postings;
  if (!["transfer", "repayment", "principal"].includes(event.kind) || postings?.length !== 2) return;
  const benefit = transferBenefit(event);
  const source = postings.find(([id, delta]) => delta < 0 ||
    (delta === 0 && benefit?.mode === "instant" && benefit.account === id));
  const target = postings.find(([, delta]) => delta > 0);
  if (source && target && source[0] !== target[0]) return {source, target};
}

export function transferBenefitTitle(event: Row, account: (id: number) => Row | undefined, parent?: Row) {
  const child = benefitParentId(event) !== undefined;
  if (!child && !transferBenefit(event)) return;
  const original = child ? (parent && isTransferBenefitPair(parent, event) ? parent : undefined) : event;
  const legs = original && transferLegs(original);
  const title = legs && isTopUpAccount(account(legs.target[0])) ? "充值" : "转账";
  return child ? `${title}优惠` : title;
}

// A display-only override for the top-up account's own detail. Totals and
// balances still come from that account's leg, not the amount shown on the row.
export function topUpPosting(event: Row, account: Row, other: Row, legs: NonNullable<ReturnType<typeof transferLegs>>) {
  if (!isTopUpAccount(account) || !["transfer", "repayment"].includes(event.kind)) return;
  if (account.id === legs.target[0]) return {label: "充值"};
  const group = accountGroup(other);
  if (account.id === legs.source[0] && (group === "信用账户" || group === "应付账户")) {
    const cross = other.currency && other.currency !== account.currency;
    return {label: "还款", ...(cross ? {delta: -legs.target[1], currency: other.currency} : {})};
  }
}