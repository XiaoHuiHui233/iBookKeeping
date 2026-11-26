import assert from "node:assert/strict";
import {
  coordinate,
  cluster,
  interval,
  totals,
  billAmount,
} from "../ui/billMap.ts";
assert.deepEqual(interval("week", new Date("2026-03-01T16:00:00Z")), [
  "2026-03-02",
  "2026-03-08",
]);
assert.deepEqual(interval("month", new Date("2026-02-28T16:00:00Z")), [
  "2026-03-01",
  "2026-03-31",
]);
for (const location of [
  null,
  { lat: null, lng: 0, system: "WGS84" },
  { lat: 91, lng: 0, system: "WGS84" },
  { lat: 1, lng: 2, system: "unknown" },
])
  assert.equal(coordinate(location), null);
assert.deepEqual(coordinate({ lat: 0, lng: 0, system: "WGS-84" }), [0, 0]);
for (const [system, lng, lat] of [
  ["GCJ-02", 116.41024, 39.9164],
  ["BD-09", 116.41663, 39.9227],
]) {
  const p = coordinate({ system, lng, lat });
  assert.ok(
    Math.abs(p[0] - 116.404) < 0.0002 && Math.abs(p[1] - 39.915) < 0.0002,
  );
}
const points = [1, 2, 3].map((id, i) => ({
  row: { id },
  coord: [20 + i * 15, 20],
}));
assert.deepEqual(
  cluster(points, ([x, y]) => ({ x, y }), 100, 100).flatMap((c) =>
    c.rows.map((r) => r.id),
  ),
  [1, 2, 3],
);
assert.equal(
  cluster(points, ([x, y]) => ({ x: x * 4, y }), 201, 100).length,
  3,
);
assert.equal(cluster(points, ([x, y]) => ({ x: x * 4, y }), 90, 100).length, 1);
assert.deepEqual(
  totals([
    { kind: "expense", expense: 300, currency: "CNY" },
    { kind: "refund", expense: -50, currency: "CNY" },
    { kind: "transfer", expense: 9, fee: 9, currency: "CNY" },
    { kind: "repayment", expense: 8, interest: 8, currency: "CNY" },
    { kind: "income", income: 400, currency: "USD" },
  ]),
  { CNY: [0, 267], USD: [400, 0] },
);
assert.equal(cluster(points, ([x, y]) => ({ x, y }), 100, 100).length, 1);
assert.deepEqual(interval("year", new Date("2025-12-31T16:00:00Z")), [
  "2026-01-01",
  "2026-12-31",
]);
assert.deepEqual(
  totals([
    {
      kind: "repayment",
      principal: 900,
      interest: 40,
      expense: 40,
      currency: "CNY",
    },
    { kind: "expense", expense: 99, currency: "CNY", excludeStats: true },
  ]),
  { CNY: [0, 40] },
);

assert.equal(
  billAmount({ kind: "repayment", principal: 900, postings: [[1, -940]] }),
  900,
);
assert.equal(
  billAmount({ kind: "transfer", gross: 900, postings: [[1, -909]] }),
  900,
);
