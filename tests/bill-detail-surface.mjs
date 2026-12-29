// Guard the shipped surface, not just the active template branch.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function files(dir, suffix) {
  return readdirSync(dir, {withFileTypes: true}).flatMap(item => {
    const path = join(dir, item.name);
    return item.isDirectory() ? files(path, suffix) : suffix.test(path) ? [path] : [];
  });
}

const retired = /流水详情|关联流水\s*#|服务器实际执行|凭证附件|无法更正：|无法删除：|登记退款|计入支出|计入收入|PhoneBillDetail|phoneBill(?:Receipt|Editor|Delete|Field)?\b|detail-sheet/;
const source = files("ui", /\.(vue|ts|css)$/);
const bundle = files("dist", /\.js$/);
assert.ok(source.length > 0 && bundle.length > 0, "scan both source and the final dist JS");
for (const path of [...source, ...bundle]) {
  const hit = readFileSync(path, "utf8").match(retired)?.[0];
  assert.ok(!hit, `${path}: retired bill UI token ${hit}`);
}
const app = readFileSync("ui/App.vue", "utf8");
assert.equal((app.match(/<BillDetail\b/g) ?? []).length, 1);
assert.match(app, /<Reports[^>]+:open-receipt="openBillDetail"/);
assert.ok(bundle.some(path => readFileSync(path, "utf8").includes("账单详情")), "the checked bundle contains the unified surface");
console.log(`Unified bill: legacy UI absent from ${source.length} source files and ${bundle.length} JS bundles.`);
