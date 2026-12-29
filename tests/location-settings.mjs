#!/usr/bin/env node
// Run against the scratch dist build. Every request is intercepted before transport.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const origin = "https://location.test";
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const [width, inset] of [
    [360, 43],
    [1280, 0],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      deviceScaleFactor: width === 360 ? 3 : 1,
      hasTouch: width === 360,
      colorScheme: width === 360 ? "dark" : "light",
      serviceWorkers: "block",
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: inset },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.install({ time: new Date("2026-04-15T04:00:00Z") });
    const state = {
      books: [{ id: 1, name: "示例" }],
      accounts: [
        { id: 9, name: "样本", currency: "CNY", visible: false, kind: "钱包" },
      ],
      rules: [],
      installments: [],
      claims: [],
      savings: [],
      catalogs: {
        1: { expense: { 样本: { name: "样本", parent: "", hidden: false } } },
      },
      transactionTemplates: [
        {
          id: 1,
          version: 1,
          book: 1,
          name: "合成模板",
          fields: {
            operation: "expense",
            amount: "1",
            currency: "CNY",
            category: "样本",
            tags: [],
          },
        },
      ],
      events: [
        {
          id: 21,
          book: 1,
          date: "2026-04-15",
          time: "12:00",
          kind: "expense",
          currency: "CNY",
          tags: [],
          postings: [],
          category: "样本",
          income: 0,
          expense: 100,
          canEdit: true,
          location: { label: "历史地点", lat: 1, lng: 2, system: "GCJ02" },
        },
      ],
      settings: { tags: [], templatesEnabled: true },
    };
    const writes = [],
      external = [];
    state.events.push(
      {
        ...state.events[0],
        id: 22,
        location: { lat: 0, lng: 0, system: "WGS84" },
      },
      {
        ...state.events[0],
        id: 23,
        postings: [[9, -100]],
        location: { lat: 0, lng: 0, system: "WGS84", label: "隐藏地点" },
      },
    );
    let version = 0;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push(url.origin);
        return route.abort();
      }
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
        if (action !== "settings") {
          assert.ok(["expense", "correct"].includes(action));
          writes.push({ action, data });
          return route.fulfill({ json: { id: 30 } });
        }
        assert.equal(data.owner, 7);
        Object.assign((state.settings.location ??= {}), data.location);
        version++;
        return route.fulfill({ json: { id: 0 } });
      }
      if (endpoint === "month")
        return route.fulfill({
          json: { rows: [], days: {}, expense: 0, income: 0, received: 0 },
        });
      const responses = {
        "fx-quotes": {},
        assetSummary: { balances: {} },
        credit: {},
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
    await page.addInitScript(() => {
      window.requests = [];
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition(ok, fail) {
            window.requests.push({ ok, fail });
          },
        },
      });
    });
    await open("settings");
    await expect(button("记账位置")).toHaveCount(1);
    const menu = await page.locator(".settings-menu-group button").allTextContents();
    const labels = menu.map(label => label.trim());
    const index = labels.indexOf("记账位置");
    assert.deepEqual(labels.slice(index - 1, index + 2), ["存钱功能", "记账位置", "账单图片"]);
    await button("记账位置").click();
    await expect(page.getByRole("switch")).toHaveCount(3);
    await expect(page.getByText("开启后记录账单可添加位置")).toBeVisible();
    const master = toggle("记账位置"),
      auto = toggle("记账时自动记录位置"),
      list = toggle("账单列表展示位置");
    await expect(master).toBeChecked();
    await expect(auto).not.toBeChecked();
    await expect(list).not.toBeChecked();
    if (width === 360) {
      await open("books");
      await button("记一笔").click();
      await expect(button("位置")).toBeEnabled();
      assert.equal(await page.evaluate(() => window.requests.length), 0);
      await open("locationSettings");
    }
    await auto.click();
    await expect(auto).toBeChecked();
    if (width === 360) {
      for (const [i, y, h] of [
        [0, 113, 59],
        [1, 186, 48],
        [2, 248, 48],
      ]) {
        const row = page.locator(".location-settings label").nth(i);
        assert.deepEqual(await row.boundingBox(), {
          x: 15,
          y,
          width: 330,
          height: h,
        });
      }
      const heading = await page
        .getByRole("heading", { name: "记账位置" })
        .boundingBox();
      assert.ok(Math.abs(heading.x + heading.width / 2 - 180) < 1);
      assert.ok(Math.abs(heading.y + heading.height / 2 - 74) < 1);
      assert.deepEqual(await master.boundingBox(), {
        x: 271,
        y: 129.5,
        width: 58,
        height: 26,
      });
      assert.deepEqual(await button("返回").boundingBox(), {
        x: 15,
        y: 54,
        width: 40,
        height: 40,
      });
      await expect(auto).toBeEnabled();
      await expect(auto).toHaveCSS("background-color", "rgb(47, 209, 89)");
      await expect(list).toHaveCSS("background-color", "rgb(89, 88, 93)");
      await page.screenshot({ path: "../location-settings.png" });
    }
    await master.click();
    await expect(auto).toBeDisabled();
    await page.reload();
    await expect(master).not.toBeChecked();
    await master.click();
    await expect(auto).toBeChecked();
    assert.equal(await page.evaluate(() => window.requests.length), 0);
    if (width === 360) {
      await open("books");
      const row = page.locator('[data-event-id="21"] .row');
      await expect(row).toBeVisible();
      await expect(row).not.toContainText("历史地点");
      const entry = () => button("记一笔").click();
      const count = () => page.evaluate(() => window.requests.length);
      const resolveGPS = (index, lat = 12, lng = -34) =>
        page.evaluate(
          ([i, latitude, longitude]) =>
            window.requests[i].ok({ coords: { latitude, longitude } }),
          [index, lat, lng],
        );
      const save = async (expected, action = "expense") => {
        const previous = writes.length;
        await page.getByLabel("金额", { exact: true }).fill("1");
        await button("完成").click();
        await expect(page.locator(".entry-backdrop")).toHaveCount(0);
        assert.equal(writes.length, previous + 1);
        assert.equal(writes.at(-1).action, action);
        assert.deepEqual(writes.at(-1).data.location, expected);
      };
      assert.equal(await count(), 0);
      await entry();
      await resolveGPS(0);
      assert.equal(writes.length, 0);
      await save({ lat: 12, lng: -34, system: "WGS84" });
      await entry();
      await button("返回").last().click();
      await entry();
      await resolveGPS(1);
      await page.evaluate(() => window.requests[2].fail({ code: 1 }));
      await save(null);
      await entry();
      await button("位置").click();
      await page.getByRole("button", { name: /历史地点/ }).click();
      await button("确定").click();
      await resolveGPS(3);
      await save(state.events[0].location);
      await entry();
      await button("位置").click();
      await button("清除位置并退出").click();
      await resolveGPS(4);
      await save(null);
      await entry();
      await save(null);
      await entry();
      await resolveGPS(5);
      await resolveGPS(6, 91, 2);
      await save(null);
      await entry();
      await page.getByLabel("金额", { exact: true }).fill("1");
      await button("保存再记").click();
      await expect.poll(count).toBe(9);
      await resolveGPS(7);
      await page.evaluate(() => window.requests[8].fail({ code: 3 }));
      await save(null);
      await page.evaluate(() =>
        Object.defineProperty(window, "isSecureContext", {
          configurable: true,
          value: false,
        }),
      );
      await entry();
      assert.equal(await count(), 9);
      await save(null);
      await page.evaluate(() =>
        Object.defineProperty(window, "isSecureContext", { value: true }),
      );
      await page.evaluate(() =>
        Object.defineProperty(navigator, "geolocation", { value: undefined }),
      );
      await entry();
      await expect(button("位置")).toBeEnabled();
      await save(null);
      await open("templateList");
      await page.getByText("合成模板", { exact: true }).click();
      await expect(page.locator(".entry-backdrop")).toBeVisible();
      assert.equal(await count(), 0);
      await open("locationSettings");
      await list.click();
      await expect(list).toBeChecked();
      await open("books");
      await expect(row).toContainText("历史地点");
      await expect(page.locator('[data-event-id="22"]')).toContainText(
        "坐标位置",
      );
      await expect(page.locator('[data-event-id="23"]')).toHaveCount(0);
      await row.click();
      await page.getByRole("dialog", {name: "账单详情"}).getByRole("button", {name: "编辑", exact: true}).click();
      assert.equal(await count(), 0);
      await save(state.events[0].location, "correct");
      await open("locationSettings");
      await master.click();
      await expect(master).not.toBeChecked();
      await open("books");
      await expect(row).not.toContainText("历史地点");
      await row.click();
      await expect(page.getByRole("dialog")).toContainText("历史地点");
      await page.getByRole("dialog", {name: "账单详情"}).getByRole("button", {name: "编辑", exact: true}).click();
      await expect(button("位置")).toHaveCount(0);
      await save(state.events[0].location, "correct");
      await entry();
      assert.equal(await count(), 0);
      await expect(button("位置")).toHaveCount(0);
      await save(null);
    }
    if (width !== 360)
      await expect(page.locator(".location-settings")).toHaveCSS(
        "background-color",
        "rgb(244, 244, 244)",
      );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
