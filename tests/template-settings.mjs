import { chromium, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const dist = resolve(process.argv[2] || "dist");
const expense = {};
for (const [name, children] of Object.entries(
  JSON.parse(readFileSync("ledger/expense_categories.json")),
)) {
  expense[name] = { name, parent: "", color: "#865966", icon: "mask:" + name };
  for (const child of children)
    expense[name + "/" + child] = {
      ...expense[name],
      name: child,
      parent: name,
      icon: "mask:" + name + "/" + child,
    };
}
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const top of [47, 0]) {
    const page = await browser.newPage({locale:"zh-CN",
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      colorScheme: "dark",
      hasTouch: true,
      isMobile: true,
      serviceWorkers: "block",
      timezoneId: "Asia/Shanghai",
    });
    await page.clock.install({ time: new Date("2026-04-08T04:15:00Z") });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top, bottom: top ? 34 : 0 },
    });
    const settings = {
      templatesEnabled: true,
      templateReturnHome: false,
      claims: true,
    };
    const account = {
      id: 1,
      name: "纸船钱包",
      kind: "钱包",
      visible: true,
      currency: "CNY",
    };
    const rows = ["示范甲", "示范乙"].map((name, i) => ({
      id: i + 1,
      version: 1,
      book: 1,
      name,
      fields: {
        amount: "12.30",
        operation: "expense",
        currency: "CNY",
        account: 1,
        category: i ? "服饰" : "餐饮/外卖",
        note: "样例",
        tags: [],
      },
    }));
    const writes = [];
    const events = [];
    let balance = 5000;
    let rejectPost = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.hostname, "fixture.test");
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({
          path: resolve(
            dist,
            decodeURIComponent(url.pathname.slice(1)) || "index.html",
          ),
        });
      const op = url.pathname.split("/").pop();
      if (op === "write") {
        const { action, data } = route.request().postDataJSON();
        assert.equal(data.owner, 7);
        writes.push(action);
        if (action === "settings") Object.assign(settings, data);
        else {
          assert.equal(data.book, 1);
          const idx = rows.findIndex((r) => r.id === data.id);
          if (idx >= 0) assert.equal(data.version, rows[idx].version);
          if (action === "deleteTemplate") {
            assert.ok(idx >= 0);
            rows.splice(idx, 1);
          } else if (action === "saveTemplate") {
            assert.ok(!("time" in data.fields));
            const row = {
              ...data,
              id: data.id || 10,
              version: (data.version || 0) + 1,
            };
            if (idx < 0) rows.push(row);
            else rows[idx] = row;
          } else {
            assert.equal(action, "postTemplate");
            assert.ok(idx >= 0);
            if (rejectPost) {
              rejectPost = false;
              return route.fulfill({
                status: 409,
                json: { error: "样例冲突" },
              });
            }
            const cents = Math.round(Number(data.fields.amount) * 100);
            balance -= cents;
            events.push({
              id: 100 + events.length,
              book: 1,
              kind: "expense",
              date: data.date,
              time: data.time,
              currency: "CNY",
              category: data.fields.category,
              postings: [[1, -cents]],
              tags: [],
            });
          }
        }
      }
      const responses = {
        session: { user: "sample", profileId: 7 },
        "state-version": { version: String(writes.length) },
        state: {
          books: [{ id: 1, name: "纸船账本" }],
          accounts: [account],
          settings,
          catalogs: { 1: { expense } },
          events,
          transactionTemplates: rows,
        },
        month: { rows: events, days: {}, after: null },
        write: { id: 10 },
      };
      return route.fulfill({ json: responses[op] || {} });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto("http://fixture.test/#settings");
    const menu = page
      .locator("button")
      .filter({ hasText: /^(统计设置|模板设置|退款设置)$/ });
    await expect(menu).toHaveText(["统计设置", "模板设置", "退款设置"]);
    await expect(
      button("统计设置").locator("xpath=following-sibling::button[1]"),
    ).toHaveText("模板设置");
    await expect(
      button("模板设置").locator("xpath=following-sibling::button[1]"),
    ).toHaveText("退款设置");
    await button("模板设置").tap();
    const row = page
      .getByLabel("开启模板", { exact: true })
      .locator("xpath=ancestor::label[1]");
    await expect(row).toHaveCSS("background-color", "rgb(28, 28, 28)", {
      timeout: 1500,
    });
    expect(await row.boundingBox()).toEqual({
      x: 16,
      y: top + 83,
      width: 361,
      height: 65,
    });
    const toggle = page.getByRole("switch", { name: "开启模板" });
    await expect(toggle).toHaveCSS("background-color", "rgb(47, 209, 89)");
    assert.equal((await toggle.boundingBox()).x, 296);
    await toggle.tap();
    await expect(toggle).not.toBeChecked();
    await toggle.tap();
    await expect(toggle).toBeChecked();
    await button("模板帮助").tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await button("关闭").tap();
    await button("模板管理").tap();
    await expect(button("支出模板")).toBeVisible();
    const chevron = button("支出模板").locator("svg");
    await expect(chevron).toHaveCSS("transform", "matrix(0, 1, -1, 0, 0, 0)");
    await button("支出模板").tap();
    await expect(chevron).toHaveCSS("transform", "none");
    await expect(page.getByText("示范甲")).toBeHidden();
    await button("支出模板").tap();
    await button("添加模板").tap();
    await expect(page.getByLabel("模板名称")).toBeHidden();
    await expect(page.locator(".template-clock")).toHaveText("12:15");
    await expect(page.getByLabel("金额")).toHaveAttribute(
      "placeholder",
      "0.00",
    );
    const sheet = page.locator(".entry-sheet");
    const bounds = async (locator, x, y, width, height, tolerance = 3) => {
      const box = await locator.boundingBox();
      for (const [k, value] of Object.entries({ x, y, width, height }))
        if (value !== null)
          expect(
            Math.abs(box[k] - value),
            k + " of " + locator,
          ).toBeLessThanOrEqual(tolerance);
    };
    const manage = sheet.locator(".category-grid").getByRole("button", {name: "设置"});
    expect(await manage.evaluate(el => Array.from(el.parentElement.children).indexOf(el))).toBe(19);
    const gear = manage.locator(":scope > svg");
    await bounds(gear, 323, 369, 46, 46, 1);
    await expect(gear).toHaveCSS("background-color", "rgb(32, 32, 32)");
    await expect(gear).toHaveCSS("border-radius", "50%");
    await expect(page.locator(".template-editor")).toHaveCSS("background-color","rgb(9, 9, 9)");
    await expect(page.getByLabel("金额")).toHaveCSS("font-weight","500");
    await bounds(sheet, 0, 58, 393, 794);
    await bounds(sheet.locator(".category-symbol").first(), 23, 129, 46, 46);
    await expect(sheet.locator(".active .category-symbol")).toHaveCSS(
      "background-color",
      "rgb(241, 101, 84)",
    );
    await bounds(
      sheet.locator(".category-grid .category-symbol").nth(15),
      23,
      369,
      46,
      46,
    );
    await expect(
      sheet.locator(".category-grid .category-symbol").nth(1),
    ).toHaveCSS("background-color", "rgb(32, 32, 32)");
    await bounds(sheet.locator(".entry-card"), 10, 486, 373, 96);
    await bounds(button("1"), 10, 592, null, 49);
    await expect(button("保存模板")).toHaveCSS(
      "background-color",
      "rgb(241, 101, 84)",
    );
    const beforeManage = writes.length;
    await manage.tap();
    await button("返回分类来源").tap();
    assert.equal(writes.length, beforeManage);
    await button("账户").tap();
    const picker = page.getByRole("dialog", { name: "账户", exact: true });
    await picker.getByRole("button", { name: /纸船钱包/ }).tap();
    await picker.getByRole("button", { name: "确定" }).tap();
    await expect(button("账户")).toHaveText("纸船钱包");
    await button("1").tap();
    await page.keyboard.type("+2*3");
    await expect(page.getByLabel("金额")).toHaveValue("1+2×3");
    await page.getByLabel("备注").fill("示范丙");
    await button("保存模板").tap();
    await expect(sheet).toHaveCount(0);
    assert.equal(rows.at(-1).name, "示范丙");
    assert.equal(Number(rows.at(-1).fields.amount), 7);
    const front = page.locator(".template-swipe .rule-item");
    const tray = page.locator(".template-swipe .rule-tray").first();
    const swipe = async (start, end) => {
      for (const [type, x] of [
        ["touchStart", start],
        ["touchMove", (start + end) / 2],
        ["touchMove", end],
        ["touchEnd", 0],
      ])
        await client.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: x ? [{ x, y: top + 174 }] : [],
        });
      await page.waitForTimeout(650);
    };
    await bounds(front.first(), 16, top + 118, 361, 132);
    await expect(front.first()).toContainText("¥12.30");
    await expect(front.first().locator("small")).toHaveText(["分类: 餐饮-外卖", "账户: 纸船钱包", "备注: 样例", "账本: 纸船账本"]);
    await expect(front.first()).toHaveCSS("border-top-right-radius","25px");
    await expect(front.nth(1)).toHaveCSS("border-top-left-radius","0px");
    await expect(front.first().locator("..")).toHaveCSS("background-color","rgb(17, 17, 17)");
    await swipe(220, 56);
    await expect(front.first()).toHaveCSS(
      "transform",
      "matrix(1, 0, 0, 1, -132, 0)",
    );
    await bounds(front.nth(1), 16, top + 250, 361, 132);
    await expect(tray.locator("span").first()).toHaveCSS(
      "background-color",
      "rgb(68, 68, 68)",
    );
    await expect(tray.locator("span").last()).toHaveCSS(
      "background-color",
      "rgb(255, 66, 70)",
    );
    await bounds(tray.locator("span").first(), 257, top + 149, 50, 50, 5);
    await swipe(60, 210);
    await expect(front.first()).toHaveAttribute("aria-expanded", "false");
    await expect(front.first()).toHaveCSS(
      "transform",
      "matrix(1, 0, 0, 1, 0, 0)",
    );
    await swipe(220, 56);
    await expect(front.first()).toHaveCSS(
      "transform",
      "matrix(1, 0, 0, 1, -132, 0)",
    );
    await page.touchscreen.tap(130, top + 170);
    await expect(front.first()).toHaveAttribute("aria-expanded", "false");
    await front.first().press("ArrowLeft");
    await front.first().press("Escape");
    await expect(front.first()).toHaveAttribute("aria-expanded", "false");
    await swipe(220, 56);
    await button("编辑").tap();
    await expect(manage).toBeEnabled();
    await expect(sheet.locator(".active")).toHaveAccessibleName("餐饮-外卖");
    await page.getByLabel("备注").fill("取消示例");
    await sheet.getByLabel("返回").tap();
    await expect(front.first()).toHaveAttribute("aria-expanded", "false");
    assert.equal(rows[0].fields.note, "样例");
    await front.first().press("ArrowLeft");
    await button("编辑").tap();
    await button("模板设置").tap();
    await page.getByLabel("模板名称").fill("示范改名");
    const writesBeforeEscape = writes.length;
    await page.keyboard.press("Escape");
    await expect(button("模板设置")).toBeFocused();
    await expect(sheet).toBeVisible();
    assert.equal(writes.length, writesBeforeEscape);
    await button("保存模板").tap();
    await expect(sheet).toHaveCount(0);
    assert.deepEqual(
      [rows[0].id, rows[0].version, rows[0].name, rows[0].fields.category],
      [1, 2, "示范改名", "餐饮/外卖"],
    );
    assert.deepEqual(
      writes.filter((w) => w.endsWith("Template")),
      ["saveTemplate", "saveTemplate"],
    );
    assert.equal(events.length, 0);
    assert.equal(balance, 5000);
    const before = writes.length;
    await front.first().tap();
    await sheet.getByLabel("返回").tap();
    assert.equal(writes.length, before);
    await front.first().tap();
    await button("完成").tap();
    await expect(sheet).toHaveCount(0);
    assert.deepEqual(writes.slice(before), ["postTemplate"]);
    await expect(page).toHaveURL(/#templateList$/);
    await swipe(220, 56);
    await button("删除").tap();
    await button("取消").tap();
    assert.equal(rows.length, 3);
    await button("删除").tap();
    await button("确认删除").tap();
    await expect(front).toHaveCount(2);
    await button("返回").tap();
    await page.getByRole("switch", { name: "记账后返回首页" }).tap();
    await expect(
      page.getByRole("switch", { name: "记账后返回首页" }),
    ).toBeChecked();
    rejectPost = true;
    await button("模板管理").tap();
    await front.first().tap();
    await button("完成").tap();
    await expect(sheet.getByRole("alert")).toHaveText("样例冲突");
    await expect(page).toHaveURL(/#templateList$/);
    await button("完成").tap();
    await expect(page).toHaveURL(/#books$/);
    assert.equal(events.length, 2);
    assert.equal(balance, 2540);
    assert.equal(writes.filter((w) => w === "postTemplate").length, 3);
    rows.push({
      ...rows[0],
      id: 25,
      fields: { ...rows[0].fields, operation: "income" },
    });
    await page.goto("http://fixture.test/#templateList");
    await page.reload();
    await button("支出模板").tap();
    await expect(button("收入模板")).toBeVisible();
    await expect(front).toHaveCount(1);
    rows.push({
      ...rows[0],
      id: 26,
      fields: { ...rows[0].fields, operation: "transfer", currency: "USD", amount: "8.40", to: 1 },
    });
    await page.reload();
    const transfer = page.locator(".template-group").filter({ has: button("转账模板") });
    await expect(transfer.locator("b")).toHaveText("USD 8.40");
    await expect(transfer).toContainText("账户: 纸船钱包 → 纸船钱包");
    rows.length = 0;
    await page.reload();
    await expect(page.getByText(/暂无模板/)).toBeVisible();
    await button("添加模板").tap();
    await expect(sheet).toBeVisible();
    assert.deepEqual(errors, []);
    console.log("Passed template settings, top inset", top);
    await page.close();
  }
} finally {
  await browser.close();
}
