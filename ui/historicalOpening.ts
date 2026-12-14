import type { Row } from "./store";

export type HistoricalOpening = {
  book: number;
  account: number;
  event: number;
  discounts: {event: number; discount: number; bonusEvent: number | null; bonusFirst: boolean}[];
  notes: Record<string, string>;
};

export function accountOpening(bindings: readonly HistoricalOpening[] | undefined, book: number, account: number) {
  return bindings?.find(row => row.book === book && row.account === account);
}

function clock(event: Row) {
  const value: string = event.time || "00:00";
  return value.length === 5 ? value + ":00" : value;
}

export function accountPostingOrder(events: Row[], opening?: HistoricalOpening) {
  const ordered = events.slice().sort((a, b) => b.date.localeCompare(a.date) || clock(b).localeCompare(clock(a)) ||
    Number(a.id === opening?.event) - Number(b.id === opening?.event) || b.id - a.id);
  if (!opening) return ordered;
  const position = new Map(ordered.map((event, i) => [event.id, i] as const));
  for (const {event, bonusEvent, bonusFirst} of opening.discounts) {
    if (bonusEvent === null) continue;
    const principal = position.get(event), bonus = position.get(bonusEvent);
    if (principal === undefined || bonus === undefined) continue;
    // Pairs in the verified server projection are disjoint. Swap exact slots
    // before accumulating balances; other same-second postings retain order.
    if ((bonus < principal) !== bonusFirst) [ordered[principal], ordered[bonus]] = [ordered[bonus], ordered[principal]];
  }
  return ordered;
}
