export interface TimePreferences {
  billTime?: boolean;
  hour24?: boolean;
  weekStart?: number;
  monthStart?: number;
}

export function formatBillTime(
  time: string | undefined,
  prefs: TimePreferences,
) {
  if (!time || prefs.billTime === false) return "";
  const minute = time.slice(0, 5);
  if (prefs.hour24 !== false) return minute;
  const hour = Number(minute.slice(0, 2));
  return (hour < 12 ? "上午" : "下午") + (hour % 12 || 12) + minute.slice(2);
}
