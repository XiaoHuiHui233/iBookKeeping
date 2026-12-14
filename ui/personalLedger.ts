import type { Personalization } from "./personalization";
import type { Row } from "./store";
import { unassignedEndpoints, unassignedTransferDraft } from "./transferProjection";

export function displayAmount(
  cents: number,
  prefs: Personalization,
  currencySymbolFor?: string,
) {
  const digits = prefs.minimumDecimals;
  const amount = (cents || 0) / 100;
  const roundsToZero = Math.abs(amount) < 0.5 / 10 ** digits;
  return (roundsToZero ? 0 : amount).toLocaleString("zh-CN", {
    useGrouping: prefs.groupThousands,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...(currencySymbolFor && {
      style: "currency", currency: currencySymbolFor, currencyDisplay: "narrowSymbol",
    }),
  });
}
export function amountMatches(cents: number, query: string, fuzzy: boolean) {
  if (
    !Number.isSafeInteger(cents) ||
    !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(query)
  )
    return false;
  if ((query[0] === "-" && cents >= 0) || (query[0] === "+" && cents < 0))
    return false;
  const number = query.replace(/^[+-]|,/g, "");
  const minor = BigInt(Math.abs(cents));
  const canonical =
    String(minor / 100n) + "." + String(minor % 100n).padStart(2, "0");
  if (fuzzy) return canonical.includes(number);
  const [units, fraction = ""] = number.split(".");
  return (
    canonical === units.replace(/^0+(?=\d)/, "") + "." + fraction.padEnd(2, "0")
  );
}

// Accept only posting shapes that can be represented by the ordinary editor.
export function copyDraft(
  row: Row,
  book: number,
  accounts: Row[],
  prefs: Personalization,
  now = new Date(),
): Row | undefined {
  const unassigned = row.kind === "transfer" && unassignedEndpoints(row);
  if (
    row.book !== book ||
    row.canEdit !== true ||
    !["expense", "income", "transfer"].includes(row.kind) ||
    [
      "original",
      "rule",
      "plan",
      "mortgage",
      "historical",
      "reversal",
      "claim",
    ].some((k) => row[k] != null && !(k === "historical" && unassigned)) ||
    row.isReimbursementReceipt ||
    row.postingLabels?.length ||
    !Array.isArray(row.postings)
  )
    return;
  const legs = row.postings;
  if (
    legs.some(
      (leg) =>
        !Array.isArray(leg) ||
        !accounts.some((a) => a.id === leg[0]) ||
        !Number.isSafeInteger(leg[1]),
    )
  )
    return;
  const transfer = row.kind === "transfer",
    expense = row.kind === "expense";
  if (transfer ? !unassigned && legs.length !== 2 : legs.length > 1) return;
  const fee = row.fee ?? 0,
    discount = row.discount ?? 0;
  const gross =
    unassigned ? unassigned.principal : row.gross ?? (expense ? row.expense : transfer ? -legs[0][1] : row.income);
  if (
    ![gross, fee, discount].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    !gross ||
    discount > gross
  )
    return;
  if (expense) {
    const net = gross - discount + fee;
    if (
      row.income ||
      row.expense !== net ||
      (legs.length && legs[0][1] !== -net)
    )
      return;
  } else if (unassigned) {
    if (row.income || row.expense !== fee || discount || row.confirmedRate) return;
  } else if (transfer) {
    if (
      row.income ||
      discount ||
      row.expense !== fee ||
      legs[0][0] === legs[1][0]
    )
      return;
    if (legs[0][1] !== -(gross + fee) || legs[1][1] <= 0) return;
    const destination = accounts.find((a) => a.id === legs[1][0]);
    if (destination?.currency === row.currency && legs[1][1] !== gross) return;
  } else if (
    row.expense ||
    fee ||
    discount ||
    row.income !== gross ||
    (legs.length && legs[0][1] !== gross)
  ) {
    return;
  }
  if (
    legs.length &&
    accounts.find((a) => a.id === legs[0][0])?.currency !== row.currency
  )
    return;
  if (
    row.confirmedRate &&
    (!row.rateTarget ||
      row.rateTarget === row.currency ||
      (transfer &&
        accounts.find((a) => a.id === legs[1][0])?.currency !== row.rateTarget))
  )
    return;
  const zone = "Asia/Shanghai";
  if (!prefs.copyCurrentTime && (!row.time || !row.date || !row.timezone))
    return;
  return {
    copied: true,
    copyLocation: prefs.copyCurrentLocation,
    book,
    operation: row.kind,
    date: prefs.copyCurrentTime
      ? new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(now)
      : row.date,
    time: prefs.copyCurrentTime
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          hour: "2-digit",
          minute: "2-digit",
        }).format(now)
      : row.time,
    timezone: prefs.copyCurrentTime ? zone : row.timezone,
    location: prefs.copyCurrentLocation
      ? null
      : row.location && {
          lat: row.location.lat,
          lng: row.location.lng,
          system: row.location.system,
          ...(row.location.label === undefined
            ? {}
            : { label: row.location.label }),
        },
    account: legs[0]?.[0] ?? null,
    to: legs[1]?.[0],
    amount: String(gross / 100),
    received: transfer && !unassigned ? String(legs[1][1] / 100) : "",
    confirmedRate: row.confirmedRate,
    rateTarget: row.rateTarget,
    currency: row.currency,
    category: row.categoryPath ?? row.category,
    tags: [...(row.tags ?? [])],
    note: row.note ?? "",
    discount: discount ? String(discount / 100) : "",
    fee: fee ? String(fee / 100) : "",
    excludeStats: !!row.excludeStats,
    excludeBudget: !!row.excludeBudget,
    ...unassignedTransferDraft(row),
  };
}
