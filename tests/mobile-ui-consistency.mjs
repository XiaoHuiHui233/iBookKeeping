import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
const evidence = process.env.MOBILE_UI_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });
try {
  for (const [width, height, top, colorScheme] of [
    [320, 568, 0, "light"],
    [375, 667, 47, "dark"],
    [393, 852, 47, "light"],
    [430, 932, 0, "dark"],
    [744, 1133, 0, "light"],
    [768, 1024, 0, "light"],
    [1024, 768, 0, "dark"],
    [1194, 834, 0, "light"],
    [852, 393, 0, "light"],
    [1280, 800, 0, "light"],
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
      locale: "en-US",
      colorScheme,
      serviceWorkers: "block",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(5000);
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top, bottom: top ? 34 : 0 },
    });
    const writes = [];
    const fields = {
      operation: "expense",
      currency: "USD",
      amount: "1234567890.12",
      book: 1,
      category: "其他",
      period: "month",
      monthDays: [1],
      date: "2026-01-01",
    };
    const rows = Array.from({ length: 18 }, (_, i) => ({
      id: i + 1,
      book: 1,
      version: 1,
      name: "旅行费用与家庭共同预算".repeat(4) + i,
      fields,
    }));
    const accounts = rows.map((row) => ({
      id: row.id,
      name: "合成账户" + row.id,
      kind: "现金",
      currency: "CNY",
      visible: true,
      balance: 12345678900,
    }));
    const claim = {
      id: 1,
      event: 1,
      note: "车费",
      category: "交通",
      date: "2026-01-01",
      remaining: 1000,
      displayMinor: 1000,
      expense: 1000,
      original: 1000,
      sourceAccounts: [],
      destinationAccounts: [],
      receiptEvents: [],
      canSettle: true,
    };
    const groupNames = ["合成甲", "合成乙"];
    const groups = groupNames.map((name, i) => ({ id: i + 1, name }));
    const expense = Object.fromEntries(
      groups.map(({ name }) => [
        name,
        { name, parent: "", icon: "legacy:wallet", color: "#567890" },
      ]),
    );
    const rules = rows.map((row) => ({
      ...row,
      remaining: null,
      params: { ...fields, name: row.name },
    }));
    rules.at(-1).params.name = "房租";
    const plan = {
      id: 1,
      format: 2,
      next: "2026-02-01",
      params: { ...fields, mode: "purchase", name: rows[0].name, account: 1 },
      rows: [
        { principal: 123456789012, interest: 100, posted: 1 },
        { principal: 123456789012, interest: 100 },
      ],
      continuationVersion: 1,
    };
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, "https://fixture.test");
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({
          path: resolve(
            process.env.MOBILE_UI_DIST || "dist",
            decodeURIComponent(url.pathname.slice(1)) || "index.html",
          ),
        });
      const op = url.pathname.split("/").pop();
      if (op === "write") writes.push(route.request().postDataJSON());
      const fixtures = {
        session: { user: "sample", profileId: 7 },
        "state-version": { version: "1" },
        state: {
          books: [{ id: 1, name: "合成账本" }],
          accounts,
          catalogs: { 1: { expense } },
          tagCatalogs: {
            1: { enabled: true, version: "fixture", tags: [], groups },
          },
          events: rows.map((row) => ({
            id: row.id,
            rule: 1,
            book: 1,
            kind: "expense",
            category: "其他",
            date: "2026-01-01",
            time: "12:00",
            note: row.name,
            currency: "USD",
            expense: 123456789012,
            income: 0,
            postings: [],
            tags: [],
            canRefund: true,
            canEdit: true,
            canDelete: true,
          })),
          installments: [
            { ...plan, archived: true, id: 3 },
            { ...plan, id: 2, continuationVersion: null },
            plan,
          ],
          historicalInstallments: {
            book: 1,
            cards: [
              {
                key: "historical",
                archived: false,
                name: "历史分期",
                currency: "CNY",
                account: 1,
                total: 1000,
                remaining: 500,
                interest: 0,
                links: [{ event: 1, ordinal: 1, role: "principal" }],
              },
            ],
          },
          rules,
          transactionTemplates: rows,
          settings: { templatesEnabled: true, claims: true },
        },
        report: {
          days: [],
          components: {},
          income: 0,
          expense: 0,
          previousExpense: 0,
          matched: 0,
          start: "2026-01-01",
          end: "2026-01-31",
          scope: { books: [1], tags: [], accounts: [] },
        },
        reimbursements: { rows: [claim] },
        month: { rows: [], days: {} },
      };
      return route.fulfill({ json: fixtures[op] || {} });
    });
    const swipe = async (row, dx, dy) => {
      await row.locator("..").scrollIntoViewIfNeeded();
      const b = await row.boundingBox();
      assert.ok(b);
      const x = dx > 0 ? 36 : width - 36,
        y = b.y + b.height / 2;
      for (const [type, fraction] of [
        ["touchStart", 0],
        ["touchMove", 0.4],
        ["touchMove", 1],
        ["touchEnd", 1],
      ]) {
        await client.send("Input.dispatchTouchEvent", {
          type,
          touchPoints:
            type === "touchEnd"
              ? []
              : [{ x: x + dx * fraction, y: y + dy * fraction }],
        });
      }
    };
    for (const [route, label] of [
      ["accountTemplates", "模板帮助"],
      ["claimSettings", "报销帮助"],
    ]) {
      await page.goto("https://fixture.test/#" + route);
      const trigger = page.getByRole("button", { name: label, exact: true });
      await expect(trigger).toBeVisible();
      const measurement = await trigger.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        const hit = (dx, dy) =>
          el.contains(document.elementFromPoint(x + dx, y + dy));
        return {
          width: b.width,
          height: b.height,
          x,
          y,
          edgeHits: [
            [20, 0],
            [-20, 0],
            [0, -20],
            [0, 20],
          ].map(([dx, dy]) => hit(dx, dy)),
          rootWidth: document.documentElement.scrollWidth,
        };
      });
      console.log(width, height, label, JSON.stringify(measurement));
      if (evidence)
        await page.screenshot({
          path: resolve(evidence, width + "-" + label + ".png"),
        });
      assert.equal(measurement.rootWidth, width);
      if (width <= 430) {
        assert.ok(measurement.edgeHits.every(Boolean), "44px help target");
        await page.touchscreen.tap(measurement.x + 20, measurement.y);
      } else {
        assert.ok(!measurement.edgeHits.some(Boolean), "default hit area");
        await trigger.tap();
      }
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      assert.deepEqual(writes, []);
    }
    if (width <= 430) {
      const button = (name) => page.getByRole("button", { name, exact: true });
      await page.goto("https://fixture.test/#assets");
      const more = page
        .locator(
          ".page.assets .topline [aria-haspopup=dialog][data-menu-trigger]",
        )
        .last();
      await more.tap();
      await expect(more).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(more).toHaveAttribute("aria-expanded", "false");
      await page.goto("https://fixture.test/#reports");
      await button("筛选").tap();
      const filters = page.getByRole("dialog", { name: "统计筛选" });
      await filters.getByLabel("合成账户1", { exact: true }).check();
      await filters.getByRole("button", { name: "关闭" }).tap();
      await button("筛选").tap();
      await expect(
        filters.getByLabel("合成账户1", { exact: true }),
      ).not.toBeChecked();
      await page.keyboard.press("Escape");
      await page.locator(".page.reports > .topline").getByRole("button", { name: "Open Settings", exact: true }).tap();
      await button("Categories").tap();
      await button("管理合成甲").tap();
      const categoryMenu = page.getByRole("dialog", { name: "一级分类操作" });
      await categoryMenu.getByRole("button", { name: "排序" }).tap();
      const grip = button("排序 合成甲");
      await grip.press("Space");
      await grip.press("End");
      await grip.press("Escape");
      await button("返回分类列表").tap();
      await page.goto("https://fixture.test/#taxonomy");
      await page.reload();
      await button("合成甲操作").tap();
      await button("排序").tap();
      const grips = page.locator(".tm-sort button");
      const [a, b] = await Promise.all([
        grips.first().boundingBox(),
        grips.last().boundingBox(),
      ]);
      for (const [type, point] of [
        ["touchStart", a],
        ["touchMove", b],
        ["touchEnd", null],
      ]) {
        await client.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: point
            ? [{ x: point.x + point.width / 2, y: point.y + point.height / 2 }]
            : [],
        });
      }
      await expect(grips.first()).toHaveAccessibleName("移动合成乙");
      await button("返回").tap();
      await expect(grips).toHaveCount(0);
      assert.deepEqual(writes, []);
      await page.goto("https://fixture.test/#claims");
      await page.getByLabel("选择车费").check();
      const settle = page.getByRole("button", { name: "报销", exact: true });
      await settle.tap();
      const drawer = page.locator("dialog.accounts");
      const bounds = await drawer.boundingBox();
      assert.ok(
        bounds && bounds.y >= 0 && bounds.y + bounds.height <= height + 1,
      );
      const last = drawer.locator(".account-row").last();
      await last.scrollIntoViewIfNeeded();
      assert.ok(await drawer.evaluate((el) => el.scrollTop > 0));
      await last.tap();
      await page.getByRole("button", { name: "取消", exact: true }).tap();
      await expect(settle).toBeFocused();
      assert.deepEqual(writes, []);
      for (const [route, actionCount, frontSelector, traySelector] of [
        ["rules", 4, ".rule-item", ".rule-tray"],
        ["templateList", 2, ".rule-item", ".rule-tray"],
        ["rule-bills/1", 3, ".swipe-row .row", ".swipe-actions"],
      ]) {
        if (route === "rule-bills/1" && [320, 393].includes(width)) {
          await page.goto("https://fixture.test/#rules");
          await page.reload();
          const rule = page.locator(".rule-list .rule-item").first();
          await rule.press("ArrowLeft");
          await expect(rule).toHaveAttribute("aria-expanded", "true");
          await expect(rule).toHaveCSS("transform", "matrix(1, 0, 0, 1, -224, 0)");
          await button("查看账单").press("Enter");
          await page.waitForURL("**/#rule-bills/1");
        } else {
          await page.goto("https://fixture.test/#" + route);
        }
        if (route === "rule-bills/1") {
          const sort = button("账单排序");
          if ([320, 393].includes(width)) {
            const header = page.locator(".page > .topline");
            const heading = header.getByRole("heading", { name: rows[0].name, exact: true });
            await expect(heading).toBeVisible();
            const card = page.locator(".page > section").first();
            await expect(card).toBeVisible();
            await header.evaluate(el => {
              for (let p = el.parentElement; p; p = p.parentElement)
                p.scrollTo({ top: 0, behavior: "instant" });
              window.scrollTo({ top: 0, behavior: "instant" });
            });
            await expect.poll(() => header.evaluate(async el => {
              for (let frame = 0; frame < 2; frame++) {
                await new Promise(requestAnimationFrame);
                if (window.scrollY !== 0) return false;
                for (let p = el.parentElement; p; p = p.parentElement)
                  if (p.scrollTop !== 0) return false;
              }
              return true;
            })).toBe(true);
            if (evidence) await page.screenshot({ path: resolve(evidence, width + "-rule-bills-title.png") });
            const [bar, title, first, back, more] = await Promise.all(
              [header, heading, card, header.getByRole("button", { name: "Back", exact: true }), sort]
                .map((element) => element.boundingBox()),
            );
            console.log(width, "rule bills title", { bar, title, first, back, more });
            assert.ok(bar.y >= 0);
            for (const box of [back, more]) {
              assert.ok(box.width >= 36 && box.height >= 36);
              assert.ok(box.x >= 0 && box.y >= 0 &&
                box.x + box.width <= width && box.y + box.height <= height);
            }
            assert.ok(title.y >= bar.y && title.y + title.height <= bar.y + bar.height,
              "visible title must fit within header");
            assert.ok(title.y + title.height <= first.y);
            await expect(heading).toHaveAttribute("title", rows[0].name);
            await expect(heading).toHaveCSS("text-overflow", "ellipsis");
            assert.ok(await heading.evaluate(el => el.scrollWidth > el.clientWidth));
            assert.ok(title.width > 0 && title.height > 0 &&
              title.x >= back.x + back.width && title.x + title.width <= more.x);
            for (const control of [header.getByRole("button", { name: "Back", exact: true }), sort]) {
              assert.ok(await control.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const x = r.left + r.width / 2, y = r.top + r.height / 2;
                return [[r.left + 2, y], [r.right - 2, y], [x, r.top + 2], [x, r.bottom - 2]]
                  .every(([cx, cy]) => el.contains(document.elementFromPoint(cx, cy)));
              }));
            }
          }
          await sort.tap();
          await button("按金额排序").tap();
          await button("升序").tap();
          await expect(sort).toBeFocused();
        }
        const fronts = page.locator(frontSelector);
        await expect(fronts.first()).toBeVisible();
        const rowHeight = (await fronts.first().boundingBox()).height;
        console.log(width, route, "row height", rowHeight);
        assert.ok(
          rowHeight < height / 2,
          "two representative rows fit on the screen",
        );
        await swipe(fronts.first(), -145, 0);
        await expect(fronts.first()).toHaveAttribute("aria-expanded", "true");
        await swipe(fronts.nth(1), -145, 0);
        await expect(fronts.first()).toHaveAttribute("aria-expanded", "false");
        const tray = page.locator(traySelector + ":not([inert])");
        await expect(tray).toHaveCount(1);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        const actions = tray.getByRole("button");
        await expect(actions).toHaveCount(actionCount);
        for (const action of await actions.all()) {
          await expect
            .poll(() =>
              action.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const x = r.x + r.width / 2,
                  y = r.y + r.height / 2;
                return [
                  [r.left + 3, y],
                  [r.right - 3, y],
                  [x, r.top + 3],
                  [x, r.bottom - 3],
                ].every(([cx, cy]) =>
                  el.contains(document.elementFromPoint(cx, cy)),
                );
              }),
            )
            .toBe(true);
        }
        console.log(
          width,
          route,
          "actions",
          actionCount,
          "track",
          route === "rule-bills/1"
            ? "ledger"
            : await fronts
                .nth(1)
                .locator(".rule-copy,.template-copy")
                .evaluate((el) => getComputedStyle(el).gridTemplateColumns),
        );
        if (evidence)
          await page.screenshot({
            path: resolve(
              evidence,
              width + "-" + route.replace("/", "-") + "-actions.png",
            ),
          });
        await swipe(fronts.nth(1), 135, 0);
        await expect(fronts.nth(1)).toHaveAttribute("aria-expanded", "false");
        const previous = await fronts.nth(1).boundingBox();
        await swipe(fronts.nth(1), 0, -100);
        await expect
          .poll(async () => (await fronts.nth(1).boundingBox()).y)
          .toBeLessThan(previous.y);
        await expect(tray).toHaveCount(0);
        assert.equal(new URL(page.url()).hash, "#" + route);
        assert.deepEqual(writes, []);
      }
    }
    if ([320, 393].includes(width)) {
      await page.goto("https://fixture.test/#rule-bills/" + rules.at(-1).id);
      const header = page.locator(".page > .topline");
      const shortTitle = header.getByRole("heading", { name: "房租", exact: true });
      await expect(shortTitle).toBeVisible();
      const bar = await header.boundingBox();
      const title = await shortTitle.boundingBox();
      assert.equal(bar.height, 40);
      assert.ok(Math.abs(title.x + title.width / 2 - width / 2) < 1);
      assert.ok(await shortTitle.evaluate(el => el.scrollWidth === el.clientWidth));
    }
    if (width > 600) {
      await page.goto("https://fixture.test/#rule-bills/1");
      const row = page.locator(".swipe-row .row").first();
      await expect(row).toHaveCSS("flex-wrap", "nowrap");
      if (evidence)
        await page.screenshot({
          path: resolve(evidence, width + "-ledger.png"),
        });
      await page.goto("https://fixture.test/#rules");
      const copy = page.locator(".rule-copy").first();
      await expect(copy).toBeVisible();
      if (evidence)
        await page.screenshot({
          path: resolve(evidence, width + "-rules.png"),
        });
    }
    await page.goto("https://fixture.test/#installments");
    await page.reload();
    const shells = page.locator(".inst-page .rule-shell");
    await expect(shells).toHaveCount(3);
    if (evidence && width >= 768)
      await page.screenshot({
        path: resolve(evidence, width + "-installments.png"),
      });
    if (width > 600) {
      for (const [index, count] of [[0, 4], [1, 3]]) {
        const shell = shells.nth(index);
        const front = shell.locator(":scope > button");
        await front.press("ArrowLeft");
        await expect(shell.locator(".rule-tray button")).toHaveCount(count);
        await expect(shell.locator(".rule-tray")).toHaveCSS("width", "180px");
        await expect(front).toHaveCSS("transform", "matrix(1, 0, 0, 1, -180, 0)");
        await front.press("Escape");
      }
    }
    if ([320, 393].includes(width)) {
      async function checkActions(shell, labels) {
        const front = shell.locator(":scope > button");
        await front.scrollIntoViewIfNeeded();
        await swipe(front, -145, 0);
        await expect(front).toHaveAttribute("aria-expanded", "true");
        const tray = shell.locator(".rule-tray");
        const distance = labels.reduce(
          (total, label) => total + (label === "查看关联流水" ? 80 : 60),
          0,
        );
        await expect(tray).toHaveCSS("width", distance + "px");
        await expect(front).toHaveCSS(
          "transform",
          `matrix(1, 0, 0, 1, -${distance}, 0)`,
        );
        const buttons = tray.locator("button");
        await expect(buttons).toHaveText(labels);
        await expect
          .poll(() =>
            buttons.evaluateAll((items) =>
              items.flatMap((button) => {
                const shell = button
                  .closest(".rule-shell")
                  .getBoundingClientRect();
                const label = document.createRange();
                label.selectNodeContents(button.lastChild);
                const boxes = [button, button.querySelector("span"), label].map(
                  (el) => el.getBoundingClientRect(),
                );
                const visible = boxes.every(
                  (b) =>
                    b.width > 0 &&
                    b.left >= Math.max(0, shell.left) - 0.5 &&
                    b.right <= Math.min(innerWidth, shell.right) + 0.5 &&
                    b.top >= Math.max(0, shell.top) &&
                    b.bottom <= Math.min(innerHeight, shell.bottom),
                );
                const hit = boxes.every((b) =>
                  [b.left + 2, (b.left + b.right) / 2, b.right - 2].every((x) =>
                    button.contains(
                      document.elementFromPoint(x, (b.top + b.bottom) / 2),
                    ),
                  ),
                );
                return visible && hit ? [] : [button.textContent.trim()];
              }),
            ),
          )
          .toEqual([]);
        return front;
      }
      const front = await checkActions(shells.first(), [
        "完结",
        "查看关联流水",
        "编辑",
        "删除",
      ]);
      await expect(shells.first().getByText("删除")).toBeDisabled();
      for (const action of ["完结", "查看关联流水", "编辑"])
        await expect(
          shells.first().getByRole("button", { name: action }),
        ).toBeEnabled();
      await swipe(front, 120, 0);
      await expect(front).toHaveAttribute("aria-expanded", "false");
      await expect(front).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
      await swipe(front, 0, -80);
      await expect(front).toHaveAttribute("aria-expanded", "false");
      await checkActions(shells.nth(1), ["完结", "编辑", "删除"]);
      await checkActions(shells.last(), ["查看关联流水"]);
      await page.getByRole("button", { name: "已归档分期 ›" }).click();
      await expect(
        page.getByRole("region", { name: "已归档分期" }),
      ).toBeVisible();
      await checkActions(shells.first(), ["查看关联流水"]);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
