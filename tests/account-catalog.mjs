import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const [dist, refs] = process.argv.slice(2);
assert.ok(
  dist && refs,
  "Pass an archived dist and a reviewed reference directory",
);
const reference = (path) => JSON.parse(readFileSync(resolve(refs, path)));
const external = /^[a-z][a-z0-9+.-]*:/i.test(dist);
const entry = new URL(external ? dist : "http://fixture.test/ibookkeeping/");
if (external) {
  const local = entry.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(entry.hostname) &&
    ["/", "/ibookkeeping/"].includes(entry.pathname);
  assert.ok(!entry.username && !entry.password && !entry.search && !entry.hash);
  assert.ok(local || [
    "http://192.168.2.200:8017/",
    "https://bsrserver.org.cn:8443/ibookkeeping/",
  ].includes(dist), "Unsupported acceptance URL");
}
const presets = reference("preset-observations.json").groups;
const occurrences = new Map(
  reference("coverage.json").map((frame) => [frame.id, frame.sha256]),
);
const controls = reference("public-controls/index.json");
const ids = new Set();
for (const frame of [
  ...controls,
  ...["credit", "savings"].flatMap(
    (c) => reference("catalog-audit/" + c + ".json").frames,
  ),
]) {
  assert.equal(occurrences.get(frame.id), frame.source_sha256, frame.id);
  ids.add(frame.id);
}
assert.equal(ids.size, 120);
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  for (const colorScheme of ["dark", "light"]) {
    const page = await browser.newPage({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      hasTouch: true,
      locale: "zh-CN",
      isMobile: true,
      colorScheme,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const folders = {};
    const writes = [];
    const accounts = ["银行", "信贷", "充值账户", "理财账户", "独立导入"].map(
      (kind, i) => ({
        id: i + 1,
        name: i ? "Fixture " + i : "Fixture Card",
        visible: true,
        kind,
        currency: "USD",
      }),
    );
    const settings = { assetBooks: { 1: { folders, archivedAccounts: [] } } };
    await page.context().route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, entry.origin);
      assert.ok(url.pathname.startsWith(entry.pathname));
      const operation = url.pathname.split("/").pop();
      if (url.pathname.includes("/api/")) {
        if (operation === "write") {
          const { action, data } = route.request().postDataJSON();
          assert.equal(data.owner, 7);
          assert.equal(data.book, 1);
          writes.push(action);
          if (action === "assetPreferences") {
            const command = data.changes.organize;
            if (command.operation === "create") folders[command.name] = [];
            else {
              assert.equal(command.account, 3);
              assert.ok(["archive", "restore"].includes(command.operation));
              settings.assetBooks[1].archivedAccounts =
                command.operation === "archive" ? [3] : [];
            }
          } else if (action === "editAccount") {
            assert.equal(data.id, 6);
            Object.assign(accounts.find(a => a.id === data.id), data);
          } else {
            assert.equal(action, "account");
            accounts.push({ ...data, id: 6 });
          }
          return route.fulfill({ json: {} });
        }
        const responses = {
          credit: { 2: { debt: 1200, statement: 0, available: 8800 } },
          assetSummary: {
            balances: { 1: 0, 2: -1200, 3: 0, 4: 0, 5: 0 },
            net: -1200,
          },
          session: { user: "sample", profileId: 7 },
          "state-version": { version: String(writes.length + 1) },
          state: {
            books: [{ id: 1, name: "Fixture" }],
            accounts,
            events: [],
            settings,
            currencyPrefs: {
              base: "CNY",
              default: "CNY",
              mode: "优先账户货币",
              precision: 8,
              order: ["CNY", "CAD", "USD"],
              enabled: ["CNY", "CAD", "USD"],
            },
          },
        };
        return route.fulfill({ json: responses[operation] || {} });
      }
      const path = decodeURIComponent(
        url.pathname.slice(entry.pathname.length),
      );
      assert.ok(
        !path.includes("..") && !path.includes("\\") && !path.startsWith("/"),
      );
      assert.equal(route.request().method(), "GET");
      if (!external) return route.fulfill({ path: resolve(dist, path || "index.html") });
      assert.ok(!url.search && (!path || /^(?:assets\/[\w.-]+\.(?:js|css|svg|woff2?)|[\w.-]+\.(?:svg|png|ico))$/.test(path)));
      const response = await route.fetch({
        headers: { Accept: route.request().headers().accept || "*/*", Cookie: "" },
        maxRedirects: 0,
      });
      assert.ok(response.ok());
      const headers = response.headers();
      delete headers["set-cookie"];
      return route.fulfill({ response, headers });
    });
    await page.goto(entry.href + "#assets");
    const button = (name) => page.getByRole("button", { name, exact: true });
    for (const group of [
      "资金账户",
      "信用账户",
      "充值账户",
      "理财账户",
      "独立导入",
    ])
      await expect(
        page.getByRole("heading", { name: new RegExp(group) }),
      ).toBeVisible();
    await button("添加账户").click();
    for (const [type, catalog] of [
      ["储蓄卡", "savings"],
      ["信用卡", "credit"],
    ]) {
      await button(type).click();
      const search = page.getByRole("searchbox");
      await expect(search).toBeVisible({ timeout: 2000 });
      const { rows, frames, evidenced_index } = reference(
        "catalog-audit/" + catalog + ".json",
      );
      assert.deepEqual(
        await page.locator(".bank-index button").allTextContents(),
        evidenced_index,
      );
      const bankRows = page.locator("[data-bank]");
      if (colorScheme === "dark") {
        const box = await bankRows.first().boundingBox();
        assert.equal(box.height, 60);
        const png = (await page.screenshot()).toString("base64");
        const pixels = await page.evaluate(
          async ({ png, box }) => {
            const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(
              new Blob([bytes], { type: "image/png" }),
            );
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const ctx = canvas.getContext("2d");
            ctx.drawImage(bitmap, 0, 0);
            const read = (x, y) =>
              [
                ...ctx.getImageData(Math.floor(x * 3), Math.floor(y * 3), 1, 1)
                  .data,
              ].slice(0, 3);
            return [
              read(2, box.y + 10),
              read(box.x + box.width - 10, box.y + 10),
              read(box.x + box.width - 10, box.y + box.height - 0.5),
            ];
          },
          { png, box },
        );
        assert.deepEqual(pixels, [
          [17, 17, 17],
          [28, 28, 28],
          [43, 43, 43],
        ]);
      }
      for (const frame of frames) {
        const [start, end] = Array.isArray(frame.complete_rows)
          ? frame.complete_rows
          : frame.complete_rows.split("–").map(Number);
        const first = bankRows.nth(start - 1),
          last = bankRows.nth(end - 1);
        await first.scrollIntoViewIfNeeded();
        assert.equal(
          await first.getAttribute("data-bank"),
          rows[start - 1].label,
          frame.id,
        );
        assert.equal(
          await last.getAttribute("data-bank"),
          rows[end - 1].label,
          frame.id,
        );
      }
      assert.deepEqual(
        await page
          .locator("[data-bank]")
          .evaluateAll((els) =>
            els.map((el) => [
              el.closest("section").querySelector("h3").textContent,
              el.dataset.bank,
            ]),
          ),
        rows.map((r) => [r.group, r.label]),
      );
      await button("#").click();
      await search.fill("Fixture Missing");
      await expect(page.getByRole("status")).toContainText("没有");
      await search.fill(rows[0].label);
      const row = page.locator("[data-bank]").first();
      await row.click();
      await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
        rows[0].label,
      );
      await page.goBack();
      await expect(search).toHaveValue(rows[0].label);
      await expect(page.locator("[data-bank]").first()).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(button(type)).toBeFocused();
    }
    assert.deepEqual(
      await page
        .locator(".type-group")
        .evaluateAll((els) =>
          els.map((el) => [
            el.querySelector("h3").textContent,
            [...el.querySelectorAll("[data-template]")].map(
              (b) => b.dataset.template,
            ),
          ]),
        ),
      presets.map((g) => [g.label, g.rows]),
    );
    for (const type of [
      "现金钱包",
      "贷款",
      "蚂蚁花呗",
      "饭卡",
      "基金",
      "借出",
      "借入",
    ]) {
      await button(type).click();
      await expect(page.getByLabel("名称", { exact: true })).toHaveValue(type);
      if (type === "借出" || type === "借入")
        await page.getByLabel("图标", { exact: true }).selectOption("wallet");
      if (type === "贷款")
        await expect(page.getByLabel("还款方式")).toBeVisible();
      if (type === "蚂蚁花呗")
        await expect(page.getByLabel("账单日")).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await button("信用卡").click();
    await page.locator("[data-bank]").first().click();
    await page.getByLabel("名称", { exact: true }).fill("Fixture New");
    await page.getByLabel("账户备注").fill("Fixture Note");
    await page.getByLabel("账单日").fill("4");
    await page.getByLabel("还款日期").fill("18");
    await page.getByLabel("币种", { exact: true }).selectOption("CAD");
    await page.keyboard.press("Escape");
    await page.locator("[data-bank]").first().click();
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "Fixture New",
    );
    await expect(page.getByLabel("账单日")).toHaveValue("4");
    await button("保存").click();
    await button("编辑Fixture New").click();
    await expect(page.getByLabel("账单日")).toHaveValue("4");
    await expect(page.getByLabel("账户备注")).toHaveValue("Fixture Note");
    await page.getByLabel("账户备注").fill("Edited Fixture Note");
    await button("保存").click();
    await button("Fixture New详情").click();
    await expect(page.locator(".account-flow")).toContainText("还款日期 18");
    await expect(page.locator(".account-flow")).toContainText("Edited Fixture Note");
    await button("编辑Fixture Card").click();
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "Fixture Card",
    );
    await page.keyboard.press("Escape");
    await button("添加账户").click();
    await button("取消").click();
    await expect(button("添加账户")).toBeFocused();
    await button("更多").click();
    await button("归档").click();
    await expect(page.getByText("暂无归档账户")).toBeVisible();
    await button("返回").click();
    await button("更多").click();
    await button("分组").click();
    await expect(page.getByRole("heading", { name: "资产分组" })).toBeVisible();
    await button("创建分组").click();
    const dialog = page.getByRole("dialog", { name: "创建新分组" });
    await expect(dialog).toBeVisible();
    assert.ok(await dialog.evaluate(el => el.matches(":modal")));
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toBeHidden();
    await button("创建分组").click();
    await page.getByLabel("分组名称").fill("Fixture Group");
    await button("完成").click();
    await expect(
      page.getByRole("heading", { name: "Fixture Group", exact: true }),
    ).toBeVisible();
    await page
      .locator(".row")
      .filter({ hasText: "Fixture 2" })
      .getByRole("button", { name: "归档" })
      .click();
    await expect(
      page.locator(".row").filter({ hasText: "Fixture 2" }),
    ).toHaveCount(0);
    await button("返回").click();
    await button("更多").click();
    await button("归档").click();
    await expect(
      page.getByRole("heading", { name: "充值账户", exact: true }),
    ).toBeVisible();
    await button("恢复").click();
    await expect(page.getByText("暂无归档账户")).toBeVisible();
    assert.deepEqual(writes, [
      "account",
      "editAccount",
      "assetPreferences",
      "assetPreferences",
      "assetPreferences",
    ]);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
