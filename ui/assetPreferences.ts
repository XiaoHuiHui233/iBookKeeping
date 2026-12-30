import { computed } from "vue";
import { accountClassification, accountGroups, creditProfile, creditRowType, isPersonalLoanType } from "./accountTemplates";
import { monthlyDayCountdown, nextRevolvingCalendar, repaymentHint, revolvingCalendarKey } from "./creditSchedule";
import { iconForAccount } from "./iconTokens";
import { creditGroupRepaymentReceipt, isCreditGroupRepayment } from "./creditGroupDetail";
import { book, s, type Row } from "./store";
import { loanCalendarDay, loanRepaymentCalendar, loanView, mortgageRepaymentCalendar, nativeMortgageTotal } from "./loanPlan";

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
export function groupAssetRows(accounts: readonly Row[], groups: readonly (readonly number[])[],
    groupFor: (account: Row) => string, splitBy?: (account: Row) => unknown[]) {
  const membership = new Map<number, number>();
  for (const group of groups) for (const id of group) membership.set(id, group[0]);
  const sections = new Map<string, {first: Row; members: Row[]}[]>();
  const joined = new Map<string, Row[]>();
  for (const account of accounts) {
    const section = groupFor(account), group = membership.get(account.id);
    if (!sections.has(section)) sections.set(section, []);
    // Presentation merges only the supplied scope's members. An edited
    // identity or a caller's additional scope boundaries split the row.
    const key = group === undefined ? undefined
      : JSON.stringify([group, section, account.assetBook, account.kind, account.name, ...(splitBy?.(account) ?? [])]);
    const existing = key === undefined ? undefined : joined.get(key);
    if (existing) existing.push(account);
    else {
      const members = [account];
      sections.get(section)!.push({first: account, members});
      if (key !== undefined) joined.set(key, members);
    }
  }
  return sections;
}
export function assetRowExclusion(members: Row[]) {
  const excluded = members.filter(member => member.included === false);
  if (!excluded.length) return "";
  if (excluded.length === members.length) return "不计入";
  return `${excluded.map(member => member.currency).join("/")} 不计入`;
}
export function accountCreditProfile(account: Row) {
  return creditProfile(account, mortgageLiabilities.value.has(account.id));
}
export function accountCreditRowType(account: Row) {
  return creditRowType(account, mortgageLiabilities.value.has(account.id));
}

export function assetLoanView(account: Row, ledgerBook = book.value) {
  if (accountCreditProfile(account) !== "loan") return;
  return loanView(account, s.historicalLoanPlans?.find(plan => plan.book === ledgerBook &&
    plan.account === account.id && plan.currency === account.currency));
}

// List/reference data only: the original recurring calendar day remains useful
// independently of actual payment status and never feeds posting or scheduling.
function nativeAssetMortgage(account: Row) {
  return s.mortgages?.filter(m => m.book === book.value && m.liability === account.id && m.currency === account.currency)
    .sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0) || b.id - a.id)[0];
}

export function loanAssetSummary(account: Row): { total?: number; monthlyDay?: number; settled: boolean } | undefined {
  const native = nativeAssetMortgage(account);
  if (native) return { total: nativeMortgageTotal(native), monthlyDay: loanCalendarDay(native.firstDue),
    settled: native.remaining === 0 && Array.isArray(native.rows) && !native.rows.length };
  const loan = assetLoanView(account);
  if (!loan) return;
  const fields = account.accountDisplay ?? {};
  return { total: loan.total ?? undefined, monthlyDay: loanCalendarDay(loan.plan?.stage?.firstRepaymentDate ?? fields.firstRepaymentDate,
    fields.repaymentDay), settled: loan.settled };
}

export function currentCreditRow(account: Row, asOf: string, summary?: Row) {
  const row = summary?.assetDisplay;
  if (!row || row.asOf !== asOf || row.book !== book.value || row.currency !== account.currency) return;
  return row;
}
export function isMultiCurrencyCreditGroup(members: readonly Row[]) {
  return new Set(members.map(a => a.currency)).size > 1 && members.every(a => accountCreditProfile(a) === "revolving");
}
export function assetCreditGroupKey(members: readonly Row[]) {
  return `${book.value}/${members.map(a => a.id).sort((a, b) => a - b).join(',')}`;
}
// Accept only the final presentation row, not a raw imported group or a
// caller-selected subset. Both the asset row and its overview use this data.
export function assetCreditGroup(members: readonly Row[], asOf: string, credit?: Row) {
  const ids: number[] = members.map(a => a.id).sort((a, b) => a - b);
  const native = members.map(a => currentCreditRow(a, asOf, credit?.[a.id]));
  const group = native.every(Boolean) ? credit?.[ids[0]]?.assetDisplay?.groupQuota : undefined;
  const quota = Array.isArray(group?.members) && group.members.length === ids.length &&
    ids.every((id, i) => id === group.members[i]) ? group : undefined;
  const fieldsByMember = members.map((a, i) => native[i]?.schedule ?? a.accountDisplay ?? {});
  const first = fieldsByMember[0];
  const key = revolvingCalendarKey(first ?? {});
  const fields = quota?.schedule ?? (fieldsByMember.every(f => revolvingCalendarKey(f) === key) ? first : undefined);
  const upcoming = fields && nextRevolvingCalendar(fields, asOf);
  const schedule = upcoming ? {fields, ...upcoming, title:"整卡约定账期，仅作日历参考；应还以账户详情为准"} : undefined;
  return {key:assetCreditGroupKey(members), ids, quota, schedule};
}
export function assetGroupQuotaAmounts(quota: Row | undefined, asOf: string, money?: (cents: bigint) => string) {
  if (money && typeof quota?.availableCny === "string" && /^-?\d+$/.test(quota.availableCny)) {
    return {availableText:money(BigInt(quota.availableCny)), availableObserved:quota.observed === true,
      availableTitle:quota.observed ? `${asOf} 的整卡核对值，非银行实时额度` : "按账本已核实的授信、余额及占额折合人民币"};
  }
  return {availableText:"—"};
}
// The monthly loan calendar is separate from the actual due dates in loanPlan.
export function assetRowSchedule(account: Row, asOf: string, summary?: Row) {
  const profile = accountCreditProfile(account);
  if (profile === "loan" || profile === "mortgage") {
    const facts = loanAssetSummary(account);
    if (!facts?.settled) {
      const loan = profile === "loan" ? assetLoanView(account) : undefined;
      const native = profile === "mortgage" ? nativeAssetMortgage(account) : undefined;
      const calendar = loan ? loanRepaymentCalendar(loan, account, asOf) : native && mortgageRepaymentCalendar(native, asOf);
      return {loan:true, total:facts?.total, hint:calendar?.hint ?? "", title:calendar?.title, settled:facts?.settled};
    }
    const days = monthlyDayCountdown(asOf, facts?.monthlyDay);
    return {loan:true, total:facts.total, hint:days === undefined ? "" : repaymentHint(days), settled:true,
      title:days === undefined ? undefined : "已结清；每月约定还款日，仅作日历参考，不是实际待还"};
  }
  if (profile !== "revolving") return {loan:false, hint:""};
  const row = currentCreditRow(account, asOf, summary);
  const upcoming = nextRevolvingCalendar(row?.schedule ?? account.accountDisplay ?? {}, asOf);
  return {loan:false, hint:upcoming?.hint ?? ""};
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

export function accountInBook(book: number, account: Row) {
  return !account.placeholder && (account.assetBook == null || account.assetBook === book);
}

// Hiding affects discovery; it does not invalidate an explicitly selected account.
export function canPostToAccount(book: number, account: Row | undefined) {
  if (!account || !accountInBook(book, account) || s.settings.assetBooks?.[book]?.archivedAccounts?.includes(account.id)) return false;
  if (account.accountDisplay?.selectable !== false) return true;
  const profile = accountCreditProfile(account);
  return !(profile === "revolving" || profile === "loan" || account.kind === "银行" && account.subtype === "储蓄卡");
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
  if (!prefs.enabled || prefs.hiddenBills) return true;
  const hidden = hiddenAccountIds.value;
  // Repaying a hidden card does not expose its receipt in regular lists just
  // because the destination is represented by members rather than postings.
  if (!e.postings.every(([id]: number[]) => !hidden.has(id))) return false;
  if (!isCreditGroupRepayment(e)) return true;
  return creditGroupRepaymentReceipt(e)?.members.every(id => !hidden.has(id)) === true;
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
