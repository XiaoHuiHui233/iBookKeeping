import { chromium, expect } from "@playwright/test";
import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";

const dist = await realpath("dist");
const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  for (const [width, height, colorScheme] of [
    [393, 852, "dark"],
    [1024, 768, "light"],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme,
      deviceScaleFactor: 3,
      hasTouch: true,
    });
    const prefs = { loans: colorScheme === "light" };
    const client = await page.context().newCDPSession(page);
    const bottom = width === 393 ? 34 : 0;
    await client.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom } });
    const accounts = ["Alpha", "Beta"].map((name, i) => ({
      id: i + 1,
      name,
      currency: "USD",
      kind: "信贷",
      subtype: "信用卡",
      accountDisplay: { bank: i ? "工商银行" : "中国银行" },
      visible: true,
    }));
    let version = 0;
    const events = [];
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.hostname, "fixture.test");
      if (!url.pathname.startsWith("/api/")) {
        const path =
          url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
        const candidate = resolve(dist, path);
        assert.ok(candidate.startsWith(dist + sep));
        const file = await realpath(candidate);
        assert.ok(file.startsWith(dist + sep));
        return route.fulfill({ path: file });
      }
      const operation = url.pathname.split("/").pop();
      if (operation === "write") {
        const { action, data } = route.request().postDataJSON();
        assert.equal(action, "assetPreferences");
        assert.equal(data.owner, 7);
        assert.equal(data.book, 1);
        version++;
        Object.assign(prefs, data.changes);
      }
      const responses = {
        session: { user: "sample", profileId: 7 },
        "state-version": { version: String(version) },
        state: {
          books: [{ id: 1, name: "Sample" }],
          accounts,
          accountPresentationGroups: [[1, 2]],
          events,
          settings: { assetBooks: { 1: prefs } },
        },
        credit: { 1: { available: 12345 } },
      };
      await route.fulfill({ json: responses[operation] || {} });
    });
    await page.goto("http://fixture.test/#valuation");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const enabled = page.getByRole("switch", { name: "开启资产" });
    await expect(enabled).toBeChecked({ timeout: 2500 });
    const header = page.locator(".asset-home header");
    const card = page.locator(".asset-home .card");
    expect(await card.count()).toBe(11);
    const nav = await header.boundingBox(),
      top = await card.first().boundingBox();
    expect(top.y - nav.y - nav.height).toBe(15);
    expect(top.height).toBe(52);
    expect((await card.nth(1).boundingBox()).height).toBe(65);
    expect((await enabled.boundingBox()).width).toBe(63);
    if (width === 393) {
      expect(top.x).toBe(16);
      expect((await card.first().locator(".setting > span").boundingBox()).x).toBe(36);
      expect(await enabled.boundingBox()).toMatchObject({ x: 296, height: 28 });
    }
    await expect(page.getByRole("button", { name: "打开设置" })).toHaveCount(0);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await page
      .getByRole("switch", { name: "账户可选择归属账本" })
      .scrollIntoViewIfNeeded();
    expect((await header.boundingBox()).y).toBe(nav.y);
    expect(
      await page
        .locator(".asset-home")
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe(colorScheme === "dark" ? "rgb(17, 17, 17)" : "rgb(244, 244, 244)");
    if (colorScheme === "dark") {
      await expect(enabled).toHaveCSS("background-color", "rgb(47, 209, 89)");
      await expect(header.getByRole("button")).toHaveCSS("background-color", "rgb(48, 48, 48)");
    }
    const thumb = await enabled.evaluate(el => {
      const style = getComputedStyle(el, "::before");
      return [style.width, style.height, style.backgroundColor];
    });
    expect(thumb).toEqual(["39px", "24px", "rgb(255, 255, 255)"]);
    await page.locator(".asset-home").evaluate(el => el.scrollTop = el.scrollHeight);
    const last = await card.last().boundingBox();
    expect(height - last.y - last.height).toBe(24 + bottom);
    await enabled.tap();
    await expect(button("记账账户排序")).toBeDisabled();
    await enabled.tap();
    await button("记账账户排序").tap();
    const bounds = await page.locator(".sorting").boundingBox();
    expect(bounds).toEqual({ x: 0, y: 0, width, height });
    await expect(page.getByText(/可用额度.*123.45/)).toBeVisible();
    const handles = page.getByRole("button", { name: /拖动排序/ });
    expect(
      (await page.locator(".sorting .account").first().boundingBox()).height,
    ).toBe(65);
    await handles.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => prefs.accountOrder).toEqual([2, 1]);
    await expect(handles.first()).toHaveAccessibleName(/Beta/);
    await expect(handles.first()).toBeEnabled();
    const first = await handles.first().boundingBox(),
      second = await handles.nth(1).boundingBox();
    for (const [type, b] of [
      ["touchStart", first],
      ["touchMove", second],
      ["touchEnd", null],
    ])
      await client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: b ? [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] : [],
      });
    await expect.poll(() => prefs.accountOrder).toEqual([1, 2]);
    await page.keyboard.press("Escape");
    await expect(button("记账账户排序")).toBeFocused();
    await button("资产分组排序").tap();
    await expect(page.getByRole("heading", { name: "分组排序" })).toBeVisible();
    expect(
      (await page.locator(".sorting .group").first().boundingBox()).height,
    ).toBe(50);
    await expect(page.locator(".group")).toHaveCount(prefs.loans ? 6 : 4);
    const reset = button("重置分组排序");
    await expect(reset).toHaveCSS("opacity", "0");
    await reset.focus();
    await expect(reset).toHaveCSS("opacity", "1");
    await handles.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => prefs.groups?.length).toBe(6);
    await expect(handles.first()).toBeEnabled();
    expect(prefs.groups).toEqual(["信用账户", "资金账户", "充值账户", "理财账户", "应收账户", "应付账户"]);
    await reset.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => prefs.groups[0]).toBe("资金账户");
    await expect(handles.first()).toBeEnabled();
    await page.goBack();
    await expect(button("资产分组排序")).toBeFocused();
    for (const [label, key, name] of [
      ["优先收入账户", "income", "Alpha"],
      ["优先支出账户", "expense", "Beta"],
    ]) {
      await button(label).tap();
      const sheet = page.getByRole("dialog");
      expect((await sheet.boundingBox()).height).toBeCloseTo(height * 0.75, 0);
      if (colorScheme === "dark")
        await expect(page.getByRole("searchbox")).toHaveCSS("background-color", "rgb(38, 38, 38)");
      const row = await sheet.locator(".account").first().boundingBox();
      expect(row.y - (await sheet.boundingBox()).y).toBe(120);
      expect(row.height).toBe(65);
      await page.getByRole("searchbox").fill(name);
      await expect(sheet.locator(".account img")).toHaveAttribute("src", "/account-logos/art/bank-" + (name === "Alpha" ? "boc" : "icbc") + ".svg");
      await sheet.getByRole("button", { name: new RegExp(name) }).tap();
      await expect.poll(() => prefs[key]).toBe(name === "Alpha" ? 1 : 2);
    }
    await button("优先支出账户").tap();
    await expect(page.getByRole("button", { name: /Beta/, pressed: true })).toBeVisible();
    await button("不设置").tap();
    await expect.poll(() => prefs.expense).toBe(null);
    await button("优先收入账户").tap();
    await expect(page.getByRole("button", { name: /Alpha/, pressed: true })).toBeVisible();
    const beforeCancel = version;
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    assert.equal(version, beforeCancel);
    assert.equal(prefs.income, 1);
    await page.goto("http://fixture.test/#valuation/unexpected");
    await expect(page).toHaveURL(/#valuation$/);
    await expect(enabled).toBeVisible();
    assert.equal(version, beforeCancel);
    accounts[0].name = accounts[1].name = "Sample";
    accounts[1].currency = "CNY";
    delete accounts[0].subtype;
    delete accounts[0].accountDisplay;
    accounts[0].importedBadge = { type: "bank", label: "中国银行" };
    accounts[0].included = accounts[1].included = true;
    accounts.push({ ...accounts[0], id: 3 }, { ...accounts[0], id: 4, currency: "CNY" });
    for (const [id, amount] of [[1, 1234], [2, 5678], [3, 111], [4, 223]]) {
      events.push({ id: id + 10, book: 1, kind: "opening", date: "2020-01-01", category: "期初",
        currency: accounts[id - 1].currency, postings: [[id, amount]], tags: [], note: "" });
    }
    version++;
    await page.goto("http://fixture.test/#assets");
    await page.reload();
    const rows = page.locator(".asset-account-group .row");
    await expect(rows).toHaveCount(3);
    const singles = rows.filter({ has: button("Sample详情") });
    await expect(singles).toHaveCount(2);
    if (width === 393) {
      await expect(singles.locator(".asset-row-balance")).toHaveText(["USD 1.11", "¥ 2.23"]);
    } else {
      await expect(singles.getByRole("button", { name: "USD 1.11 ›", exact: true })).toBeVisible();
      await expect(singles.getByRole("button", { name: "CNY 2.23 ›", exact: true })).toBeVisible();
    }
    await expect(rows.first().locator(width === 393 ? ".asset-row-name" : "strong")).toHaveText("Sample");
    await expect(rows.first().locator(".account-badge")).toHaveCount(1);
    await expect(page.locator(width === 393 ? ".asset-group-total" : ".asset-account-group h2 small")).toHaveText(
      (width === 393 ? "" : "纳入小计 ") + "USD 13.45 · CNY 59.01",
    );
    await expect(rows.first().locator(".account-badge img")).toHaveAttribute("src", "/account-logos/art/bank-boc.svg");
    for (const code of ["USD", "CNY"]) {
      const currencyButton = rows.first().getByRole("button", { name: "Sample " + code + "详情" });
      await expect(currencyButton).toContainText(code === "USD" ? "12.34" : "56.78");
      await currencyButton.click();
      await expect(page.locator(".account-flow .hero")).toContainText("当前余额 · " + code);
      await expect(page.locator(".account-flow").getByText("调整余额")).toBeVisible();
      if (width === 393) await button("返回资产").click();
    }
    await page.close();
  }
} finally {
  await browser.close();
}
