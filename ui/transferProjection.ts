import type { Row } from "./store";

type Posting = [account: number, delta: number];
type Missing = "in" | "out" | "both";
type Endpoints = { missing: Missing; out: Posting | null; in: Posting | null; principal: number };

// Direction is explicit even when there is no monetary posting (or a zero
// posting on a historical installment header). Never invent account legs.
export function unassignedEndpoints(event: Row): Endpoints | undefined {
  const missing = event.missingTransferSide;
  if (event.kind === "transfer" && missing === "both" && event.postings?.length === 0 &&
      Number.isSafeInteger(event.gross) && event.gross > 0)
    return { missing, out: null, in: null, principal: event.gross };
  if ((event.kind !== "transfer" && event.kind !== "metadata") ||
      (missing !== "out" && missing !== "in") || event.postings?.length !== 1) return;
  const posting: Posting = event.postings[0];
  const [account, delta] = posting;
  if (!Number.isSafeInteger(account) || account <= 0 || !Number.isSafeInteger(delta)) return;
  if (event.kind === "metadata" ? delta !== 0 : missing === "out" ? delta <= 0 : delta >= 0) return;
  return { missing, principal: event.gross ?? Math.abs(delta),
    out: missing === "out" ? null : posting, in: missing === "in" ? null : posting };
}

export function unassignedTransferRoute(event: Row, name: (id: number) => string | undefined, missing = "") {
  const legs = unassignedEndpoints(event);
  if (!legs) return;
  const out = legs.out ? name(legs.out[0]) : missing;
  const into = legs.in ? name(legs.in[0]) : missing;
  return [out, "→", into].filter(Boolean).join(" ");
}

export function unassignedTransferDraft(event: Row) {
  const legs = event.kind === "transfer" && unassignedEndpoints(event);
  if (!legs) return;
  return {
    account: legs.out?.[0] ?? null, to: legs.in?.[0] ?? null,
    amount: String(legs.principal / 100), received: "",
  };
}

export function displayPostingAmount(event: Row): number {
  const legs = unassignedEndpoints(event);
  if (legs) return legs.out?.[1] ?? legs.in?.[1] ?? legs.principal;
  return event.postings?.[0]?.[1] ?? event.income - event.expense;
}
