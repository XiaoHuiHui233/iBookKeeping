import { computed } from "vue";
import { accountClassification, accountGroups, isPersonalLoanType } from "./accountTemplates";
import { iconForAccount } from "./iconTokens";
import { s, type Row } from "./store";

export const groups = accountGroups.map(group => group.title);
const mortgageLiabilities = computed(() => new Set<number>(s.mortgages?.map(m => m.liability)));
function classification(account: Row) {
  return accountClassification(account, mortgageLiabilities.value.has(account.id));
}
export function accountGroup(account: Row) {
  return classification(account).group;
}
export function accountType(account: Row) {
  return classification(account).type;
}
export function isPersonalLoan(account: Row) {
  return isPersonalLoanType(account, mortgageLiabilities.value.has(account.id));
}
export const switches: Record<string, string> = {
  enabled: "开启资产",
  remind: "选择账户提醒",
  byCategory: "根据分类推荐账户",
  byLast: "根据上次选择推荐",
  throughToday: "金额仅统计到今天",
  chooseHidden: "记账时可选择隐藏账户",
  hiddenBills: "显示隐藏账户账单",
  repayment: "显示本期还款",
  loans: "显示借款入口",
  assignBook: "账户可选择归属账本",
};
export function preferences(book: number): Row {
  const saved = s.settings.assetBooks?.[book];
  return {
    enabled: true,
    remind: true,
    byCategory: true,
    byLast: false,
    throughToday: true,
    chooseHidden: false,
    hiddenBills: false,
    repayment: true,
    loans: true,
    loansOnAssetHome: true,
    assignBook: false,
    accountOrder: [],
    ...saved,
    groups: [...new Set<string>([...(saved?.groups ?? []), ...groups])],
  };
}

function accountInBook(book: number, account: Row) {
  return !account.placeholder && (account.assetBook == null || account.assetBook === book);
}

// Hiding affects discovery; it does not invalidate an explicitly selected account.
export function canPostToAccount(book: number, account: Row | undefined) {
  return !!account && accountInBook(book, account) &&
    !s.settings.assetBooks?.[book]?.archivedAccounts?.includes(account.id) &&
    !(account.kind === "银行" && account.subtype === "储蓄卡" && account.accountDisplay?.selectable === false);
}

export function postingAccount(book: number, id: number | null | undefined) {
  const account = s.accounts.find(a => a.id === id);
  return canPostToAccount(book, account) ? account : undefined;
}

export function bookAccounts(book: number, choose = false) {
  const prefs = preferences(book);
  const balances = new Map<number, number>();
  for (const e of s.events)
    if (e.book === book) {
      for (const [id, delta] of e.postings)
        balances.set(id, (balances.get(id) || 0) + delta);
    }
  const order: number[] = prefs.enabled ? prefs.accountOrder : [];
  const rank = (id: number) =>
    order.includes(id) ? order.indexOf(id) : order.length;
  return s.accounts
    .filter(
      (a) => choose
        ? canPostToAccount(book, a) && (a.visible !== false || (prefs.enabled && prefs.chooseHidden))
        : accountInBook(book, a),
    )
    .map((a): Row => ({ ...a, balance: balances.get(a.id) || 0 }))
    .sort((a, b) => rank(a.id) - rank(b.id));
}

const hiddenAccountIds = computed(() => new Set(s.accounts.filter(account => account.visible === false).map(account => account.id)));
export function billVisible(e: Row) {
  const prefs = preferences(e.book);
  return (
    !prefs.enabled ||
    prefs.hiddenBills ||
    e.postings.every(
      ([id]: number[]) =>
        !hiddenAccountIds.value.has(id),
    )
  );
}

export function recommended(book: number, mode: string, category: string) {
  const choices = bookAccounts(book, true);
  const allowed = new Set(choices.map((a) => a.id));
  const prefs = preferences(book);
  if (!prefs.enabled) return undefined;
  const history = s.events
    .filter(
      (e) =>
        e.book === book && e.kind === mode && allowed.has(e.postings[0]?.[0]),
    )
    .sort((a, b) => b.id - a.id);
  const match =
    prefs.byCategory &&
    history.find((e) => (e.categoryPath || e.category) === category);
  if (match) return match.postings[0][0];
  if (prefs.byLast && history.length) return history[0].postings[0][0];
  return allowed.has(prefs[mode]) ? prefs[mode] : undefined;
}

const templates = accountGroups.flatMap((group) => group.items);
export function accountTemplate(a: Row) {
  return templates.find(t => t.kind === a.kind && t.name === (a.subtype || a.name));
}
export const loanIcons = { transfer:"划转", cash:"现金", wallet:"钱包", receipt:"单据" } as const;
export function accountIcon(a: Row) {
  const icon = a.accountDisplay?.icon;
  if (typeof icon === "string" && Object.hasOwn(loanIcons,icon)) return icon as keyof typeof loanIcons;
  return (
    accountTemplate(a)
      ?.glyph ?? iconForAccount(a.name + a.kind)
  );
}
