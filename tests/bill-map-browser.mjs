import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  for (const scenario of ["normal", "outage", "no-webgl"]) {
    const outage = scenario === "outage";
    const page = await browser.newPage({
      viewport: { width: 393, height: 852 },
      hasTouch: true,
      serviceWorkers: "block",
    });
    const origin = "https://map.test",
      tile = "https://tiles.openfreemap.org";
    const errors = [],
      writes = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-03-02T04:00:00Z"));
    await page.addInitScript(() => {
      sessionStorage.setItem("active-book:synthetic", "2");
      window.locates = 0;
      Object.defineProperty(navigator, "geolocation", {
        value: {
          getCurrentPosition(ok, fail) {
            window.locates++;
            fail();
          },
        },
      });
    });
    const bill = {
      id: 10,
      book: 2,
      kind: "expense",
      date: "2026-03-02",
      time: "12:00",
      note: "午餐",
      postings: [[1, -123]],
      tags: [],
      currency: "CNY",
      income: 0,
      expense: 123,
      category: "样本",
      location: { system: "WGS84", lng: 110, lat: 30 },
    };
    const events = [
      bill,
      {
        ...bill,
        id: 11,
        kind: "transfer",
        postings: [
          [1, -909],
          [2, 900],
        ],
        gross: 900,
        fee: 9,
        expense: 9,
      },
      {
        ...bill,
        id: 17,
        kind: "repayment",
        operationLabel: "房贷还款",
        principal: 700,
        interest: 30,
        expense: 30,
        postings: [
          [1, -730],
          [2, 700],
        ],
      },
      { ...bill, id: 12, date: "2025-12-31" },
      { ...bill, id: 13, book: 1 },
      { ...bill, id: 14, kind: "refund" },
      { ...bill, id: 15, location: null },
      { ...bill, id: 16, postings: [[3, -123]] },
    ];
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.method() !== "GET") writes.push(req.method());
      if (url.origin === tile) {
        assert.equal((await req.allHeaders()).referer, undefined);
        assert.equal((await req.allHeaders()).cookie, undefined);
        requests.push(url.pathname);
        if (url.pathname === "/styles/dark")
          return route.fulfill({
            json: {
              version: 8,
              sources: {
                roads: {
                  type: "vector",
                  tiles: [tile + "/tiles/{z}/{x}/{y}.pbf"],
                },
              },
              layers: [
                {
                  id: "base",
                  type: "background",
                  paint: { "background-color": "#293749" },
                },
                {
                  id: "roads",
                  type: "line",
                  source: "roads",
                  "source-layer": "roads",
                },
              ],
            },
          });
        assert.match(url.pathname, /^\/tiles\/\d+\/\d+\/\d+\.pbf$/);
        if (outage) return route.abort();
        return route.fulfill({ body: Buffer.alloc(0) });
      }
      assert.equal(url.origin, origin);
      if (!url.pathname.startsWith("/api/")) {
        if (
          url.pathname === "/icon.svg" ||
          url.pathname === "/manifest.webmanifest"
        )
          return route.abort();
        const path = url.pathname === "/" ? "/index.html" : url.pathname;
        assert.match(path, /^\/(assets\/[\w.-]+|index.html)$/);
        return route.fulfill({
          body: await readFile("dist" + path),
          contentType: path.endsWith(".js")
            ? "application/javascript"
            : path.endsWith(".css")
              ? "text/css"
              : "text/html",
        });
      }
      const name = url.pathname.split("/").pop();
      if (name === "state") {
        assert.equal(url.searchParams.get("owner"), "7");
        assert.equal(url.searchParams.get("book"), "2");
      }
      const responses = {
        session: { user: "synthetic", profileId: 7 },
        "state-version": { version: "1" },
        state: {
          books: [{ id: 1 }, { id: 2 }],
          accounts: [
            { id: 1, name: "钱包" },
            { id: 2, name: "银行" },
            { id: 3, visible: false },
          ],
          rules: [],
          claims: [],
          installments: [],
          savings: [],
          events,
          settings: {
            tags: [],
            multiBookEnabled: true,
            showRefundReceipts: false,
          },
        },
        month: { rows: [], days: {} },
        "fx-quotes": {},
        assetSummary: { balances: {} },
        credit: {},
      };
      return route.fulfill({ json: responses[name] || {} });
    });
    if (scenario === "no-webgl")
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.includes("webgl") ? null : get.call(this, type, ...args);
        };
      });
    await page.goto(
      origin + (scenario === "normal" ? "/#settings" : "/#billMap"),
    );
    if (scenario === "normal") {
      const entry = page.getByRole("button", { name: "记账地图", exact: true });
      await expect(entry).toHaveCount(1);
      assert.deepEqual(requests, []);
      await entry.click();
    }
    const count = page.getByRole("button", { name: "3条账单", exact: true });
    await expect(count).toBeVisible();
    if (scenario === "no-webgl")
      await expect(page.getByRole("status")).toContainText("无法显示底图");
    else await expect(page.locator(".maplibregl-canvas")).toBeVisible();
    if (outage)
      await expect(page.getByRole("status")).toContainText("底图暂不可用");
    else if (scenario === "normal")
      await expect
        .poll(() => requests.some((p) => p.startsWith("/tiles/")))
        .toBe(true);
    assert.equal(await page.evaluate(() => window.locates), 0);
    await page.getByRole("button", { name: "定位", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => window.locates))
      .toBe(scenario === "no-webgl" ? 0 : 1);
    const range = await page.locator(".bm-period").boundingBox();
    const close = await page
      .getByRole("button", { name: "关闭地图" })
      .boundingBox();
    assert.equal(range.y, close.y);
    await page.locator(".bm-period").click();
    const choices = page.getByRole("dialog", { name: "账单范围" });
    assert.ok(Math.abs((await choices.boundingBox()).width - 393 * 0.81) < 1);
    const rows = await choices
      .getByRole("button")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
    assert.equal(rows.length, 5);
    rows.forEach((r, i) => {
      assert.equal(r.height, 48);
      if (i) assert.equal(r.top - rows[i - 1].bottom, 8);
    });
    await page.getByText("取消", { exact: true }).click();
    await expect(page.getByText("+还有2条", { exact: true })).toBeVisible();
    await count.click();
    await expect(page.locator(".bm-sheet")).toHaveCount(0);
    const position = await count.boundingBox();
    const action = page.getByRole("button", {
      name: "查看账单 ▸",
      exact: true,
    });
    if (scenario === "normal" && process.env.BILL_MAP_SCREENSHOT_DIR)
      await page.screenshot({
        path: process.env.BILL_MAP_SCREENSHOT_DIR + "/map-selected.png",
      });
    if (outage) {
      // Queue a map resize in the same task as opening the selected cluster.
      await action.evaluate((button) => {
        document.querySelector(".bm-canvas").style.width = "1px";
        window.dispatchEvent(new Event("resize"));
        button.click();
      });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await expect(page.locator(".bm-bill")).toHaveCount(3);
      await page.locator(".bm-canvas").evaluate((canvas) => {
        canvas.style.removeProperty("width");
        window.dispatchEvent(new Event("resize"));
      });
    } else await action.click();
    await expect(page.locator(".bm-bill")).toHaveCount(3);
    assert.deepEqual(
      await page
        .locator(".bm-bill")
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.eventId)),
      ["17", "11", "10"],
    );
    await expect(page.locator(".bm-days")).toContainText("03/02 星期一");
    await expect(page.locator(".bm-sums")).toHaveText("支出 ¥1.62");
    const cards = page.locator(".bm-bill");
    for (const [i, label, amount, account] of [
      [0, "房贷还款", "¥7.00", "钱包 → 银行"],
      [1, "转账", "¥9.00", "钱包 → 银行"],
      [2, "样本", "−¥1.23", "钱包"],
    ]) {
      await expect(cards.nth(i).locator(".bm-description")).toContainText(
        label,
      );
      await expect(cards.nth(i).locator(".bm-description small")).toHaveText(
        "12:00 · 午餐",
      );
      await expect(cards.nth(i).locator("b")).toHaveText(amount);
      await expect(cards.nth(i).locator(".bm-value small")).toHaveText(account);
    }
    const title = await page.locator(".bm-heading strong").boundingBox();
    assert.ok(Math.abs(title.x + title.width / 2 - 393 / 2) < 1);
    const panel = await page.locator(".bm-sheet").boundingBox();
    assert.ok(panel.y >= 55 && panel.y <= 60);
    assert.equal(panel.y + panel.height, 852);
    assert.equal(
      await page.evaluate(({ x, y, width, height }) => {
        const stack = document.elementsFromPoint(x + width / 2, y + height / 2);
        return (
          !!stack[0]?.closest(".bm-sheet") &&
          !stack.some((n) => n.closest(".bm-markers"))
        );
      }, position),
      true,
    );
    await expect(count).toBeHidden();
    await expect(page.locator(".bm-markers")).toHaveJSProperty("inert", true);
    if (scenario === "normal" && process.env.BILL_MAP_SCREENSHOT_DIR)
      await page.screenshot({
        path: process.env.BILL_MAP_SCREENSHOT_DIR + "/map-bills.png",
      });
    await page.getByRole("button", { name: "关闭账单" }).click();
    assert.deepEqual(await count.boundingBox(), position);
    await page.locator(".bm-period").click();
    await page.getByText("全部账单", { exact: true }).click();
    await expect(page.getByRole("button", { name: "4条账单" })).toBeVisible();
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    await page.close();
  }
} finally {
  await browser.close();
}
