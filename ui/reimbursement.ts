import type { Row } from "./store";

export function matchesClaim(row: Row, query: string) {
  const amounts = [row.original, row.expense, row.remaining, row.actual, row.receivedMinor, row.displayMinor, row.parenMinor]
    .filter(n => n != null).map(n => (n / 100).toFixed(2));
  const names = [...row.sourceAccounts || [], ...row.destinationAccounts || []].map(a => a.name);
  const text = [row.category, row.note, ...names, ...amounts].join(" ").toLocaleLowerCase();
  return query.normalize("NFKC").toLocaleLowerCase().trim().split(/\s+/).every(word =>
    text.includes(word.replace(/^(?:cny|rmb|usd|hkd|[¥￥$€£])/i, "").replace(/(?<=\d),(?=\d)/g, "")));
}

export function pendingTotal(rows: Row[], book: number, currency: string, interval: string[], all: boolean) {
  return rows.reduce((sum, row) => sum + (row.book === book && row.currency === currency &&
    row.status === "pending" && (all || (row.date >= interval[0] && row.date <= interval[1]))
    ? row.remaining : 0), 0);
}
