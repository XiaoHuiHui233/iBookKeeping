// Keep rational intermediate values so chained multiplication and division never round cents.
export function amount(
  text: string,
  allowZero = false,
  places = 2,
  signed = false,
  precisionError?: string,
): string {
  if (![0, 2, 8, 10].includes(places)) throw Error("不支持的精度");
  if (signed && /^[-−]/.test(text)) text = "0−" + text.slice(1);
  if (text.length > 96 || !/^\d+(?:\.\d*)?(?:[+×−÷]\d+(?:\.\d*)?)*$/.test(text))
    throw Error("请填写完整金额");
  const tokens = text.match(/\d+(?:\.\d*)?|[+×−÷]/g)!;
  let sum = 0n,
    denominator = 1n,
    n = 0n,
    d = 1n,
    sign = 1n,
    op = "+";
  for (let i = 0; i < tokens.length; i += 2) {
    const [whole, frac = ""] = tokens[i].split(".");
    const a = BigInt(whole + frac),
      b = 10n ** BigInt(frac.length);
    if (op === "×") {
      n *= a;
      d *= b;
    } else if (op === "÷") {
      if (!a) throw Error("除数不能为零");
      n *= b;
      d *= a;
    } else {
      sum = sum * d + sign * n * denominator;
      denominator *= d;
      n = a;
      d = b;
      sign = op === "−" ? -1n : 1n;
    }
    op = tokens[i + 1];
  }
  const unit = 10n ** BigInt(places);
  const cents = (sum * d + sign * n * denominator) * unit,
    scale = denominator * d;
  if (cents % scale && precisionError) throw Error(precisionError);
  if ((!allowZero && cents === 0n) || (!signed && cents < 0n) || cents % scale)
    throw Error(
      places > 2
        ? `请填写有效利率或汇率（最多${places}位小数）`
        : allowZero
          ? "预算须为非负整分数"
          : "金额须为大于零的整分数",
    );
  const value = cents / scale;
  const abs = value < 0n ? -value : value;
  const fraction = String(abs % unit).padStart(places, "0");
  const decimal =
    places > 2 ? fraction.replace(/0+$/, "") : places ? fraction : "";
  return (
    (value < 0n ? "-" : "") +
    String(abs / unit) +
    (decimal ? "." + decimal : "")
  );
}

export type RateKind = "fx" | "percent";
export function rateResult(text: string, kind: RateKind) {
  const percent = kind === "percent";
  const result = amount(text, percent, percent ? 8 : 10);
  const [whole, fraction] = result.split(".");
  const max = percent ? 100n : 10000000000n;
  if (BigInt(whole) > max || (BigInt(whole) === max && fraction))
    throw Error(percent ? "年利率须在 0 至 100 之间" : "汇率不在有效范围");
  return result;
}
