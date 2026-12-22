import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const browser = await chromium.launch({
  executablePath:
    process.env.REPORT_CHROMIUM ||
    "/work/.appearance-tools/chromium/chrome-headless-shell",
});
const dist = resolve(process.argv[2] || "dist");
const options = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  viewport: { width: 393, height: 852 },
  locale: "zh-CN",
  colorScheme: "dark",
  reducedMotion: "reduce",
  serviceWorkers: "block",
};
const external = process.env.APPEARANCE_ORIGIN;
const base =
  external ||
  new URL(process.argv[3] || "/ibookkeeping/", "http://fixture.test").href;
const target = new URL(base);
assert.ok(base.endsWith("/") && !target.search && !target.hash);
const output =
  process.env.APPEARANCE_SCREENSHOT_DIR ||
  (await mkdtemp(resolve(".appearance-evidence-")));
await mkdir(output, { recursive: true });
let owner = 7;
const errors = [];
async function setup() {
  const page = await browser.newPage(options);
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 59, bottom: 34 },
  });
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== target.origin ||
      !url.pathname.startsWith(target.pathname)
    )
      return route.abort();
    const path = decodeURIComponent(url.pathname.slice(target.pathname.length));
    if (
      path.split("/").some((piece) => piece === ".." || piece === ".") ||
      path.startsWith("/") ||
      path.includes("\\")
    )
      return route.abort();
    if (!path.startsWith("api/"))
      return !["GET", "HEAD"].includes(route.request().method())
        ? route.abort()
        : external
          ? route.continue()
          : route.fulfill({
              path: resolve(dist, path || "index.html"),
            });
    const op = path.split("/").pop();
    if (op === "write") {
      errors.push("Unexpected synthetic write");
      return route.fulfill({ status: 403, json: {} });
    }
    const date = (url.searchParams.get("month") || "2026-01") + "-03";
    const bill = {
      id: 13,
      date,
      canEdit: true,
      kind: "expense",
      book: 1,
      category: "餐饮/面",
      categoryPath: "餐饮/面",
      expense: -200,
      income: 0,
      currency: "CNY",
      postings: [],
      tags: [],
    };
    const report = {
      start: date,
      end: date,
      currency: "CNY",
      scope: { books: [1], accounts: [], tags: [] },
      days: [{ date, expense: 300, income: 0, surplus: -300 }],
      expense: 300,
      income: 0,
      components: {},
      matched: true,
      categoryTotals: [
        {
          book: 1,
          operation: "expense",
          path: "餐饮/面",
          metric: "expense",
          amount: 200,
        },
        {
          book: 1,
          operation: "",
          path: "手续费",
          metric: "expense",
          amount: 100,
        },
      ],
    };
    const catalogs = {
      1: {
        expense: {
          餐饮: {
            name: "餐饮",
            parent: "",
            icon: "emoji:🍜",
            color: "#226688",
          },
          "餐饮/面": {
            name: "面",
            parent: "餐饮",
            icon: "emoji:🍜",
            color: "#663399",
          },
        },
      },
    };
    const responses = {
      report,
      session: {
        profileId: owner,
        user: "fixture" + owner,
        systemAppearance: {
          style: "线性",
          icons: { 手续费: { color: "#123456" } },
        },
      },
      state: {
        catalogs,
        books: [{ id: 1, name: "样例" }],
        accounts: [
          { id: 41, name: "合成美元", currency: "USD", book: 1 },
          { id: 42, name: "合成人民币", currency: "CNY", book: 1 },
        ],
        events: [],
        transactionTemplates: [
          {
            id: 1,
            version: 1,
            book: 1,
            name: "样例模板",
            fields: {
              amount: "12.30",
              operation: "transfer",
              currency: "USD",
              account: 41,
              to: 42,
              received: "12.30",
              confirmedRate: "1",
              tags: [],
            },
          },
        ],
        settings: { templatesEnabled: true },
      },
      "state-version": { version: "1" },
      month: {
        rows: [bill],
        days: { [date]: { expense: -200, income: 100 } },
        expense: -200,
        income: 100,
        after: null,
      },
    };
    return route.fulfill({ json: responses[op] || {} });
  });
  return { page, cdp };
}
const { page } = await setup();
const go = (hash) => page.goto(base + "#" + hash);
const button = (name) => page.getByRole("button", { name, exact: true });
const row = (name) =>
  page.locator(".appearance-settings section button").filter({ hasText: name });
const dialog = page.getByRole("dialog");
const stored = () =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.entries(localStorage).filter(([k]) => k.startsWith("appearance")),
    ),
  );
async function select(label, option) {
  await row(label).click();
  await dialog.getByRole("button", { name: option, exact: true }).click();
  await expect(dialog).toBeHidden();
}
async function evidence() {
  const { page, cdp } = await setup();
  const records = [];
  const fonts = {};
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  async function platform(selector) {
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector,
    });
    const result = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    assert.ok(
      result.fonts.some((font) => font.glyphCount > 0),
      selector,
    );
    return result.fonts;
  }
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  const open = (label) =>
    page
      .locator(".appearance-settings section button")
      .filter({ hasText: label })
      .tap();
  async function capture(name) {
    const state = page.locator(".appearance-settings");
    const items = await state
      .locator(
        "h1,header button,section button,label,dialog[open],dialog[open] button,dialog[open] strong",
      )
      .evaluateAll((nodes) =>
        nodes.map((el) => {
          const css = getComputedStyle(el);
          return {
            text: el.innerText,
            box: el.getBoundingClientRect().toJSON(),
            color: css.color,
            background: css.backgroundColor,
            tap: css.webkitTapHighlightColor,
          };
        }),
      );
    records.push({ name, items });
    await page.screenshot({ path: resolve(output, name + ".png") });
    const heading = items.find((item) =>
      ["外观", "键盘样式"].includes(item.text),
    );
    assert.ok(heading.box.width < 120, JSON.stringify(heading));
    assert.ok(
      Math.abs(heading.box.x + heading.box.width / 2 - 196.5) < 1,
      JSON.stringify(heading),
    );
    await expect(state.locator("section button").first()).toHaveCSS(
      "-webkit-tap-highlight-color",
      "rgba(0, 0, 0, 0)",
    );
  }
  try {
    await page.goto(base + "#settings");
    await tap("外观");
    const appearance = page.locator(".appearance-settings");
    await expect(appearance.getByRole("heading", { name: "外观", exact: true })).toBeVisible();
    assert.deepEqual(
      {
        sections: await appearance.locator("section").evaluateAll((cards) =>
          cards.map((card) =>
            Array.from(card.children, (row) => row.firstChild?.textContent.trim()),
          ),
        ),
        iconLabel: await appearance.getByText("主屏幕图标更换", { exact: true }).count(),
        iconDialog: await appearance.locator('dialog[aria-label="主屏幕图标更换"]').count(),
        iconPreview: await appearance.locator('img[src$="icon-192.png"]').count(),
        iconInstructions: await appearance.getByText(
          "安装或重新安装时，主屏幕图标由浏览器和系统决定。",
          { exact: true },
        ).count(),
      },
      {
        sections: [
          ["主题模式"],
          ["键盘样式"],
          ["记账数字字体"],
          ["收支配色", "账单金额颜色"],
          ["分类统计图标颜色"],
          ["收支日历样式"],
        ],
        iconLabel: 0,
        iconDialog: 0,
        iconPreview: 0,
        iconInstructions: 0,
      },
    );
    await capture("01-appearance");
    for (const [label, name] of [
      ["主题模式", "02-theme"],
      ["记账数字字体", "03-font"],
      ["收支配色", "04-palette"],
      ["分类统计图标颜色", "05-category"],
      ["收支日历样式", "06-calendar"],
    ]) {
      await open(label);
      await capture(name);
      if (label === "记账数字字体") {
        await expect(
          page.getByRole("button", { name: "DIN", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        const rows = page.locator(".font-list button");
        for (let i = 0; i < (await rows.count()); i++) {
          const name = (await rows.nth(i).textContent())
            .replace("✓", "")
            .trim();
          fonts[name] = {
            option: await platform(
              ".font-list button:nth-child(" + (i + 1) + ")",
            ),
          };
        }
        await tap("关闭");
      } else await tap("取消");
    }
    await open("键盘样式");
    await capture("07-keyboard");
    for (const [label, name] of [
      ["键盘大小", "08-size"],
      ["数字顺序", "09-order"],
      ["删除键位置", "10-deletion"],
    ]) {
      await open(label);
      await capture(name);
      await tap("取消");
    }
    for (const name of Object.keys(fonts)) {
      await page.goto(base + "#theme");
      await open("记账数字字体");
      await tap(name);
      await tap("完成");
      await page.goto(base + "#calendar");
      const digits = page.locator(".swipe-row .amount > span").first();
      await expect(digits).toHaveText("+2.00");
      await expect(async () => {
        fonts[name].digits = await platform(".swipe-row .amount > span");
      }).toPass({ timeout: 5000 });
    }
    await writeFile(
      resolve(output, "evidence.json"),
      JSON.stringify({ records, fonts }, null, 2),
    );
    console.log("Touch evidence", output);
  } finally {
    await page.context().close();
  }
}
try {
  await evidence();
  await go("settings");
  await expect(button("外观")).toHaveCount(1);
  await expect(button("时间设置")).toBeEnabled();
  await button("外观").click();
  await expect(page.getByRole("heading", { name: "外观" })).toBeVisible();
  const heading = await page
    .getByRole("heading", { name: "外观" })
    .boundingBox();
  assert.ok(
    Math.abs(heading.x + heading.width / 2 - 196.5) < 1,
    JSON.stringify(heading),
  );
  const back = await button("返回").boundingBox();
  assert.deepEqual(back, { x: 16, y: 59, width: 44, height: 44 });
  await expect(
    page.getByRole("switch", { name: "账单金额颜色" }),
  ).not.toBeChecked();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const cards = page.locator(".appearance-settings section");
  assert.deepEqual(
    await cards.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().y)),
    ),
    [133, 210, 287, 364, 493, 570],
  );
  await expect(page.locator(".bottom-tabs")).toBeHidden();
  assert.deepEqual(await stored(), {});
  for (const [label, options, height] of [
    ["主题模式", ["跟随系统", "浅色模式", "深色模式"], 248],
    [
      "收支配色",
      ["红色支出，绿色收入", "绿色支出，红色收入", "橙色支出，蓝色收入"],
      248,
    ],
    ["分类统计图标颜色", ["跟随饼图颜色", "跟随自定义配色"], 192],
    ["收支日历样式", ["标准日历样式", "热力图"], 192],
  ]) {
    await row(label).click();
    await expect(dialog.getByRole("button")).toHaveText([...options, "取消"]);
    await dialog.getByRole("button").last().focus();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button").last()).toBeFocused();
    const box = await dialog.boundingBox();
    assert.equal(box.width, 320);
    assert.equal(box.height, height);
    assert.ok(Math.abs(box.y + height / 2 - 438.5) <= 1);
    await page.keyboard.press("Escape");
    await expect(row(label)).toBeFocused();
  }
  await row("记账数字字体").click();
  const fontRows = dialog.locator(".font-list button");
  assert.deepEqual(
    await fontRows.evaluateAll((rows) =>
      rows.map((el) => el.firstChild.textContent.trim()),
    ),
    [
      "DIN",
      "Menlo",
      "Verdana",
      "TrebuchetMS",
      "ArialRoundedMT",
      "AppleSDGothicNeo",
      "Chalkduster",
      "ChalkboardSE",
    ],
  );
  const sheet = await dialog.boundingBox();
  assert.equal(sheet.width, 393);
  assert.ok(Math.abs(sheet.y - 328) <= 1, JSON.stringify(sheet));
  await button("Menlo").click();
  await page.mouse.click(5, 160);
  await expect(row("记账数字字体")).toHaveText(/DIN/);
  assert.deepEqual(await stored(), {});
  await row("记账数字字体").click();
  await button("Menlo").click();
  await button("完成").click();
  await select("收支配色", "橙色支出，蓝色收入");
  await select("分类统计图标颜色", "跟随自定义配色");
  await select("收支日历样式", "热力图");
  await page.getByRole("switch", { name: "账单金额颜色" }).check();
  await row("键盘样式").click();
  assert.deepEqual(
    await cards.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().y)),
    ),
    [123, 190, 257, 324],
  );
  await select("键盘大小", "较大");
  await select("数字顺序", "降序");
  await select("删除键位置", "键盘右上");
  await page.getByRole("switch", { name: "显示乘除运算符" }).uncheck();
  await button("返回").click();
  await expect(row("记账数字字体")).toHaveText(/Menlo/);
  await page.goForward();
  await expect(row("删除键位置")).toHaveText(/键盘右上/);
  await page.reload();
  await expect(row("键盘大小")).toHaveText(/较大/);
  owner = 8;
  await page.reload();
  await expect(row("键盘大小")).toHaveText(/标准/);
  await expect(
    page.getByRole("switch", { name: "显示乘除运算符" }),
  ).toBeChecked();
  owner = 7;
  await go("calendar");
  await page.reload();
  const heat = page.locator('[data-heat="4"]');
  await expect(heat).toHaveAccessibleName(/-03 支出 -2.00 收入 1.00/);
  await heat.click();
  await expect(heat).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-heat="4"]')).toHaveCount(1);
  const billAmount = page.locator(".swipe-row .amount > span").first();
  await expect(billAmount).toHaveCSS("color", "rgb(255, 172, 101)");
  await expect(billAmount).toHaveText("+2.00");
  await go("theme");
  await page.getByRole("switch", { name: "账单金额颜色" }).uncheck();
  await go("calendar");
  await expect(billAmount).toHaveText("+2.00");
  await expect(billAmount).toHaveCSS("color", "rgb(245, 245, 246)");
  await expect(page.locator(".calendar-income").first()).toHaveCSS(
    "color",
    "rgb(121, 186, 255)",
  );
  await expect(page.locator(".calendar-expense").first()).toHaveCSS(
    "color",
    "rgb(255, 172, 101)",
  );
  await page.locator(".swipe-row .row").first().press("ArrowLeft");
  await button("编辑").click();
  await expect(
    page.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("-2");
  await expect(page.locator(".entry-pad button").first()).toHaveText("7");
  await go("templateList");
  await page.locator(".template-swipe .rule-item").first().click();
  await expect(
    page.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("12.30");
  await expect(page.locator(".entry-pad button").first()).toHaveText("7");
  await page.locator(".entry-fx .amount-calculator").click();
  const templateCalculator = page.locator("dialog.amount-sheet[open]");
  const templatePad = templateCalculator.locator(".rule-pad");
  assert.deepEqual(
    (await templatePad.getByRole("button").allTextContents())
      .slice(0, 4)
      .map((t) => t.trim()),
    ["7", "8", "⌫", "+"],
  );
  await expect(templatePad.getByText("×", { exact: true })).toHaveCount(0);
  await expect(templatePad.getByText("7", { exact: true })).toHaveCSS(
    "font-family",
    /Menlo/,
  );
  await templateCalculator.getByRole("button", { name: "清空" }).click();
  for (const key of ["1", "+", "1"])
    await templatePad.getByRole("button", { name: key, exact: true }).click();
  await templateCalculator
    .getByRole("button", { name: "完成", exact: true })
    .first()
    .click();
  await expect(page.locator(".entry-received input")).toHaveValue("24.60");
  await expect(
    page.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("12.30");
  await go("reports");
  const ring = page.locator(".donut");
  const totals = page.locator(".reports .totals strong");
  await expect(totals).toHaveText(["¥3.00", "¥0.00"]);
  await expect(totals.first()).toHaveCSS("color", "rgb(255, 172, 101)");
  await expect(totals.last()).toHaveCSS("color", "rgb(121, 186, 255)");
  const categoryLevel = page.locator(".category-level");
  await expect(categoryLevel).toHaveText("一级分类 ⇄");
  await categoryLevel.click();
  const systemBadge = page.locator(".rank .system-symbol");
  await expect(systemBadge).toHaveCSS("background-color", "rgb(18, 52, 86)");
  const category = page.locator('[data-category-path="餐饮/面"]');
  await expect(category).toHaveCSS("background-color", "rgb(102, 51, 153)");
  const gradient = await ring.evaluate(
    (el) => getComputedStyle(el).backgroundImage,
  );
  assert.match(
    gradient,
    /rgb\(226, 118, 115\) 0%, rgb\(226, 118, 115\) 66\.66/,
  );
  const ranks = await page.locator(".ranklabel").allTextContents();
  await go("theme");
  await select("分类统计图标颜色", "跟随饼图颜色");
  await go("reports");
  await expect(categoryLevel).toHaveText("一级分类 ⇄");
  await categoryLevel.click();
  await expect(systemBadge).toHaveCSS("background-color", "rgb(238, 173, 104)");
  await expect(totals).toHaveText(["¥3.00", "¥0.00"]);
  await expect(ring.locator("b")).toHaveText("¥3.00");
  await expect(category).toHaveCSS("background-color", "rgb(226, 118, 115)");
  assert.equal(
    await ring.evaluate((el) => getComputedStyle(el).backgroundImage),
    gradient,
  );
  assert.deepEqual(await page.locator(".ranklabel").allTextContents(), ranks);
  await expect(page.locator('[data-category-path="餐饮/面"]')).toHaveText("🍜");
  await expect(categoryLevel).toHaveText("全部分类 ⇄");
  await categoryLevel.click();
  await expect(page.locator('[data-category-path="餐饮"]')).toHaveCSS(
    "background-color",
    "rgb(226, 118, 115)",
  );
  await go("calendar");
  await button("记一笔").first().click();
  const pad = page.locator(".entry-pad");
  await expect(pad.getByRole("button", { name: "删除" })).toBeVisible();
  assert.deepEqual(
    (await pad.getByRole("button").allTextContents())
      .map((t) => t.trim())
      .slice(0, 4),
    ["7", "8", "⌫", "+"],
  );
  await expect(pad.getByText("×", { exact: true })).toHaveCount(0);
  await pad.getByText("7", { exact: true }).click();
  await pad.getByText("+", { exact: true }).click();
  await pad.getByText("1", { exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("7+1");
  await expect(pad.getByText("7", { exact: true })).toHaveCSS(
    "font-family",
    /Menlo/,
  );
  await page.getByRole("button", { name: "记账币种", exact: true }).click();
  await page.getByRole("dialog", { name: "选择货币" }).getByRole("button", { name: /USD \(/ }).click();
  await expect(page.getByRole("dialog", { name: "选择货币" })).toHaveCount(0);
  await button("金额计算器").click();
  const calculator = page.locator("dialog.amount-sheet[open]");
  const fx = calculator.getByRole("textbox", { name: "金额算式" });
  const rulePad = calculator.locator(".rule-pad");
  assert.deepEqual(
    (await rulePad.getByRole("button").allTextContents())
      .map((t) => t.trim())
      .slice(0, 4),
    ["7", "8", "⌫", "+"],
  );
  assert.ok(
    (await rulePad.getByText("7", { exact: true }).boundingBox()).height >= 62,
  );
  await fx.fill("1/0");
  await calculator
    .getByRole("button", { name: "完成", exact: true })
    .first()
    .click();
  await expect(calculator.getByRole("alert")).toHaveText("除数不能为零");
  await fx.fill("1/1024");
  await calculator
    .getByRole("button", { name: "完成", exact: true })
    .first()
    .click();
  await expect(page.locator(".entry-fx input")).toHaveValue("0.0009765625");
  await expect(
    page.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("7+1");
  await go("settings");
  await page.reload();
  await page.locator(".language-group > button").click();
  await button("English").click();
  await button("Appearance").click();
  await select("Theme mode", "Light mode");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(page.locator(".ipad-rail")).toBeVisible();
  await expect(row("Keyboard style")).toBeVisible();
  await go("calendar");
  await expect(page.locator('[data-heat="4"]')).toHaveAccessibleName(
    /Expense -2.00 Income 1.00/,
  );
  await go("books");
  await expect(page.locator('.day-pane [data-heat="4"]')).toBeVisible();
  await page.goto(base);
  await go("theme/keyboard");
  await page.reload();
  await button("Back").click();
  await expect(row("Keyboard style")).toBeVisible();
  await button("Back").click();
  await page.locator(".language-group > button").click();
  await button("繁體中文").click();
  await button("外觀").click();
  await expect(row("鍵盤樣式")).toBeVisible();
  await row("鍵盤樣式").click();
  await expect(
    page.getByRole("switch", { name: "顯示乘除運算符" }),
  ).toBeVisible();
  await page.locator(".appearance-settings header button").click();
  await page.setViewportSize({ width: 393, height: 390 });
  await row("記帳數字字體").click();
  await button("ChalkboardSE").click();
  await button("關閉").click();
  await expect(row("記帳數字字體")).toHaveText(/Menlo/);
  assert.deepEqual(errors, []);
  console.log(
    "PASS Appearance navigation, pickers, keyboard, owner isolation, calendar, locales and responsive layout",
  );
} finally {
  await browser.close();
}
