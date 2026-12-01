import { chromium, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [dist, refs] = process.argv.slice(2);
assert.ok(
  dist && refs,
  "Pass an archived dist and a reviewed reference directory",
);
const reference = (path) => JSON.parse(readFileSync(resolve(refs, path)));
const external = /^[a-z][a-z0-9+.-]*:/i.test(dist);
const entry = new URL(
  external
    ? dist
    : process.env.LOGO_ROOT
      ? "https://fixture.test/"
      : "https://fixture.test/ibookkeeping/",
);
if (external) {
  const local =
    entry.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(entry.hostname) &&
    ["/", "/ibookkeeping/"].includes(entry.pathname);
  assert.ok(!entry.username && !entry.password && !entry.search && !entry.hash);
  assert.ok(
    local ||
      [
        "http://192.168.2.200:8017/",
        "https://bsrserver.org.cn:8443/ibookkeeping/",
      ].includes(dist),
    "Unsupported acceptance URL",
  );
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
const generic = new Set(
  "现金钱包 储蓄卡 信用卡 贷款 公积金 医保卡 养老金 存折 其他资产 亲情账户 其他信用 公交卡 饭卡 话费 会员卡 加油卡 押金 其他充值卡 股票 基金 黄金 保险 期货 定期存款 其它理财 借出 借入 其他应收 其他应付".split(
    " ",
  ),
);
const banks = reference("approved-assets/bank-verified.json");
const presetArt = reference("approved-assets/preset-verified.json");
for (const [name, digest] of [
  ["bank", "f9788d0fd630ca3e38508242383270fe101a4741ac70b9f32fdb1bb839d1ed9a"],
  [
    "preset",
    "466e6c5295b8073ed09b67fbb1bf25a309879b6a89b9641841e4cc54625a4b1d",
  ],
]) {
  expect(
    createHash("sha256")
      .update(
        readFileSync(resolve(refs, "approved-assets", name + "-verified.json")),
      )
      .digest("hex"),
  ).toBe(digest);
}
const manifestBytes = readFileSync(resolve(refs, "reference-crops.json"));
assert.equal(
  createHash("sha256").update(manifestBytes).digest("hex"),
  "5d74f7d54a72fe7cb685f00395fd4f5172b115d4f57e6a28744bce9d28c1d5d9",
);
const crops = JSON.parse(manifestBytes);
const byIdentity = new Map(
  crops.assets.map((item) => [item.stablePublicIdentity, item]),
);
const verifiedArt = [...banks, ...presetArt, ...crops.assets];
const byAsset = new Map(verifiedArt.map((item) => [item.asset, item]));
const byId = new Map(verifiedArt.map((item) => [item.id, item]));
const allowedArt = new Set(
  verifiedArt.map((item) => "account-logos/" + item.asset),
);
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
      if (m.type() !== "error") return;
      if (
        external &&
        entry.href === "http://192.168.2.200:8017/" &&
        m
          .text()
          .startsWith(
            "The Cross-Origin-Opener-Policy header has been ignored, because the URL's origin was untrustworthy",
          )
      ) {
        console.warn("LAN Chrome COOP", m.text());
      } else errors.push(m.text());
    });
    const folders = {};
    const writes = [];
    const aba = crops.assets.find((item) => item.label === "ABA Bank");
    const balance = crops.assets.find((item) => item.label === "余额宝");
    const useCrop = colorScheme === "light";
    const savedBank = useCrop
      ? aba
      : reference("approved-assets/primary.json")[0];
    const accounts = ["银行", "信贷", "充值账户", "理财账户", "独立导入"].map(
      (kind, i) => ({
        id: i + 1,
        name: i === 4 ? "中国银行" : i ? "Fixture " + i : "Fixture Card",
        visible: true,
        kind,
        currency: "USD",
      }),
    );
    Object.assign(accounts[1], {
      subtype: "信用卡",
      accountDisplay: { bank: useCrop ? aba.label : "安徽舒城农商银行" },
    });
    Object.assign(accounts[0], {
      kind: "钱包",
      subtype: useCrop ? balance.label : "支付宝",
    });
    Object.assign(accounts[3], {
      kind: "借出",
      subtype: "借出",
      accountDisplay: { version: 1, icon: "receipt" },
    });
    Object.assign(accounts[2], {
      subtype: "天猫超市卡",
      accountDisplay: { icon: "receipt" },
    });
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
          if (action === "account" || action === "editAccount") {
            const existingKeys = new Set(
              "date book currency account to operation name amount received category note tags kind included visible release backfill time timezone period count mode interest initial target end owner subtype accountDisplay id limit balance".split(
                " ",
              ),
            );
            for (const key of Object.keys(data))
              expect(existingKeys.has(key), key).toBe(true);
            if (data.name === "Fixture New")
              expect(data.accountDisplay).toEqual({
                version: 1,
                bank: savedBank.label,
                statementDay: 4,
                repaymentDay: 18,
              });
            if (data.id === 4)
              expect(data.accountDisplay).toEqual({
                version: 1,
                icon: "receipt",
              });
            if (data.name === "Fixture Preset") {
              expect(data.accountDisplay).toBeUndefined();
              expect(data.amount).toBe("23.45");
            }
          }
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
            assert.ok([4, 6].includes(data.id));
            Object.assign(
              accounts.find((a) => a.id === data.id),
              data,
            );
          } else {
            assert.equal(action, "account");
            accounts.push({ ...data, id: accounts.length + 1 });
          }
          return route.fulfill({ json: {} });
        }
        const responses = {
          month: { rows: [], days: {}, expense: 0, income: 0, received: 0 },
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
      if (!external)
        return route.fulfill({ path: resolve(dist, path || "index.html") });
      assert.ok(
        !url.search &&
          (!path ||
            allowedArt.has(path) ||
            /^(?:assets\/[\w.-]+\.(?:js|css|svg|woff2?)|[\w.-]+\.(?:svg|png|ico))$/.test(
              path,
            )),
      );
      const response = await route.fetch({
        headers: {
          Accept: route.request().headers().accept || "*/*",
          Cookie: "",
        },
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
      "应收账户",
      "独立导入",
    ])
      await expect(
        page.getByRole("heading", { name: new RegExp(group) }),
      ).toBeVisible();
    await expect(
      button("中国银行详情")
        .locator("xpath=ancestor::div[@class='row'][1]")
        .locator(".empty-mark"),
    ).toBeVisible();
    const explicit = button("Fixture 2详情").locator(
      "xpath=ancestor::div[@class='row'][1]",
    );
    await expect(explicit.locator("[data-user-icon]")).toHaveAttribute(
      "data-user-icon",
      "receipt",
    );
    await expect(explicit.locator(".account-badge img")).toHaveCount(0);
    await button("添加账户").click();

    const probes = [];
    for (const item of presetArt.slice(0, 2)) {
      const row = button(item.labels[0]);
      probes.push([
        item.id,
        await row.locator(".account-badge").getAttribute("data-logo"),
      ]);
    }
    await button("储蓄卡").click();
    const later = reference("catalog-audit/savings.json")
      .rows.filter((row) => row.group !== "热门" && /^[A-Z]$/.test(row.group))
      .map((row) => banks.find((item) => item.label === row.label))
      .find(Boolean);
    probes.push([
      later.id,
      await page
        .locator(`[data-bank="${later.label}"] .account-badge`)
        .first()
        .getAttribute("data-logo"),
    ]);
    assert.deepEqual(
      probes.map((pair) => pair[1]),
      probes.map((pair) => pair[0]),
    );
    await page.keyboard.press("Escape");
    async function checkIdentity(container, item) {
      await container.waitFor({ state: "visible" });
      const img = container.locator("img").first();
      const identity = (await img.count())
        ? await img.getAttribute("src")
        : await container.locator("svg path").first().getAttribute("d");
      const path = entry.pathname + "account-logos/" + item.asset;
      assert.equal(identity, path, item.label + " rendered identity");
      await img.evaluate((el) => el.decode());
      const bytes = await img.evaluate(async (el) => [
        ...new Uint8Array(await (await fetch(el.src)).arrayBuffer()),
      ]);
      assert.equal(
        createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
        byAsset.get(item.asset).sha256,
      );
    }
    const coverage = {};
    async function auditRows(selector, labels, items, isGeneric, section) {
      const rows = await page.locator(selector).evaluateAll((els) =>
        els.map((el) => {
          const badge = el.querySelector(".account-badge");
          const mark = badge.querySelector(":scope > .empty-mark");
          const bounds = mark?.getBoundingClientRect();
          const paint = mark && getComputedStyle(mark).backgroundColor;
          return {
            group: el.closest("section, .type-group").querySelector("h3")
              .textContent,
            label: el.dataset.bank ?? el.dataset.template,
            id: badge.dataset.logo ?? null,
            src: badge.querySelector("img")?.getAttribute("src") ?? null,
            symbolName: badge.dataset.symbol ?? null,
            symbol:
              !!badge.querySelector("svg path[d]") &&
              badge.classList.contains("gold"),
            missing:
              badge.title === "暂无已核实标识" &&
              badge.getAttribute("aria-hidden") === "true" &&
              badge.textContent.trim() === "" &&
              !!mark &&
              mark.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              }) &&
              bounds.width > 0 &&
              bounds.height > 0 &&
              /^rgb\(/.test(paint) &&
              paint === getComputedStyle(badge).color &&
              paint !== getComputedStyle(badge).backgroundColor,
          };
        }),
      );
      expect(rows).toHaveLength(labels.length);
      coverage[section] = { brand: [], generic: [], unverified: [] };
      for (const [index, label] of labels.entries()) {
        const position = crops.positions[section][index];
        assert.equal(position.position, index + 1);
        assert.equal(position.label, label);
        assert.equal(position.group, rows[index].group);
        const art = position.newCrop
          ? byIdentity.get(position.stablePublicIdentity)
          : items.get(label);
        if (position.newCrop) assert.equal(art.label, label);
        if (art) assert.equal(art.id, position.displayedIdentity);
        const symbol = !art && isGeneric(label);
        expect(rows[index], section + " " + index + " " + label).toEqual({
          group: position.group,
          label,
          id: art?.id ?? null,
          src: art ? entry.pathname + "account-logos/" + art.asset : null,
          symbolName: symbol ? label : null,
          symbol,
          missing: !art && !symbol,
        });
        const status =
          art?.category === "generic-symbol" || symbol
            ? "generic"
            : art
              ? "brand"
              : "unverified";
        assert.equal(status, position.status);
        coverage[section][status].push(label);
      }
      for (const key of ["brand", "generic"])
        assert.equal(
          coverage[section][key].length,
          crops.summary[section][key],
        );
      assert.equal(coverage[section].unverified.length, 0);
      const samples = await page
        .locator(selector + " img")
        .evaluateAll(async (els) => {
          const seen = new Map(els.map((el) => [el.src, el]));
          return Promise.all(
            [...seen].map(async ([url, el]) => {
              await el.decode();
              const ctx = new OffscreenCanvas(32, 32).getContext("2d");
              ctx.drawImage(el, 0, 0, 32, 32);
              const px = ctx.getImageData(0, 0, 32, 32).data;
              const colors = new Set();
              for (let i = 0; i < px.length; i += 4)
                if (px[i + 3] > 100) colors.add(px.slice(i, i + 3).join(","));
              const response = await fetch(url);
              return [
                el.parentElement.dataset.logo,
                response.headers.get("content-type"),
                new Uint8Array(await response.arrayBuffer()).toBase64(),
                [el.naturalWidth, el.naturalHeight],
                colors.size,
              ];
            }),
          );
        });
      for (const [id, mime, bytes, size, colors] of samples) {
        const item = byId.get(id);
        if (item.stablePublicIdentity) assert.deepEqual(size, item.size);
        expect(mime.split(";")[0]).toBe(
          item.asset.endsWith(".svg") ? "image/svg+xml" : "image/png",
        );
        expect(
          createHash("sha256")
            .update(Buffer.from(bytes, "base64"))
            .digest("hex"),
        ).toBe(item.sha256);
        expect(colors, id).toBeGreaterThan(1);
      }
    }
    const presetMap = new Map(
      presetArt.flatMap((item) => item.labels.map((label) => [label, item])),
    );
    const presetLabels = presets.flatMap((g) => g.rows);
    expect(presetLabels).toHaveLength(81);
    await auditRows(
      "[data-template]",
      presetLabels,
      presetMap,
      (label) => generic.has(label),
      "presets",
    );
    const cashRow = button("现金钱包");
    const plate = cashRow.locator(".account-badge");
    await expect(plate).toHaveCSS("background-color", "rgb(255, 189, 29)");
    await expect(plate.locator("svg")).toHaveCSS("fill", "rgb(255, 255, 255)");
    expect((await plate.boundingBox()).x).toBe(33);
    expect((await cashRow.boundingBox()).height).toBe(60);
    expect((await cashRow.getByText("现金钱包").boundingBox()).x).toBe(81);
    if (process.env.LOGO_EVIDENCE)
      await page.screenshot({
        path: resolve(process.env.LOGO_EVIDENCE, colorScheme + "-presets.png"),
      });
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
      const approved = reference("approved-assets/primary.json");
      if (process.env.LOGO_EVIDENCE)
        await page.screenshot({
          path: resolve(
            process.env.LOGO_EVIDENCE,
            colorScheme + "-" + catalog + ".png",
          ),
        });
      expect(rows).toHaveLength(506);
      expect(evidenced_index).toHaveLength(27);
      await auditRows(
        "[data-bank]",
        rows.map((r) => r.label),
        new Map(banks.map((item) => [item.label, item])),
        (label) => label === "其他银行",
        catalog,
      );
      const silhouettes = new Set();
      for (const item of approved) {
        const row = page.locator(`[data-bank="${item.label}"]`).first();
        await checkIdentity(row, item);
        const shape = await row.locator("img").evaluate((el) => {
          const ctx = new OffscreenCanvas(32, 32).getContext("2d");
          ctx.drawImage(el, 0, 0, 32, 32);
          const pixels = ctx.getImageData(0, 0, 32, 32).data;
          return Array.from({ length: 1024 }, (_, i) =>
            pixels[i * 4 + 3] > 100 &&
            Math.min(...pixels.slice(i * 4, i * 4 + 3)) < 170
              ? "1"
              : "0",
          ).join("");
        });
        assert.ok(shape.includes("1") && !silhouettes.has(shape), item.label);
        silhouettes.add(shape);
      }
      await expect(
        bankRows.filter({ hasText: "其他银行" }).first().locator(".gold svg"),
      ).toHaveCount(1);
      const firstBadge = await bankRows.first().locator("img").boundingBox();
      assert.equal(firstBadge.width, 34);
      assert.equal(
        (await bankRows.first().locator(".account-badge").boundingBox()).width,
        38,
      );
      assert.equal(firstBadge.x + firstBadge.width / 2, 52);
      assert.equal(
        (await bankRows.first().getByText(rows[0].label).boundingBox()).x,
        81,
      );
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
      await search.fill(approved[1].label);
      await checkIdentity(bankRows.first(), approved[1]);
      await search.fill(savedBank.label);
      const row = page.locator("[data-bank]").first();
      await checkIdentity(row, savedBank);
      await row.click();
      await checkIdentity(page.locator("#ledger-editor-form"), savedBank);
      await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
        type === "储蓄卡" ? "" : savedBank.label,
      );
      await page.goBack();
      await expect(search).toHaveValue(savedBank.label);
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
      "支付宝",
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
      if (type === "支付宝")
        await checkIdentity(
          page.locator("#ledger-editor-form"),
          presetMap.get(type),
        );
      if (type === "借出" || type === "借入")
        await page.getByLabel("图标", { exact: true }).selectOption("wallet");
      if (["借出", "借入"].includes(type))
        await expect(
          page.locator(".name-row [data-user-icon]"),
        ).toHaveAttribute("data-user-icon", "wallet");
      if (type === "贷款")
        await expect(page.getByLabel("还款方式")).toBeVisible();
      if (type === "蚂蚁花呗")
        await expect(page.getByLabel("账单日")).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await button("信用卡").click();
    await page.locator(`[data-bank="${savedBank.label}"]`).first().click();
    await page.getByLabel("名称", { exact: true }).fill("Fixture New");
    await page.getByLabel("账户备注").fill("Fixture Note");
    await page.getByLabel("账单日").fill("4");
    await page.getByLabel("还款日期").fill("18");
    await page.getByRole("button", { name: "币种", exact: true }).click();
    await page.getByRole("dialog", { name: "选择货币" }).getByRole("button", { name: /CAD \(/ }).click();
    await expect(page.getByRole("dialog", { name: "选择货币" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.locator(`[data-bank="${savedBank.label}"]`).first().click();
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "Fixture New",
    );
    await expect(page.getByLabel("账单日")).toHaveValue("4");
    await button("保存").click();
    await checkIdentity(
      button("Fixture New详情").locator(
        "xpath=ancestor::div[contains(@class,'row')][1]",
      ),
      savedBank,
    );
    async function editAsset(name) {
      await button(name + "详情").click();
      await button("编辑账户").click();
    }
    await editAsset("Fixture New");
    await checkIdentity(page.locator("#ledger-editor-form"), savedBank);
    await expect(page.getByLabel("账单日")).toHaveValue("4");
    await expect(page.getByLabel("账户备注")).toHaveValue("Fixture Note");
    await page.getByLabel("账户备注").fill("Edited Fixture Note");
    await button("保存").click();
    await expect(page.locator(".account-flow .hero")).toBeVisible();
    if (process.env.LOGO_EVIDENCE)
      await page.screenshot({
        path: resolve(process.env.LOGO_EVIDENCE, colorScheme + "-detail.png"),
      });
    await checkIdentity(page.locator(".account-flow"), savedBank);
    await expect(page.locator(".account-flow")).toContainText("还款日期 18");
    await expect(page.locator(".account-flow")).toContainText(
      "Edited Fixture Note",
    );
    await button("返回资产").click();
    await editAsset("Fixture Card");
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "Fixture Card",
    );
    await page.keyboard.press("Escape");
    await button("返回资产").click();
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
    assert.ok(await dialog.evaluate((el) => el.matches(":modal")));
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
    await button("返回").click();
    await editAsset("Fixture 3");
    await expect(page.locator(".name-row [data-user-icon]")).toHaveAttribute(
      "data-user-icon",
      "receipt",
    );
    await button("保存").click();
    await button("返回资产").click();
    await button("添加账户").click();
    const savedPreset = useCrop ? balance : presetMap.get("微信钱包");
    await button(useCrop ? balance.label : "微信钱包").click();
    await checkIdentity(page.locator("#ledger-editor-form"), savedPreset);
    await page.getByLabel("名称", { exact: true }).fill("Fixture Preset");
    await page
      .locator("#ledger-editor-form input[placeholder='0.00']")
      .fill("23.45");
    await button("保存").click();
    await button("Fixture Preset详情").click();
    await checkIdentity(page.locator(".account-flow"), savedPreset);
    if (process.env.LOGO_EVIDENCE)
      writeFileSync(
        resolve(process.env.LOGO_EVIDENCE, "coverage.json"),
        JSON.stringify(coverage, null, 2),
      );
    await page.goto(entry.href + "#books");
    await button("记一笔").first().click();
    const money = page.getByLabel("金额", { exact: true });
    await money.fill("123.45");
    const initialAmount = await money.inputValue();
    async function pick(tool, name, id) {
      await button(tool).click();
      const row = page.locator("button.account-row").filter({ hasText: name });
      await expect(row.locator(".account-badge")).toHaveAttribute(
        "data-logo",
        id,
      );
      await row.click();
      await button("确定").click();
      await expect(button(tool).locator(".account-badge")).toHaveAttribute(
        "data-logo",
        id,
      );
    }
    await pick("账户", "Fixture Card", useCrop ? balance.id : "preset-alipay");
    await expect(money).toHaveValue(initialAmount);
    await button("转账").click();
    const transferAmount = await money.inputValue();
    await pick(
      "转出账户",
      "Fixture Card",
      useCrop ? balance.id : "preset-alipay",
    );
    await pick("转入账户", "Fixture 1", useCrop ? aba.id : later.id);
    await expect(money).toHaveValue(transferAmount);
    await expect(button("转出账户")).toContainText("Fixture Card");
    if (process.env.LOGO_EVIDENCE)
      await page.screenshot({
        path: resolve(process.env.LOGO_EVIDENCE, colorScheme + "-transfer.png"),
      });
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
