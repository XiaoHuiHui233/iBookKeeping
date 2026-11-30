import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: "block",
  });
  const responses = {
    session: { user: "fixture", profileId: 7 },
    "state-version": { version: "1" },
    state: {
      books: [{ id: 1, name: "Fixture book" }],
      accounts: [{ id: 2, book: 1, name: "Fixture account", currency: "CNY", balance: 0 }],
      savings: [], events: [], settings: { savingsEnabled: true },
    },
    month: { rows: [] },
  };
  const readOnlyPosts = new Set(["/api/v1/assetSummary", "/api/v1/credit"]);
  const writes = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://fixture.test") return route.abort();
    const op = url.pathname.split("/").pop();
    const allowedPost = request.method() === "POST" && readOnlyPosts.has(url.pathname);
    if (op === "write" || (request.method() !== "GET" && !allowedPost)) {
      writes.push([request.method(), url.pathname]);
      return route.fulfill({ status: 405 });
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: responses[op] ?? {} });
    return route.fulfill({ path: resolve("dist", url.pathname.slice(1) || "index.html") });
  });

  await page.goto("http://fixture.test/#books");
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  await button(page.locator("nav.bottom-tabs"), "存钱").click();
  for (const [title, field] of [
    ["定额存钱计划", /^计划周期/], ["灵活存钱计划", /^目标金额/],
    ["52周存钱法", /^首期金额/], ["365存钱法", /^首期金额/],
  ]) {
    const method = button(page, title);
    await method.click();
    const form = page.getByRole("dialog", { name: new RegExp(title) });
    await expect(form.getByRole("heading", { level: 2 })).toContainText(title);
    await expect(form.getByRole("textbox", { name: "计划名称" })).toBeVisible();
    const control = form.getByRole("button", { name: field });
    await expect(control).toBeVisible();
    if (title === "定额存钱计划") {
      await control.click();
      await button(page.locator("dialog[open]"), "每年").click();
      await expect(control).toContainText("每年");
      await expect(form.getByRole("button", { name: /^每年存钱/ })).toBeVisible();
    }
    await button(form, "返回").click();
    await expect(method).toBeVisible();
    assert.deepEqual(writes, []);
  }
  console.log("All four savings forms opened and cancelled without writes, including the annual plan case.");
} finally {
  await browser.close();
}
