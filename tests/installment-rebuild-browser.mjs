// Exercise the built phone UI against the synthetic Django command database over stdio.
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";
const fixture = spawn(
  "python3",
  ["tests/test_installment_rebuild.py", "--browser"],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const replies = createInterface({ input: fixture.stdout })[
  Symbol.asyncIterator
]();
let queue = Promise.resolve();
function query(packet) {
  const result = queue.then(async () => {
    fixture.stdin.write(JSON.stringify(packet) + "\n");
    return JSON.parse((await replies.next()).value);
  });
  queue = result.catch(() => {});
  return result;
}
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const dist = resolve("dist"),
    writes = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== "https://fixture.test") return route.abort();
    if (!url.pathname.startsWith("/api/")) {
      const file = resolve(
        dist,
        "." +
          decodeURIComponent(
            url.pathname === "/" ? "/index.html" : url.pathname,
          ),
      );
      assert.ok(file.startsWith(dist + sep));
      return route.fulfill({ path: file });
    }
    const body = req.postDataJSON();
    if (url.pathname.endsWith("/write")) writes.push(body);
    const result = await query({
      method: req.method(),
      path: url.pathname + url.search,
      body,
    });
    return route.fulfill({ status: result.status, json: result.body });
  });
  await page.goto("https://fixture.test/#installments");
  async function edit(page) {
    await page.locator(".rule-item").first().press("ArrowLeft");
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByLabel("生成已入账账单", { exact: true }).check();
    await page.getByRole("button", { name: "预览期表" }).click();
    await expect(
      page.getByRole("heading", { name: "确认重建整条分期" }),
    ).toBeVisible();
  }
  const firstPlan = page.locator(".rule-item").first();
  await expect(firstPlan).toBeVisible();
  const box = await firstPlan.boundingBox();
  const touch = await context.newCDPSession(page);
  for (const [start, end, expanded] of [[260, 80, "true"], [40, 140, "false"]]) {
    for (const [type, x] of [["touchStart", start], ["touchMove", (start+end)/2], ["touchMove", end], ["touchEnd", 0]]) {
      await touch.send("Input.dispatchTouchEvent", {
        type, touchPoints: x ? [{x, y: box.y + box.height / 2}] : [],
      });
    }
    await expect(firstPlan).toHaveAttribute("aria-expanded", expanded);
  }
  await touch.detach();
  assert.equal(writes.length, 0);
  await edit(page);
  await expect(page.getByText("替换 3 笔流水")).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(writes.length, 0);
  await edit(page);
  const other = await context.newPage();
  await other.goto("https://fixture.test/#installments");
  await edit(other);
  await other.getByLabel("已入账期数", { exact: true }).fill("1");
  await other.getByRole("button", { name: "预览期表" }).click();
  await query({ tick: true });
  const confirm = { name: "确认替换并保存" };
  await other.getByRole("button", confirm).click();
  await expect(other.getByRole("alert")).toContainText("刷新将保留输入值");
  await other.getByRole("button", {name: "刷新计划版本"}).click();
  await expect(other.getByLabel("已入账期数", {exact: true})).toHaveValue("1");
  await page.getByRole("button", { name: "确认替换并保存" }).click();
  await expect(page.getByRole("alert")).toContainText("刷新将继承最新期数");
  await expect(page.getByRole("button", { name: "预览期表" })).toBeDisabled();
  await page.getByRole("button", {name: "刷新计划版本"}).click();
  await expect(page.getByLabel("已入账期数", {exact: true})).toHaveValue("4");
  await page.getByRole("button", { name: "预览期表" }).click();
  await expect(page.getByText("替换 4 笔流水")).toBeVisible();
  await page.getByRole("button", { name: "确认替换并保存" }).click();
  await expect(page.locator(".inst-form")).toHaveCount(0);
  assert.equal(writes.length, 3);
  await other.reload();
  await edit(other);
  await edit(page);
  await page.getByRole("button", {name: /^利息总额，/}).click();
  await page.getByLabel("金额算式").fill("12");
  await page.getByLabel("金额算式").press("Enter");
  await page.getByRole("button", {name: "预览期表"}).click();
  await page.getByRole("button", confirm).click();
  await expect(page.locator(".inst-form")).toHaveCount(0);
  await other.getByRole("button", confirm).click();
  await expect(other.getByRole("alert")).toContainText("请关闭并重新打开");
  await expect(other.getByRole("button", confirm)).toHaveCount(0);
  await expect(other.getByRole("button", {name: "预览期表"})).toBeDisabled();
  await expect(other.getByLabel("保存分期")).toBeDisabled();
  assert.equal(writes.length, 5);
  const result = await query({method: "GET", path: "/api/state"});
  assert.equal(result.status, 200);
  const [plan] = result.body.installments;
  assert.equal(Number(plan.params.interest), 12);
  assert.equal(plan.generation, 2);
  const posted = plan.rows.filter(r => r.posted).map(r => r.posted);
  assert.equal(new Set(posted).size, 4);
  assert.deepEqual(result.body.events.filter(e => e.plan === plan.id).map(e => e.id).sort(), posted.sort());
  assert.deepEqual(errors, []);
} finally {
  fixture.stdin.end();
  await browser.close();
}
