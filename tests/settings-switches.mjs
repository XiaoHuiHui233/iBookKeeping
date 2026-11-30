import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
try {
  for (const [width, height, colorScheme] of [[393, 852, "dark"], [1024, 768, "light"]]) {
    const page = await browser.newPage({ viewport: {width, height}, colorScheme, hasTouch: true });
    const books = [{id: 1, name: "First"}, {id: 2, name: "Second"}];
    const plan = {id: 8, kind: "flexible", name: "Fixture plan", saved: 1234, target: 5000,
      currency: "CNY", start: "2000-01-01", end: "2099-01-01", parameters: {}, checks: []};
    const settings = {};
    let lastScope;
    let version = 0, reject = false;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      assert.equal(url.hostname, "fixture.test");
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({path: resolve("dist", url.pathname.slice(1) || "index.html")});
      const op = url.pathname.split("/").pop();
      if (op === "write") {
        const {action, data} = route.request().postDataJSON();
        assert.equal(action, "settings");
        const key = Object.keys(data).find(k => k !== "owner");
        assert.ok(["multiBookEnabled", "savingsEnabled"].includes(key));
        assert.deepEqual(data, {owner: 7, [key]: ! (settings[key] ?? (key === "savingsEnabled"))});
        if (reject) return route.fulfill({status: 409, json: {error: "Fixture rejection"}});
        settings[key] = data[key];
        version++;
      }
      if (op === "state") lastScope = url.searchParams.get("book");
      const responses = {session: {user: "fixture", profileId: 7}, "state-version": {version: String(version)},
        state: {books, accounts: [], events: [], savings: [plan], settings}, month: {rows: []}};
      return route.fulfill({json: responses[op] || {}});
    });
    const go = path => page.goto("http://fixture.test/#" + path);
    const multi = page.getByRole("switch", {name: "多账本功能"});
    const savings = page.getByRole("switch", {name: "存钱功能"});
    const check = async (m, s) => {
      await expect(multi).toHaveAttribute("aria-checked", String(m));
      await expect(savings).toHaveAttribute("aria-checked", String(s));
    };
    await go("settings");
    await check(false, true);
    assert.deepEqual(await multi.locator("..").locator(":scope > button").allTextContents().then(a=>a.map(x=>x.trim())),
      ["资产设置","统计设置","模板设置","退款设置","多账本功能","存钱功能","记账位置","账单图片","时间设置"]);
    if (process.env.SWITCH_SCREENSHOT_DIR)
      await multi.locator("..").screenshot({path: resolve(process.env.SWITCH_SCREENSHOT_DIR, colorScheme + ".png")});
    reject = true;
    await savings.click();
    await expect(page.getByText("Fixture rejection", {exact:true})).toBeVisible();
    await check(false,true);
    reject = false;
    await multi.press("Space");
    await check(true,true);
    await go("bookSettings");
    await page.locator("select").selectOption("2");
    await go("settings");
    await savings.tap();
    await check(true,false);
    reject = true;
    await multi.click();
    await expect(page.getByText("Fixture rejection", {exact:true})).toBeVisible();
    await check(true,false);
    assert.equal(lastScope, "2");
    reject = false;
    await multi.click();
    await check(false,false);
    assert.equal(lastScope, "1");
    await page.reload();
    await check(false,false);
    await go("bookSettings");
    await expect(page.getByText("当前账本：First")).toBeVisible();
    await expect(page.getByText("新建账本")).toHaveCount(0);
    await go("savings");
    await expect(page).toHaveURL(/#books$/);
    await expect(page.getByRole("button", {name:"存钱", exact:true})).toHaveCount(0);
    await page.evaluate(() => {
      history.pushState(null, "", "#savings");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page).toHaveURL(/#books$/);
    await go("savings/archive/7/1/8/edit");
    await expect(page).toHaveURL(/#books$/);
    await go("settings");
    await savings.click();
    await check(false,true);
    await go("savings");
    await page.getByRole("button", { name:"更多", exact:true }).click();
    await page.getByRole("button", { name:"已归档计划", exact:true }).click();
    await expect(page.locator(".archive-empty")).toHaveText("暂无数据");
    await page.getByRole("button", { name:"返回" }).click();
    await expect(page).toHaveURL(/#savings$/);
    if (width > 960) await page.getByRole("button", {name:plan.name}).click();
    await expect(page.locator("progress")).toHaveAttribute("value", "1234");
    await go("settings");
    await multi.click();
    await go("bookSettings");
    await expect(page.locator("select option")).toHaveText(["First","Second"]);
    await page.close();
  }
} finally { await browser.close(); }

execFileSync("python3", ["-B", "-c", `
from copy import deepcopy
import sys
from unittest.mock import Mock, patch
db = Mock()
db.transaction.atomic = lambda f: f
with patch.dict(sys.modules, {"django.db": db, "django.utils": Mock(), "ledger.models": Mock()}):
    from ledger import service
    s = service.initial()
    s.update(books=[{"id":1},{"id":2}], events=[{"id":3,"book":2}], savings=[{"id":4,"saved":1234}])
    before = deepcopy(s)
    assert service.FEATURE_DEFAULTS == {"multiBookEnabled":False, "savingsEnabled":True}
    for key in service.FEATURE_DEFAULTS:
        assert key in service.OWNER_SETTING_FLAGS and key not in s["settings"]
        for invalid in [None, 0, 1, "true", []]:
            try: service.mutate(s, "settings", {key:invalid})
            except ValueError: pass
            else: raise AssertionError(invalid)
        for value in [True, False]:
            service.mutate(s, "settings", {key:value})
            assert s["settings"][key] is value
        del s["settings"][key]
    assert s == before
`], {stdio:"inherit"});
