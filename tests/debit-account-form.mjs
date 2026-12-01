import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [
  source = "dist",
  prefix = "/",
  output = ".git/.debit-evidence",
  inset = "59",
] = process.argv.slice(2);
assert.ok(
  source,
  "Pass an archived dist directory or an exact static entry URL",
);
assert.ok(["/", "/ibookkeeping/"].includes(prefix));
assert.ok(["0", "59"].includes(inset));
const live = /^https?:/.test(source);
const entry = new URL(live ? source : "https://fixture.test" + prefix);
if (live)
  assert.ok(
    [
      "http://192.168.2.200:8017/",
      "https://bsrserver.org.cn:8443/ibookkeeping/",
    ].includes(entry.href),
  );
const fixture = spawn(
  "python3",
  ["tests/test_debit_account_form.py", "--browser"],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const replies = createInterface({ input: fixture.stdout })[
  Symbol.asyncIterator
]();
let queue = Promise.resolve();
function query(packet) {
  const result = queue.then(async () => {
    fixture.stdin.write(JSON.stringify(packet) + "\n");
    return JSON.parse((await replies.next()).value);
  });
  queue = result.catch(() => {});
  return result;
}
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
});
try {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    locale: "zh-CN",
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
    serviceWorkers: "block",
  });
  const context = page.context();
  await context.routeWebSocket("**/*", (socket) => socket.close());
  let alternateState = false;
  const errors = [];
  const writes = [];
  const longLabel = "合成测试" + "CurrencyLabel".repeat(6);
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== entry.origin || !url.pathname.startsWith(entry.pathname))
      return route.abort();
    const path = url.pathname.slice(entry.pathname.length);
    if (path.startsWith("api/")) {
      const packet = {
        method: req.method(),
        path: "/" + path + url.search,
        body: req.postDataJSON(),
      };
      if (path.endsWith("/write")) writes.push(packet.body);
      const result = await query(packet);
      if (path.endsWith("/state") && result.body.currencyPrefs) {
        if (alternateState) Object.assign(result.body.currencyPrefs, {base: "CNY", precision: 2});
        result.body.currencyPrefs.labels = {
          ...result.body.currencyPrefs.labels,
          USD: { name: alternateState ? longLabel : "美元", symbol: "FixtureSymbol" },
        };
      }
      if (result.status >= 400) errors.push([path, result]);
      return route.fulfill({ status: result.status, json: result.body });
    }
    if (
      req.method() !== "GET" ||
      url.search ||
      !/^(?:|manifest\.webmanifest|[\w-]+\.(?:png|svg|ico)|(?:[\w-]+\/)+[\w.-]+\.(?:js|css|png|svg|woff2?))$/.test(
        path,
      ) ||
      (live &&
        path &&
        !/^(?:assets\/|account-logos\/|category-art\/|category-masks\/|color-art\/|emoji-art\/|linear-masks\/|system-masks\/|[^/]+$)/.test(
          path,
        ))
    )
      return route.abort();
    if (!live)
      return route.fulfill({ path: resolve(source, path || "index.html") });
    const response = await route.fetch({
      headers: { Accept: "*/*", Cookie: "" },
      maxRedirects: 0,
    });
    if (!response.ok()) return route.abort();
    const headers = response.headers();
    delete headers["set-cookie"];
    return route.fulfill({ response, headers });
  });
  const client = await context.newCDPSession(page);
  await client.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: Number(inset), bottom: inset === "59" ? 34 : 0 },
  });
  await page.goto(entry.href);
  const button = (name) => page.getByRole("button", { name, exact: true });
  for (const label of ["资产", "添加账户", "储蓄卡"]) await button(label).tap();
  await page.getByRole("searchbox").tap();
  await page.keyboard.insertText("中国银行");
  await button("中国银行").first().tap();
  const heading = page.getByRole("heading", { name: "添加账户", exact: true });
  await heading.waitFor();
  await page.getByText("账户名称", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await mkdir(output, { recursive: true });
  await page.screenshot({
    path: resolve(output, "after.png"),
    animations: "disabled",
  });
  const record = await heading.evaluate((title) => {
    const box = (el) => el.getBoundingClientRect().toJSON();
    const h = box(title),
      center = h.y + h.height / 2;
    const inspect = (el) => {
      const b = box(el),
        css = getComputedStyle(el);
      return {
        tag: el.tagName,
        text: el.innerText?.trim().slice(0, 90),
        placeholder: el.placeholder,
        value: el.value,
        rect: b,
        dyFromHeadingCenter: b.y - center,
        background: css.backgroundColor,
        radius: css.borderTopLeftRadius,
      };
    };
    const cardAt = (dy) =>
      document
        .elementsFromPoint(24, center + dy)
        .map(inspect)
        .find((el) => el.background !== "rgba(0, 0, 0, 0)");
    return {
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      heading: inspect(title),
      cards: [110, 300, 439].map(cardAt),
      elements: [...document.querySelectorAll("body *")]
        .filter((el) => {
          const r = box(el);
          return (
            r.width &&
            r.height &&
            r.bottom > 0 &&
            r.y < innerHeight &&
            !el.closest("[inert]")
          );
        })
        .map(inspect),
    };
  });
  await writeFile(
    resolve(output, "after-geometry.json"),
    JSON.stringify({ inset, errors, ...record }, null, 2),
  );
  assert.deepEqual(errors, []);
  for (const [i, [dy, height]] of [
    [42, 175],
    [232, 165],
    [412, 55],
  ].entries()) {
    const card = record.cards[i];
    assert.ok(card, "Missing painted card " + (i + 1));
    for (const [field, actual, target] of [
      ["left", card.rect.left, 16],
      ["right", card.rect.right, 377],
      ["top relative to heading center", card.dyFromHeadingCenter, dy],
      ["height", card.rect.height, height],
      ["radius", parseFloat(card.radius), 26],
    ])
      expect(
        Math.abs(actual - target),
        `Card ${i + 1} ${field}: measured ${actual}, target ${target}`,
      ).toBeLessThanOrEqual(2);
  }
  await expect(page.getByPlaceholder("如：中国银行储蓄卡 6688")).toHaveValue(
    "",
  );
  const shot = (name) =>
    page.screenshot({ path: resolve(output, name + ".png") });
  const form = page.locator("#ledger-editor-form");
  await expect(form.getByLabel("归属账本")).toHaveCount(0);
  await expect(form.locator("section")).toHaveCount(3);
  assert.deepEqual(
    await form
      .locator("section > *")
      .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height)),
    [64, 55, 55, 55, 55, 55, 55],
  );
  for (const [control, x] of [
    [button("返回"), 16],
    [button("保存"), 333],
  ]) {
    const box = await control.boundingBox();
    assert.deepEqual(
      [box.x, box.y, box.width, box.height],
      [x, Number(inset) || 7, 44, 44],
    );
  }
  for (const toggle of await form.getByRole("switch").all()) {
    await expect(toggle).toBeChecked();
    const box = await toggle.boundingBox();
    assert.deepEqual([box.x, box.width, box.height], [296, 63, 28]);
    await expect(toggle).toHaveCSS("background-color", "rgb(47, 208, 88)");
  }
  await expect(form.locator("input[placeholder]")).toHaveCSS(
    "font-size",
    "14px",
  );
  const name = page.getByLabel("名称", { exact: true });
  await name.fill("   ");
  await button("保存").tap();
  await expect(name).toBeFocused();
  await shot("invalid-name");
  await name.fill("Fixture debit");
  const bank = form.getByRole("button", { name: "中国银行", exact: true });
  const type = form.getByRole("button", { name: "储蓄卡", exact: true });
  const note = page.getByRole("button", { name: /账户备注/ });
  const amount = page.getByRole("button", { name: /账户余额/ });
  const dialog = page.locator("dialog[open]");
  const currency = form.getByRole("button", { name: /账户币种/ });
  const editor = page.locator(".debit-page");
  for (const control of [bank, type, note, amount, currency])
    await expect(control).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
  const opened = [];
  for (const opener of [amount, currency]) {
    await opener.tap();
    opened.push(await dialog.getAttribute("aria-label"));
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }
  assert.deepEqual(opened, ["余额调整", "选择货币"]);
  await type.tap();
  await page.goBack();
  await expect(name).toHaveValue("Fixture debit");
  await type.focus();
  await page.keyboard.press("Enter");
  await button("取消").tap();
  await type.tap();
  await button("储蓄卡").tap();
  await expect(bank).toBeVisible();
  await expect(name).toHaveValue("Fixture debit");
  await bank.tap();
  await page.goBack();
  await expect(name).toHaveValue("Fixture debit");
  await bank.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await bank.tap();
  await page.getByRole("searchbox").fill("招商银行");
  await shot("bank");
  await button("招商银行").first().tap();
  await expect(name).toHaveValue("Fixture debit");
  for (const opener of [note, amount, currency]) {
    const original = await opener.innerText();
    const scroll = await editor.evaluate((el) => el.scrollTop);
    for (const dismiss of opener === note ? ["Escape", "Back"] : ["Escape", "Back", "关闭", "backdrop"]) {
      await expect(opener).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
      await opener.tap();
      if (opener !== currency) await dialog.getByRole("textbox").fill("9");
      if (dismiss === "Back") await page.goBack();
      else if (dismiss === "关闭") await button("关闭").tap();
      else if (dismiss === "backdrop") await page.touchscreen.tap(12, 112);
      else await page.keyboard.press("Escape");
      await expect(opener).toBeFocused();
      assert.equal(await opener.innerText(), original);
      assert.equal(await editor.evaluate((el) => el.scrollTop), scroll);
    }
  }
  await note.tap();
  await shot("note-touch");
  await dialog.getByRole("textbox").fill("draft");
  await button("取消").tap();
  await expect(note).toBeFocused();
  await note.tap();
  await expect(dialog.getByRole("textbox")).toHaveValue("");
  await dialog.getByRole("textbox").fill("synthetic note");
  await shot("note");
  await button("确定").tap();
  const entryField = dialog.getByRole("textbox");
  const done = dialog.getByRole("button", { name: "完成", exact: true });
  async function geometry(width, height, expectedHeight) {
    const box = await dialog.boundingBox();
    assert.deepEqual([box.x, box.width, box.y + box.height],
      [(width - Math.min(width, 520)) / 2, Math.min(width, 520), height]);
    if (expectedHeight) assert.equal(box.height, expectedHeight);
    const grip = await dialog.evaluate(el => {
      const css = getComputedStyle(el, "::before");
      return [css.width, css.height, getComputedStyle(el).paddingTop];
    });
    assert.deepEqual(grip, ["36px", "3px", "7px"], "sheet grip geometry");
    const titleBox = await dialog.locator(".field-bar strong").boundingBox();
    assert.ok(Math.abs(titleBox.y + titleBox.height / 2 - box.y - 30) <= 2);
    const closeBox = await dialog.getByLabel("关闭").boundingBox();
    assert.ok(closeBox.width >= 44 && closeBox.height >= 44);
    await expect(dialog).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
    await expect(dialog).toHaveCSS("border-top-left-radius", "29px");
    await expect(dialog).toHaveCSS("background-color", "rgb(28, 28, 28)");
    assert.ok(await dialog.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.matches(":modal") && el.contains(document.elementFromPoint(r.left + 3, r.bottom - 2))
        && document.documentElement.scrollWidth === innerWidth;
    }));
    if (width === 393 && height === 852) {
      const saveBehind = page.locator(".debit-page .circle.confirm");
      await expect(saveBehind).toBeInViewport();
      assert.ok(await saveBehind.evaluate(el => {
        const r = el.getBoundingClientRect();
        return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }));
    }
    await writeFile(resolve(output, (await dialog.getAttribute("aria-label")) + "-" + width + ".json"), JSON.stringify(box));
  }
  await amount.tap();
  await geometry(393, 852, 392);
  await expect(entryField).toBeFocused();
  await expect(entryField).toHaveCSS("outline-style", "none");
  await expect(entryField).toHaveValue("");
  await shot("amount-empty");
  async function bounds(locator, expected) {
    const box = await locator.boundingBox();
    for (const [key, target] of Object.entries(expected))
      assert.ok(Math.abs(box[key] - target) <= 1, key + ": " + box[key] + " vs " + target);
  }
  await bounds(entryField, {x: 15, y: 520, width: 363, height: 45});
  await bounds(dialog.locator(".rule-pad"), {x: 10, y: 582, width: 373, height: 226});
  await expect(entryField).toHaveAttribute("inputmode", "none");
  await expect(done.last()).toHaveCSS("background-color", "rgb(255, 189, 30)");
  await expect(entryField).toHaveAttribute("placeholder", "请输入金额");
  await expect(done.first()).toHaveCSS("color", "rgb(85, 176, 249)");
  await done.first().tap();
  await expect(amount).toBeFocused();
  await expect(amount).toContainText("请输入账户余额");
  await amount.tap();
  await button("0").tap();
  await done.last().tap();
  await expect(amount).toBeFocused();
  await expect(amount).toContainText("0");
  await amount.tap();
  await button("清空").tap();
  await done.first().tap();
  await expect(amount).toContainText("请输入账户余额");
  const row = code => dialog.getByRole("button", { name: new RegExp(code + " [(]") });
  await currency.tap();
  await row("JPY").tap();
  await amount.tap();
  await entryField.fill("3/2");
  await done.first().tap();
  await expect(dialog.getByRole("alert")).toContainText("整数");
  await entryField.fill("999999999999");
  await done.first().tap();
  await expect(amount).toContainText("999999999999");
  await currency.tap();
  await row("EUR").tap();
  await amount.tap();
  for (const invalid of ["1.001", "2/0", "1/3", "1000000000000"]) {
    await entryField.fill(invalid);
    await done.first().tap();
    await expect(dialog.getByRole("alert")).toBeVisible();
  }
  await button("清空").tap();
  for (const key of ["−", ".", "5", "×", "2", "+", "8", "÷", "4", "−", "3", "删除", "4"]) {
    await button(key).tap();
  }
  await done.last().tap();
  await expect(amount).toContainText("-3.00");
  await amount.tap();
  await entryField.fill("-.34-92");
  await entryField.evaluate(el => el.setSelectionRange(5, 6));
  await button("1").tap();
  await expect(entryField).toHaveValue("-.34-12");
  await shot("amount");
  await entryField.press("Enter");
  await expect(amount).toContainText("-12.34");
  await currency.tap();
  await geometry(393, 852, 657);

  const rates = dialog.locator(".currency-list button");
  await expect(rates).toHaveCount(4);
  assert.deepEqual(await rates.locator("small").allTextContents(),
    ["JPY (JP¥)", "USD (FixtureSymbol)", "EUR (€)", "CNY (¥)"]);
  await expect(row("USD")).toContainText("3.141592654");
  await expect(row("USD")).toContainText("自定义");
  await expect(row("EUR")).toContainText("1.000000000");
  await expect(row("EUR").locator(".custom-rate")).toHaveCount(0);
  await expect(row("JPY")).toContainText("未设置");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await bounds(dialog.locator("p"), {y: 244, height: 20});
  await bounds(row("JPY"), {y: 264, height: 65});
  await bounds(row("USD"), {y: 329, height: 65});
  await bounds(row("JPY").locator("svg"), {x: 18, width: 30});
  await bounds(row("JPY").locator("small"), {x: 58});
  const quoteBox = await row("JPY").locator(".quote").boundingBox();
  assert.equal(quoteBox.x + quoteBox.width, 375);
  await expect(row("EUR")).toHaveAttribute("aria-pressed", "true");
  const closeRect = await button("关闭").boundingBox();
  assert.ok(closeRect.y + closeRect.height <= (await dialog.locator("p").boundingBox()).y);
  await shot("currency-default");
  await row("JPY").tap();
  await expect(dialog.getByRole("alert")).toContainText("整数");
  await shot("currency");
  await button("关闭").tap();
  await expect(currency).not.toContainText("JPY");
  const update = await query({method: "POST", path: "/api/v1/write", body: {
    action: "exchangeRate", key: "updated-fixture-quote", data: {owner: 1,
      currency: "USD", target: "EUR", rate: "2.7182818284",
      date: await page.evaluate(() => new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai"}).format(new Date()))}
  }});
  assert.equal(update.status, 200);
  await currency.tap();
  await expect(row("USD")).toContainText("2.718281828");
  await page.setViewportSize({width: 280, height: 360});
  await geometry(280, 360);
  assert.ok(await row("USD").evaluate(el => {
    const [,label,quote] = el.children;
    return el.scrollWidth <= el.clientWidth && label.getBoundingClientRect().right <= quote.getBoundingClientRect().left;
  }));
  await row("JPY").tap();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await row("USD").tap();
  await page.setViewportSize({width: 393, height: 852});
  await page.getByRole("switch", { name: "记账时可被选择" }).tap();
  await expect(page.getByRole("switch", { name: "计入总资产" })).toBeChecked();
  await shot("filled");
  await page.setViewportSize({ width: 1024, height: 660 });
  for (const opener of [amount, currency]) {
    await opener.tap();
    await geometry(1024, 660);
    await page.goBack();
    await expect(opener).toBeFocused();
  }
  await name.focus();
  await page.keyboard.press("Tab");
  await expect(note).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await dialog.getByRole("textbox").fill("discard");
  await page.goBack();
  await expect(note).toBeFocused();
  await expect(note).toContainText("synthetic note");
  await shot("desktop");
  await page.setViewportSize({ width: 393, height: 500 });
  await name.focus();
  await expect(name).toBeInViewport();
  await shot("short-viewport");
  await page.setViewportSize({ width: 393, height: 852 });
  assert.deepEqual(writes, []);
  await button("保存").tap();
  await expect(heading).toHaveCount(0);
  const { body: state } = await query({ method: "GET", path: "/api/v1/state" });
  const saved = state.accounts.find((a) => a.name === "Fixture debit");
  await expect(page.locator(".debit-form")).toHaveCount(0);
  assert.deepEqual(writes.map(w => w.action), ["account"]);
  assert.equal(saved.currency, "USD");
  assert.equal(saved.note, "synthetic note");
  assert.equal(saved.accountDisplay.bank, "招商银行");
  assert.equal(saved.accountDisplay.selectable, false);
  assert.equal(saved.included, true);
  assert.equal(saved.visible, true);
  assert.deepEqual(state.events.at(-1).postings, [[saved.id, -1234]]);
  const getState = async () =>
    (await query({ method: "GET", path: "/api/v1/state" })).body;
  await button("编辑Fixture debit").tap();
  await page.getByLabel("名称", { exact: true }).fill("Renamed debit");
  await button("保存").tap();
  await expect(button("编辑Renamed debit")).toBeVisible();
  assert.equal(
    (await getState()).accounts.find((a) => a.id === saved.id).accountDisplay
      .selectable,
    false,
  );
  for (const balance of ["", "0"]) {
    await button("添加账户").tap();
    await button("储蓄卡").tap();
    await button("中国银行").first().tap();
    await name.fill("Duplicate debit");
    if (balance) {
      await amount.tap();
      await entryField.fill(balance);
      await done.first().tap();
    }
    await form.getByRole("switch", { name: "计入总资产" }).tap();
    await expect(
      form.getByRole("switch", { name: "记账时可被选择" }),
    ).toBeChecked();
    const submitted = page.waitForRequest(
      (req) => req.method() === "POST" && req.url().endsWith("/write"),
    );
    await button("保存").tap();
    const payload = (await submitted).postDataJSON().data;
    assert.equal(payload.amount, balance ? "0.00" : undefined);
    assert.equal(
      payload.date,
      await page.evaluate(() =>
        new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
          new Date(),
        ),
      ),
    );
    await expect(heading).toHaveCount(0);
    const after = await getState(),
      duplicate = after.accounts.at(-1);
    assert.equal(duplicate.name, "Duplicate debit");
    assert.equal(duplicate.included, false);
    assert.equal(duplicate.accountDisplay.selectable, undefined);
    assert.deepEqual(after.events.at(-1).postings, [[duplicate.id, 0]]);
  }
  for (const [type, prompt] of [
    ["信用卡", "欠款"],
    ["贷款", "贷款金额"],
  ]) {
    await button("添加账户").tap();
    await button("储蓄卡").tap();
    await button("中国银行").first().tap();
    await form.getByRole("button", { name: "储蓄卡" }).tap();
    await button(type).tap();
    if (type === "信用卡") await button("中国银行").first().tap();
    await expect(page.getByText(prompt, { exact: true })).toBeVisible();
    await expect(page.locator(".debit-form")).toHaveCount(0);
    await page.keyboard.press("Escape");
    if (type === "信用卡") await page.keyboard.press("Escape");
    await button("取消").tap();
  }
  await button("编辑Legacy wallet").tap();
  await expect(page.getByLabel("显示账户")).toBeChecked();
  await page.keyboard.press("Escape");
  const book = state.books[0].id;
  async function write(action, data, key, expected = 200) {
    const result = await query({
      method: "POST",
      path: "/api/v1/write",
      body: { action, data: { book, owner: 1, ...data }, key },
    });
    assert.equal(result.status, expected, JSON.stringify(result.body));
    return result.body;
  }
  const edited = { ...saved, name: "Renamed debit" };
  await write(
    "editAccount",
    { ...edited, accountDisplay: { version: 1, bank: "招商银行" } },
    "eligible",
  );
  await write(
    "assetPreferences",
    { changes: { expense: saved.id, byLast: true, assignBook: true } },
    "default",
  );
  const posting = {
    account: saved.id,
    amount: "1",
    date: state.events.at(-1).date,
  };
  await write("expense", posting, "history");
  const old = (await getState()).events.at(-1);
  await write("editAccount", edited, "opt-out");
  await write(
    "assetPreferences",
    { changes: { income: saved.id, chooseHidden: true } },
    "invalid-default",
    400,
  );
  await write("expense", posting, "invalid-expense", 400);
  await write(
    "correct",
    { ...posting, id: old.id, version: old.version ?? 1, note: "retained" },
    "retain",
  );
  await page.reload();
  await button("资产").tap();
  await button("添加账户").tap();
  await button("储蓄卡").tap();
  await button("中国银行").first().tap();
  await expect(form.getByLabel("归属账本")).toBeVisible();
  await form.getByLabel("归属账本").selectOption(String(book));
  for (const chooseHidden of [false, true]) {
    const result = await query({
      method: "POST",
      path: "/api/v1/write",
      body: {
        action: "assetPreferences",
        key: "pref-" + chooseHidden,
        data: {
          book: state.books[0].id,
          owner: 1,
          changes: { chooseHidden },
        },
      },
    });
    assert.equal(result.status, 200);
    await page.goto(entry.href);
    await page.reload();
    await button("记一笔").tap();
    const chip = button("账户");
    await expect(chip).toContainText("无账户");
    await chip.tap();
    await expect(
      page.getByRole("button", { name: /Legacy wallet.*钱包/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Renamed debit/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Legacy hidden.*钱包/ }),
    ).toHaveCount(chooseHidden ? 1 : 0);
    await shot("picker-" + chooseHidden);
  }
  alternateState = true;
  const priorWrites = writes.length;
  await page.goto(entry.href);
  for (const label of ["资产", "添加账户", "储蓄卡"]) await button(label).tap();
  await button("中国银行").first().tap();
  const quoteRequest = page.waitForRequest(req => req.url().endsWith("/fx-quotes"));
  await currency.tap();
  assert.equal((await quoteRequest).postDataJSON().target, "CNY");
  await expect(row("CNY").locator(".quote")).toHaveText("1.00");
  await expect(row("USD").locator(".quote")).toHaveText("7.13");
  await page.setViewportSize({width: 280, height: 360});
  await expect(row("USD")).toContainText(longLabel);
  await expect(row("USD").locator(".custom-rate")).toBeInViewport();
  assert.ok(await row("USD").evaluate(el => {
    const [,label,quote] = el.children;
    return label.scrollWidth <= label.clientWidth && label.getBoundingClientRect().right <= quote.getBoundingClientRect().left;
  }));
  await shot("currency-long");
  await button("关闭").tap();
  await amount.focus();
  await page.keyboard.press("Enter");
  await expect(entryField).toBeFocused();
  await expect(entryField).toHaveCSS("outline-style", "solid");
  await geometry(280, 360);
  await done.last().tap();
  await expect(amount).toBeFocused();
  assert.equal(writes.length, priorWrites);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      prefix,
      inset,
      cards: record.cards.map((c) => [
        c.rect.x,
        c.rect.width,
        c.dyFromHeadingCenter,
        c.rect.height,
      ]),
      saved: saved.name,
      errors,
    }),
  );
} finally {
  fixture.stdin.end();
  await browser.close();
}
