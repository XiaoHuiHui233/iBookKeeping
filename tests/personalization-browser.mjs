// Run against the independently built candidate passed as argv[2].
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";
const dist = resolve(process.argv[2] || "/tmp/ibookkeeping-personal-dist");
const browser = await chromium.launch({
  chromiumSandbox: true,
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const width of [393, 1024]) {
    const phone = width === 393;
    const page = await browser.newPage({
      viewport: { width, height: phone ? 852 : 768 },
      locale: "zh-CN",
      colorScheme: "dark",
      serviceWorkers: "block",
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const errors = [],
      writes = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const accounts = ["CNY", "JPY"].map((currency, i) => ({
      id: i + 1,
      name: currency,
      kind: "钱包",
      currency,
      visible: true,
      included: true,
      balance: i ? -120000 : 120050,
    }));
    const events = accounts.map((a, i) => ({
      id: i + 1,
      book: 1,
      date: "2025-02-04",
      time: "13:14",
      timezone: "UTC",
      kind: "expense",
      expense: i ? 120000 : 0,
      income: 0,
      gross: i ? 120000 : 120050,
      discount: i ? 0 : 120050,
      fee: 0,
      excludeStats: true,
      excludeBudget: true,
      note: "synthetic" + i,
      currency: a.currency,
      postings: [[a.id, i ? -120000 : 0]],
      category: "测试",
      canEdit: true,
      tags: [],
    }));
    // A separate fractional ledger row keeps the zero-net posting unambiguous.
    events.push({
      ...events[0],
      id: 3,
      note: "synthetic2",
      discount: 0,
      expense: 120050,
      postings: [[1, -120050]],
    });
    const state = {
      books: [{ id: 1, name: "测试账本" }],
      accounts,
      events,
      settings: { savingsEnabled: true },
      catalogs: {
        1: { expense: { 测试: { name: "测试", parent: "", order: 0 } } },
      },
    };
    let owner = 77;
    await page.route("**/*", async (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== "https://fixture.test") return r.abort();
      if (!url.pathname.startsWith("/api/")) {
        const file = resolve(
          dist,
          "." +
            decodeURIComponent(
              url.pathname === "/" ? "/index.html" : url.pathname,
            ),
        );
        assert.ok(file.startsWith(dist + sep));
        return r.fulfill({ path: file });
      }
      const op = url.pathname.split("/").pop();
      if (op === "write") writes.push(r.request().postDataJSON());
      return r.fulfill({
        json:
          {
            session: { user: "fixture", profileId: owner },
            state,
            "state-version": { version: "1" },
            assetSummary: {
              balances: { 1: -120050, 2: -120000 },
              net: -120050,
              missing: [],
            },
            month: { rows: events, days: {}, after: null },
            write: { id: 23 },
          }[op] ?? {},
      });
    });
    const go = async (route) => page.goto("https://fixture.test/#" + route);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await go("settings");
    await page.getByRole("button", { name: /个性化/ }).click();
    const groups = page.locator(".personalization-group");
    await expect(groups).toHaveCount(12);
    for (const label of ["震动反馈", "完成记账时震动", "后台模糊"])
      await expect(page.getByText(label, { exact: true })).toHaveCount(0);
    assert.deepEqual(await groups.evaluateAll((sections) => sections.map((section) =>
      Array.from(section.querySelectorAll("button"), (button) => button.getAttribute("role") === "switch" ? "s" : "p").join("")
    )), ["pss", "ss", "s", "s", "s", "ss", "s", "pp", "p", "p", "p", "ss"]);
    if (phone) {
      for (const [i, y] of [133, 327, 482, 572].entries())
        assert.ok(Math.abs((await groups.nth(i).boundingBox()).y - y) <= 1);
      await groups
        .last()
        .evaluate(
          (el) => (el.parentElement.scrollTop = el.parentElement.scrollHeight),
        );
      const last = await groups.last().boundingBox();
      assert.ok(Math.abs(last.y + last.height - 793) <= 1);
    }
    const fuzzy = page.getByRole("switch", { name: "金额支持模糊搜索" });
    await fuzzy.click();
    await page.reload();
    await expect(fuzzy).toBeChecked();
    const time = page.getByRole("switch", { name: /使用当前时间复制账单/ });
    await time.click();
    const picker = page.getByRole("button", { name: /^小数点位数/ });
    const dialog = page.getByRole("dialog", { name: "小数点位数", exact: true });
    await picker.click();
    await expect(dialog.getByRole("button")).toHaveText([
      "不显示", "1位", "2位", "3位", "4位", "5位", "取消",
    ]);
    if (phone) {
      const box = await dialog.boundingBox();
      for (const [key, value] of Object.entries({ x: 36.5, y: 230.5, width: 320, height: 416 }))
        assert.ok(Math.abs(box[key] - value) <= 1, key + " " + box[key]);
      const screenshotDir = process.env.PERSONALIZATION_SCREENSHOT_DIR;
      if (screenshotDir) {
        await mkdir(screenshotDir, { recursive: true });
        await page.screenshot({ path: resolve(screenshotDir, "decimal-modal-phone.png") });
      }
    }
    await btn("取消").click();
    await expect(dialog).toBeHidden();
    await expect(picker).toContainText("2位");
    await picker.click();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(picker).toBeFocused();
    await expect(picker).toContainText("2位");
    const choice = phone ? "不显示" : "5位";
    await picker.click();
    await btn(choice).click();
    await page.reload();
    await expect(picker).toContainText(choice);
    await expect(fuzzy).toBeChecked();
    await btn("返回").click();
    await expect(page).toHaveURL(/#settings$/);
    await go("books");
    if (!phone) await btn("搜索账单").click();
    const search = page.getByRole("searchbox");
    await search.fill("synthetic");
    const row = (id) => page.locator('[data-event-id="' + id + '"] .row');
    const fractional = phone ? "-1,201" : "-1,200.50000";
    const whole = phone ? "-1,200" : "-1,200.00000";
    await expect(row(3)).toContainText(fractional);
    await row(3).click();
    await expect(page.locator(".detail-sheet .bookkeeping-number").first()).toHaveText(fractional);
    await btn("关闭").click();
    const jpyAmount = row(2).locator(".amount > span");
    await expect(jpyAmount).toHaveText(new RegExp(`^${whole.replace(".", "\\.")}\\s*JPY$`));
    await row(1).click();
    await btn("复制账单").click();
    await expect(page.getByLabel("金额", { exact: true })).toHaveValue(
      "1200.5",
    );
    await page.locator(".entry-close").click();
    assert.deepEqual(writes, []);
    await row(1).click();
    await btn("复制账单").click();
    await btn("完成").click();
    await expect(page.locator(".entry-sheet")).toHaveCount(0);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].action, "expense");
    for (const [key, v] of Object.entries({
      amount: "1200.50",
      discount: "1200.5",
      date: "2025-02-04",
      time: "13:14",
      timezone: "UTC",
      excludeStats: true,
      excludeBudget: true,
    }))
      assert.equal(writes[0].data[key], v);
    await go("assets");
    for (const [name, amount] of [
      ["CNY", fractional],
      ["JPY", whole],
    ]) {
      const account = btn(name + "详情");
      await expect(
        account.locator('xpath=ancestor::div[contains(@class,"row")][1]'),
      ).toContainText(amount + " ›");
      await account.click();
      await expect(page.locator(".account-flow .hero strong")).toHaveText(
        amount,
      );
    }
    owner++;
    await go("personalization");
    await page.reload();
    await expect(fuzzy).not.toBeChecked();
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
