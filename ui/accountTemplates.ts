import type { IconName } from "./iconTokens";
import creditCatalog from "./creditAccountCatalog.json";

const colors = {
  blue: "#337bc7",
  sky: "#238fb7",
  green: "#319b63",
  teal: "#248d86",
  orange: "#bb762c",
  red: "#c95552",
  rose: "#b9517c",
  violet: "#8162b0",
  slate: "#5d7389",
  gold: "#aa8732",
};

type Kind =
  | "钱包"
  | "银行"
  | "信贷"
  | "交通卡"
  | "充值账户"
  | "理财账户"
  | "借出"
  | "借入";
type Entry = readonly [
  name: string,
  glyph: IconName,
  tone: keyof typeof colors,
  kind?: Kind,
];

function group(title: string, defaultKind: Kind, entries: Entry[]) {
  return {
    title,
    items: entries.map(([name, glyph, tone, kind = defaultKind]) => ({
      name,
      glyph,
      color: colors[tone],
      kind,
      title,
    })),
  };
}

export const accountGroups = [
  group("资金账户", "钱包", [
    ["现金钱包", "cash", "orange"],
    ["储蓄卡", "bank", "blue", "银行"],
    ["支付宝", "mobile", "sky"],
    ["余额宝", "coins", "red"],
    ["余利宝", "trend", "blue"],
    ["小荷包", "wallet", "sky"],
    ["蚂蚁财富", "bars", "blue"],
    ["微信钱包", "chat", "green"],
    ["微信零钱通", "coins", "green"],
    ["腾讯理财通", "trend", "blue"],
    ["QQ钱包", "chat", "sky"],
    ["抖音钱包", "wallet", "slate"],
    ["多多钱包", "shopping", "red"],
    ["美团钱包", "food", "gold"],
    ["饿了么钱包", "food", "sky"],
    ["飞猪钱包", "travel", "blue"],
    ["澳门钱包", "wallet", "teal"],
    ["数字人民币", "cash", "red"],
    ["京东金融", "bars", "red"],
    ["京东小金库", "lock", "orange"],
    ["云闪付", "card", "red"],
    ["LINE Pay", "chat", "green"],
    ["PayPay", "mobile", "red"],
    ["PayPal", "wallet", "blue"],
    ["PayMe", "mobile", "rose"],
    ["Paga", "wallet", "orange"],
    ["Chipper Cash", "cash", "violet"],
    ["YouTrip", "travel", "violet"],
    ["TNG eWallet", "wallet", "blue"],
    ["UseTimon", "mobile", "teal"],
    ["X Money", "wallet", "slate"],
    ["公积金", "home", "teal"],
    ["医保卡", "health", "blue"],
    ["养老金", "briefcase", "orange"],
    ["存折", "book", "red", "银行"],
    ["其他资产", "layers", "slate"],
  ]),
  group("信用账户", "信贷", creditCatalog.presets as [string, IconName, keyof typeof colors][]),
  group("充值账户", "充值账户", [
    ["公交卡", "transit", "green", "交通卡"],
    ["饭卡", "food", "orange"],
    ["话费", "mobile", "blue"],
    ["会员卡", "card", "violet"],
    ["加油卡", "drop", "red"],
    ["押金", "lock", "slate"],
    ["Apple ID", "mobile", "slate"],
    ["八达通", "transit", "orange", "交通卡"],
    ["澳门通", "transit", "teal", "交通卡"],
    ["Suica", "transit", "green", "交通卡"],
    ["ICOCA", "transit", "sky", "交通卡"],
    ["PASMO", "transit", "rose", "交通卡"],
    ["WOWPASS", "card", "violet"],
    ["Tmoney", "transit", "orange", "交通卡"],
    ["天猫超市卡", "shopping", "green"],
    ["京东超市卡", "shopping", "red"],
    ["京东E卡", "gift", "red"],
    ["其他充值卡", "card", "slate"],
  ]),
  group("理财账户", "理财账户", [
    ["股票", "trend", "red"],
    ["基金", "pie", "blue"],
    ["黄金", "layers", "gold"],
    ["保险", "lock", "teal"],
    ["期货", "bars", "violet"],
    ["数字货币", "coins", "orange"],
    ["定期存款", "clock", "blue"],
    ["其它理财", "briefcase", "slate"],
  ]),
  group("应收账户", "借出", [
    ["借出", "transfer", "green"],
    ["其他应收", "receipt", "teal"],
  ]),
  group("应付账户", "借入", [
    ["借入", "download", "orange"],
    ["其他应付", "receipt", "red"],
  ]),
];

// Use the picker catalog for default groups. Aliases are exact structured
// types from the reference, never patterns matched against account names.
const presets = new Map(accountGroups.flatMap(group => group.items.map(item => [item.name, item] as const)));
const kindGroups = new Map<string, string>([...presets.values()].map(item => [item.kind, item.title]));
const typeAliases = new Map([
  ["借记卡", "储蓄卡"], ["零钱通", "微信零钱通"],
  ...(creditCatalog.aliases as [string, string][]),
  ["商城储值卡", "其他充值卡"], ["储值卡", "其他充值卡"],
  ["证券", "股票"], ["券商", "股票"],
]);
const presetGroup = (type: string) => presets.get(typeAliases.get(type) ?? type)?.title;

type AccountType = {
  kind?: string;
  subtype?: string;
  importedBadge?: { type: string; label: string };
  legacyCredit?: unknown;
};

export function accountClassification(account: AccountType, mortgage = false) {
  const { kind = "", subtype, importedBadge, legacyCredit } = account;
  // A native mortgage plan identifies its liability even when the persisted
  // kind is the older 借入. Never rewrite the kind or its accounting rules.
  if (mortgage || kind === "房贷") return { group: "信用账户", type: "房贷" };
  const defaultGroup = kindGroups.get(kind) ?? presetGroup(kind) ??
    (kind === "日常账户" ? "资金账户" : kind === "投资" ? "理财账户" : kind);
  // Only the reviewed historical preset badge carries type evidence. Bank
  // branding does not distinguish credit/debit; an explicit subtype wins.
  const imported = !subtype && importedBadge?.type === "preset" ? importedBadge.label : "";
  const type = subtype || (presetGroup(imported) ? imported : kind);
  const typedGroup = presetGroup(type);
  if (kind === "借入" || kind === "借出") {
    if (typedGroup === "信用账户") return { group: typedGroup, type };
    // An approved import correction still retains its original accounting kind.
    if (!subtype && legacyCredit === true) return { group: "信用账户", type: "其他信用" };
    return { group: defaultGroup, type: typedGroup === defaultGroup ? type : subtype || kind };
  }
  if (typedGroup === defaultGroup) return { group: defaultGroup, type };
  // Import metadata can refine broad kinds, but cannot turn credit into an
  // asset or make an account part of the personal borrowing/lending feature.
  if (typedGroup && typedGroup !== "应收账户" && typedGroup !== "应付账户" &&
    defaultGroup !== "信用账户" && (imported || kind === "其他" || kind === "日常账户"))
    return { group: typedGroup, type };
  return { group: defaultGroup, type: subtype || kind };
}

export function creditProfile(account: AccountType, mortgage = false) {
  const { group, type } = accountClassification(account, mortgage);
  if (group !== "信用账户") return undefined;
  if (mortgage) return "mortgage";
  return (typeAliases.get(type) ?? type) === "贷款" ? "loan" : "revolving";
}

// Home-row labels use the canonical spelling without changing stored types.
export function creditRowType(account: AccountType, mortgage = false) {
  const { group, type } = accountClassification(account, mortgage);
  if (group !== "信用账户") return;
  if (mortgage) return "贷款";
  const canonical = typeAliases.get(type) ?? type;
  return presets.get(canonical)?.title === group ? canonical : "其他信用";
}

export function isPersonalLoanType(account: AccountType, mortgage = false) {
  return (account.kind === "借入" || account.kind === "借出") &&
    accountClassification(account, mortgage).group !== "信用账户";
}
