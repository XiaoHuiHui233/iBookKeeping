import { computed, ref, watch, type Ref } from "vue";
import { api, currencies, currency, fxPrefs, s } from "./store";

export interface Quote {
  rate: string;
  date: string | null;
  source: "ECB" | "custom" | "self" | "derived" | "reference";
}
export function useQuotes(
  owner: () => number,
  target: () => string,
  date: () => string,
) {
  const rows = ref<Record<string, Quote>>({}),
    error = ref("");
  watch(
    [owner, target, date, () => s.settings],
    async (_, __, cleanup) => {
      let active = true;
      cleanup(() => {
        active = false;
      });
      rows.value = {};
      error.value = "";
      if (!owner() || !target() || !date()) return;
      try {
        const result = await api("fx-quotes", {
          owner: owner(),
          target: target(),
          date: date(),
        });
        if (active) rows.value = result;
      } catch (e) {
        if (active) error.value = String(e);
      }
    },
    { immediate: true },
  );
  return { rows, error };
}
const names = new Intl.DisplayNames(["zh-CN"], { type: "currency" });
const special: Record<string, string> = {
  EUR: "EU",
  GBP: "GB",
  XAF: "CM",
  XOF: "SN",
  XPF: "PF",
  XCD: "AG",
  XCG: "CW",
  ANG: "CW",
  CHF: "CH",
};
const labels: Record<string, string> = {
  CNY: "人民币",
  HKD: "港币",
  KRW: "韩元",
  JPY: "日元",
  TWD: "新台币",
  MOP: "澳门币",
};
const symbols: Record<string, string> = {
  USD: "$",
  CNY: "¥",
  JPY: "JP¥",
  MOP: "M$",
  HKD: "HK$",
  KRW: "₩",
  TWD: "NT$",
};
export function currencyFlag(code: string) {
  return Array.from(special[code] || code.slice(0, 2), (c) =>
    String.fromCodePoint(c.charCodeAt(0) + 127397),
  ).join("");
}
export function describe(code: string) {
  const symbol =
    new Intl.NumberFormat("zh-CN", { style: "currency", currency: code })
      .formatToParts(0)
      .find((p) => p.type === "currency")?.value || code;
  const label = s.currencyPrefs?.labels?.[code];
  return { code, flag: currencyFlag(code), name: label?.name || labels[code] || names.of(code) || code,
    symbol: label?.symbol || symbols[code] || symbol };
}
export function currencyLabel(code: string) {
  const { name, symbol } = describe(code);
  return `${name} · ${code} (${symbol})`;
}
// Round decimal text without converting posted or reference rates to binary floats.
function displayRate(rate: string, digits: number) {
  const [whole, fraction = ""] = rate.split(".");
  const padded = fraction.padEnd(digits + 1, "0");
  const scaled =
    BigInt(whole + padded.slice(0, digits)) + (padded[digits] >= "5" ? 1n : 0n);
  const formatted = scaled.toString().padStart(digits + 1, "0");
  return formatted.slice(0, -digits) + "." + formatted.slice(-digits);
}
export function currencyRows(
  codes: () => string[],
  quotes: Ref<Record<string, Quote>>,
) {
  return computed(() =>
    codes().map((code) => {
      const quote = quotes.value[code];
      return {
        ...describe(code),
        provenance: quote ? [
          { ECB: "欧洲央行", custom: "自定义", self: "本位币", derived: "交叉汇率", reference: "导入参考" }[quote.source],
          quote.date,
        ].filter(Boolean).join(" · ") : "",
        custom: quote?.source === "custom",
        date: quote?.date,
        rate: quote
          ? displayRate(quote.rate, fxPrefs.value.precision)
          : "未设置",
      };
    }),
  );
}
export function ledgerCurrency(book?: number): string {
  return (
    s.settings.bookCurrencies?.[String(book)] ||
    s.books.find((b) => b.id === book)?.currency ||
    currency.value
  );
}
export function entryCurrency(account?: number, book?: number) {
  const prefs = fxPrefs.value;
  const ledger = ledgerCurrency(book);
  const preferred =
    prefs.mode === "跟随本位币"
      ? prefs.base
      : prefs.mode === "设置默认货币"
        ? prefs.default
        : prefs.mode === "优先账户货币"
          ? s.accounts.find((a) => a.id === account)?.currency || ledger
          : ledger;
  return currencies.value.includes(preferred) ? preferred : "";
}
export function converted(amount: string, rate: string, integer: boolean) {
  if (rate.startsWith(".")) rate = "0" + rate;
  if (!/^-?\d+(\.\d{1,2})?$/.test(amount) || !/^\d+(\.\d{0,10})?$/.test(rate))
    return "";
  const [whole, fraction = ""] = amount.replace("-", "").split(".");
  const places = rate.split(".")[1]?.length || 0;
  const numerator =
    BigInt(whole + fraction.padEnd(2, "0")) * BigInt(rate.replace(".", ""));
  const scale = 10n ** BigInt(places) * (integer ? 100n : 1n);
  const result = (numerator * 2n + scale) / (scale * 2n);
  return (
    (amount.startsWith("-") ? "-" : "") +
    (integer
      ? String(result)
      : String(result / 100n) + "." + String(result % 100n).padStart(2, "0"))
  );
}
