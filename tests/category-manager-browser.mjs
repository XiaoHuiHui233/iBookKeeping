// Local dist only. Optional second argument saves the matrix outside the source tree.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const dist = resolve(process.argv[2] || "dist"),
  output = process.argv[3];
if (output) await mkdir(output, { recursive: true });
const groups = JSON.parse(
  await readFile(new URL("../ledger/expense_categories.json", import.meta.url)),
);
const expense = {};
for (const [root, children] of Object.entries(groups)) {
  for (const name of [root, ...children]) {
    const parent = root === name ? "" : root,
      key = parent ? `${root}/${name}` : name;
    expense[key] = {
      parent,
      name,
      icon: `mask:${key}`,
      color: "#f16554",
      hidden: false,
    };
  }
}
const bills = Array.from({ length: 11 }, (_, id) => ({
  id: id + 1,
  book: 1,
  canEdit: true,
  date: `2026-01-0${id < 2 ? 3 : id < 8 ? 2 : 1}`,
  time: "12:30",
  kind: "expense",
  category: "餐饮/外卖",
  categoryPath: "餐饮/外卖",
  expense: 100 + id,
  income: 0,
  note: "合成数据",
  currency: "CNY",
  postings: [],
  tags: id === 0 ? ["#样例"] : [],
}));
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
const errors = [],
  metrics = {},
  assets = {},
  fonts = {};
const origin = "http://category.test";
async function exercise(width, height, colorScheme, insets) {
  const matrix = width === 393 && !!insets;
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    locale: "zh-CN",
    serviceWorkers: "block",
    colorScheme,
    reducedMotion: "reduce",
    deviceScaleFactor: matrix ? 3 : 1,
  });
  const cdp = await page.context().newCDPSession(page);
  if (insets) await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  let style = "线性";
  await page.context().routeWebSocket("**/*", (ws) => ws.close());
  await page.context().route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = decodeURIComponent(url.pathname.slice(1));
    if (url.origin !== origin || /(^|\/)\.\.?(\/|$)|^\/|\\/.test(path))
      return route.abort();
    if (!path.startsWith("api/") && req.method() === "GET") {
      const file = resolve(dist, path || "index.html");
      assets[path || "index.html"] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      return route.fulfill({ path: file });
    }
    const op = path.split("/").at(-1);
    const responses = {
      session: {
        profileId: 7,
        user: "fixture",
        systemAppearance: { style, icons: {} },
      },
      state: {
        catalogs: { 1: { expense, income: {} } },
        books: [{ id: 1, name: "样例" }],
        accounts: [],
        events: [],
        settings: {},
      },
      "state-version": { version: "1" },
      month: { rows: [], days: {}, expense: 0, income: 0, after: null },
      "category-preview": { count: bills.length, bills },
    };
    if (
      !Object.hasOwn(responses, op) ||
      (req.method() !== "GET" && op !== "category-preview")
    ) {
      errors.push([req.method(), path]);
      return route.abort();
    }
    return route.fulfill({ json: responses[op] });
  });
  const loc = (s) => page.locator(s),
    manager = loc(".cat-manager"),
    root = loc(".roots"),
    more = loc(".roots .more").first();
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const tap = async (name) => btn(name).tap();
  const box = async (l) => {
    const { x, y, width, height } = await l.boundingBox();
    return [x, y, width, height].map(Math.round);
  };
  async function snap(key, selector) {
    const el = loc(selector).first();
    await el.waitFor();
    if (output) {
      await page.waitForTimeout(140);
      await page.screenshot({
        path: `${output}/${key}.png`,
        animations: "disabled",
      });
    }
    metrics[key] = {
      rect: await box(el),
      scroll: await manager.evaluate((e) => e.scrollTop),
      width,
      height,
      colorScheme,
      insets,
      dpr: await page.evaluate(() => devicePixelRatio),
      theme: await manager.evaluate((e) => getComputedStyle(e).colorScheme),
      dialog: await loc("dialog[open]").evaluateAll((nodes) =>
        nodes.map((e) => e.ariaLabel),
      ),
    };
  }
  const top = () => manager.evaluate((e) => (e.scrollTop = 0));
  const end = () => manager.evaluate((e) => (e.scrollTop = e.scrollHeight));
  async function enter() {
    await page.goto(origin + "/#settings");
    await tap("分类管理");
    await root.waitFor();
  }
  async function close(selector) {
    await page.keyboard.press("Escape");
    await loc(selector).waitFor({ state: "detached" });
  }
  async function action(name, selector) {
    await more.tap();
    await tap(name);
    await loc(selector).first().waitFor();
  }
  const first = loc(".children button").first();
  const styles = ".system-sheet[open]",
    flow = ".flow-dialog",
    menu = '[aria-label="一级分类操作"]';
  await enter();
  await snap(matrix ? "collapsed" : "collapsed-" + width, ".parent");
  if (matrix) {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root: doc } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", {
      nodeId: doc.nodeId,
      selector: ".parent .category-name",
    });
    fonts.label = (
      await cdp.send("CSS.getPlatformFontsForNode", { nodeId })
    ).fonts;
    metrics.control = await box(loc(".root-list > header .segments"));
    metrics.rootIcon = await box(loc(".parent .category-symbol").first());
    await tap("数码");
    await snap("digital", ".children");
    await tap("数码");
    const drag = (type, y) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y ? [{ x: 188, y }] : [],
      });
    await drag("touchStart", 600);
    for (let y = 570; y >= 420; y -= 30) {
      await drag("touchMove", y);
      await page.waitForTimeout(32);
    }
    await page.waitForTimeout(140);
    await drag("touchEnd");
    await page.waitForFunction(
      () => document.querySelector(".cat-manager").scrollTop > 50,
    );
    assert.equal((await box(loc(".root-list > header")))[1], 0);
    await top();
    await page.waitForTimeout(250);
    await more.tap();
    await snap("root", menu);
    await close(menu);
    await action("归档", flow);
    await snap("archive", flow);
    await close(flow);
    await action("查看账单", ".category-day");
    await snap("bills", ".category-day");
    assert.equal(
      await loc(".date-heading")
        .first()
        .evaluate((e) => getComputedStyle(e).fontSize),
      "12px",
    );
    await close(flow);
    await action("迁移数据", ".targets");
    await snap("migrate", flow);
    await close(flow);
    await tap("日用");
    await snap("daily", ".children");
    for (const [title, k] of [
      ["调整为二级分类", "demote"],
      ["删除分类", "delete"],
    ]) {
      await action(title, ".category-notice");
      await loc(menu).waitFor({ state: "detached" });
      await snap(k, ".category-notice");
    }
    await action("批量修改颜色", ".swatches");
    await snap("color", flow);
    await close(flow);
    await tap("日用");
    await action("批量编辑", ".family-card");
    await snap("batch", ".family-card");
    const group = loc(".family-head > input").first();
    assert.ok(
      await group.evaluate(
        (e) =>
          getComputedStyle(e, "::after").backgroundColor ===
          "rgb(255, 255, 255)",
      ),
    );
    await group.tap();
    assert.ok(await btn("操作").isDisabled());
    await group.tap();
    const item = loc(".children-grid input").first();
    await item.tap();
    assert.ok(await group.evaluate((e) => e.indeterminate));
    await item.tap();
    await tap("操作");
    await snap("actions", ".flow-dialog.center");
    await close(".flow-dialog.center");
    await close(flow);
    await end();
    await tap("分类分享");
    await snap("share", '[aria-label="分类分享"]');
    await close('[aria-label="分类分享"]');
    await top();
  }
  await tap("餐饮");
  await first.tap();
  await snap(matrix ? "child" : "child-" + width, '[aria-label="子分类操作"]');
  await tap("排序");
  await snap(matrix ? "sort" : "sort-" + width, ".child-sort li");
  await tap("返回分类列表");
  await loc(".child-sort").waitFor({ state: "detached" });
  if (matrix) {
    await tap("小聚");
    assert.equal((await box(loc('[aria-label="子分类操作"]')))[0], 52);
    await close('[aria-label="子分类操作"]');
    await tap("服饰");
    await top();
    await snap("food", ".children");
    for (const [key, name, center, span] of [
      ["home", "日用", 178, 3],
      ["apps", "应用软件", 134, 4],
      ["fun", "娱乐", 160, 3],
      ["car", "汽车", 141, 5],
      ["social", "人情", 128, 4],
    ]) {
      const index = Object.keys(groups).indexOf(name);
      for (const label of Object.keys(groups).slice(index, index + span)) {
        const row = btn(label);
        if ((await row.getAttribute("aria-expanded")) === "true") continue;
        await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
        await row.tap();
      }
      await btn(name).evaluate((e, c) => {
        const r = e.getBoundingClientRect();
        e.closest("dialog").scrollTop += r.top + r.height / 2 - c;
      }, center);
      await snap(key, `[aria-label="${name}"][aria-expanded=true]`);
    }
    await end();
    await snap("bottom", ".cat-manager footer");
    assert.equal((await box(loc(".root-list > header")))[1], 0);
    assert.ok(
      await btn("长期消耗品")
        .locator(".category-name")
        .evaluate((e) => e.scrollWidth > e.clientWidth),
    );
  }
  await end();
  await tap("系统图标管理");
  await snap(matrix ? "system" : "system-" + width, ".system-group button");
  if (matrix) {
    metrics.systemIcon = await box(loc(".system-symbol").first());
    assert.equal(await loc(".system-group button").count(), 23);
    assert.deepEqual(await loc(".system-group h3").allTextContents(), [
      "报销",
      "退款",
      "转账",
      "分期",
      "应付",
      "应收",
      "账户调整",
      "其他",
    ]);
    await end();
    await snap("system-end", ".system-group:last-of-type");
    await tap("分期本金");
    await snap("single", styles);
    await tap("取消");
    await loc(styles).waitFor({ state: "hidden" });
    await top();
    await tap("系统图标选项");
    await snap("more", styles);
    await tap("设置图标风格");
    await snap("style", styles);
    for (const [k, v] of [
      ["emoji-clear", "Emoji:透明"],
      ["emoji-bg", "Emoji:系统"],
      ["color-clear", "彩色:透明"],
      ["color-bg", "彩色:系统"],
      ["style2", "线性"],
    ]) {
      style = v;
      await page.goto("about:blank");
      await enter();
      await end();
      await tap("系统图标管理");
      assert.equal(
        await loc(".system-heading small").textContent(),
        "当前图标风格：" + v.replace(/:(.+)/, "（$1）"),
      );
      if (k === "style2") {
        await tap("系统图标选项");
        await tap("设置图标风格");
        await snap(k, styles);
      } else await snap(k, ".system-group button");
    }
    await tap("彩色");
    await snap("background", styles);
    await tap("取消");
    await btn("线性").waitFor();
    await tap("取消");
    await btn("设置图标风格").waitFor();
    await tap("取消");
    await loc(styles).waitFor({ state: "hidden" });
  }
  assert.ok(await manager.evaluate((e) => e.scrollWidth === e.clientWidth));
  await page.close();
}
try {
  await exercise(393, 852, "dark", { top: 59, bottom: 34 });
  await exercise(1194, 830, "light");
  await exercise(320, 568, "light");
} finally {
  if (output)
    await writeFile(
      `${output}/metrics.json`,
      JSON.stringify({ metrics, assets, errors, fonts }, null, 2),
    );
  await browser.close();
  if (errors.length) console.error(errors);
}
assert.deepEqual(errors, []);
assert.deepEqual(metrics.collapsed.rect, [36, 123, 321, 65]);
assert.deepEqual(metrics.rootIcon, [55, 138, 35, 35]);
assert.equal(metrics.food.rect[3], 327);
assert.deepEqual(metrics.systemIcon, [40, 161, 35, 35]);
assert.equal(metrics.single.rect[3], 238);
assert.deepEqual(metrics.child.rect, [101, 59, 240, 528]);
assert.deepEqual(metrics.batch.rect, [18, 123, 357, 322]);
assert.deepEqual(metrics.share.rect, [37, 343, 320, 192]);
assert.equal(metrics.sort.rect[1], 123);
assert.equal(metrics.migrate.rect[1], 444);
assert.equal(metrics.color.rect[1], 700);
console.log(
  "Category management: dark safe-area phone, narrow light phone and tablet passed",
);
