// Pass a Vite output directory. All API traffic is intercepted in memory.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

const output = resolve(process.argv[2] || "dist");
const origin = "https://installments.test";
const tag = (name, group = null) => ({ name, group, color: null, archived: false });
const catalog = {
  enabled: true,
  version: "v1",
  groups: [{ id: 1, name: "出行" }],
  tags: [tag("通勤车票", 1), tag("通勤早餐"),
    ...Array.from({ length: 60 }, (_, i) => tag(`合成标签${i}`))],
};
const state = {
  books: [{ id: 8, name: "测试账本" }], settings: {},
  accounts: [], events: [], installments: [], rules: [],
  catalogs: { 8: { expense: {}, income: {} } }, tagCatalogs: { 8: catalog },
};
const writes = [], errors = [];
const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (path === "/" || /^\/assets\/[\w.-]+\.(js|css)$/.test(path)) {
      return route.fulfill({ path: resolve(output, path === "/" ? "index.html" : path.slice(1)) });
    }
    switch (path) {
      case "/api/v1/session": return route.fulfill({ json: { user: "fixture", profileId: 7 } });
      case "/api/v1/state-version": return route.fulfill({ json: { version: catalog.version } });
      case "/api/v1/state": return route.fulfill({ json: state });
      case "/api/v1/write": {
        const { action, data } = request.postDataJSON();
        writes.push({ action, data });
        catalog.tags.push(tag(data.name, data.group));
        catalog.version = "v2";
        return route.fulfill({ json: { version: catalog.version } });
      }
      default: return route.abort();
    }
  });
  await page.goto(`${origin}/#installments`);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("添加").click();
  await button("标签，点此选择").click();
  const picker = page.locator('dialog[data-field="tags"]');
  const search = picker.getByRole("searchbox");
  const grouped = picker.locator(".group-title").filter({ hasText: "出行" });
  const ungrouped = picker.locator(".group-title").filter({ hasText: "未分组" });
  await grouped.click();
  await ungrouped.click();
  for (const group of [grouped, ungrouped]) await expect(group).toHaveAttribute("aria-expanded", "false");
  await search.fill("  通勤  ");
  await expect(picker.locator(".tag:visible")).toHaveText(["通勤车票", "通勤早餐"]);
  for (const group of [grouped, ungrouped]) await expect(group).toHaveAttribute("aria-expanded", "true");
  await search.clear();
  for (const group of [grouped, ungrouped]) await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(picker.locator(".tag:visible")).toHaveCount(0);
  await search.fill("通勤");
  await button("通勤车票").click();
  await search.clear();
  await expect(button("通勤车票")).toHaveAttribute("aria-pressed", "true", {timeout:1200});
  await expect(ungrouped).toHaveAttribute("aria-expanded", "false");
  await grouped.click();
  assert.deepEqual(writes, []);
  await search.fill("  新标签  ");
  await button("创建「新标签」").click();
  await expect(search).toHaveValue("");
  await expect(ungrouped).toHaveAttribute("aria-expanded", "true");
  await expect(grouped).toHaveAttribute("aria-expanded", "false");
  await expect(button("新标签")).toHaveAttribute("aria-pressed", "true");
  await expect(button("新标签")).toBeInViewport();
  await button("完成").click();
  await expect(button("标签，通勤车票、新标签")).toBeVisible();
  assert.deepEqual(writes, [{ action: "tag", data: {
    owner: 7, book: 8, version: "v1", op: "addTag", name: "新标签", color: null, group: null,
  } }]);
  assert.deepEqual(errors, []);
  console.log("Installment tag search, collapse restoration, creation and selection passed.");
} finally {
  await browser.close();
}
