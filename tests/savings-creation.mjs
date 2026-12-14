import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

if (process.argv.includes("--icons-unit")) {
  globalThis.window = { location: { pathname: "/" } };
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { savingSymbol, archiveCards } = await server.ssrLoadModule("/ui/savingTitles.ts");
    const plan = { kind: "fixed", start: "2024-01-31", end: "2024-05-31",
      parameters: { count: 3, period: "month", amount: "2.00" },
      checks: [{ date: "2024-02-29", amount: 200 }] };
    assert.deepEqual(archiveCards(plan).map(c => [c.date, !!c.check]), [
      ["2024-01-31", false], ["2024-02-29", true], ["2024-03-31", false]]);
    for (const [kind, count, lastAmount] of [["52-week", 52, 2750], ["365-day", 365, 18400]]) {
      const slots = archiveCards({...plan, kind, parameters:{amount:"2.00", increment:"0.50"}});
      assert.equal(slots.length, count);
      assert.equal(slots.at(-1).amount, lastAmount);
    }
    assert.equal(archiveCards({...plan, parameters:{...plan.parameters,count:1200}}).length,1200);
    const repeated = [plan.checks[0], { ...plan.checks[0], amount: 315 }];
    assert.deepEqual(archiveCards({ ...plan, kind: "flexible", checks: repeated }).map(c => c.check), repeated);
    const icon = "linear:7842-1-1";
    assert.equal(savingSymbol({ icon, iconColor: "#123456" }).icon, icon);
    assert.equal(savingSymbol({ icon, iconColor: "#123456" }).color, "#123456");
    assert.equal(savingSymbol({ icon: "coins" }).icon, "legacy:coins");
    assert.equal(savingSymbol({ icon: "https://invalid.test/img" }), undefined);
    assert.equal(savingSymbol({ icon, iconImage: "data:image/png;base64,AA==" }), undefined);
    console.log("Savings icons, archive schedules and repeated check dates passed.");
  } finally { await server.close(); }
  process.exit(0);
}

const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({
      locale: "zh-CN",
    viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: "block",
  });
  const responses = {
    session: { user: "fixture", profileId: 7 },
    "state-version": { version: "1" },
    state: {
      books: [{ id: 1, name: "Fixture book" }],
      accounts: [{ id: 2, book: 1, name: "Fixture account", currency: "CNY", balance: 0 }],
      savings: [{ id: 3, name: "图标验收计划", kind: "flexible", start: "2025-01-01", end: "2025-02-01",
        currency: "CNY", saved: 0, target: 100, checks: [], parameters: { book: 1, icon: "linear:7842-1-1", iconColor: "#123456" } }], events: [], settings: { savingsEnabled: true },
    },
    month: { rows: [] },
  };
  responses.state.savings.push({ id: 5, archived: true, name: "合成归档", kind: "fixed",
    start: "2024-01-31", end: "2024-04-30", currency: "CNY", saved: 200, target: 600,
    parameters: { book: 1, count: 3, period: "month", amount: "2.00" },
    checks: [{ date: "2024-02-29", amount: 200 }] });
  responses.state.savings.push({ ...responses.state.savings[1], id: 6, name: "归档样本二-" + "archived-savings-plan-".repeat(4) + "2024.png" },
    { ...responses.state.savings[1], id: 7, name: "其他账本样本", parameters: { book: 2 } });
  let editRequests = 0;
  const readOnlyPosts = new Set(["/api/v1/assetSummary", "/api/v1/credit"]);
  const writes = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://fixture.test") return route.abort();
    const op = url.pathname.split("/").pop();
    const allowedPost = request.method() === "POST" && readOnlyPosts.has(url.pathname);
    if (op === "write" && request.postDataJSON()?.action === "editArchivedSaving") {
      const { data } = request.postDataJSON();
      assert.deepEqual(data, { owner: 7, book: 1, id: 5, changes: { name: "合成新名称" } });
      responses.state.savings[1].name = data.changes.name;
      editRequests++;
      return route.fulfill({json:{id:data.id}});
    }
    if (op === "write" || (request.method() !== "GET" && !allowedPost)) {
      writes.push([request.method(), url.pathname]);
      return route.fulfill({ status: 405 });
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: responses[op] ?? {} });
    const path = resolve("dist", decodeURIComponent(url.pathname.slice(1)) || "index.html");
    if (!path.startsWith(resolve("dist") + sep)) return route.abort();
    return route.fulfill({ path });
  });

  await page.goto("http://fixture.test/#books");
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  await button(page.locator("nav.bottom-tabs"), "存钱").click();
  await expect(page.getByText("合成归档")).toHaveCount(0);
  await button(page, "更多").click();
  await button(page, "已归档计划").click();
  const row = page.locator(".archive-summary");
  await expect(row).toHaveCount(2);
  await expect(row.nth(0)).toContainText("合成归档");
  await expect(row.nth(1)).toContainText("归档样本二");
  const bounds = await row.first().boundingBox();
  assert.ok(Math.abs(bounds.x - 16) < 2 && Math.abs(bounds.y - 123) < 4 && Math.abs(bounds.height - 190) < 8);
  for (const summary of await row.all()) {
    const title = summary.locator(".archive-title b");
    const nameBox = await title.boundingBox();
    const pillBox = await summary.locator(".archive-pills").boundingBox();
    const dateBox = await summary.locator(".archive-range").boundingBox();
    const tile = await summary.locator(".archive-tile").boundingBox();
    assert.ok(Math.abs((await summary.boundingBox()).height - 190) < 8);
    assert.ok(pillBox.x >= nameBox.x + nameBox.width - 1 && pillBox.y < nameBox.y + nameBox.height);
    assert.ok(Math.abs(dateBox.x - nameBox.x) < 1 && dateBox.y >= nameBox.y + nameBox.height - 1);
    assert.ok(tile.width >= 221 && tile.width <= 255);
  }
  assert.ok(await row.nth(1).locator(".archive-title b").evaluate(el => el.scrollWidth > el.clientWidth));
  await row.first().click();
  await page.reload();
  const cards = page.locator(".archive-slots button");
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) {
    const box = await card.boundingBox();
    const circle = await card.locator("i").boundingBox();
    assert.ok(Math.abs(box.width - 173) < 3 && Math.abs(box.height - 68) < 2);
    assert.ok(Math.abs(circle.width - 20) < 1 && Math.abs(circle.y + circle.height / 2 - box.y - box.height / 2) < 1);
    assert.ok(circle.x >= (await card.locator("b").boundingBox()).x + (await card.locator("b").boundingBox()).width);
  }
  await cards.nth(1).click();
  await expect(page.getByRole("dialog")).toContainText("2024年2月29日");
  await page.keyboard.press("Escape");
  await button(page, "更多").click();
  await button(page, "编辑").click();
  await expect(page.getByRole("textbox", {name:"计划名称"})).toHaveValue("合成归档");
  await page.keyboard.press("Escape");
  await expect(cards).toHaveCount(3);
  await button(page, "添加").click();
  await expect(page.getByRole("dialog")).toContainText("无法补记");
  await button(page, "取消").click();
  await cards.first().click();
  await expect(page.getByRole("dialog")).toContainText("未打卡");
  await page.keyboard.press("Escape");
  assert.equal(editRequests, 0);
  await button(page, "更多").click();
  await button(page, "编辑").click();
  await page.getByRole("textbox", {name:"计划名称"}).fill("合成新名称");
  await button(page, "确认").click();
  await expect(page.getByRole("heading", {name:"合成新名称", exact:true})).toBeVisible();
  assert.equal(editRequests, 1);
  await page.goBack();
  await expect(row).toHaveCount(2);
  await page.keyboard.press("Escape");
  const cardIcon = page.getByRole("heading", { name: "图标验收计划" }).locator(".category-symbol");
  await expect(cardIcon).toHaveCSS("background-color", "rgb(18, 52, 86)");
  await expect(cardIcon.locator(".reference-mask")).toHaveCSS("mask-image", /7842-1-1/);
  for (const [title, field] of [
    ["定额存钱计划", /^计划周期/], ["灵活存钱计划", /^目标金额/],
    ["52周存钱法", /^首期金额/], ["365存钱法", /^首期金额/],
  ]) {
    const method = button(page, title.replace("存钱计划", "存钱法"));
    await method.click();
    const form = page.getByRole("dialog", { name: new RegExp(title) });
    await expect(form.getByRole("heading", { level: 2 })).toContainText(title);
    await expect(form.getByRole("textbox", { name: "计划名称" })).toBeVisible();
    const control = form.getByRole("button", { name: field });
    await expect(control).toBeVisible();
    if (title === "定额存钱计划") {
      const trigger = button(form, "选择计划图标");
      const openPicker = async () => {
        await trigger.click();
        await button(page, "选择系统图标").click();
        return page.getByRole("dialog", { name: "配置图标" });
      };
      const defaultIcon = await trigger.innerHTML();
      const freshPicker = await openPicker();
      const cells = freshPicker.locator(".saving-icon-grid > button");
      await expect(cells.first()).toBeVisible();
      await expect(freshPicker.locator(".saving-icon-grid [aria-pressed=true]")).toHaveCount(0);
      const palette = await freshPicker.locator(".palette").boundingBox();
      assert.ok(Math.abs(palette.height - 70) <= 1);
      const boxes = await cells.evaluateAll(buttons => buttons.map(button => {
        const rect = element => element.getBoundingClientRect().toJSON();
        return { cell: rect(button), icon: rect(button.querySelector(".category-symbol")),
          caption: rect(button.querySelector(".saving-icon-caption")) };
      }));
      assert.ok(boxes.length >= 8);
      for (const [index, { cell, icon, caption }] of boxes.entries()) {
        for (const child of [icon, caption]) {
          assert.ok(child.left >= cell.left - 0.5 && child.right <= cell.right + 0.5);
          assert.ok(child.top >= cell.top - 0.5 && child.bottom <= cell.bottom + 0.5);
        }
        assert.ok(caption.height >= 16);
        assert.ok(icon.bottom <= caption.top);
        if (index % 4) {
          assert.equal(cell.top, boxes[index - 1].cell.top);
          assert.ok(cell.left >= boxes[index - 1].cell.right - 0.5);
        }
        if (index >= 4) {
          const previous = boxes[index - 4].cell;
          assert.ok(Math.abs(cell.top - previous.top - 84.5) <= 1.5 && previous.bottom <= cell.top);
        }
      }
      await button(freshPicker, "#f16554").click();
      await button(freshPicker, "确定").click();
      await expect(freshPicker).toHaveCount(0);
      assert.equal(await trigger.innerHTML(), defaultIcon);
      await trigger.click();
      const chooser = page.waitForEvent("filechooser");
      await button(page, "选择自定义图片").click();
      const png = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
      await (await chooser).setFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
      await expect(trigger.locator("img")).toBeVisible();
      const initial = await trigger.innerHTML();
      const picker = await openPicker();
      await expect(picker.getByRole("heading", { name: "配置图标" })).toBeVisible();
      for (const tab of ["Emoji", "彩色图标 (PRO)", "线性图标"]) {
        await button(picker, tab).click();
        await expect(button(picker, tab)).toHaveAttribute("aria-pressed", "true");
      }
      await button(picker, "财务").click();
      await expect(button(picker, "米饭图标")).toHaveCount(0);
      await picker.getByPlaceholder("输入关键词").fill("米饭");
      await button(picker, "米饭图标").click();
      await button(picker, "#f16554").click();
      await button(picker, "取消").click();
      await expect(trigger).toBeVisible();
      assert.equal(await trigger.innerHTML(), initial);
      await openPicker();
      await button(picker, "元宵图标").click();
      await button(picker, "#f16554").click();
      await button(picker, "确定").click();
      await expect(trigger.locator(".reference-mask")).toHaveCSS("mask-image", /7842-1-2/);
      await expect(trigger.locator(".category-symbol")).toHaveCSS("background-color", "rgb(241, 101, 84)");
      await openPicker();
      await button(picker, "米饭图标").click();
      await button(picker, "#47b891").click();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect(trigger.locator(".category-symbol")).toHaveCSS("background-color", "rgb(241, 101, 84)");
      await expect(trigger.locator(".reference-mask")).toHaveCSS("mask-image", /7842-1-2/);
      await control.click();
      await button(page.locator("dialog[open]"), "每年").click();
      await expect(control).toContainText("每年");
      await expect(form.getByRole("button", { name: /^每年存钱/ })).toBeVisible();
    }
    await button(form, "返回").click();
    await expect(method).toBeVisible();
    assert.deepEqual(writes, []);
  }
  for (const path of ["8/1/5", "7/2/5/edit", "7/1/7", "7/1/3", "7/1/99999"]) {
    await page.goto("http://fixture.test/#savings/archive/" + path);
    await expect(page.locator(".archive-empty")).toBeVisible();
    await expect(page.locator(".archive-summary, #archive-form, .archive-slots")).toHaveCount(0);
  }
  assert.deepEqual(writes, []);
  console.log("All four savings forms opened and cancelled without writes, including the annual plan case.");
} finally {
  await browser.close();
}
