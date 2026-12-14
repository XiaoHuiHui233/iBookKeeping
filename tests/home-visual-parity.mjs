import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";

const dist = resolve(process.env.MOBILE_UI_DIST || "dist");

const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const [width, height, top, colorScheme] of [
    [393, 852, 59, "dark"],
    [320, 568, 0, "light"],
    [393, 852, 47, "light"],
    [744, 1133, 0, "light"],
    [1194, 830, 24, "light"],
    [1194, 830, 24, "dark"],
    [1194, 560, 24, "dark"],
  ]) {
    if (
      process.env.MOBILE_UI_WIDTH &&
      width !== Number(process.env.MOBILE_UI_WIDTH)
    )
      continue;
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: true,
      isMobile: width <= 430,
      locale: "zh-CN",
      colorScheme,
      serviceWorkers: "block",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(5000);
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top, bottom: top === 24 ? 20 : top ? 34 : 0 },
    });
    const unexpectedRequests = [];

    const settings = { claims: true, statistics: { customRange: true } };
    const state = {
      settings, books: [{ id: 1, name: "合成账本" }],
      accounts: ["现金","现金","借入","借出"].map((kind,index) => ({ id:index+1, name:"合成账户"+(index+1),
        kind, currency: "CNY", visible: true, included: true, balance: 0 })),
      claims: [{event: 1, remaining: 100}],
      events: [{ id: 1, kind: "expense", book: 1, currency: "CNY", category: "其他",
        date: "2026-01-01", time: "12:00", expense: 100, income: 0, tags: [], postings: [] }],
    };
    const fixtures = {
      session: {user: "sample", profileId: 7}, "state-version": {version: "1"}, state,
      "books/1/month": {days: {}, rows: [], expense: 100, budget: 2000, budgetExpense: 100},
      "books/1/reimbursements": { rows: [] },
      assetSummary: {balances:{3:-1234,4:5678}}, credit: {},
      report: {start: "2026-01-01", end: "2026-01-31", currency: "CNY",
        scope: {books: [1], tags: [], accounts: []}, matched: 1, expense: 100, income: 0,
        days: [{date:"2026-01-01", expense:100, income:0, surplus:-100, assets:0, debt:0, net:0}],
        previousExpense: 0, receipts: 0, components: {discount:0,fee:0,refund:0,refundIncome:0}},
    };
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const key = url.pathname.replace(/^\/api\/v1\//, "");
      const method = ["assetSummary", "credit", "report"].includes(key) ? "POST" : "GET";
      if (route.request().method() === method && url.origin === "https://fixture.test" && Object.hasOwn(fixtures, key))
        return route.fulfill({json: fixtures[key]});
      if (url.origin === "https://fixture.test" && route.request().method() === "GET" &&
          !url.pathname.startsWith("/api/")) {
        const file = resolve(dist, decodeURIComponent(url.pathname.slice(1)) || "index.html");
        if (file.startsWith(dist + sep)) return route.fulfill({path: file});
      }
      unexpectedRequests.push(route.request().method() + " " + url.pathname);
      return route.abort();
    });
    const tablet = width === 1194;
    if (width === 320) {
      await page.addInitScript(() => {
        localStorage.setItem("ibook.personalization.7", JSON.stringify({ homeButtonStyle: "inline" }));
      });
    }
    await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
    await page.goto("https://fixture.test/#books");
    const appliedInsets = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.cssText = "padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)";
      document.body.append(probe);
      const style = getComputedStyle(probe);
      const result = [parseFloat(style.paddingTop), parseFloat(style.paddingBottom)];
      probe.remove();
      return result;
    });
    assert.deepEqual(appliedInsets, [top, tablet ? 20 : top ? 34 : 0]);
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    const nav = page.locator(tablet ? ".ipad-rail" : ".bottom-tabs");
    const box = async (selector) => {
      const el = page.locator(selector).first();
      await expect(el).toBeVisible();
      return el.boundingBox();
    };
    const near = (actual, target, tolerance) =>
      assert.ok(Math.abs(actual - target) <= tolerance, actual + " versus " + target);
    const labels = ["账本", "资产", "存钱", "统计"];
    const tabs = nav.getByRole("button").filter({ hasText: /^(账本|资产|存钱|统计)$/ });
    await expect(tabs).toHaveText(labels);
    for (const [index, route] of ["books", "assets", "savings", "reports"].entries()) {
      await nav.getByRole("button", {name: labels[index], exact: true}).tap();
      await expect(nav.locator("[aria-current=page]")).toHaveText(labels[index]);
      const main = page.locator("main.page." + route);
      await expect(main).toBeVisible();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.equal(await page.evaluate(() => scrollY), 0);
      if (width === 393 || (tablet && height === 830)) {
        const surface = await box(({books: tablet ? ".metric-cards article" : ".ledger-summary", assets: ".assets .hero",
          savings: ".methods button", reports: ".report-column section"})[route]);
        const pageColor = colorScheme === "dark" ? [17,17,17] : tablet ? [244,244,244] : [243,243,245];
        const cardValue = colorScheme === "dark" ? 28 : 255;
        const points = [];
        const colors = [];
        // Sample the outer gutter and the card's unprinted padding in CSS pixels.
        for (const offset of [-1,0,1]) {
          points.push([tablet ? surface.x-6 : 3,240+offset],
            route === "reports" ? [surface.x + surface.width/2 + offset, surface.y + 5] :
              [surface.x+surface.width-8+offset,surface.y+(tablet ? 34 : surface.height/2)]);
          colors.push(pageColor,Array(3).fill(cardValue));
        }
        if (!tablet && route === "reports") {
          const track = await box(".controls .segments");
          const active = await box(".controls [aria-pressed=true]");
          points.push([track.x+track.width/2,track.y+1], [active.x+7,active.y+active.height/2]);
          colors.push(...(colorScheme === "dark" ? [[41,40,45], [80,79,84]] : [[240,241,244], [18,107,196]]));
        }
        const data = (await page.screenshot({scale:"css", animations:"disabled"})).toString("base64");
        const pixels = await page.evaluate(async ({data, points}) => {
          const img = new Image();
          img.src = "data:image/png;base64," + data;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img,0,0);
          return points.map(([x,y]) => Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
        }, {data, points});
        assert.deepEqual(pixels, colors, route + " flat pixels");
      }
      if (tablet) near((await box(".topline")).height, 72, 3);
      if (width === 320 && route === "books") {
        await nav.getByRole("button", { name: "记一笔" }).tap();
        await page.getByRole("dialog").getByRole("button", { name: "返回", exact: true }).tap();
      }
      if (width === 393) {
        near((await box(".topline .avatar")).y, route === "assets" ? top : 59, 5);
        near((await box(".bottom-tabs")).y, 771, 5);
        await expect(main.locator(":scope > h1")).toHaveCSS("font-size", "28px");
        if (route === "books") {
          const amount = main.locator('.summary-panel[data-position="0"] strong');
          assert.equal(await amount.evaluate(el => getComputedStyle(el).transform), "none", "preserve headline glyph proportions");
        }
        if (route === "books") {
          const summary = main.locator(".ledger-summary");
          const list = main.locator(".day-group .transaction-list");
          const measurements = [];
          async function settled(metric) {
            await expect(summary).toHaveAttribute("data-metric", metric);
            const panel = summary.locator(`[data-card="${metric}"]`);
            await expect(panel).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
          }
          async function measure(metric) {
            await settled(metric);
            await expect(list).toHaveCount(1);
            await expect(list).toBeVisible();
            const card = await summary.boundingBox();
            const listTop = (await list.boundingBox()).y;
            near(card.y, 205, 4);
            near(card.height, 136, 4);
            near(listTop, 386, 6);
            measurements.push({ metric, height: card.height, listTop });
            return card;
          }
          const frame = await measure("收支");
          const y = frame.y + frame.height / 2;
          for (const [type,x] of [["touchStart",260],["touchMove",210],["touchMove",150],["touchEnd",150]])
            await client.send("Input.dispatchTouchEvent", {type, touchPoints:type==="touchEnd" ? [] : [{x,y}]});
          await measure("预算");
          await summary.press("ArrowRight");
          await measure("报销");
          for (const measurement of measurements.slice(1)) {
            near(measurement.height, frame.height, 1);
            near(measurement.listTop, measurements[0].listTop, 1);
          }
          console.log(colorScheme, measurements);
          await summary.press("ArrowLeft");
          await settled("预算");
          await summary.press("ArrowLeft");
          await settled("收支");
          await summary.press("ArrowRight");
          await settled("预算");
          await summary.press("ArrowRight");
          await settled("报销");
          await summary.getByRole("button", { name: "报销管理" }).tap();
          await expect(page).toHaveURL(/#claims$/);
          await page.locator("main.claims").getByRole("button", { name: "返回", exact: true }).tap();
          await expect(page).toHaveURL(/#books$/);
          await expect(main.locator("h1")).toBeFocused();
          const entry = main.getByRole("button", { name: "记一笔", exact: true });
          const fab = await entry.boundingBox();
          near(fab.x, 313, 2);
          near(fab.y, 689, 2);
          near(fab.width, 60, 1);
          near(fab.height, 60, 1);
          await expect(entry).toHaveCSS("background-color", "rgb(255, 188, 32)");
          await entry.tap();
          await expect(page.getByRole("dialog").locator(".entry-money input")).toHaveCSS("transform", "none");
          await page.getByRole("dialog").getByRole("button", { name: "返回", exact: true }).tap();
        }
      }
      if (route === "books" && tablet) {
        await expect(main.locator(".metric-cards article")).toHaveCount(4);
        near((await box(".metric-cards article")).height,140,5);
        near((await box(".home-report .report-column section")).y,239,6);
        await expect(main.locator(".day-pane")).toBeVisible();
        const entry = main.locator(".ipad-fab");
        await expect(entry).toBeInViewport({ ratio: 1 });
        const fab = await entry.boundingBox();
        near(fab.x, 1113, 2);
        near(fab.width, 62, 1);
        near(fab.height, 62, 1);
        if (height === 830) near(fab.y, 723, 2);
        await expect(entry).toHaveCSS("background-color", "rgb(255, 188, 32)");
        await entry.tap();
        await page.getByRole("dialog").getByRole("button", { name: "返回", exact: true }).tap();
      }
      if (route === "assets") {
        const hero = await box(".ipad-pane .hero");
        if (tablet || width === 393) {
          near(hero.y, tablet ? 85 : 116 + top, 4);
          near(hero.height, tablet ? 120 : 126, 5);
        }
        const addAccount = main.getByRole("button", {name:"添加账户", exact:true});
        await expect(addAccount).toBeInViewport({ratio: 1});
        await addAccount.tap({trial: true});
        const loans = main.locator(".hero + .loans");
        for (const kind of ["借入","借出"]) {
          const toggle = loans.getByRole("button", {name:kind+"管理", exact:true});
          await expect(toggle).toContainText("总"+kind);
          await expect(toggle).toContainText(kind==="借入" ? "12.34" : "56.78");
          await toggle.tap();
          if (width <= 600) {
            const panel = page.locator("main.loan-management");
            await expect(panel.getByRole("button", { name: kind, exact:true })).toHaveAttribute("aria-pressed","true");
            await expect(panel.getByRole("button", { name:"新增"+kind+"账户" })).toBeVisible();
            await panel.getByRole("button", { name:"返回", exact:true }).tap();
            await expect(main).toBeVisible();
            continue;
          }
          await expect(toggle).toHaveAttribute("aria-expanded","true");
          await expect(main.getByRole("button",{name:"新增"+kind+"账户"})).toBeVisible();
          await toggle.tap();
          await expect(toggle).toHaveAttribute("aria-expanded","false");
        }
        if (tablet || width === 393) {
          const tile = await loans.locator("button").first().boundingBox();
          near(tile.y, tablet ? 221 : 251 + top, 5);
          near(tile.height, tablet ? 57 : 55, 3);
          if (!tablet) near(tile.width,173.5,2);
        }
        const divider = main.locator(width <= 600 ? ".mobile-asset-swipe + .mobile-asset-swipe .row" : ".asset-account-group .row + .row");
        await expect(divider).toHaveCount(1);
        if (width <= 600) {
          await expect(divider).toHaveCSS("border-top-width", "0px");
          assert.equal(await divider.evaluate(el => getComputedStyle(el, "::before").backgroundColor),
            colorScheme === "dark" ? "rgb(43, 43, 43)" : "rgb(222, 223, 228)");
        } else {
          await expect(divider).toHaveCSS("border-top-width", "1px");
          await expect(divider).toHaveCSS("border-top-style", "solid");
          await expect(divider).toHaveCSS("border-top-color",
            colorScheme === "dark" ? "rgb(41, 41, 41)" : "rgb(222, 223, 228)");
        }
        const firstRows = main.locator(width <= 600 ? ".asset-row-list > .mobile-asset-swipe:first-child .row" : ".asset-account-group > h2 + .row");
        await expect(firstRows).toHaveCount(3);
        for (const row of await firstRows.all()) await expect(row).toHaveCSS("border-top-width", "0px");
        if (tablet) {
          const left = await box(".ipad-pane");
          near(left.x + left.width, 638, 5);
          await expect(main.locator(".choose-empty")).toBeVisible();
          await main.locator(".account-name").first().tap();
          const selected = await box(".account-flow .hero");
          near(selected.y, hero.y, 2);
          near(selected.x, 655, 5);
          near(selected.height,139,5);
        }
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      }
      if (route === "savings") {
        if (width === 393) {
          const empty = await box(".savings .empty");
          near(empty.y + empty.height / 2, 450, 6);
        }
        if (tablet) {
          await expect(main.locator(".savings-empty")).toBeVisible();
          await expect(main.locator(".choose-empty")).toBeVisible();
          const pane = await box(".savings .ipad-pane");
          near(pane.x+pane.width,582,4);
        }
        const methods = main.locator(".methods button");
        await expect(methods).toHaveCount(4);
        if (tablet || width === 393) {
          const first = await methods.first().boundingBox();
          near(first.y, tablet ? 85 : 176, 4);
          near(first.height, tablet ? 52 : 55, 4);
        }
        for (const method of await methods.all()) {
          await method.tap();
          const form = page.getByRole("dialog").filter({has:page.getByPlaceholder("计划名称",{exact:true})});
          await form.getByRole("button", { name: "返回", exact: true }).tap();
        }
      }
      if (route === "reports" && !tablet) {
        const rail = main.locator(".controls .segments");
        if (width === 393) {
          const frame = await rail.boundingBox();
          near(frame.y, 176, 4);
          near(frame.width, 355, 4);
        }
        if (width === 393) {
          near((await box(".report-column section")).y, 273, 6);
          near((await box(".donut")).height, 190, 5);
        }
        if (width === 393) near((await box("#report-header-filter .filter")).width,60,3);
        for (const name of ["收支统计","报销统计","流转统计"]) {
          const group = main.locator(".report-column section").filter({has: page.getByRole("heading",{name,exact:true})});
          await expect(group.locator(".metric-grid")).toBeVisible();
          if (width === 393) {
            for (const tile of await group.locator(".metric-grid > *").all())
              near((await tile.boundingBox()).height, 53, 3);
          }
          if (colorScheme === "dark") {
            await expect(group).toHaveCSS("background-color","rgb(28, 28, 28)");
            await expect(group.locator(".metric-grid > *").first()).toHaveCSS("background-color","rgb(33, 33, 33)");
          }
        }
        await rail.getByRole("button", { name: "自定义", exact: true }).tap();
        await expect(main.locator(".range-fields input[type=date]")).toHaveCount(2);
        await rail.getByRole("button", { name: "年", exact: true }).tap();
        await main.getByRole("button", { name: "上期", exact: true }).tap();
        await main.getByRole("button", { name: "下期", exact: true }).tap();
        await expect(rail.locator("[aria-pressed=true]")).toHaveText("年");
        await main.locator(".topline").getByRole("button", { name: "筛选" }).tap();
        const sheet = page.getByRole("dialog", { name: "统计筛选" });
        await expect(sheet.getByRole("heading", {name:"统计筛选"})).toBeVisible();
        await sheet.getByRole("button", { name: "关闭" }).tap();
      }
      if (route === "reports" && tablet) {
        near((await box(".reports .controls")).y, 85, 4);
        near((await box(".report-column section")).y, 146, 6);
        const columns = main.locator(".report-column");
        await expect(columns).toHaveCount(3);
        await expect(columns.nth(0).locator("h2")).toHaveText([/分类详情/, /账单汇总/]);
        await expect(columns.nth(1).locator("h2")).toHaveText(["收支统计", "支出统计图"]);
        await expect(columns.nth(2).locator("h2")).toHaveText(["报销统计", "流转统计", "净资产趋势图"]);
        await columns.nth(2).getByRole("button",{name:/待报销/}).tap();
        await page.getByRole("dialog",{name:"待报销"}).getByRole("button",{name:"关闭"}).tap();
        settings.statistics.order = ["assets","category","summary","balance","spending","claims","flow"];
        settings.statistics.visible = {claims:false};
        await page.reload();
        await expect(columns.nth(0).locator("h2")).toHaveText(["净资产趋势图", /分类详情/]);
        await expect(columns.nth(1).locator("h2")).toHaveText([/账单汇总/, "收支统计"]);
        await expect(columns.nth(2).locator("h2")).toHaveText(["支出统计图", "流转统计"]);
      }
    }
    if (!tablet) {
      await page.locator(".topline").getByRole("button", { name: "打开设置" }).tap();
      await expect(page.locator("main.settings")).toBeVisible();
      await expect(page.locator("#app:has(> main.home-page), .bottom-tabs")).toHaveCount(0);
    }
    settings.assetBooks = {1: tablet ? {enabled:false} : {loans:false}};
    await page.goto("https://fixture.test/#assets");
    await page.reload();
    await expect(page.locator(".asset-account-group").first()).toBeVisible();
    await expect(page.locator(".loans")).toHaveCount(0);
    assert.deepEqual(unexpectedRequests, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
