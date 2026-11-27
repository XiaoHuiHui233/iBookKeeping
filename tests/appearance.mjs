import assert from "node:assert/strict";
import { amount, rateResult } from "../ui/amount.ts";
import { keypad, heatLevel, billFlow } from "../ui/appearanceOptions.ts";

for (const order of ["升序", "降序"]) {
  for (const [position, index] of [
    ["键盘右下", 11],
    ["键盘左下", 9],
    ["键盘右上", 2],
  ]) {
    const keys = keypad(order, position).flat();
    assert.deepEqual(keys.filter((k) => /^\d$/.test(k)).sort(), [
      ..."0123456789",
    ]);
    assert.equal(keys[index], "删除");
    assert.equal(keys[0], order === "升序" ? "1" : "7");
  }
}
assert.equal(amount("0.1+0.2×3"), "0.70");
assert.throws(() => amount("1÷0"));
assert.throws(() => amount("1+"));
assert.equal(heatLevel(-200, 100, 300), 4);
assert.equal(heatLevel(null, null, 300), 0);
assert.equal(amount("1÷1024", false, 10), "0.0009765625");
assert.throws(() => amount("1÷3", false, 10));
assert.equal(amount("9007199254740991+0.01"), "9007199254740991.01");
assert.equal(amount("−1+2×2", false, 2, true), "3.00");
assert.equal(amount("−1.75+0.50", false, 2, true), "-1.25");
assert.throws(() => amount("0", false, 2, true));
assert.throws(() => amount("1".repeat(97)));

assert.equal(billFlow({ expense: -200, income: 0 }, true), "expense");
assert.equal(billFlow({ expense: 0, income: 100 }, true), "income");
assert.equal(billFlow({ expense: 0, income: 0 }, true), undefined);
assert.equal(billFlow({ expense: 100, income: 0 }, false), undefined);

assert.equal(rateResult("1÷256", "percent"), "0.00390625");
assert.equal(rateResult("0", "percent"), "0");
assert.throws(() => rateResult("0", "fx"));
assert.throws(() => rateResult("10000000000.0000000001", "fx"));
assert.throws(() => rateResult("100.00000001", "percent"));
