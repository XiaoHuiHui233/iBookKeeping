import {displayAmount} from "./personalLedger";
import {usePersonalization} from "./personalization";
import { formatBillTime, type TimePreferences } from "./timePreferences";
import { appBase } from "./appBase";
import { readLoanRoute } from "./assetLoans";
import { randomUUID } from "./uuid";
import { computed, reactive, ref, shallowRef, watch } from "vue";
export type Row = Record<string, any>;
interface State {
  currencyUnits?: {quoteOnly:string[];whole:string[]};
  currencyPrefs?: {labels?:Record<string,{name:string;symbol:string}>; base:string; default:string; mode:string; precision:number; enabled:string[]; order:string[]};
  tagCatalogs: Record<string, import("./tagCatalog").TagCatalog>;
  transferTitles: Record<string, Record<string, string>>;
  catalogs: Record<string, Record<string, import("./categoryCatalog").Catalog>>;
  transactionTemplates: Row[];
  books: Row[];
  accounts: Row[];
  accountPresentationGroups?: number[][];
  events: Row[];
  rules: Row[];
  installments: Row[];
  mortgages?: Row[];
  historicalInstallments?: {book: number; cards: Row[]};
  historicalLoanPlans?: import("./loanPlan").HistoricalLoanPlan[];
  historicalAccountOpenings?: import("./historicalOpening").HistoricalOpening[];
  claims: Row[];
  savings: Row[];
  settings: Row;
}
export const s = reactive<State>({
  tagCatalogs: {},
  transferTitles: {},
  catalogs: {},
  transactionTemplates: [],
  books: [],
  accounts: [],
  events: [],
  rules: [],
  installments: [],
  claims: [],
  savings: [],
  settings: {},
});
export const timePrefs = computed<Required<TimePreferences>>(() => ({
  billTime: s.settings.timePreferences?.billTime ?? true,
  hour24: s.settings.timePreferences?.hour24 ?? true,
  weekStart: s.settings.timePreferences?.weekStart ?? 1,
  monthStart: s.settings.timePreferences?.monthStart ?? 1,
}));
export const billClock = (time?: string) => formatBillTime(time, timePrefs.value);
export const locationPreferences = computed(() => ({
  enabled: s.settings.location?.enabled !== false,
  auto: s.settings.location?.auto === true,
  display: s.settings.location?.display === true,
}));
export const profileId = ref(0),
  book = ref(0),
  currency = ref("CNY"),
  error = ref(""),
  user = ref(""),
  busy = ref(false);
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(),
  );
export const day = ref(today()),
  month = ref(today().slice(0, 7));
const originalCodes = ["CNY", "USD", "HKD", "EUR", "GBP", "JPY", "KRW", "TWD", "MOP"];
export const fxPrefs = computed(() => s.currencyPrefs ?? {
  base:"CNY", default:"CNY", mode:"优先账户货币", precision:8, order:originalCodes, enabled:originalCodes,
});
export const currencies = computed(() => fxPrefs.value.order.filter(c => fxPrefs.value.enabled.includes(c) && !s.currencyUnits?.quoteOnly.includes(c)));
export const historicalCurrencies = computed(() => {
  const codes = new Set([...currencies.value, currency.value]);
  for (const row of [...s.accounts, ...s.events, ...s.savings]) codes.add(row.currency);
  for (const rule of s.rules) codes.add(rule.params?.currency);
  const configs = Object.values(s.settings.budgetConfig || {}) as Row[];
  const keys = [...Object.keys(s.settings.budgets || {}),
    ...configs.flatMap(config => [...Object.keys(config.defaults || {}), ...Object.keys(config.categories || {})])];
  for (const key of keys) codes.add(key.split("/").pop() || "");
  return [...codes].filter(code => /^[A-Z]{3}$/.test(code));
});
export const fractionDigits = (code: string) => (s.currencyUnits?.whole || ["JPY","KRW"]).includes(code) ? 0 : 2;
const {prefs:personal}=usePersonalization(()=>profileId.value);
export const fmt = (n: number, code = "CNY") =>
  ((n || 0) / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: fractionDigits(code),
    maximumFractionDigits: fractionDigits(code),
  });
export const ledgerFmt = (n: number, _code = "CNY") =>
  displayAmount(n, personal.value);
export const names: Record<string, string> = {
  expense: "支出",
  income: "收入",
  transfer: "转账",
  repayment: "还款",
  metadata: "历史记录",
  opening: "期初",
  adjust: "余额调整",
  refund: "退款",
  receipt: "报销到账",
  principal: "确认欠款",
  installment: "分期入账",
  fixed: "定额",
  flexible: "灵活",
  "52-week": "52 周",
  "365-day": "365 天",
  purchase: "消费分期",
  bill: "账单分期",
};
export function draftTransferTitle(source?: number, target?: number) {
  const kind = (id?: number) => s.accounts.find(a => a.id === id && a.placeholder !== true)?.kind;
  return s.transferTitles[kind(source)]?.[kind(target)] ?? "转账";
}
let csrfCookieName = "";
export async function api(path: string, data?: unknown, method = data === undefined ? "GET" : "POST", signal?: AbortSignal) {
  const csrf =
    document.cookie
      .split("; ")
      .find((x) => x.startsWith(csrfCookieName + "="))
      ?.slice(csrfCookieName.length + 1) || "";
  const r = await fetch(appBase + "api/v1/" + path, {
    mode: "same-origin",
    method,
    signal,
    headers: data instanceof FormData ? { "X-CSRFToken": csrf } : { "Content-Type": "application/json", "X-CSRFToken": csrf },
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
  if (signal?.aborted) throw signal.reason;
  if (!r.ok) {
    if (r.status === 401) user.value = "";
    const msg = await r.json().catch(() => ({}));
    throw Object.assign(Error(msg.error || "请求失败 " + r.status), {status: r.status, adjustment: msg.adjustment});
  }
  const result = await r.json();
  if (path === "session" && data === undefined)
    csrfCookieName = result.csrfCookieName;
  return result;
}
export const multiBookEnabled = computed(() => s.settings.multiBookEnabled === true);
export const savingsEnabled = computed(() => s.settings.savingsEnabled ?? true);
export const selectableBooks = computed(() => multiBookEnabled.value ? s.books : s.books.slice(0, 1));
let refreshVersion = 0;
export const usesBookState = (route:string) => ["","books","assets","valuation","calendar","billMap","personalization","settings","bookSettings"].includes(route) || route.startsWith("valuation/") || !!readLoanRoute(route);
const loaded = shallowRef<{user: string; profile: number; version: string; scope: string}>();
export const hasActiveBookState = computed(() => loaded.value?.user === user.value &&
  loaded.value.profile === profileId.value && loaded.value.scope === String(book.value));
watch(book, (id) => {
  if (loaded.value?.user && loaded.value.user === user.value && id)
    sessionStorage.setItem("active-book:" + loaded.value.user, String(id));
}, { flush: "sync" });
export async function reload(checkVersion = false, expectedOwner?: number) {
  const request = ++refreshVersion,
    owner = user.value, profile = expectedOwner ?? profileId.value;
  const sameOwner = () => loaded.value?.user === owner && loaded.value.profile === profile;
  const current = () => owner === user.value && profile === profileId.value && request === refreshVersion;
  let selected = sameOwner() ? book.value : Number(sessionStorage.getItem("active-book:" + owner));
  const scoped = usesBookState(location.hash.slice(1));
  const scope = scoped ? String(selected || 0) : "";
  const guard = "?owner=" + profile;
  const { version } = await api("state-version"+guard);
  if (!current()) return;
  const previous = loaded.value;
  if (checkVersion && previous && sameOwner() && previous.version === version && previous.scope === scope) return;
  let state = await api("state"+guard+(scoped ? "&book="+scope+"&fallback=first" : ""));
  if (!current()) return;
  const first = state.books[0]?.id;
  if (scoped && selected && first && selected !== first && !state.settings.multiBookEnabled) {
    selected = first;
    state = await api("state"+guard+"&book="+first+"&fallback=first");
    if (!current()) return;
  }
  const base = state.currencyPrefs?.base;
  if (base && (!sameOwner() || base !== fxPrefs.value.base)) {
    currency.value = state.currencyUnits?.quoteOnly.includes(base) ? "CNY" : base;
  }
  Object.assign(s, { accountPresentationGroups: [], mortgages: [], historicalInstallments: undefined, historicalLoanPlans: [], historicalAccountOpenings: [], currencyPrefs: undefined }, state);
  const resolvedBook = selectableBooks.value.some((b) => b.id === selected) ? selected : s.books[0]?.id || 0;
  loaded.value = {user: owner, profile, version, scope: scoped ? String(resolvedBook) : ""};
  book.value = resolvedBook;
}
export async function write(
  action: string,
  data: Row,
  key: string = randomUUID(),
) {
  const result = await api("write", { action, data, key });
  await reload(false, (action === "settings" && (data.location || data.timePreferences)) || data.multiBookEnabled !== undefined || data.savingsEnabled !== undefined || data.statistics || ["editArchivedSaving","assetPreferences","deleteTemplate","saveTemplate","postTemplate"].includes(action) || action==="currencyPrefs" || action==="exchangeRate" || action==="manageBudget" || action==="tag" || data.tagVersion ? data.owner : undefined);
  return result;
}
export function download(data: unknown, name: string, indent = 2) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, indent)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
export const acct = (id: number) =>
  s.accounts.find((a) => a.id === id)?.name || "未知账户";

export function uploadAvatar(owner: number, file: File) {
  const fields = new FormData();
  fields.set("avatar", file);
  return api("profile/avatar?owner=" + owner, fields);
}
