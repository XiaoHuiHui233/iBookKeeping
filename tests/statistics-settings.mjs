#!/usr/bin/env node
// Run against the scratch dist build. Every request is intercepted before transport.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const origin = "http://statistics.test";
const names = [
  "分类统计",
  "收支统计",
  "报销统计",
  "流转统计",
  "消费趋势",
  "资产趋势",
  "账单汇总",
];
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const [width, inset] of [
    [393, 47],
    [393, 0],
    [1280, 0],
  ]) {
    const page = await browser.newPage({
      locale: "zh-CN",
      viewport: { width, height: 852 },
      deviceScaleFactor: width === 393 ? 3 : 1,
      hasTouch: width === 393,
      colorScheme: width === 393 ? "dark" : "light",
      serviceWorkers: "block",
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: inset },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-04-15T04:00:00Z"));
    const state = {
      books: [{ id: 1, name: "示例" }],
      accounts: [],
      rules: [],
      installments: [],
      claims: [],
      savings: [],
      events: [],
      settings: { tags: [] },
    };
    const sha = 'a'.repeat(64);
    const bill = { id: 41, book: 1, kind: 'expense', currency: 'CNY', date: '2026-04-15', expense: 900, income: 0, postings: [], tags: [], category: '测试支出' };
    let includeBill = false;
    let thumbnailRequests = 0;
    let version = 0;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      if (!path.startsWith("/api/")) {
        if (path !== "/" && !/^\/assets\/[\w.-]+\.(css|js)$/.test(path))
          return route.abort();
        return route.fulfill({
          body: await readFile("dist" + (path === "/" ? "/index.html" : path)),
          contentType: path.endsWith("js")
            ? "application/javascript"
            : path.endsWith("css")
              ? "text/css"
              : "text/html",
        });
      }
      const endpoint = path.split("/").at(-1);
      if (endpoint === "write") {
        const { action, data } = route.request().postDataJSON();
        assert.equal(action, "settings");
        assert.equal(data.owner, 7);
        if ("billImagesEnabled" in data || "showBillImages" in data) {
          const { owner, ...changes } = data;
          Object.assign(state.settings, changes);
          version++;
          return route.fulfill({ json: { id: 0 } });
        }
        const prefs = (state.settings.statistics ??= {});
        Object.assign(prefs, {
          ...data.statistics,
          visible: { ...prefs.visible, ...data.statistics.visible },
        });
        version++;
        return route.fulfill({ json: { id: 0 } });
      }
      if (endpoint === sha) {
        assert.equal(url.searchParams.get('owner'), '7');
        assert.equal(url.searchParams.get('thumbnail'), '1');
        thumbnailRequests++;
        return route.fulfill({contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD9kAAAAASUVORK5CYII=', 'base64')});
      }
      if (['assetSummary','credit'].includes(endpoint)) return route.fulfill({json: {}});
      if (endpoint === "month") return route.fulfill({json: {
        rows: includeBill ? [{...bill, imageReceipt: sha}] : [],
        days: includeBill ? {[bill.date]: {expense: 900, income: 0}} : {},
        expense: includeBill ? 900 : 0, income: 0, received: 0,
      }});
      const responses = {
        session: { user: "synthetic", profileId: 7 },
        state,
        "state-version": { version: String(version) },
      };
      if (!(endpoint in responses)) return route.abort();
      return route.fulfill({ json: responses[endpoint] });
    });
    const open = async (route) => {
      await page.goto(origin + "/#" + route);
      await page.reload();
    };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const toggle = (name) => page.getByRole("switch", { name, exact: true });
    if (width === 393 && inset === 47) {
      await open("settings");
      const labels = await page.locator(".settings-menu-group").filter({ hasText: "退款设置" });
      await expect(labels.getByRole("button")).toHaveText(["资产设置","统计设置","模板设置","退款设置","记账位置","账单图片","时间设置"]);
      await button("账单图片").click({ timeout: 2000 });
      await expect(page.getByRole("heading", { name: "账单图片" })).toBeVisible();
      await expect(page.getByText("图片保存位置")).toHaveCount(0);
      await expect(toggle("账单图片")).toBeChecked();
      await expect(toggle("账单列表展示图片")).not.toBeChecked();
      await toggle("账单图片").click();
      await expect(toggle("账单图片")).not.toBeChecked();
      await toggle("账单列表展示图片").click();
      await expect(toggle("账单列表展示图片")).toBeChecked();
      await page.reload();
      await expect(toggle("账单图片")).not.toBeChecked();
      await expect(toggle("账单列表展示图片")).toBeChecked();
      includeBill = true;
      state.events = [{...bill, imageReceipt: sha}];
      await open("books");
      const row = page.locator('[data-event-id="41"]').first();
      const preview = row.locator('img.bill-thumbnail');
      await expect(preview).toBeVisible();
      await expect.poll(() => thumbnailRequests).toBeGreaterThan(0);
      await button('记一笔').click();
      await expect(page.getByRole('navigation', { name: '交易选项' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: '交易选项' }).getByRole('button', { name: '图片', exact: true })).toHaveCount(0);
      await open("billImageSettings");
      await toggle("账单列表展示图片").click();
      await expect(toggle("账单列表展示图片")).not.toBeChecked();
      await open("books");
      await expect(row).toBeVisible();
      await expect(preview).toHaveCount(0);
      includeBill = false;
      state.events = [];
    }
    const main = page.locator(".statistics-settings");
    async function rect(locator, x, y, w, h) {
      const box = await locator.boundingBox();
      assert.ok(box, "missing element");
      for (const [key, value] of Object.entries({
        x,
        y: y + inset,
        width: w,
        height: h,
      }))
        assert.ok(
          Math.abs(box[key] - value) <= 0.51,
          key + ": " + box[key] + " expected " + value,
        );
    }
    async function check(view) {
      if (width !== 393) return;
      await expect(main).toHaveCSS("background-color", "rgb(17, 17, 17)");
      await rect(button("返回"), 16, 12, 44, 44);
      await expect(button("返回")).toHaveCSS(
        "background-color",
        "rgb(48, 48, 48)",
      );
      const title = await main.locator("h1").boundingBox();
      assert.ok(Math.abs(title.x + title.width / 2 - 196.5) < 1);
      assert.ok(Math.abs(title.y + title.height / 2 - inset - 34.5) <= 1);
      const items = main.locator("section > *");
      const order = view === "order",
        settings = view === "main";
      await expect(items).toHaveCount(settings ? 4 : 7);
      for (let i = 0; i < (await items.count()); i++) {
        const row = items.nth(i);
        if (order) {
          await expect(row.locator(".sort-handle span")).toHaveCSS(
            "background-color", "rgb(70, 69, 74)",
          );
          const divider = await row.evaluate((el) => {
            const style = getComputedStyle(el, "::after");
            return [style.content, style.backgroundColor, parseFloat(style.height)];
          });
          assert.equal(divider[0], '""');
          assert.equal(divider[1], "rgb(21, 21, 21)");
          assert.ok(Math.abs(divider[2] - 2 / 3) < 0.02);
        } else {
          await expect(row).toHaveCSS("background-color", "rgb(28, 28, 28)");
        }
        await rect(
          row,
          order ? 0 : 16,
          settings ? [83, 158, 232, 307][i] : 76 + i * (order ? 55 : 75),
          order ? 393 : 361,
          settings ? 52 : 55,
        );
      }
      if (order) {
        await rect(button("重置"), 311, 12, 66, 44);
        await expect(items.first()).toHaveCSS(
          "background-color",
          "rgb(0, 0, 0)",
        );
      } else {
        const track = main.getByRole("switch").first();
        await rect(track, 296, settings ? 95 : 89.5, 63, 28);
        await expect(track).toHaveCSS(
          "background-color",
          settings ? "rgb(89, 88, 93)" : "rgb(47, 209, 89)",
        );
        assert.deepEqual(
          await track.evaluate((el) => {
            const thumb = getComputedStyle(el, "::before");
            return [thumb.width, thumb.height];
          }),
          ["37px", "24px"],
        );
      }
      if (inset && process.env.STATS_SCREENSHOT_DIR)
        await page.screenshot({
          path: process.env.STATS_SCREENSHOT_DIR + "/stats-" + view + ".png",
        });
    }
    await open("settings");
    await expect(
      button("资产设置").locator("xpath=following-sibling::button[1]"),
    ).toHaveText("统计设置");
    await button("统计设置").click();
    await expect(toggle("自定义时间范围")).not.toBeChecked();
    await expect(toggle("显示非消费日明细")).not.toBeChecked();
    await check("main");
    await toggle("自定义时间范围").click();
    await expect(toggle("自定义时间范围")).toBeChecked();
    await button("图表排序").click();
    await check("order");
    const rows = page.locator("[data-chart]");
    const rowNames = () =>
      rows.evaluateAll((nodes) =>
        nodes.map((el) => el.firstChild.textContent.trim()),
      );
    assert.deepEqual(await rowNames(), names);
    await rows.first().getByRole("button").press("ArrowDown");
    await expect(rows.first()).toContainText(names[1]);
    const first = await rows.first().getByRole("button").boundingBox(),
      last = await rows.last().boundingBox();
    if (width === 393) {
      for (const [type, touchPoints] of [
        ["touchStart", [{ x: first.x + 10, y: first.y + 10 }]],
        ["touchMove", [{ x: last.x + 20, y: last.y + 10 }]],
        ["touchEnd", []],
      ])
        await cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    } else {
      await page.mouse.move(first.x + 10, first.y + 10);
      await page.mouse.down();
      await page.mouse.move(last.x + 20, last.y + 10, { steps: 10 });
      await page.mouse.up();
    }
    await expect(rows.last()).toContainText(names[1]);
    await button("返回").click();
    await button("图表显示设置").click();
    await check("display");
    assert.deepEqual(
      await page.locator("section label").allTextContents(),
      [1, 2, 3, 4, 5, 0, 6].map((i) => "显示" + names[i]),
    );
    for (const label of names)
      await expect(toggle("显示" + label)).toBeChecked();
    await toggle("显示分类统计").click();
    await expect(toggle("显示分类统计")).not.toBeChecked();
    await open("chartVisibility");
    await expect(toggle("显示分类统计")).not.toBeChecked();
    await open("chartOrder");
    await button("重置").click();
    await expect.poll(rowNames).toEqual(names);
    assert.equal(state.settings.statistics.customRange, true);
    if (width === 1280) {
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await expect(main).not.toHaveCSS("background-color", "rgb(17, 17, 17)");
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "Passed statistics settings at width",
      width,
      "with inset",
      inset,
    );
  }
} finally {
  await browser.close();
}
