import type { Row } from "./store";
export type Coord = [number, number];
export type Period = "week" | "month" | "year" | "all";
export function interval(period: Period, now = new Date()) {
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(date + "T00:00:00Z"),
    end = new Date(start);
  if (period === "all") return ["", "9999-12-31"];
  if (period === "week") {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    end.setTime(start.getTime() + 6 * 86400000);
  } else if (period === "month") {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  } else {
    start.setUTCMonth(0, 1);
    end.setUTCMonth(11, 31);
  }
  return [start, end].map((d) => d.toISOString().slice(0, 10));
}
// Invert the GCJ displacement at display time. Inputs remain in their recorded CRS.
function offset(lng: number, lat: number): Coord {
  const x = lng - 105,
    y = lat - 35,
    pi = Math.PI,
    sin = Math.sin;
  const wave = (a: number, b: number) => (2 * (a + b)) / 3;
  const common = wave(20 * sin(6 * x * pi), 20 * sin(2 * x * pi));
  const dy =
    -100 +
    2 * x +
    3 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x)) +
    common +
    wave(20 * sin(y * pi), 40 * sin((y * pi) / 3)) +
    wave(160 * sin((y * pi) / 12), 320 * sin((y * pi) / 30));
  const dx =
    300 +
    x +
    2 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x)) +
    common +
    wave(20 * sin(x * pi), 40 * sin((x * pi) / 3)) +
    wave(150 * sin((x * pi) / 12), 300 * sin((x * pi) / 30));
  const rad = (lat * pi) / 180,
    ee = 0.006693421622965943,
    m = 1 - ee * sin(rad) ** 2,
    a = 6378245;
  return [
    (dx * 180 * Math.sqrt(m)) / (a * Math.cos(rad) * pi),
    (dy * 180 * m ** 1.5) / (a * (1 - ee) * pi),
  ];
}
export function coordinate(location?: Row | null): Coord | null {
  if (!location) return null;
  let { lng, lat } = location;
  if (
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    Math.abs(lng) > 180 ||
    Math.abs(lat) > 90
  )
    return null;
  const crs = String(location.system).toUpperCase().replace(/[-_ ]/g, "");
  if (crs === "WGS84") return [lng, lat];
  if (crs === "BD09") {
    const x = lng - 0.0065,
      y = lat - 0.006,
      k = (Math.PI * 3000) / 180;
    const r = Math.hypot(x, y) - 0.00002 * Math.sin(y * k),
      t = Math.atan2(y, x) - 0.000003 * Math.cos(x * k);
    lng = r * Math.cos(t);
    lat = r * Math.sin(t);
  } else if (crs !== "GCJ02") return null;
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271)
    return [lng, lat];
  let result: Coord = [lng, lat];
  for (let i = 0; i < 3; i++) {
    const [dx, dy] = offset(...result);
    result = [lng - dx, lat - dy];
  }
  return result;
}
export type Point = { row: Row; coord: Coord };
type Group = { x: number; y: number; rows: Row[] };
export function cluster(
  points: Point[],
  project: (c: Coord) => { x: number; y: number },
  width: number,
  height: number,
) {
  const radius = 32,
    buckets = new Map<string, Group[]>(),
    groups: Group[] = [];
  for (const { coord, row } of points) {
    const { x, y } = project(coord);
    if (!(x >= 0 && y >= 0 && x < width && y < height)) continue;
    const col = Math.floor(x / radius),
      line = Math.floor(y / radius);
    let group: Group | undefined;
    for (let i = col - 1; i <= col + 1 && !group; i++)
      for (let j = line - 1; j <= line + 1 && !group; j++)
        group = buckets
          .get(i + "," + j)
          ?.find((g) => (g.x - x) ** 2 + (g.y - y) ** 2 <= radius ** 2);
    if (group) group.rows.push(row);
    else {
      const key = col + "," + line,
        g = { x, y, rows: [row] };
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(g);
      groups.push(g);
    }
  }
  return groups;
}
export function totals(rows: Row[]) {
  const sums: Record<string, [number, number]> = {};
  for (const row of rows) {
    if (row.excludeStats) continue;
    const sum = (sums[row.currency] ??= [0, 0]);
    sum[0] += row.income || 0;
    sum[1] += row.expense || 0;
  }
  return sums;
}
export function isMovement(row: Row) {
  return ["transfer", "principal", "repayment"].includes(row.kind);
}
export function billAmount(row: Row) {
  const delta = row.postings?.[0]?.[1];
  if (isMovement(row))
    return Math.abs(row.principal ?? row.gross ?? delta ?? 0);
  return delta ?? (row.income || 0) - (row.expense || 0);
}
