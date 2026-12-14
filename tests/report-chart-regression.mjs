// Build first: node node_modules/vite/bin/vite.js build --outDir ../check-report
// MOBILE_UI_DIST=../check-report node tests/report-chart-regression.mjs
// REPORT_CHROMIUM optionally selects a local Chromium executable. No server or live data.
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

const origin = "https://fixture.test";
const dist = await realpath(process.env.MOBILE_UI_DIST || "dist");
const state = {
  books: [{ id: 1, name: "示例甲" }, { id: 2, name: "示例乙" }],
  settings: { multiBookEnabled: true, statistics: { customRange: true } },
  accounts: [], events: [], claims: [],
};
const scopes = [];
const fixtures = {
  session: { user: "fixture", profileId: 7 }, "state-version": { version: "1" }, state,
};
const iso = day => new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
function report({ period, books, accounts, tags, date, convert, start, end }) {
  scopes.push(books);
  const week = period === "week";
  const previous = date < iso(1);
  const first = period === "custom" ? Number(start.slice(-2)) : week ? 5 : 1;
  const length = period === "custom" ? Number(end.slice(-2)) - first + 1 : week ? 7 : period === "year" ? 365 : 31;
  const days = Array.from({ length }, (_, i) => {
    const expense = (i + 1) * 100;
    return { date: iso(i + first - (previous ? 31 : 0)), expense, income: 0, surplus: -expense,
      ...(convert ? { net: null, assets: null, debt: null, missing: ["USD"] }
                  : { net: -expense, assets: 0, debt: expense, missing: [] }) };
  });
  const total = days.reduce((sum, d) => sum + d.expense, 0);
  const amounts = previous ? [total - 300, 100, 200] : [total - 300, 200, 100];
  const categoryTotals = ["交通", "餐饮", "日用"].map((path, i) => ({
    path, metric: "expense", operation: "expense", book: 1, amount: amounts[i],
  }));
  return { start: days[0].date, end: days.at(-1).date, days, scope: { books, accounts, tags },
    expense: total, income: 0, currency: "CNY",
    components: { discount: 0, fee: 0, refund: 0, refundIncome: 0 }, matched: days.length,
    categoryTotals, previousExpense: total, receipts: 0 };
}

const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true,
    hasTouch: true, deviceScaleFactor: 3, timezoneId: "Asia/Shanghai", locale: "zh-CN",
    colorScheme: "dark", serviceWorkers: "block" });
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.setDefaultTimeout(3000);
  await page.clock.setFixedTime(new Date("2026-01-09T02:15:00Z"));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34 } });
  await page.context().routeWebSocket("**/*", socket => { errors.push("unexpected WebSocket"); socket.close(); });
  await page.context().route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin) {
      if (url.pathname.startsWith("/api/v1/")) {
        const op = url.pathname.slice("/api/v1/".length);
        if (req.method() === "POST" && op === "report") return route.fulfill({ json: report(req.postDataJSON()) });
        if (req.method() === "GET" && Object.hasOwn(fixtures, op)) return route.fulfill({ json: fixtures[op] });
      } else if (req.method() === "GET" && !url.pathname.startsWith("/api/")) {
        const path = await realpath(resolve(dist, decodeURIComponent(url.pathname.slice(1)) || "index.html")).catch(() => null);
        if (path?.startsWith(dist + sep)) return route.fulfill({ path });
      }
    }
    errors.push(`blocked ${req.method()} ${url.pathname}`);
    return route.abort();
  });
  await page.goto(origin + "/#reports");
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const spending = page.locator("section:not(.asset-trend) > .chart");
  const assets = page.locator(".asset-trend .chart");
  const toggle = button("切换图表类型");
  async function checkAxis(chart, period, bars) {
    const week = period === "week";
    const plot = chart.locator(":scope > svg");
    await expect(plot).toBeVisible();
    await plot.evaluate(el => el.scrollIntoView({ block: "center" }));
    const box = await plot.boundingBox();
    const dates = chart.locator(".axis > *");
    const days = week ? [5, 6, 7, 8, 9, 10, 11] : period === "year"
      ? [1, 62, 122, 183, 244, 304, 365] : [1, 6, 11, 16, 21, 26, 31];
    const labels = week ? [..."一二三四五六日"].map(d => "周" + d) : days.map(d => iso(d).slice(5));
    assert.deepEqual(await dates.allTextContents(), labels);
    const line = !bars && chart === spending ? await plot.locator("path").getAttribute("d") : "";
    const xs = [...line.matchAll(/[ML]([\d.]+),/g)].map(match => Number(match[1]));
    for (const [i, label] of labels.entries()) {
      const day = days[i];
      const tick = dates.nth(i), rect = await tick.boundingBox();
      const x = rect.x + rect.width / 2;
      let expected = box.x + (day - days[0]) / (days.at(-1) - days[0]) * box.width;
      if (bars) {
        const bar = await plot.locator("rect").nth(week ? i : day - 1).boundingBox();
        expected = bar.x + bar.width / 2;
      } else if (chart === spending) {
        expected = box.x + xs[day - days[0]] / 300 * box.width;
      }
      assert.ok(Math.abs(x - expected) < 1, `${bars ? "bar" : "line"} ${label}: center ${x}, expected ${expected}`);
      const input = chart.locator("input[type=date]");
      await page.touchscreen.tap(x, box.y + box.height / 2);
      await expect(input).toHaveValue(iso(day));
      await input.fill(iso(day === 5 ? 6 : 5));
      await tick.tap();
      await expect(input).toHaveValue(iso(day));
      if (chart === assets) {
        const point = await chart.locator(".point").boundingBox();
        assert.ok(Math.abs(point.x + point.width / 2 - x) < 1, `asset selection ${label}`);
      }
    }
  }
  await checkAxis(spending, "month", true);
  await button("周", page.locator(".controls")).tap();
  await expect(spending.locator(".axis")).toContainText("周一");
  await checkAxis(spending, "week", true);
  await toggle.tap();
  await checkAxis(spending, "week", false);
  await spending.locator("input").fill(iso(7));
  await checkAxis(assets, "week", false);
  await expect(spending.locator("input")).toHaveValue(iso(7));
  await button("月", page.locator(".controls")).tap();
  await expect(spending.locator(".axis")).toContainText("01-31");
  await checkAxis(spending, "month", false);
  await toggle.tap();
  await checkAxis(assets, "month", false);
  await button("总资产", assets).tap();
  const ticks = assets.locator(".y-axis span");
  await expect(ticks).toHaveCount(1); // A genuine zero balance still has a scale.
  await button("汇率折算设置").tap();
  const convert = page.locator(".asset-trend .switch input");
  await convert.check();
  for (const metric of ["总资产", "净资产", "总负债"]) {
    await button(metric, assets).tap();
    await expect(assets.locator(".date-value")).toContainText("缺少 USD 汇率");
    assert.deepEqual(await ticks.allTextContents(), [], "No asset scale without quotes");
    await expect(assets.locator(".point, svg line[y1]")).toHaveCount(0);
    for (const path of await assets.locator(":scope > svg path").all()) {
      assert.equal((await path.getAttribute("d")).trim(), "");
    }
  }
  await convert.uncheck();
  await expect(ticks).toHaveCount(3);

  await button("显示环比金额 ⇄").tap();
  const changes = page.locator(".ranklabel small");
  await expect(changes).toHaveCount(3);
  const directions = await changes.evaluateAll(nodes => nodes.map(node => [
    node.dataset.flow ?? null, getComputedStyle(node, "::before").content.match(/[▼▲]/)?.[0] ?? null,
  ]));
  const compare = page.locator(".heading button[aria-pressed=true]").filter({ hasText: "环比金额" });
  assert.deepEqual({ directions, action: await compare.innerText() }, {
    directions: [[null, null], ["expense", "▲"], ["income", "▼"]], action: "隐藏环比金额 ⇄",
  });
  await compare.tap();
  await expect(changes).toHaveCount(0);
  await expect(button("显示环比金额 ⇄")).toHaveAttribute("aria-pressed", "false");

  const filter = button("筛选");
  const indicator = filter.locator(".indicator");
  const books = page.locator('[data-filter="books"]');
  const done = button("完成", page.locator(".report-filter"));
  assert.deepEqual(scopes.at(-1), [1]);
  await expect(indicator).toHaveCount(0);
  await filter.tap();
  await expect(books.locator("input").first()).toBeChecked();
  await button("重置筛选", books).tap();
  await expect(books.locator(":checked")).toHaveCount(0);
  await expect(books.getByText("全部账本")).toBeVisible();
  await done.tap();
  await expect.poll(() => scopes.at(-1)).toEqual([]);
  assert.ok(await indicator.isVisible(), "All books must look different from the default current book");
  await filter.tap();
  await books.getByText("示例甲").tap();
  await done.tap();
  await expect.poll(() => scopes.at(-1)).toEqual([1]);
  await expect(indicator).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "light" });
  await button("年", page.locator(".controls")).tap();
  await expect(spending.locator(".axis")).toContainText("12-31");
  await checkAxis(spending, "year", true);
  await toggle.tap();
  await checkAxis(spending, "year", false);
  await checkAxis(assets, "year", false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await button("自定义", page.locator(".controls")).tap();
  await page.getByLabel("开始日期").fill(iso(1));
  await page.getByLabel("结束日期").fill(iso(10));
  await button("应用", page.locator(".range-fields")).tap();
  await expect(assets.locator(".axis")).toContainText("01-10");
  for (const chart of [assets, spending]) {
    const labels = chart.locator(".axis > *");
    const gaps = await labels.evaluateAll(nodes => nodes.slice(1).map((node, i) =>
      node.getBoundingClientRect().left - nodes[i].getBoundingClientRect().right));
    assert.ok(gaps.length && Math.min(...gaps) > 0, `overlapping custom dates: ${gaps}`);
    await labels.last().tap();
    await expect(chart.locator("input")).toHaveValue(iso(10));
  }
  await button("年", page.locator(".controls")).tap();
  await expect(spending.locator(".axis")).toContainText("12-31");
  await page.setViewportSize({ width: 1194, height: 830 });
  await expect(page.locator('select[aria-label="统计周期"]')).toBeVisible();
  await expect(spending.locator(".axis span")).toHaveText([iso(1), iso(365)]);
  await page.locator('input[aria-label="查看日期"]').first().fill(iso(42));
  await expect(spending.locator(".value")).toContainText(iso(42));
  await expect(assets.locator(".value")).toContainText(iso(42));
  assert.deepEqual(errors, []);
  console.log("Report chart regression passed");
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
