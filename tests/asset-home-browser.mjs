import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

// Read-only when pointed at a deployed build: only exact files from dist can
// reach the network, and every API request is answered locally or rejected.
const target = process.env.ASSET_HOME_ENTRY;
const entry = new URL(target || "https://fixture.test/");
const dist = await realpath(process.env.MOBILE_UI_DIST || "dist");
const output = process.env.ASSET_HOME_EVIDENCE;
const baseline = process.env.ASSET_HOME_CAPTURE_BASELINE === "1";
if (target) assert.ok([
  "http://192.168.2.200:8017/", "https://bsrserver.org.cn:8443/ibookkeeping/",
].includes(entry.href));
if (output) await mkdir(output, { recursive: true });

const sample = (id, name, kind, subtype, extra = {}) => ({
  id, name, kind, subtype, currency: "CNY", visible: true, included: true, ...extra,
});
const accounts = [
  ...Array.from({length: 6}, (_, i) => sample(101 + i, `示例资金 ${i + 1}${i === 3 ? ' [保留]' : ''}`, "银行", "储蓄卡", {
    included: i !== 1, accountDisplay: { bank: "中国银行" },
  })),
  ...Array.from({length: 10}, (_, i) => sample(201 + i, i === 9 ? "演示信用组合" : `演示信用 ${i + 1}`, "信贷", "信用卡", {
    accountDisplay: { bank: "招商银行", ...(i !== 3 && {statementDay: 20, repaymentDay: i === 4 ? 18 : 9}) },
    included: i !== 2, ...(i !== 3 && { limit: 309900 + i * 950 }),
  })),
  sample(261, "演示信用组合", "信贷", "信用卡", {
    currency: "USD", limit: 75000, accountDisplay: { bank: "招商银行", statementDay: 31, repaymentDay: 13 },
  }),
  ...Array.from({length: 5}, (_, i) => sample(301 + i, `练习充值 ${i + 1}`, "充值账户", "饭卡")),
  sample(401, "练习理财 A", "理财账户", "基金"), sample(402, "练习理财 B", "理财账户", "基金"),
  sample(501, "练习借入", "借入", "借入", {visible: false}),
  sample(502, "练习借出", "借出", "借出", {visible: false}),
];
const balances = Object.fromEntries(accounts.map((a, i) => [a.id,
  a.id === 261 ? -4356 : a.kind === "信贷" ? -(2478 + i * 481) : (i + 3) * 1537,
]));
Object.assign(balances, {501: -12431, 502: 23867});
const events = accounts.map((a, i) => ({ id: i + 1, kind: "opening", book: 1,
  currency: a.currency, date: "2026-02-01", time: "09:00", expense: 0, income: 0,
  postings: [[a.id, balances[a.id]]], tags: [],
}));
const settings = {rates: {"USD/CNY": {"2026-02-01": "7"}}};
const state = { settings, books: [{id: 1, name: "视觉验收账本"}], accounts, events,
  accountPresentationGroups: [[210, 261]],
};
const avatar = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#7564a8"/><circle cx="48" cy="36" r="21" fill="#e4d6f7"/><circle cx="48" cy="98" r="41" fill="#e4d6f7"/></svg>';
const fixtures = {
  session: { user: "fixture", profileId: 7, hasAvatar: true }, "state-version": {version: "1"}, state,
  "books/1/month": {days: {}, rows: []}, "books/1/reimbursements": {rows: []},
  report: {start: "2026-02-01", end: "2026-02-28", days: [], scope: {books: [1], tags: [], accounts: []}},
  credit: Object.fromEntries(accounts.filter(a => a.kind === "信贷").map(a => [a.id, {
    available: a.limit == null ? null : a.limit + balances[a.id], debt: -balances[a.id], statement: 121,
  }])),
};
const valuationAccounts = [
  sample(101, "人民币样本", "银行", "储蓄卡"),
  sample(102, "美元样本", "银行", "储蓄卡", {currency:"USD"}),
  sample(103, "无汇率样本", "银行", "储蓄卡", {currency:"EUR",included:false}),
  sample(104, "零额样本", "银行", "储蓄卡", {currency:"KRW"}),
  sample(111, "合并资金样本", "银行", "储蓄卡"),
  sample(112, "合并资金样本", "银行", "储蓄卡", {currency:"HKD"}),
  sample(113, "合并资金样本", "银行", "储蓄卡", {currency:"EUR",included:false}),
  sample(114, "隐藏资金样本", "银行", "储蓄卡", {currency:"HKD",visible:false}),
  sample(115, "归档资金样本", "银行", "储蓄卡"),
  sample(116, "港币样本", "银行", "储蓄卡", {currency:"HKD"}),
  sample(117, "同币展示组样本", "银行", "储蓄卡", {currency:"EUR",included:false}),
  sample(118, "同币展示组样本", "银行", "储蓄卡", {currency:"EUR",included:false}),
  sample(201, "组合样本", "信贷", "信用卡"),
  sample(261, "组合样本", "信贷", "信用卡", {currency:"USD",included:false}),
  sample(262, "组合样本", "信贷", "信用卡", {currency:"JPY"}),
  sample(501, "隐藏美元", "借入", "借入", {visible:false,currency:"USD"}),
  sample(502, "隐藏缺报价", "借出", "借出", {visible:false,currency:"GBP"}),
];
const valuationEvents = valuationAccounts.map((a,i) => ({...events[i], id:i+1, currency:a.currency,
  postings:[[a.id,[12345,10001,100,0,3125,2500,999,1,98765,2000,345,655,-2000,-1234,10000,-300,400][i]]]}));
valuationEvents.push(
  {...events[0], id:90, date:"2026-02-17", postings:[[101,10000]]},
  {...events[0], id:91, book:2, postings:[[101,900]]},
);
const rates = {"USD/CNY":{"2026-02-01":"7.005","2026-02-17":"99"}, "HKD/CNY":{"2026-02-01":"0.92"},
  "EUR/CNY":{"2026-02-01":"8"}, "CNY/JPY":{"2026-02-01":"20"}};
const valuationState = {
  books:[{id:1,name:"合成甲"},{id:2,name:"合成乙"}], accounts:valuationAccounts, events:valuationEvents,
  // Defensive UI fixture: even an existing group with duplicate currency
  // codes must not need FX merely because it contains more than one member.
  accountPresentationGroups:[[111,112,113],[117,118],[201,261,262]],
  settings:{rates,multiBookEnabled:true,assetBooks:{1:{archivedAccounts:[115]}}},
};
const updatedRates = {...rates, "USD/CNY":{...rates["USD/CNY"],"2026-02-16":"8"}};
const scenarios = {
  visual:state, recorded:valuationState,
  updated:{...valuationState, settings:{...valuationState.settings, rates:updatedRates}},
  throughFuture:{...valuationState, settings:{...valuationState.settings, rates:updatedRates,
    assetBooks:{1:{...valuationState.settings.assetBooks[1],throughToday:false}}}},
  missing:{...valuationState, settings:{...valuationState.settings, rates:{"CNY/JPY":rates["CNY/JPY"],"HKD/CNY":rates["HKD/CNY"]}}},
  zero:{...valuationState, events:[], settings:{...valuationState.settings,rates:{}}},
};
const summaries = JSON.parse(execFileSync(process.env.PYTHON || "python3", ["tests/test_currency_reference.py", "--asset-home-fixture"], {
  input:JSON.stringify(["2026-02-16", scenarios]), encoding:"utf8", env:{...process.env, PYTHONDONTWRITEBYTECODE:"1"},
}));
function latch() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return {wait,release};
}
const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM, args: ["--force-color-profile=srgb"] });
const near = (actual, target, tolerance, label) =>
  assert.ok(Math.abs(actual - target) <= tolerance, `${label}: ${actual} versus ${target} ±${tolerance}`);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

try {
  const cases = [[393, 852, 59, 34, "dark"], [1194, 830, 24, 20, "dark"]];
  if (!target) cases.splice(1, 0, [320, 568, 0, 0, "light"], [744, 1133, 0, 0, "dark"]);
  for (const [width,height,top,bottom,colorScheme] of cases) {
    const phone = width <= 600, tablet = width === 1194;
    const page = await browser.newPage({ viewport: {width,height}, deviceScaleFactor: width === 393 ? 1080/393 : 1,
      isMobile: phone, hasTouch: true, locale: "zh-CN", colorScheme, reducedMotion: "reduce", serviceWorkers: "block",
    });
    page.setDefaultTimeout(5000);
    const context = page.context(), denied = [], errors = [], assets = {};
    let responses = fixtures, scenario = "visual", revision = 1, interceptSummary, interceptState;
    page.on("pageerror", error => errors.push(error.message));
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const deny = () => { denied.push(`${req.method()} ${url.pathname}`); return route.abort(); };
      if (url.origin !== entry.origin || !url.pathname.startsWith(entry.pathname)) return deny();
      const path = url.pathname.slice(entry.pathname.length);
      if (path === "api/v1/profile/avatar" && req.method() === "GET")
        return route.fulfill({contentType: "image/svg+xml", body: avatar});
      if (path.startsWith("api/v1/")) {
        const key = path.slice("api/v1/".length);
        if (key === "assetSummary" && req.method() === "POST") {
          const requested = req.postDataJSON();
          const result = summaries[scenario][requested.book]?.[requested.currency];
          if (!result || requested.owner !== fixtures.session.profileId) return deny();
          return interceptSummary ? interceptSummary(route, requested, result) : route.fulfill({json:result});
        }
        if (scenario !== "visual" && key === "credit" && req.method() === "POST") return route.fulfill({json:{}});
        if (scenario !== "visual" && req.method() === "GET") {
          if (key === "state-version") return route.fulfill({json:{version:String(revision)}});
          if (key === "state") {
            const book = Number(url.searchParams.get("book")) || 1;
            const state = scenarios[scenario];
            const result = {...state, events:state.events.filter(e => e.book === book)};
            return interceptState ? interceptState(route, book, result) : route.fulfill({json:result});
          }
          if (key === "books/2/month") return route.fulfill({json:fixtures["books/1/month"]});
        }
        const method = ["assetSummary", "credit", "report"].includes(key) ? "POST" : "GET";
        return req.method() === method && Object.hasOwn(responses, key)
          ? route.fulfill({json: responses[key]}) : deny();
      }
      const parts = path.split("/").map(decodeURIComponent);
      if (req.method() !== "GET" || url.search || (path && parts.some(part =>
        !/^[\p{L}\p{N}_.-]+$/u.test(part) || part === "." || part === ".."))) return deny();
      const candidate = resolve(dist, parts.join("/") || "index.html");
      if (!candidate.startsWith(dist + sep)) return deny();
      const file = await realpath(candidate).catch(() => null);
      if (!file?.startsWith(dist + sep)) return deny();
      if (!target) return route.fulfill({path: file});
      const expected = await readFile(file);
      const response = await route.fetch({maxRedirects: 0, headers: {Cookie: "", "Cache-Control":"no-cache"}});
      const bytes = await response.body();
      if (!response.ok() || !bytes.equals(expected)) return deny();
      assets[path || "index.html"] = hash(bytes);
      const headers = response.headers();
      delete headers["set-cookie"];
      return route.fulfill({response, headers});
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {insets: {top,bottom}});
    await page.clock.setFixedTime(new Date("2026-02-16T08:30:00Z"));
    await page.goto(entry.href);
    const nav = page.locator(tablet ? ".ipad-rail" : ".bottom-tabs");
    const button = (name, from = page) => from.getByRole("button", { name, exact: true });
    await button("资产", nav).tap();
    const main = page.locator("main.assets");
    const header = main.locator(":scope > .topline");
    const group = name => main.locator(".asset-account-group").filter({has: page.getByRole("heading", {name: new RegExp(name)})});
    const funds = group("资金账户"), credit = group("信用账户"), recharge = group("充值账户"), wealth = group("理财账户");
    const rows = g => g.locator(".row");
    const hero = main.locator(".ipad-pane:first-child > .hero");
    const loans = main.locator(".loans > button");
    await expect(rows(funds)).toHaveCount(6);
    await expect(rows(credit)).toHaveCount(10);
    await expect(rows(recharge)).toHaveCount(5);
    await expect(rows(wealth)).toHaveCount(2);
    await expect(hero.locator("strong")).not.toHaveText("0.00");
    const combined = rows(credit).filter({has: button("演示信用组合 USD详情")});
    if (!baseline) {
      await expect(rows(funds).first().locator(".asset-row-balance")).toHaveText("¥ 46.11");
      await expect(combined.locator(".asset-row-balance")).toHaveText("¥ -401.85");
    }
    if (!tablet) await expect.poll(() => header.locator(".avatar img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(nav.locator("[aria-current=page]")).toHaveText("资产");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const measure = (phase) => page.evaluate(phase => {
      const selectors = {
        top: ".assets > .topline", title: ".assets > h1", smallTitle: ".assets .assets-compact-title",
        add: ".assets .topline > .round", more: ".assets .topline .tools > .round:not(.avatar)", avatar: ".assets .topline .avatar",
        hero: ".assets .ipad-pane:first-child > .hero", caption: ".assets .hero > small, .assets .asset-net-caption small", net: ".assets .hero > strong", figures: ".assets .submetrics",
        eye: ".assets .asset-phone-eye",
        in: ".assets .loans button:first-child", out: ".assets .loans button:nth-child(2)", tabs: ".bottom-tabs", selected: ".bottom-tabs .tab-track i",
        groups: ".assets .asset-account-group", headings: ".asset-account-group h2", rows: ".asset-account-group .row:first-of-type",
        regular: ".asset-account-group .row:nth-last-child(1)", badges: ".asset-account-group .row:first-of-type .account-badge",
        names: ".asset-account-group .row:first-of-type .account-name", types: ".asset-account-group .asset-row-type", amounts: ".asset-account-group .asset-row-balance",
      };
      const inspect = el => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return { box: [r.x,r.y,r.width,r.height].map(x=>Math.round(x*100)/100), bg: s.backgroundColor,
          color: s.color, font: s.fontSize, opacity: s.opacity, radius: s.borderTopLeftRadius, blur: s.backdropFilter };
      };
      const result = { phase, viewport: [innerWidth,innerHeight,devicePixelRatio], scroll: scrollY };
      for (const [key,selector] of Object.entries(selectors)) result[key] = [...document.querySelectorAll(selector)].map(inspect);
      return result;
    },phase);
    async function capture(phase) {
      if (!output) return;
      await page.evaluate(() => document.fonts.ready);
      // Chromium paints tap feedback in the compositor, not as a CSS animation.
      // Capture stable wide-layout comparisons, not the transient focus flash.
      if (!phone && phase === "overview") await page.waitForTimeout(400);
      const tag = `${width}-${colorScheme}-${phase}`;
      await page.screenshot({path: resolve(output, `${tag}.png`), animations: "disabled"});
      const record = await measure(phase);
      await writeFile(resolve(output, `${tag}.json`), JSON.stringify(record, null, 2));
    }
    await capture("overview");
    if (phone && !baseline) {
      const toggle = g => g.getByRole("heading").getByRole("button", {name: /账户/});
      const first = await rows(funds).first().boundingBox(), icon = await rows(funds).first().locator(".account-badge").boundingBox();
      near(first.x, 16, 1, "group gutter");
      near(first.height,65,1,"regular row height");
      near(icon.x,width <= 360 ? 28 : 36,1,"icon inset");
      near(icon.width,36,1,"icon size");
      await expect(rows(funds).nth(1)).toContainText("不计入");
      await expect(rows(funds).first()).toContainText("[储蓄卡]");
      await expect(rows(funds).nth(3).locator(".asset-row-name")).toHaveText("示例资金 4 [保留]");
      await expect(hero.locator("strong")).toHaveText("¥ 2,345.07");
      await expect(funds.locator(".asset-group-total")).toHaveText("余额：¥445.73");
      await expect(combined.getByRole("button",{name:/演示信用组合 (CNY|USD)详情/})).toHaveCount(2);
      await expect(rows(credit).nth(1)).toContainText("可用额度 ¥ 3,050.05");
      await expect(rows(credit).nth(1)).toContainText("4天后出账");
      await expect(rows(credit).nth(3)).not.toContainText("可用额度");
      await expect(rows(credit).nth(4).locator(".asset-row-meta")).toContainText("2天后还款");
      const [borrow,lend] = await loans.all();
      const a = await borrow.boundingBox(), b = await lend.boundingBox();
      near(a.height,55,1,"loan height");
      near(a.width,b.width,0.1,"equal loan widths");
      near(a.height,b.height,0.1,"equal loan heights");
      near(b.x - a.x - a.width,10,1,"loan gap");
      if (width === 393) {
        const h = await hero.boundingBox();
        near(h.y,175,2,"net card y"); near(h.height,125,2,"net card height");
        near(a.y,310,2,"loan y"); near(first.y,417,3,"first group starts");
        await expect(hero).toHaveCSS("background-color","rgb(28, 28, 28)");
        await expect(borrow).toHaveCSS("background-color","rgb(35, 35, 35)");
        const plus = await button("添加账户",header).boundingBox();
        near(plus.y,59,1,"plus y"); near(plus.width,44,1,"plus diameter");
        near((await button("更多",header).boundingBox()).x,277,1,"more x");
        near((await button("打开设置",header).boundingBox()).x,333,1,"avatar x");
        const tab = await nav.boundingBox();
        near(tab.y,769,2,"nav y"); near(tab.height,62,1,"nav height"); near(tab.width,352,1,"nav width");
        await expect(nav.locator("[aria-current=page] svg")).toHaveCSS("fill", "rgb(12, 159, 255)");
      }
      for (const [g,count] of [[funds,6],[credit,10],[recharge,5],[wealth,2]])
        await expect(toggle(g).locator(".asset-group-count")).toHaveText(`(${count})`);
      const trigger = toggle(funds);
      await trigger.tap();
      await expect(trigger).toHaveAttribute("aria-expanded","false");
      await expect(rows(funds).first()).toBeHidden();
      await trigger.press("Enter");
      await expect(trigger).toHaveAttribute("aria-expanded","true");
      await expect(rows(funds).first()).toBeVisible();
      await borrow.tap();
      await expect(button("新增借入账户", main)).toBeVisible();
      await borrow.tap();
      await expect(button("新增借入账户", main)).toHaveCount(0);
      const firstDivider = await rows(funds).first().evaluate(el => getComputedStyle(el,"::before").content);
      assert.equal(firstDivider, "none");
      await expect(rows(funds).nth(1)).toHaveCSS("border-top-width","0px");
      const divider = await rows(funds).nth(1).evaluate(el => {
        const line = getComputedStyle(el,"::before");
        return [line.height, line.insetInlineStart, line.insetInlineEnd, line.backgroundColor];
      });
      assert.deepEqual(divider, width <= 360 ? ["1px","12px","1px","rgb(222, 223, 228)"] : ["1px","20px","1px","rgb(43, 43, 43)"]);
      for (const [type, offset] of [["touchStart",0],["touchMove",55],["touchMove",125],["touchMove",205],["touchMove",305],["touchEnd",305]]) {
        const touchPoints = type === "touchEnd" ? [] : [{x: Math.round(width/2), y: height-110-offset}];
        await cdp.send("Input.dispatchTouchEvent", {type,touchPoints});
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
      await page.waitForFunction(() => {
        const old = window.__assetScrollProbe;
        window.__assetScrollProbe = { y: scrollY, frames: old?.y === scrollY ? old.frames+1 : 0 };
        return window.__assetScrollProbe.frames >= 8;
      });
    }
    const align = (g,y) => g.locator("h2").evaluate((el,y) => window.scrollBy(0,el.getBoundingClientRect().top-y),y);
    if (!tablet) {
      await align(credit,113);
      await expect.poll(async () => Math.abs((await credit.locator("h2").boundingBox()).y - 113)).toBeLessThan(2);
      await capture("credit");
      if (phone && !baseline) {
        const center = main.locator(".assets-compact-title");
        await expect(center).toHaveCSS("opacity","1");
        const c = await center.boundingBox();
        near(c.x+c.width/2,width/2,0.5,"sticky title center");
        assert.notEqual(await header.evaluate(el=>getComputedStyle(el,"::before").backdropFilter),"none");
        const comparable = await rows(credit).nth(2).boundingBox();
        if (width === 393) near(comparable.height,65,1,"credit row height");
        else assert.ok(comparable.height >= 65, "narrow credit row can wrap without clipping");
        await expect(rows(credit).nth(2)).toContainText("不计入");
      }
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await capture("tail");
      if (phone && !baseline && width === 393) {
        const last = await rows(wealth).last().boundingBox();
        near(height - last.y - last.height,123,2,"final blank area");
        await expect(nav).toHaveCSS("background-color", "rgba(73, 73, 73, 0.55)");
        await expect(nav.locator(".tab-track i")).toHaveCSS("background-color", "rgba(0, 0, 0, 0.52)");
      }
    }
    await page.evaluate(() => window.scrollTo(0,0));
    await button("添加账户",header).tap();
    await expect(page.getByRole("dialog").getByRole("button", {name:"储蓄卡",exact:true})).toBeVisible();
    await page.getByRole("dialog").getByRole("button", {name:"返回",exact:true}).tap();
    if (!tablet) {
      if (!baseline && phone) await align(credit,113);
      await button("更多",header).tap();
      const menu = page.getByRole("dialog", {name:"更多"});
      await expect(button("归档",menu)).toBeInViewport();
      await button("遮蔽金额",menu).tap();
      await expect(hero.locator("strong")).toHaveText("••••");
      await button("显示金额",menu).tap();
      if (!baseline && phone) {
        await button("查看隐藏账户",menu).press("Enter");
        await expect(button("练习借出详情", main)).toHaveCount(1);
        await button("收起隐藏账户",menu).press("Enter");
        await expect(button("练习借出详情", main)).toHaveCount(0);
        const pickerButton = button("展示币种", menu);
        await pickerButton.tap();
        const sheet = page.getByRole("dialog", {name:"选择货币",exact:true});
        await expect(sheet).toBeVisible();
        await sheet.getByRole("button", {name:/USD/}).tap();
        await expect(sheet).toHaveCount(0);
        await expect(pickerButton).toContainText("USD");
        await expect(pickerButton).toBeFocused();
        await expect(hero.locator("strong")).toContainText("USD");
        await pickerButton.tap();
        await page.goBack();
        await expect(sheet).toHaveCount(0);
        await expect(pickerButton).toBeFocused();
        await pickerButton.tap();
        await sheet.getByRole("button", {name:/CNY/}).tap();
        await expect(pickerButton).toContainText("CNY");
      }
      await page.keyboard.press("Escape");
      await expect(button("更多",header)).toBeFocused();
      await button("打开设置",header).tap();
      await expect(page).toHaveURL(/#settings$/);
      await page.goBack();
      await expect(page).toHaveURL(/#assets$/);
    }
    const named = button("示例资金 1详情",funds);
    if (phone && !baseline) {
      await button("调整余额 示例资金 1", funds).tap();
      const adjustment = page.getByRole("dialog", {name:"调整余额",exact:true});
      await expect(adjustment.getByRole("heading", {name:"调整余额",exact:true})).toBeVisible();
      await expect(adjustment.getByRole("combobox",{name:"资金账户"})).toHaveValue("101");
      await adjustment.getByRole("button", {name:"返回",exact:true}).tap();
    }
    await named.tap();
    await expect(main.locator(".account-flow .hero")).toContainText("示例资金 1");
    if (phone && !baseline) {
      await expect(main.locator(".account-flow .hero")).toBeInViewport();
      await button("编辑账户",main.locator(".account-flow")).tap();
      await expect(page.getByRole("dialog").getByText("账户名称", {exact:true})).toBeVisible();
      await page.getByRole("dialog").getByRole("button", {name:"返回",exact:true}).tap();
      await button("返回资产",main.locator(".account-flow")).tap();
      await expect(named).toBeFocused();
      await button("演示信用组合 USD详情",credit).tap();
      await expect(main.locator(".account-flow .hero")).toContainText(/演示信用组合.*USD/s);
      await button("返回资产",main.locator(".account-flow")).tap();
    }
    if (phone && !baseline) {
      // Touch input, not synthetic DOM events: the hold must open before release.
      const eye = hero.getByRole("button", {name: /^(显示|遮蔽)金额$/});
      const hiddenAssets = page.getByRole("dialog", {name: "已隐藏资产", exact: true});
      const returnButton = button("返回", hiddenAssets);
      const amount = hero.locator(":scope > strong");
      const fundsToggle = funds.getByRole("heading").getByRole("button");
      await expect(eye, "a reachable eye beside the mobile net-assets caption").toBeVisible();
      await expect(eye).toHaveAccessibleDescription(/更多菜单查看隐藏账户/);
      await expect(eye).toHaveAttribute("aria-keyshortcuts", "Shift+Enter");
      await fundsToggle.tap();
      await expect(fundsToggle).toHaveAttribute("aria-expanded", "false");
      await page.evaluate(() => window.scrollTo(0, 52));
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(52);
      const eyeBox = await eye.boundingBox();
      assert.ok(eyeBox.width >= 44 && eyeBox.height >= 44);
      const captionBox = await hero.getByText("净资产", {exact:true}).boundingBox();
      const glyphBox = await eye.locator("svg").boundingBox();
      near(glyphBox.x - captionBox.x - captionBox.width, 8, 2, "eye after net-assets label");
      near(glyphBox.y + glyphBox.height/2, captionBox.y + captionBox.height/2, 1, "eye aligned with label");
      assert.ok(await eye.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [[2,2], [rect.width-2,2], [2,rect.height-2], [rect.width-2,rect.height-2]].every(([x,y]) =>
          el.contains(document.elementFromPoint(rect.x+x,rect.y+y)));
      }), "all four corners of the eye's touch target are reachable");
      await eye.tap();
      await expect(amount).toHaveText("••••");
      await expect(hiddenAssets).toBeHidden();
      const point = { x: Math.round(eyeBox.x + eyeBox.width/2), y: Math.round(eyeBox.y + eyeBox.height/2) };
      const touch = (type, p) => cdp.send("Input.dispatchTouchEvent", {type, touchPoints: p ? [p] : []});
      await touch("touchStart", point);
      await page.waitForTimeout(180);
      await expect(hiddenAssets).toBeHidden();
      await expect(hiddenAssets).toBeVisible(); // Still pressed.
      await expect(hiddenAssets.getByRole("listitem")).toHaveCount(2);
      await touch("touchEnd");
      await expect(hiddenAssets).toBeVisible();
      await expect(hiddenAssets.getByRole("listitem")).toHaveCount(2);
      await expect(hiddenAssets.getByText("练习借入", {exact:true})).toBeVisible();
      await expect(hiddenAssets.getByText("练习借出", {exact:true})).toBeVisible();
      await expect(hiddenAssets.getByText("••••", {exact:true})).toHaveCount(2);
      await expect(returnButton).toBeFocused();
      await capture("hidden-assets");
      await returnButton.tap();
      const expectUnchanged = async () => {
        await expect(hiddenAssets).toBeHidden();
        await expect(amount).toHaveText("••••");
        await expect(fundsToggle).toHaveAttribute("aria-expanded", "false");
        await expect(button("练习借出详情", main)).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(52);
      };
      await expectUnchanged();
      await expect(eye).toBeFocused();
      await touch("touchStart", point);
      await touch("touchMove", {...point, x: point.x + 15}); // Still within the button.
      await page.waitForTimeout(650);
      await touch("touchEnd");
      await expectUnchanged();
      await touch("touchStart", point);
      await touch("touchCancel");
      await page.waitForTimeout(650);
      await expectUnchanged();

      await eye.press("Shift+Enter");
      await expect(hiddenAssets).toBeVisible();
      await page.keyboard.press("Shift+Tab");
      await expect(hiddenAssets.getByRole("button",{name:/应付账户/})).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(returnButton).toBeFocused();
      await page.keyboard.press("Escape");
      await expectUnchanged();
      await expect(eye).toBeFocused();
      await eye.press("Space");
      await expect(amount).toHaveText("¥ 2,345.07");
      await eye.press("Shift+Enter");
      await expect(hiddenAssets.getByText("¥-124.31", {exact:true})).toBeVisible();
      await page.goBack();
      await expect(hiddenAssets).toBeHidden();
      await expect(page).toHaveURL(/#assets$/);
      await expect(eye).toBeFocused();
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(52);
      await expect(fundsToggle).toHaveAttribute("aria-expanded", "false");
      await page.goForward();
      await expect(hiddenAssets).toBeVisible();
      await returnButton.press("Enter");
      await expect(hiddenAssets).toBeHidden();
      await eye.tap();
      await expectUnchanged();

      responses = {...fixtures, state: {...state, accounts: accounts.map(a => ({...a, visible:true}))}};
      await page.reload();
      await expect(eye).toBeVisible();
      const emptyEye = await eye.boundingBox();
      await touch("touchStart", {x:Math.round(emptyEye.x + emptyEye.width/2), y:Math.round(emptyEye.y + emptyEye.height/2)});
      await expect(hiddenAssets.getByText("暂无隐藏资产", {exact:true})).toBeVisible();
      await touch("touchEnd");
      await expect(hiddenAssets.getByRole("listitem")).toHaveCount(0);
      await returnButton.press("Enter");
      await expect(eye).toBeFocused();
      await expect(amount).not.toHaveText("••••");
      console.log(`${width}×${height}: asset eye touch timing, cancellation, keyboard, empty/nonempty list and return OK`);
    } else if (!phone && !baseline) {
      await expect(hero.locator(".asset-phone-eye")).toHaveCount(0);
      if (tablet) await expect(hero.getByRole("button", {name:"遮蔽金额",exact:true})).toBeVisible();
    }
    if (!baseline && (width === 393 || tablet)) {
      scenario = "recorded";
      await page.reload();
      const balanceOf = (name, from = main) => from.locator(".row").filter({has:button(`${name}详情`)}).locator(".asset-row-balance");
      const yuan = balanceOf("人民币样本"), dollars = balanceOf("美元样本");
      const hkd = balanceOf("港币样本"), missing = balanceOf("无汇率样本"), zero = balanceOf("零额样本");
      const combo = rows(credit).filter({has:button("组合样本 USD详情")}).locator(".asset-row-balance");
      const subtotal = group => group.locator(phone ? ".asset-group-total" : "h2 small");
      const fundsHeading = funds.getByRole("heading");
      const fundsTotal = subtotal(funds);
      const fundsToggle = fundsHeading.getByRole("button");
      const mergedFunds = rows(funds).filter({has:button("合并资金样本 HKD详情")});
      const mergedBalance = mergedFunds.locator(".asset-row-balance");
      const sameCurrencyRows = rows(funds).filter({has:button("同币展示组样本 EUR详情")});
      const sameCurrencyTotal = sameCurrencyRows.locator(".asset-row-balance");
      const expectFunds = async expected => {
        await expect(fundsTotal).toHaveCount(1);
        await fundsTotal.scrollIntoViewIfNeeded();
        await expect(fundsTotal).toBeInViewport();
        // Check the literal visible string and ensure it fits, not just DOM text.
        await expect.poll(() => fundsTotal.innerText()).toBe(expected);
        assert.equal((await fundsHeading.innerText()).replace(/^资金账户\s*\(\d+\)\s*/, ""), expected);
        assert.ok(await fundsTotal.evaluate(el => el.scrollWidth <= el.clientWidth), "funds total is not clipped");
        assert.ok((await fundsHeading.locator("[title]").evaluateAll(nodes => nodes.map(el => el.title)))
          .every(title => title === expected));
      };
      await expect(hkd).toHaveText("HKD 20.00");
      await expect(yuan).toHaveText("¥ 223.45"); // The original row includes the future posting; the subtotal cuts off today.
      await expect(dollars).toHaveText("USD 100.01");
      await expect(missing).toHaveText("EUR 1.00");
      await expect(zero).toHaveText("KRW 0.00");
      await expect(sameCurrencyTotal).toHaveText("EUR 10.00");
      await expect(button("同币展示组样本 EUR详情", sameCurrencyRows)).toHaveCount(2);
      await expect(mergedBalance).toHaveText("¥ 134.17"); // 31.25 CNY + 25 HKD × .92 + 9.99 EUR × 8.
      await expect(combo).toHaveText("¥ -101.44");
      await expect(subtotal(credit)).toContainText("CNY -20.00 · JPY 100.00");
      // 123.45 CNY + 100.01 USD × 7.005 (700.57 after rounding)
      // + 31.25 CNY + 45 HKD × .92 + .01 hidden HKD × .92. Excluded
      // EUR legs and archived CNY are not counted; the KRW leg is zero.
      const recordedFunds = "余额：¥896.68";
      await expectFunds(recordedFunds);
      await expect(mergedFunds).toHaveCount(1);
      await expect(button("合并资金样本 EUR详情", mergedFunds)).toBeVisible();
      await expect(fundsToggle.locator("svg")).toBeVisible();
      await expect(fundsToggle).toHaveAttribute("aria-expanded", "true");
      await fundsTotal.tap();
      await expect(fundsToggle).toHaveAttribute("aria-expanded", "false");
      await expect(mergedFunds).toBeHidden();
      await expectFunds(recordedFunds);
      await fundsToggle.press("Enter");
      await expect(fundsToggle).toHaveAttribute("aria-expanded", "true");
      await expect(mergedFunds).toBeVisible();
      await button("合并资金样本 HKD详情", mergedFunds).tap();
      const detail = main.locator(".account-flow");
      await expect(detail.locator(".hero")).toContainText(/合并资金样本.*当前余额.*HKD/s);
      await expect(detail.locator(".hero strong")).toHaveText("25.00");
      if (phone) await button("返回资产",detail).tap();

      const detailUsd = button("组合样本 USD详情",credit);
      await detailUsd.tap();
      await expect(detail.locator(".hero")).toContainText(/组合样本.*当前余额.*USD/s);
      await expect(detail.locator(".hero strong")).toHaveText("-12.34");
      await expect(detail.getByText("余额 -12.34 USD",{exact:true})).toBeVisible();
      if (phone) await button("返回资产",detail).tap();

      const showMore = () => button("更多", phone ? header : hero).tap();
      const menu = page.getByRole("dialog",{name:"更多",exact:true});
      await showMore();
      await button("查看隐藏账户",menu).tap();
      await page.keyboard.press("Escape");
      const hiddenDollar = balanceOf("隐藏美元");
      await expect(hiddenDollar).toHaveText("USD -3.00");
      await expect(balanceOf("隐藏缺报价")).toHaveText("GBP 4.00");
      await loans.nth(1).tap();
      await expect(button("隐藏缺报价 · GBP 4.00",main)).toBeVisible();
      await loans.nth(1).tap();
      const eye = hero.getByRole("button",{name:/^(显示|遮蔽)金额$/});
      if (phone) {
        await eye.press("Shift+Enter");
        const hidden = page.getByRole("dialog",{name:"已隐藏资产",exact:true});
        await expect(hidden.locator(".asset-row-balance")).toHaveText(["HK$0.01","£4.00","$-3.00"]);
        await button("返回",hidden).tap();
      }
      await eye.tap();
      for (const value of [yuan,dollars,hkd,missing,zero,combo,mergedBalance,sameCurrencyTotal,hiddenDollar]) await expect(value).toHaveText("••••");
      if (phone) {
        await eye.press("Shift+Enter");
        const hidden = page.getByRole("dialog",{name:"已隐藏资产",exact:true});
        await expect(hidden.locator(".asset-row-balance")).toHaveText(["••••","••••","••••"]);
        await button("返回",hidden).tap();
      }
      await expectFunds("余额：••••");
      assert.ok(!(await fundsHeading.evaluate(el => el.outerHTML)).includes("896.68"));
      await fundsTotal.tap();
      await expect(mergedFunds).toBeHidden();
      await expectFunds("余额：••••");
      await eye.tap();
      await expectFunds(recordedFunds);
      await fundsToggle.press("Enter");
      await expect(mergedFunds).toBeVisible();

      if (phone) await showMore();
      const selectCurrency = async code => {
        await button("展示币种",phone ? menu : main).tap();
        const picker = page.getByRole("dialog",{name:"选择货币",exact:true});
        await picker.getByRole("button",{name:new RegExp(code)}).tap();
        await expect(picker).toHaveCount(0);
      };
      await selectCurrency("USD");
      await expect(dollars).toHaveText("USD 100.01");
      await expect(hkd).toHaveText("HKD 20.00");
      await expect(combo).toHaveText("¥ -101.44");
      await expect(mergedBalance).toHaveText("¥ 134.17");
      await expectFunds(recordedFunds);
      await expect(subtotal(credit)).toContainText("CNY -20.00 · JPY 100.00");
      await expect(hero.locator("strong")).toHaveText(phone ? "USD 97.01" : "97.01");

      const oldSummary = latch();
      let oldRequest;
      interceptSummary = async (route, request, data) => {
        if (request.currency === "CNY" && scenario === "recorded") {
          oldRequest = route.request();
          await oldSummary.wait;
          await route.fulfill({json:data});
        } else await route.fulfill({json:data});
      };
      await selectCurrency("CNY");
      await expect.poll(() => !!oldRequest).toBe(true);
      await expect(dollars).toHaveText("USD 100.01");
      await expect(combo).toHaveText("读取中");
      await expectFunds("余额：读取中");
      const refresh = async next => {
        scenario = next;
        revision++;
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      };
      await refresh("updated");
      await expect(combo).toHaveText("¥ -113.72");
      const staleResponse = page.waitForResponse(response => response.request() === oldRequest, {timeout:5000});
      oldSummary.release();
      await (await staleResponse).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(dollars).toHaveText("USD 100.01");
      await expect(yuan).toHaveText("¥ 223.45");
      await expectFunds("余额：¥996.19");
      await refresh("throughFuture");
      await expect(yuan).toHaveText("¥ 223.45");
      await expect(dollars).toHaveText("USD 100.01");
      await expectFunds("余额：¥1,096.19");
      await refresh("missing");
      await expect(combo).toHaveText("缺少汇率");
      await expect(mergedBalance).toHaveText("缺少汇率");
      await expect(dollars).toHaveText("USD 100.01");
      await expect(missing).toHaveText("EUR 1.00");
      await expect(sameCurrencyTotal).toHaveText("EUR 10.00");
      await expect(zero).toHaveText("KRW 0.00");
      await expectFunds("余额：缺少汇率");
      await refresh("zero");
      await expect(yuan).toHaveText("¥ 0.00");
      await expect(hkd).toHaveText("HKD 0.00");
      await expect(mergedBalance).toHaveText("¥ 0.00");
      await expectFunds("余额：¥0.00");
      interceptSummary = route => route.fulfill({status:503,json:{error:"合成接口失败"}});
      await refresh("recorded");
      for (const value of [combo,mergedBalance]) await expect(value).toHaveText("余额不可用");
      await expect(hkd).toHaveText("HKD 20.00");
      await expect(dollars).toHaveText("USD 100.01");
      await expect(hiddenDollar).toHaveText("USD -3.00");
      await expectFunds("余额：不可用");
      interceptSummary = undefined;
      await refresh("recorded");
      await expect(combo).toHaveText("¥ -101.44");

      const bookState = latch();
      let bookRequested = false;
      interceptState = async (route, book, data) => {
        if (book === 2) { bookRequested = true; await bookState.wait; }
        await route.fulfill({json:data});
      };
      if (phone) await page.keyboard.press("Escape");
      await button("打开设置",phone ? header : nav).tap();
      await button("账本管理",page.locator("main.settings")).tap();
      await page.getByRole("combobox",{name:"切换账本"}).selectOption("2");
      await expect.poll(() => bookRequested).toBe(true);
      await page.goBack();
      await page.goBack();
      await expect(page).toHaveURL(/#assets$/);
      await expect(yuan).toHaveText("读取中");
      bookState.release();
      await expect(yuan).toHaveText("¥ 9.00");
      await expect(dollars).toHaveText("USD 0.00");
      await expectFunds("余额：¥9.00");
      console.log(`${width}×${height}: exact CNY funds header, native single-currency rows, converted multi-currency rows, collapse, masking, FX update/cutoff, missing/zero and stale responses`);
    }
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    if (target) {
      assert.ok(assets["index.html"] && Object.keys(assets).some(p=>p.endsWith(".js")) && Object.keys(assets).some(p=>p.endsWith(".css")));
      console.log(entry.href, "verified served static digests", assets["index.html"], Object.keys(assets).length);
    }
    console.log(`${width}×${height} ${colorScheme}: asset ${baseline ? "baseline" : "home"} OK`);
    await context.close();
  }
} finally {
  await browser.close();
}
