export const loanKinds = ["借入", "借出"] as const;
export type LoanKind = typeof loanKinds[number];
export type LoanPage = { kind: LoanKind } & (
  { panel: "list" | "scope" | "archive" | "sort" } | { panel: "detail"; accountId: number }
);
const isLoanKind = (kind: unknown): kind is LoanKind => kind === "借入" || kind === "借出";

export function loanRoute(kind: LoanKind) {
  return `assets/loans/${kind === "借入" ? "in" : "out"}`;
}

export function readLoanRoute(route: string): LoanPage | undefined {
  const match = /^assets\/loans\/(in|out)(?:\/(scope|archive|sort)|\/account\/([1-9][0-9]*))?$/.exec(route);
  if (!match) return;
  const kind = match[1] === "in" ? "借入" : "借出";
  if (match[3]) {
    const accountId = Number(match[3]);
    if (Number.isSafeInteger(accountId)) return { kind, panel: "detail", accountId };
    return;
  }
  const panel = match[2];
  return { kind, panel: panel === "scope" || panel === "archive" || panel === "sort" ? panel : "list" };
}

type ScopedAccount = { id?: number; kind?: string; assetBook?: number | null; placeholder?: boolean };
export function loanAccounts<T extends ScopedAccount>(accounts: readonly T[], book: number,
    kind: LoanKind, archivedIds: ReadonlySet<number>, archived = false) {
  return accounts.filter(a => a.kind === kind && typeof a.id === "number" && !a.placeholder &&
    (a.assetBook == null || a.assetBook === book) && archivedIds.has(a.id) === archived);
}

export function loanAccountOnHome<T extends Pick<ScopedAccount, "kind">>(a: T, showLoans: boolean,
    managed: (account: T) => boolean = account => isLoanKind(account.kind)) {
  return showLoans || !managed(a);
}

// Reorder this segment's slots in the native account order. Accounts from
// the other segment, archived accounts and non-loan accounts keep their slots.
export function reorderLoanAccounts(full: readonly number[], subset: readonly number[], from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to ||
      Math.min(from, to) < 0 || Math.max(from, to) >= subset.length) return;
  const sorted = [...subset], members = new Set(subset);
  sorted.splice(to, 0, sorted.splice(from, 1)[0]);
  let index = 0;
  return full.map(id => members.has(id) ? sorted[index++] : id);
}

export function loanEditorSeed(kind: LoanKind) {
  return { kind, loan: true, fixedLoanKind: true };
}

export function loanHomeReturn(state: { loanHome?: { owner?: unknown; book?: unknown; kind?: unknown; scroll?: unknown } } | null,
    owner: number, book: number) {
  const entry = state?.loanHome;
  if (entry && entry.owner === owner && entry.book === book && isLoanKind(entry.kind) &&
      typeof entry.scroll === "number" && Number.isFinite(entry.scroll)) {
    return { kind: entry.kind, scroll: Math.max(0, entry.scroll) };
  }
}
