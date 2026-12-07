import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const owners = [];
for (const file of await readdir("ui", { recursive: true })) {
  if (!file.endsWith(".vue")) continue;
  const source = await readFile("ui/" + file, "utf8");
  const digitButtons = source.match(/<button\b[^>]*>\s*\d\s*<\/button>/g) ?? [];
  if (
    digitButtons.length >= 3 ||
    /\bpadRows\b|⌫|["'](?:123|789)["']\s*,\s*["']456["']|v-for="[^"]*\bin operators\b|<button[^>]*>\s*÷\s*<\/button>/.test(
      source,
    )
  )
    owners.push(file);
}
assert.deepEqual(
  owners.sort(),
  ["NumericKeypad.vue"],
  "自绘按键只能由 NumericKeypad 渲染",
);
for (const consumer of ["EntrySheet", "AmountExpressionField"]) {
  const source = await readFile("ui/" + consumer + ".vue", "utf8");
  assert.match(source, /<NumericKeypad\b/);
  assert.match(source, /editExpression\(/);
}
for (const consumer of ["RuleAmountSheet", "BalanceAdjustmentSheet"]) {
  const source = await readFile("ui/" + consumer + ".vue", "utf8");
  assert.match(source, /<AmountExpressionField\b/);
  assert.doesNotMatch(source, /<NumericKeypad\b|editExpression\(/);
}
const { editExpression, numericKey } = await import("../ui/numericInput.ts");
for (const [value, key, start, end, result, caret] of [
  ["1+2.3", ".", 2, 2, "1+2.3", 2],
  ["1+2", ".", 2, 3, "1+0.", 4],
  ["123", "删除", 1, 3, "1", 1],
  ["1÷", ".", 2, 2, "1÷0.", 4],
  ["12", "删除", 0, 0, "12", 0],
])
  assert.deepEqual(editExpression(value, key, start, end), {
    value: result,
    caret,
  });
assert.equal(editExpression("1".repeat(96), "2").value.length, 96);
for (const [key, expected] of [
  ["*", "×"],
  ["/", "÷"],
  ["-", "−"],
  ["Backspace", "删除"],
  ["ArrowRight", undefined],
]) {
  assert.equal(numericKey({ key }), expected);
}
for (const flag of ["metaKey", "ctrlKey", "altKey", "isComposing"]) {
  assert.equal(numericKey({ key: "1", [flag]: true }), undefined);
}
assert.equal(numericKey({ key: "1", keyCode: 229 }), undefined);
console.log("PASS shared keypad ownership and selection editing");
