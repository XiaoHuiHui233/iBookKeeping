import type { Row } from "./store";

/** One calendar-year report's already scoped, integer-minor-unit daily rows. */
export function annualMonths(days: Row[], asOf: string): Row[] {
  if (!days.length) return [];
  const year = days[0].date.slice(0, 4);
  const daysByMonth = new Map<string, Row[]>();
  for (const day of days) {
    const month = day.date.slice(0, 7);
    if (!daysByMonth.has(month)) daysByMonth.set(month, []);
    daysByMonth.get(month)!.push(day);
  }

  const months: Row[] = [];
  for (let index = 1; index <= 12; index++) {
    const month = `${year}-${String(index).padStart(2, "0")}`;
    const rows = daysByMonth.get(month) ?? [];
    // Retain booked future activity if the server's scope/preferences admitted it.
    // Future zero days and valuation projections alone do not create eligible months.
    const hasActivity = rows.some(row => row.activity || row.expense || row.income);
    if (month > asOf.slice(0, 7) && !hasActivity) continue;

    let expense = 0, income = 0, activity = 0;
    let snapshot: Row | undefined;
    for (const row of rows) {
      expense += row.expense;
      income += row.income;
      activity += row.activity ?? 0;
      if (row.date <= asOf && (!snapshot || row.date > snapshot.date)) snapshot = row;
    }
    const monthEnd = new Date(`${month}-01T00:00:00Z`);
    monthEnd.setUTCMonth(index, 0);
    months.push({
      month,
      date: snapshot?.date ?? (month === asOf.slice(0, 7) ? asOf : monthEnd.toISOString().slice(0, 10)),
      expense, income, surplus: income - expense, activity, hasActivity,
      assets: snapshot?.assets ?? null,
      debt: snapshot?.debt ?? null,
      net: snapshot?.net ?? null,
    });
  }
  return months;
}
