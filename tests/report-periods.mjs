import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annualMonths } from '../ui/reportPeriods.ts';

const day = (date, expense, income, snapshot = {}, activity = Number(Boolean(expense || income))) =>
  ({ date, expense, income, surplus: income - expense, activity, ...snapshot });

test('calendar months include empty months; cents and snapshots are not interpolated', () => {
  const input = [
    day('2024-03-01', 550, 450, { assets: 100, debt: 200, net: -100 }),
    day('2024-02-29', 103, 2, { assets: 0, debt: 210, net: -210 }),
    day('2024-02-01', -4, 0, { assets: 90, debt: 70, net: 20 }),
    day('2024-02-28', 0, 0, { assets: 120, debt: 56, net: 64 }),
  ];
  const result = annualMonths(input, '2025-01-01');
  assert.deepEqual(result.map(row => row.month), Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}`));
  const [jan, feb, mar, apr] = result;
  assert.deepEqual([jan.date, jan.expense, jan.income, jan.surplus, jan.net], ['2024-01-31', 0, 0, 0, null]);
  assert.deepEqual([feb.date, feb.expense, feb.income, feb.surplus, feb.assets, feb.debt, feb.net], ['2024-02-29', 99, 2, -97, 0, 210, -210]);
  assert.deepEqual([mar.expense, mar.income, mar.surplus, apr.assets, apr.debt, apr.net], [550, 450, -100, null, null, null]);
  for (const key of ['expense', 'income', 'surplus']) {
    assert.equal(result.reduce((sum, row) => sum + row[key], 0), input.reduce((sum, row) => sum + row[key], 0));
  }
});

test('as-of protects stock and excludes blank future months, without dropping scheduled amounts already in scope', () => {
  const input = [
    day('2026-04-30', 0, 0, { assets: 100, debt: 210, net: -110 }),
    day('2026-05-08', 4, 1, { assets: 70, debt: 210, net: -140 }),
    day('2026-05-10', 0, 0, { assets: null, debt: 210, net: null }),
    day('2026-05-11', 850, 0, { assets: 80, debt: 820, net: -740 }),
    day('2026-06-01', 90, 0, { assets: 500, debt: 50, net: 450 }),
    day('2026-12-31', 0, 0, { assets: 1000, debt: 0, net: 1000 }),
  ];
  const result = annualMonths(input, '2026-05-10');
  assert.deepEqual(result.map(row => row.month), ['2026-01','2026-02','2026-03','2026-04','2026-05','2026-06']);
  const [april, may, june] = result.slice(3);
  assert.deepEqual([april.date, april.net, may.date, may.assets, may.debt, may.net, may.surplus], ['2026-04-30', -110, '2026-05-10', null, 210, null, -853]);
  assert.deepEqual([june.expense, june.assets, june.debt, june.net], [90, null, null, null]);
  assert.equal(annualMonths(input.filter(row => !row.expense && !row.income), '2026-05-10').length, 5);
  assert.equal(annualMonths(input.filter(row => !row.expense && !row.income), '2025-12-31').length, 0);
  assert.deepEqual(annualMonths([], '2026-05-10'), []);
});
