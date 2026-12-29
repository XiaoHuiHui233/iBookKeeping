// node tests/numeric-browser.mjs [dist-directory]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

const live = process.env.NUMERIC_BASE;
const base = new URL(live || "https://fixture.test/");
if (live)
  assert.ok(
    [
      "http://192.168.2.200:8017/",
      "https://bsrserver.org.cn:8443/ibookkeeping/",
    ].includes(live),
  );
const dist = resolve(process.argv[2] || "dist");
const assets =
  /^(?:|manifest\.webmanifest|[\w-]+\.(?:ico|png|svg)|(?:assets|account-logos|category-art|category-masks|color-art|emoji-art|linear-masks|system-masks)\/(?:[\w-]+\/)*[\w.-]+\.(?:js|css|woff2?|png|svg|webp))$/;
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const [width, height, colorScheme] of [
    [393, 852, "dark"],
    [393, 852, "light"],
    [1024, 768, "dark"],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme,
      locale: "zh-CN",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      hasTouch: true,
      isMobile: true,
    });
    const failures = [],
      writes = [];
    let total = 1200,
      rejectBudget = false;
    const expense = {
      id: 20,
      book: 1,
      date: "2026-01-15",
      time: "12:00",
      timezone: "Asia/Shanghai",
      kind: "expense",
      currency: "CNY",
      category: "交通",
      note: "合成原单",
      expense: 10000,
      income: 0,
      postings: [[3, -10000]],
      tags: [],
      canRefund: true,
    };
    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      const deny = () => {
        failures.push("blocked request to " + url.origin + url.pathname);
        return route.abort();
      };
      if (
        url.origin !== base.origin ||
        !url.pathname.startsWith(base.pathname) ||
        req.redirectedFrom()
      )
        return deny();
      const path = url.pathname.slice(base.pathname.length);
      if (req.isNavigationRequest() && (path || url.search)) return deny();
      if (path.startsWith("api/")) {
        const op = path.replace(/^api\/v1\//, "");
        const responses = {
          session: { profileId: 7, user: "fixture" },
          "state-version": { version: "1" },
          state: {
            events: [expense],
            books: [{ id: 1, name: "合成账本" }],
            accounts: [
              {
                id: 3,
                name: "合成钱包",
                kind: "现金",
                visible: true,
                included: true,
                currency: "CNY",
                balance: 0,
              },
            ],
            settings: {
              recurring: true,
              claims: true,
              location: { enabled: false },
            },
          },
          "receipts/20": { items: [] },
          "books/1/month": {
            rows: [expense],
            days: {},
            income: 0,
            expense: 0,
            after: null,
          },
          "books/1/reimbursements": {
            rows: [
              {
                id: 10,
                event: 20,
                note: "合成车费",
                category: "交通",
                date: "2026-01-28",
                remaining: 10000,
                displayMinor: 10000,
                expense: 10000,
                original: 10000,
                sourceAccounts: [],
                destinationAccounts: [],
                receiptEvents: [],
                canSettle: true,
              },
            ],
          },
          budgetView: {
            enabled: true,
            total,
            version: 1,
            used: 0,
            amounts: {},
            spending: {},
          },
        };
        const postReads = ["assetSummary", "credit", "fx-quotes", "budgetView"];
        if (
          req.method() !== "GET" &&
          !(
            req.method() === "POST" &&
            (op === "write" || postReads.includes(op))
          )
        )
          return deny();
        if (op === "write") {
          const body = req.postDataJSON();
          writes.push(body);
          if (body.action !== "manageBudget" || body.data.op !== "set") {
            failures.push("unexpected synthetic write " + body.action);
            return route.fulfill({ status: 403, json: {} });
          }
          if (rejectBudget) {
            rejectBudget = false;
            return route.fulfill({
              status: 409,
              json: { error: "合成版本冲突" },
            });
          }
          total =
            body.data.amount === null
              ? null
              : Math.round(Number(body.data.amount) * 100);
        }
        return route.fulfill({ json: responses[op] || {} });
      }
      if (req.method() !== "GET" || url.search || !assets.test(path))
        return deny();
      if (!live)
        return route.fulfill({ path: resolve(dist, path || "index.html") });
      const response = await route.fetch({
        headers: { Accept: "*/*", Cookie: "" },
        maxRedirects: 0,
      });
      if (response.status() !== 200) return deny();
      return route.fulfill({
        body: await response.body(),
        contentType: response.headers()["content-type"],
      });
    });
    const page = await context.newPage();
    await page.clock.install({ time: new Date("2026-01-15T04:00:00Z") });
    page.on("pageerror", (error) => failures.push(error.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: width === 393 ? 59 : 24, bottom: 34 },
    });
    const go = (hash) => page.goto(base.href + "#" + hash);
    const button = (name) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    const sheet = page.locator("dialog.amount-sheet[open]");
    const field = sheet.getByRole("textbox");
    const clear = () => sheet.getByRole("button", { name: "清空" }).click();
    async function done(valid = true) {
      await sheet
        .locator(".rule-pad")
        .getByRole("button", { name: "完成", exact: true })
        .click();
      if (valid) await expect(sheet).toHaveCount(0);
    }
    let referenceLayout;
    async function geometry() {
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute("inputmode", "none");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        colorScheme,
      );
      await expect(sheet).toHaveCSS("border-bottom-left-radius", "0px");
      await expect(sheet).toHaveCSS("border-top-left-radius", "29px");
      const layout = await sheet.evaluate((el) => {
        const rect = (node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, y, width, height];
        };
        return [
          ...el.querySelectorAll(
            ".field-bar button, .amount-display input, .rule-pad button",
          ),
        ].map(rect);
      });
      if (referenceLayout) assert.deepEqual(layout, referenceLayout);
      else referenceLayout = layout;
      const rect = await sheet.boundingBox();
      assert.equal(rect.height, 392);
      assert.equal(rect.width, Math.min(width, 520));
      assert.equal(rect.y + rect.height, height);
      assert.equal(rect.x, (width - rect.width) / 2);
      const key = await sheet.locator(".equals").boundingBox();
      assert.ok(key.y + key.height <= height - 34 && key.height >= 88);
      await expect(sheet.locator(".equals")).toHaveCSS(
        "background-color",
        "rgb(255, 189, 30)",
      );
    }
    async function cancel(trigger) {
      await page.goBack();
      await expect(sheet).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }

    await go("assets");
    await button("合成钱包详情").click();
    await button("调整余额").click();
    await button("金额计算器").click();
    await field.fill("-12.34");
    await done();
    await expect(page.locator('form input[inputmode="decimal"]')).toHaveValue(
      "-12.34",
    );
    await page
      .locator(".editor-bar")
      .getByRole("button", { name: "返回" })
      .click();
    await button("添加账户").click();
    await button("贷款").click();
    const limit = page.locator("label").filter({ hasText: "信用额度" });
    await limit.getByRole("button").click();
    await field.fill("100+50");
    await done();
    await expect(limit.locator("input")).toHaveValue("150.00");
    await page
      .locator(".editor-bar")
      .getByRole("button", { name: "返回" })
      .click();
    await button("储蓄卡").click();
    await page.getByRole("searchbox").fill("中国银行");
    await page
      .locator(".bank-section")
      .filter({ has: page.getByRole("heading", { name: "常用银行" }) })
      .getByRole("button", { name: "中国银行", exact: true })
      .click();
    const balance = button(/^账户余额/);
    await balance.tap();
    await geometry();
    await expect(field).toHaveCSS("outline-style", "none");
    await field.pressSequentially("-1.25+0.25");
    await expect(field).toHaveCSS("outline-style", "solid");
    await done();
    await expect(balance).toContainText("-1.00");
    await balance.click();
    await clear();
    await cancel(balance);
    await expect(balance).toContainText("-1.00");
    await button(/^账户币种/).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /JPY [(]/ })
      .click();
    await balance.click();
    await field.fill("3/2");
    await done(false);
    await expect(sheet.getByRole("alert")).toContainText("整数");
    await page.keyboard.press("Escape");
    await expect(balance).toBeFocused();
    if (width === 393) {
      await page.setViewportSize({ width: 393, height: 300 });
      await balance.click();
      await clear();
      await field.press("2");
      await done();
      await expect(balance).toContainText("2.00");
      await page.setViewportSize({ width, height });
    }

    await go("rules");
    await button("新增周期").click();
    const recurring = button("账单金额");
    await recurring.click();
    await geometry();
    await field.fill("1/0");
    await done(false);
    await expect(sheet.getByRole("alert")).toHaveText("除数不能为零");
    await clear();
    for (const key of ["1", "+", "3", "删除", "2", "×", "3"]) {
      await sheet
        .locator(".rule-pad")
        .getByRole("button", { name: key, exact: true })
        .click();
    }
    await field.press("Enter");
    await expect(recurring).toContainText("7.00");

    const parent = page.getByRole("dialog", { name: "新增周期入账" });
    await expect(parent).toBeVisible();
    await recurring.click();
    await field.fill("9999999999999");
    await done(false);
    await expect(sheet.getByRole("alert")).toBeVisible();
    await sheet.getByRole("button", { name: "关闭" }).click();
    await expect(recurring).toContainText("7.00");
    assert.equal(writes.length, 0);
    await parent.getByRole("button", { name: "返回" }).click();
    await expect(parent).toHaveCount(0);
    await button("新增周期").click();
    await button("执行次数").click();
    await button("填写限制次数").click();
    const count = page.getByLabel("剩余执行次数");
    await expect(count).toHaveAttribute("inputmode", "numeric");
    await expect(sheet).toHaveCount(0);
    await count.fill("3");
    await button("确定").click();
    await expect(count).toBeHidden();

    await go("installments");
    await button("添加").click();
    for (const label of ["分期本金", "利息总额"]) {
      const trigger = button(new RegExp("^" + label));
      await trigger.click();
      await geometry();
      await field.fill("2.50");
      await done();
      await expect(trigger).toContainText("2.50");
    }
    await button(/^分期总期数/).click();
    const terms = page.getByRole("spinbutton", { name: "分期总期数" });
    await expect(terms).toHaveAttribute("max", "600");
    await expect(sheet).toHaveCount(0);
    await terms.fill("36");
    await terms.press("Enter");
    await expect(terms).toBeHidden();

    await go("calendar");
    const row = page.locator('.swipe-row[data-event-id="20"]');
    await row.locator(".row").click();
    await expect(page.getByRole("dialog", { name: "账单详情" })).toBeVisible();
    await page.getByRole("dialog", {name: "账单详情"}).getByRole("button", {name: "退款", exact: true}).click();
    await button("金额计算器").click();
    await field.fill("4+6");
    await done();
    await expect(page.locator(".refund-fields input[type=number]")).toHaveValue(
      "10.00",
    );
    await page
      .locator(".editor-bar")
      .getByRole("button", { name: "返回" })
      .click();
    await page
      .locator(".topline")
      .getByRole("button", { name: "记一笔", exact: true })
      .click();
    const embedded = page.locator(".entry-pad");
    for (const key of ["1", "+", "2"])
      await embedded.getByRole("button", { name: key, exact: true }).click();
    const bill = page.getByRole("textbox", { name: "金额", exact: true });
    await expect(bill).toHaveValue("1+2");
    const currencyOpener = button("记账币种");
    await currencyOpener.click();
    const currencyDialog = page.getByRole("dialog", { name: "选择货币", exact: true });
    await currencyDialog.getByRole("button", { name: /\bUSD\b/ }).click();
    await expect(currencyOpener).toBeFocused();
    const fx = page.locator(".entry-fx .amount-calculator");
    await fx.click();
    await field.fill("99");
    await cancel(fx);
    await expect(page.locator(".entry-fx input")).not.toHaveValue("99");
    await fx.click();
    await field.fill("1/1024");
    await done();
    await expect(page.locator(".entry-fx input")).toHaveValue("0.0009765625");
    await expect(bill).toHaveValue("1+2");
    assert.equal(writes.length, 0);

    await go("savings");
    await button("定额存钱法").click();
    const accumulation = page.locator("label").filter({ hasText: "已有积累" });
    const initial =
      width < 768 ? button(/^起始金额/) : accumulation.getByRole("button");
    await initial.click();
    await field.fill("2.01");
    await done();
    if (width < 768) await expect(initial).toContainText("2.01");
    else await expect(accumulation.locator("input")).toHaveValue("2.01");

    await go("mortgages");
    await button("新增房贷").click();
    const percent = page
      .locator("label")
      .filter({ hasText: "年利率" })
      .getByRole("button");
    await percent.click();
    await field.fill("100.1");
    await done(false);
    await expect(sheet.getByRole("alert")).toContainText("100");
    await field.fill("1/256");
    await done();
    await expect(
      page.locator("label").filter({ hasText: "年利率" }).locator("input"),
    ).toHaveValue("0.00390625");

    await go("currencySettings");
    await page.locator(".fx-item").filter({ hasText: "USD" }).click();
    await button("金额计算器").click();
    await field.fill("0.1234567891");
    await done();
    await expect(page.getByLabel("汇率", { exact: true })).toHaveValue(
      "0.1234567891",
    );

    await go("claims");
    await page.getByLabel("选择合成车费").check();
    await button("修改报销").click();
    await button("修改金额").click();
    await button("金额计算器").click();
    await field.fill("12.34");
    await done();
    await expect(page.getByLabel("报销金额", { exact: true })).toHaveValue(
      "12.34",
    );
    assert.equal(writes.length, 0);

    await go("budgetManage");
    const budget = button("编辑总预算");
    await budget.click();
    await geometry();
    await clear();
    await cancel(budget);
    assert.equal(writes.length, 0);
    await budget.click();
    await clear();
    await page.keyboard.type("8+2");
    await done();
    await expect(budget).toContainText("10.00");
    assert.deepEqual(
      writes.map((w) => [w.action, w.data.path, w.data.amount]),
      [["manageBudget", "", "10.00"]],
    );
    await budget.click();
    await clear();
    await done();
    await expect(budget).toContainText("未设置");
    assert.equal(writes.length, 2);
    assert.equal(writes[1].data.amount, null);
    await budget.click();
    await field.press("0");
    rejectBudget = true;
    await done(false);
    await expect(sheet.getByRole("alert")).toHaveText("合成版本冲突");
    await expect(field).toHaveValue("0");
    await done();
    await expect(budget).toContainText("0.00");
    assert.deepEqual(
      writes.slice(2).map((w) => w.data.amount),
      ["0.00", "0.00"],
    );
    await go("rules");
    await button("新增周期").click();
    await recurring.click();
    await expect(field).toBeFocused();
    await page.evaluate(() => history.go(-2));
    await expect(budget).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(parent).toHaveCount(0);
    assert.equal(writes.length, 4);
    assert.deepEqual(failures, []);
    await context.close();
    console.log("PASS", width, height, colorScheme);
  }
} finally {
  await browser.close();
}
