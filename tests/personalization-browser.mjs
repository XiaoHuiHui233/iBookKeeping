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
    if (phone) {
      const cdp = await page.context().newCDPSession(page);
      const main = page.locator(".personalization-page");
      const position = () => main.evaluate((el) => el.scrollTop);
      const saved = () => page.evaluate(() => localStorage.getItem("ibook.personalization.77"));
      const route = page.url();
      for (const [top, bottom, theme] of [[59, 34, "dark"], [0, 0, "light"]]) {
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } });
        await page.evaluate((theme) => document.documentElement.dataset.theme = theme, theme);
        for (const [key, name, rows, ids, other] of [
          ["entryTimeStyle", "记账时间样式", ["时间轴样式", "日历样式"], ["compact", "calendar"], "categoryStyle"],
          ["categoryStyle", "记账分类选择样式", ["弹窗样式", "原地展开"], ["popup", "inline"], "entryTimeStyle"],
        ]) {
          const opener = page.getByRole("button", { name: new RegExp(name) });
          const dialog = page.getByRole("dialog", { name, exact: true });
          const buttons = dialog.getByRole("button");
          await opener.evaluate((el) => el.scrollIntoView({ block: "center" }));
          const scroll = await position();
          const before = await saved();
          if (theme === "dark") await expect(opener).toContainText(key === "entryTimeStyle" ? "日历样式" : "弹窗样式");
          for (const dismiss of ["取消", "Escape", "backdrop"]) {
            await opener.tap();
            await expect(buttons).toHaveText([...rows, "取消"]);
            assert.ok(await dialog.evaluate((el) => el.matches(":modal")));
            const box = await dialog.boundingBox();
            assert.equal(box.width, 320);
            assert.equal(box.height, 192);
            assert.ok(Math.abs(box.x - 37) <= 1);
            assert.ok(Math.abs(box.y - (852 + top - bottom - 192) / 2) <= 1);
            await expect(dialog).toHaveCSS("border-radius", "38px");
            await expect(dialog).toHaveCSS("color", theme === "dark" ? "rgb(250, 250, 250)" : "rgb(25, 25, 25)");
            for (let i = 0; i < 3; i++) {
              assert.deepEqual(await buttons.nth(i).boundingBox(), {
                x: box.x + 16, y: box.y + 16 + i * 56, width: 288, height: 48,
              });
            }
            if (dismiss === "Escape") {
              await page.keyboard.press("Tab");
              await expect(buttons.nth(1)).toBeFocused();
              await expect(buttons.nth(1)).toHaveCSS("outline-style", "solid");
              await page.keyboard.press("Escape");
            }
            else if (dismiss === "backdrop") await page.touchscreen.tap(8, 200);
            else await buttons.last().tap();
            await expect(dialog).toHaveCount(0);
            await expect(opener).toBeFocused();
            assert.equal(await position(), scroll);
            assert.equal(await saved(), before);
            assert.equal(page.url(), route);
          }
          const index = (key === "entryTimeStyle") === (theme === "dark") ? 0 : 1;
          const otherValue = JSON.parse(before)?.[other] ?? (other === "categoryStyle" ? "popup" : "calendar");
          await opener.tap();
          await buttons.nth(index).tap();
          const prefs = JSON.parse(await saved());
          assert.equal(prefs[key], ids[index]);
          assert.equal(prefs[other], otherValue);
          await page.reload();
          await expect(opener).toContainText(rows[index]);
          await page.evaluate((theme) => document.documentElement.dataset.theme = theme, theme);
        }
      }
      await page.setViewportSize({ width: 280, height: 180 });
      const opener = page.getByRole("button", { name: /记账时间样式/ });
      await opener.tap();
      const dialog = page.getByRole("dialog", { name: "记账时间样式" });
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 280);
      assert.ok(box.y >= 0 && box.y + box.height <= 180);
      await dialog.getByRole("button", { name: "取消" }).tap();
      await expect(opener).toBeFocused();
      await page.setViewportSize({ width: 393, height: 852 });
    }
    const fuzzy = page.getByRole("switch", { name: "金额支持模糊搜索" });
    await fuzzy.click();
    await page.reload();
    await expect(fuzzy).toBeChecked();
    const time = page.getByRole("switch", { name: /使用当前时间复制账单/ });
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
    await fuzzy.tap(); // Match the screenshot state before comparing the pickers.
    const homeStyle = page.getByRole("button", { name: /首页按钮风格/ });
    const optionStyle = page.getByRole("button", { name: /记账选项样式/ });
    const styleDialog = page.getByRole("dialog", { name: /首页按钮风格|记账选项样式/ });
    async function checkChooser(opener, labels, height, screenshot) {
      if (phone) await opener.evaluate((el, y) => {
        el.closest("main").scrollTop += el.getBoundingClientRect().top - y;
      }, screenshot === "home-style.png" ? 697 : 586);
      await opener.tap();
      await expect(styleDialog.getByRole("button")).toHaveText(labels);
      if (phone) {
        const box = await styleDialog.boundingBox();
        assert.ok(Math.abs(box.width - 320) <= 1);
        assert.ok(Math.abs(box.height - height) <= 1);
        assert.ok(Math.abs(box.y + box.height / 2 - 438.5) <= 1);
        if (process.env.PARITY_CAPTURES) await page.screenshot({ path: resolve(process.env.PARITY_CAPTURES, screenshot) });
      }
    }
    await page.evaluate((id) => {
      const key = "ibook.personalization." + id;
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), homeButtonStyle: "separate" }));
    }, owner);
    await page.reload();
    await checkChooser(homeStyle, ["浮动按钮", "放置底栏", "取消"], 192, "home-style.png");
    await page.keyboard.press("Escape");
    await expect(styleDialog).toHaveCount(0);
    await expect(homeStyle).toContainText("浮动按钮");
    await expect(homeStyle).toBeFocused();
    await expect(picker).toContainText(choice);
    await go("books");
    await expect(btn("记一笔")).toHaveClass(phone ? "add-entry" : "ipad-fab");
    await go("personalization");
    await homeStyle.tap();
    await btn("放置底栏").tap();
    await expect(homeStyle).toContainText("放置底栏");
    await go("books");
    if (phone) await expect(page.locator(".bottom-tabs .dock-entry")).toHaveAttribute("aria-label", "记一笔");
    await expect(btn("记一笔")).toHaveCount(1);
    await btn("记一笔").tap();
    await expect(page.locator(".entry-chips")).not.toHaveClass(/compact/);
    await page.locator(".entry-close").tap();
    await go("personalization");
    await checkChooser(optionStyle, ["简洁样式", "标准样式", "取消"], 192, "entry-style.png");
    await btn("取消").tap();
    await expect(optionStyle).toContainText("标准样式");
    await optionStyle.tap();
    await btn("简洁样式").tap();
    await btn("首页底部按钮排序").tap();
    await expect(page).toHaveURL(/#personalization\/tab-order$/);
    await expect(page.getByRole("heading", { name: "首页底部按钮排序" })).toBeVisible();
    const order = page.locator(".personal-tab-name");
    await expect(order).toHaveText(["账本", "资产", "存钱", "统计"]);
    if (phone) {
      const box = await page.locator(".personal-tab-row").first().boundingBox();
      assert.deepEqual([box.x, box.y, box.width, box.height], [0, 123, 393, 65]);
      if (process.env.PARITY_CAPTURES) await page.screenshot({ path: resolve(process.env.PARITY_CAPTURES, "tab-order.png") });
      const start = await page.locator(".personal-tab-grip").first().boundingBox();
      const end = await page.locator(".personal-tab-grip").last().boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const point = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
      const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
      await touch("touchStart", [point(start)]);
      await touch("touchMove", [point(end)]);
      await expect(order).toHaveText(["资产", "存钱", "统计", "账本"]);
      await touch("touchCancel", []);
      await expect(order).toHaveText(["账本", "资产", "存钱", "统计"]);
      await touch("touchStart", [point(start)]);
      await touch("touchMove", [point(end)]);
      await touch("touchEnd", []);
      await expect(order).toHaveText(["资产", "存钱", "统计", "账本"]);
      await cdp.detach();
    } else {
      await page.locator(".personal-tab-grip").first().press("ArrowDown");
      await expect(order).toHaveText(["资产", "账本", "存钱", "统计"]);
    }
    await page.reload();
    const expected = phone ? ["资产", "存钱", "统计", "账本"] : ["资产", "账本", "存钱", "统计"];
    await expect(order).toHaveText(expected);
    await expect(btn("返回")).toBeFocused();
    await btn("返回").click();
    await expect(page).toHaveURL(/#personalization$/);
    await expect(homeStyle).toContainText("放置底栏");
    await expect(optionStyle).toContainText("简洁样式");
    await go("books");
    await expect(page.locator(phone ? ".bottom-tabs button[aria-current], .bottom-tabs button:not([aria-label])" : ".ipad-rail button").filter({ hasText: /^(账本|资产|存钱|统计)$/ })).toHaveText(expected);
    await expect(btn("记一笔")).toHaveClass(phone ? "dock-entry" : "ipad-fab ipad-dock-entry");
    await btn("记一笔").tap();
    await expect(page.locator(".entry-chips")).toHaveClass(/compact/);
    await page.locator(".entry-close").tap();
    assert.deepEqual(writes, []);
    await go("personalization");
    await time.click();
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
    const bill = page.getByRole("dialog", {name:"账单详情", exact:true});
    await expect(bill.locator('[data-bill-field="金额"] .bill-value')).toHaveText(`¥${fractional.slice(1)}`);
    await bill.getByRole("button", {name:"返回", exact:true}).click();
    const jpyAmount = row(2).locator(".amount > span");
    await expect(jpyAmount).toHaveText(new RegExp(`^${whole.replace(".", "\\.")}\\s*JPY$`));
    await row(1).click();
    await bill.getByText("更多操作", {exact:true}).click();
    await bill.getByRole("button", {name:"复制账单", exact:true}).click();
    await expect(page.getByLabel("金额", { exact: true })).toHaveValue(
      "1200.5",
    );
    await page.locator(".entry-close").click();
    assert.deepEqual(writes, []);
    await bill.getByRole("button", {name:"复制账单", exact:true}).click();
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
    await bill.getByRole("button", {name:"返回", exact:true}).click();
    await go("assets");
    for (const [name, amount] of [
      ["CNY", fractional],
      ["JPY", whole],
    ]) {
      const account = btn(name + "详情");
      await expect(
        account.locator('xpath=ancestor::div[contains(@class,"row")][1]'),
      ).toContainText(phone ? amount : amount + " ›");
      await account.click();
      await expect(page.locator(".account-flow .hero strong")).toHaveText(
        amount,
      );
      if (phone) await btn("返回资产").click();
    }
    owner++;
    await go("personalization");
    await page.reload();
    await expect(fuzzy).not.toBeChecked();
    if (phone) {
      state.books = [];
      for (const [name, option] of [["放置底栏", "inline"], ["浮动按钮", "floating"]]) {
        await homeStyle.tap();
        await btn(name).tap();
        await expect(homeStyle).toContainText(name);
        assert.equal(await page.evaluate((id) => JSON.parse(localStorage.getItem("ibook.personalization." + id)).homeButtonStyle, owner), option);
        await go("books");
        await page.reload();
        await expect(page.getByText("创建第一本账册", { exact: true })).toBeVisible();
        await expect(btn("记一笔")).toHaveCount(0);
        await go("personalization");
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
