import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

import { formatBillTime } from "../ui/timePreferences.ts";
import { bounds, monthAnchor } from "../ui/ledgerRange.ts";
assert.equal(formatBillTime("00:02", { hour24: false }), "上午12:02");
assert.equal(formatBillTime("12:30", { hour24: false }), "下午12:30");
assert.equal(formatBillTime("23:59:00", {}), "23:59");
assert.equal(formatBillTime(undefined, {}), "");
assert.equal(formatBillTime("00:00", { billTime: false }), "");
assert.equal(monthAnchor("2023-02", 31), "2023-02-28");
assert.deepEqual(bounds("2024-02-29", "按月查看", { monthStart: 31 }), [
  "2024-02-29",
  "2024-03-30",
]);
assert.deepEqual(bounds("2025-01-01", "按月查看", { monthStart: 31 }), [
  "2024-12-31",
  "2025-01-30",
]);
assert.deepEqual(bounds("2024-01-01", "按周查看", { weekStart: 0 }), [
  "2023-12-31",
  "2024-01-06",
]);
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const colorScheme of ["dark", "light"]) {
    const page = await browser.newPage({locale:"zh-CN",
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      hasTouch: true,
      colorScheme,
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: colorScheme === "dark" ? 47 : 0 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const prefs = { billTime: true, hour24: true, monthStart: 1, weekStart: 1 };
    const writes = [];
    let reject = false;
    let hold, release;
    const events = ["2024-02-28", "2024-02-29", "2024-03-30", "2024-03-31"].map(
      (date, index) => ({
        id: index + 1,
        date,
        time: index === 2 ? undefined : "12:30",
        book: 1,
        currency: "CNY",
        category: "样本",
        note: "合成" + index,
        kind: "expense",
        expense: 100,
        income: 0,
        postings: [],
        tags: [],
      }),
    );
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.host, "fixture.test");
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({
          path: resolve("dist", url.pathname.slice(1) || "index.html"),
        });
      const op = url.pathname.split("/").pop();
      if (op === "write") {
        const { action, data } = route.request().postDataJSON();
        assert.equal(action, "settings");
        assert.deepEqual(Object.keys(data).sort(), [
          "owner",
          "timePreferences",
        ]);
        assert.equal(data.owner, 7);
        writes.push(data.timePreferences);
        if (hold) await hold;
        if (reject)
          return route.fulfill({ status: 409, json: { error: "保存失败" } });
        Object.assign(prefs, data.timePreferences);
      }
      const responses = {
        month: { rows: [], days: {}, after: null, expense: 0, income: 0 },
        session: { user: "fixture", profileId: 7 },
        state: {
          books: [{ id: 1, name: "样例" }],
          accounts: [],
          events,
          settings: { timePreferences: prefs },
        },
        "state-version": { version: String(writes.length) },
      };
      return route.fulfill({ json: responses[op] || {} });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto("http://fixture.test/#timeSettings");
    await button("返回").click();
    await expect(page).toHaveURL(/#settings$/);
    await expect(button("时间设置")).toBeEnabled();
    await button("时间设置").click();
    const boxOf = async (locator) => {
      const { x, y, width, height } = await locator.boundingBox();
      return [x, y, width, height].map(Math.round);
    };
    async function pixels(points) {
      const png = (await page.screenshot({ scale: "css" })).toString("base64");
      return page.evaluate(async ({ png, points }) => {
        const img = new Image();
        img.src = "data:image/png;base64," + png;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return points.map(([x, y]) => Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
      }, { png, points });
    }
    const cards = page.locator(".time-settings section");
    assert.deepEqual(await boxOf(button("返回")), [16, 59, 44, 44]);
    assert.deepEqual(await boxOf(cards.first()), [16, 123, 361, 117]);
    assert.deepEqual(await boxOf(cards.last()), [16, 255, 361, 104]);
    await expect(cards.first()).toHaveCSS(
      "background-color",
      colorScheme === "light" ? "rgb(255, 255, 255)" : "rgb(28, 28, 28)",
    );
    const clock = page.getByRole("switch", { name: "账单时间" });
    const hour = page.getByRole("switch", { name: "24 小时制" });
    const title = await page.getByRole("heading", { name: "时间设置" }).boundingBox();
    assert.ok(Math.abs(title.x + title.width / 2 - 196.5) <= 1, JSON.stringify(title));
    assert.deepEqual(await boxOf(clock), [297, 142, 63, 28]);
    assert.deepEqual(await boxOf(hour), [297, 200, 63, 28]);
    const thumb = await hour.evaluate(el => {
      const style = getComputedStyle(el, "::before");
      return [style.width, style.height, style.backgroundColor];
    });
    assert.deepEqual(thumb, ["37px", "24px", "rgb(255, 255, 255)"]);
    if (colorScheme === "dark") {
      assert.deepEqual(await pixels([[50,187],[50,188],[50,306],[50,307],[25,187],[339,155]]),
        [[43,43,43],[28,28,28],[43,43,43],[28,28,28],[28,28,28],[255,255,255]]);
    }
    await clock.click();
    await expect(clock).not.toBeChecked();
    reject = true;
    await hour.click();
    await expect(page.getByRole("alert")).toContainText("保存失败");
    await expect(hour).toBeChecked();
    reject = false;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    await hour.click();
    await clock.click();
    release();
    hold = undefined;
    await expect(hour).not.toBeChecked();
    await expect(clock).toBeChecked();
    const week = page.getByRole("button", { name: /周开始日/ });
    const month = page.getByRole("button", { name: /月开始日/ });
    await week.click();
    const [wx, wy, ww, wh] = await boxOf(page.getByRole("dialog"));
    assert.ok(
      Math.abs(wx - 37) <= 1 &&
        Math.abs(wy - 343) <= 1 &&
        ww === 319 &&
        Math.abs(wh - 192) <= 2,
      JSON.stringify([wx, wy, ww, wh]),
    );
    for (const [i, label] of ["星期日", "星期一", "取消"].entries()) {
      const [x, y, , height] = await boxOf(button(label));
      assert.deepEqual([x, y, height], [53, 359 + i * 56, 47]);
    }
    if (colorScheme === "dark") assert.deepEqual(await pixels([[5,15]]), [[9,9,9]]);
    await button("取消").click();
    await expect(week).toBeFocused();
    await week.click();
    await button("星期日").click();
    await expect(week).toContainText("星期日");
    await month.click();
    assert.deepEqual(await boxOf(page.getByRole("dialog")), [0, 557, 393, 295]);
    assert.deepEqual(await boxOf(page.locator(".selection")), [14,710,360,34]);
    assert.deepEqual(await boxOf(page.locator(".handle")), [179,565,35,5]);
    if (colorScheme === "dark") assert.deepEqual(await pixels([[5,15],[195,567]]), [[12,12,12],[194,196,193]]);
    const picker = page.getByRole("spinbutton");
    const box = await picker.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height * 0.8;
    for (const [type, dy] of [
      ["touchStart", 0],
      ["touchMove", 35],
      ["touchMove", 80],
      ["touchEnd", 0],
    ]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: y - dy }],
      });
    }
    await expect(picker).not.toHaveAttribute("aria-valuenow", "1");
    const writesBeforeCancel = writes.length;
    await picker.press("Escape");
    await expect(month).toBeFocused();
    assert.equal(writes.length, writesBeforeCancel);
    await month.click();
    await expect(picker).toHaveAttribute("aria-valuenow", "1");
    await picker.hover();
    await page.mouse.wheel(0, 80);
    await expect(picker).toHaveAttribute("aria-valuenow", "2");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 68, { steps: 4 });
    await page.mouse.up();
    await expect(picker).toHaveAttribute("aria-valuenow", "4");
    await picker.press("End");
    await button("完成").click();
    await expect(month).toContainText("每月31日");
    await page.reload();
    await month.click();
    await expect(picker).toHaveAttribute("aria-valuenow", "31");
    await picker.press("Escape");
    await button("返回").click();
    await expect(button("时间设置")).toBeVisible();
    await page.goto("http://fixture.test/#books");
    await page.getByLabel("月份", { exact: true }).fill("2024-02");
    await expect(page.getByText("2024-02-29 至 2024-03-30")).toBeVisible();
    const list = page.locator(".transaction-list .row");
    await expect(list).toHaveCount(2);
    await expect(list.filter({ hasText: "合成1" })).toContainText("下午12:30");
    await expect(list.filter({ hasText: "合成2" })).not.toContainText(
      /上午|下午|00:00/,
    );
    await page.goto("http://fixture.test/#calendar");
    await expect(page.locator(".grid span").first()).toHaveText("周日");
    const firstDate = page.locator(".grid button").first();
    assert.equal(
      await firstDate.evaluate((el) =>
        Array.from(el.parentElement.children).indexOf(el),
      ),
      11,
    );
    await page.goto("http://fixture.test/#timeSettings");
    await week.click();
    await page.mouse.click(6, 8);
    await expect(week).toBeFocused();
    await month.click();
    await picker.press("Home");
    reject = true;
    await button("完成").click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "保存失败",
    );
    await picker.press("Escape");
    await expect(month).toContainText("每月31日");
    await month.click();
    await expect(picker).toHaveAttribute("aria-valuenow", "31");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await picker.press("Escape");
    reject = false;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    await clock.click();
    await hour.click();
    await button("返回").click();
    await expect(button("时间设置")).toBeVisible();
    release();
    hold = undefined;
    await expect.poll(() => prefs.hour24).toBe(true);
    assert.deepEqual(writes, [
      { billTime: false },
      { hour24: false },
      { hour24: false },
      { billTime: true },
      { weekStart: 0 },
      { monthStart: 31 },
      { monthStart: 1 },
      { billTime: false },
      { hour24: true },
    ]);
    await page.setViewportSize({ width: 320, height: 480 });
    await button("时间设置").click();
    await month.click();
    await expect(picker).toHaveAttribute("aria-valuenow", "31");
    await button("关闭").click();
    await week.click();
    await button("取消").press("Enter");
    await expect(week).toBeFocused();
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
