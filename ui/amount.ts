// Keep rational intermediate values so chained multiplication and division never round cents.
export function amount(text: string, allowZero = false): string {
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
  const cents = (sum * d + sign * n * denominator) * 100n,
    scale = denominator * d;
  if ((allowZero ? cents < 0n : cents <= 0n) || cents % scale)
    throw Error(allowZero ? "预算须为非负整分数" : "金额须为大于零的整分数");
  const value = cents / scale;
  return String(value / 100n) + "." + String(value % 100n).padStart(2, "0");
}
