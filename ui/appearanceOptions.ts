export const fonts: Record<string, string> = {
  DIN: 'DIN,"DIN Alternate","DIN Condensed","Bahnschrift","Arial Narrow",sans-serif',
  Menlo: 'Menlo,Consolas,"DejaVu Sans Mono",monospace',
  Verdana: 'Verdana,"DejaVu Sans",sans-serif',
  TrebuchetMS: '"Trebuchet MS","Lucida Grande",sans-serif',
  ArialRoundedMT:
    '"Arial Rounded MT Bold",ArialRoundedMTBold,ui-rounded,system-ui,sans-serif',
  AppleSDGothicNeo: '"Apple SD Gothic Neo","Malgun Gothic",sans-serif',
  Chalkduster: 'Chalkduster,"Comic Sans MS",cursive',
  ChalkboardSE:
    '"Chalkboard SE",ChalkboardSE-Regular,Chalkboard,"Comic Sans MS",cursive',
};
export const choices = {
  size: ["标准", "较大"],
  order: ["升序", "降序"],
  deletion: ["键盘右下", "键盘左下", "键盘右上"],
  font: Object.keys(fonts),
  palette: ["红色支出，绿色收入", "绿色支出，红色收入", "橙色支出，蓝色收入"],
  icons: ["跟随饼图颜色", "跟随自定义配色"],
  calendar: ["标准日历样式", "热力图"],
};
export type Preferences = Record<keyof typeof choices, string> & {
  operators: boolean;
  bills: boolean;
};
export function resolvePreferences(
  raw: Partial<Preferences> | null,
): Preferences {
  const prefs = {
    operators: raw?.operators !== false,
    bills: raw?.bills === true,
  } as Preferences;
  for (const key of Object.keys(choices) as (keyof typeof choices)[]) {
    const value = raw?.[key];
    prefs[key] =
      value && choices[key].includes(value) ? value : choices[key][0];
  }
  return prefs;
}
export function keypad(order: string, position: string) {
  const rows = order === "降序" ? ["789", "456", "123"] : ["123", "456", "789"];
  const keys = [...rows.join(""), ".", "0", "删除"];
  const index = position === "键盘左下" ? 9 : position === "键盘右上" ? 2 : 11;
  [keys[index], keys[11]] = [keys[11], keys[index]];
  return [0, 3, 6, 9].map((i) => keys.slice(i, i + 3));
}
export function heatLevel(
  expense: number | null,
  income: number | null,
  maximum: number,
) {
  const activity = Math.abs(expense ?? 0) + Math.abs(income ?? 0);
  return maximum ? Math.ceil((4 * activity) / maximum) : 0;
}

export function billFlow(
  event: { expense?: number; income?: number },
  enabled: boolean,
) {
  if (!enabled) return;
  if (event.expense) return "expense";
  if (event.income) return "income";
}
