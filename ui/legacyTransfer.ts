import type { Row } from "./store";

type Posting = [account: number, delta: number];

// A zero-money installment header still has direction. Never guess the missing
// side by position/sign or put a phantom posting into the journal.
export function legacyEndpoints(event: Row) {
  const missing = event.missingTransferSide;
  if ((event.kind !== "transfer" && event.kind !== "metadata") ||
      (missing !== "out" && missing !== "in") || event.postings?.length !== 1) return;
  const posting: Posting = event.postings[0];
  const [account, delta] = posting;
  if (!Number.isSafeInteger(account) || account <= 0 || !Number.isSafeInteger(delta)) return;
  if (event.kind === "metadata" ? delta !== 0 : missing === "out" ? delta <= 0 : delta >= 0) return;
  return { missing: missing as "out" | "in", posting,
    out: missing === "out" ? null : posting, in: missing === "in" ? null : posting };
}

export function legacyTransferRoute(event: Row, name: (id: number) => string | undefined) {
  const legs = legacyEndpoints(event);
  if (!legs) return;
  return `${legs.out ? (name(legs.out[0]) ?? "") + " " : ""}→${legs.in ? " " + (name(legs.in[0]) ?? "") : ""}`;
}

export function legacyTransferDraft(event: Row) {
  const legs = event.kind === "transfer" && legacyEndpoints(event);
  if (!legs) return;
  return {
    missingTransferSide: legs.missing,
    account: legs.out?.[0] ?? null,
    to: legs.in?.[0] ?? null,
    amount: String(Math.abs(legs.posting[1]) / 100),
    received: "",
  };
}
