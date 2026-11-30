import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

if (process.argv.includes("--icons-unit")) {
  globalThis.window = { location: { pathname: "/" } };
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { savingSymbol } = await server.ssrLoadModule("/ui/savingTitles.ts");
    const icon = "linear:7842-1-1";
    assert.equal(savingSymbol({ icon, iconColor: "#123456" }).icon, icon);
    assert.equal(savingSymbol({ icon, iconColor: "#123456" }).color, "#123456");
    assert.equal(savingSymbol({ icon: "coins" }).icon, "legacy:coins");
    assert.equal(savingSymbol({ icon: "https://invalid.test/img" }), undefined);
    assert.equal(savingSymbol({ icon, iconImage: "data:image/png;base64,AA==" }), undefined);
    console.log("Savings icon token, color, legacy glyph and image fallback passed.");
  } finally { await server.close(); }
  process.exit(0);
}

const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({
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
  const readOnlyPosts = new Set(["/api/v1/assetSummary", "/api/v1/credit"]);
  const writes = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://fixture.test") return route.abort();
    const op = url.pathname.split("/").pop();
    const allowedPost = request.method() === "POST" && readOnlyPosts.has(url.pathname);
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
  const cardIcon = page.getByRole("heading", { name: "图标验收计划" }).locator(".category-symbol");
  await expect(cardIcon).toHaveCSS("background-color", "rgb(18, 52, 86)");
  await expect(cardIcon.locator(".reference-mask")).toHaveCSS("mask-image", /7842-1-1/);
  for (const [title, field] of [
    ["定额存钱计划", /^计划周期/], ["灵活存钱计划", /^目标金额/],
    ["52周存钱法", /^首期金额/], ["365存钱法", /^首期金额/],
  ]) {
    const method = button(page, title);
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
  console.log("All four savings forms opened and cancelled without writes, including the annual plan case.");
} finally {
  await browser.close();
}
