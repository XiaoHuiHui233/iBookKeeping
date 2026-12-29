// Run through the real App and compiler/renderer supplied by personalization.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileStyle, parse } from "@vue/compiler-sfc";

const rankId = (book, op, path) => JSON.stringify([book, op, path]);
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const baseDay = "2024-01-08", tuesday = "2024-01-09";
const root = "演示日常", child = "演示日常/早午餐", otherChild = "异路径/早午餐";
const solo = "独立分类及很长名称".repeat(6);
export async function assertCategoryReport({ application, settle, contents, descendants, writes, source, state, windowEvents, store }) {
  const { s, book, currency, tablet, phone } = store;
  const priorPhone = phone.value;
  const all = () => application.all();
  const buttons = () => all().filter(n => n.type === "button");
  const marker = (b, op, path, scope) => buttons().find(n => n.props["data-category-rank"] === rankId(b, op, path) &&
    (!scope || n.props["data-category-scope"] === scope));
  const arrow = path => buttons().find(n => n.props["data-category-expand"] === rankId(8, "expense", path));
  const page = () => all().find(n => n.props.id === "category-report-page");
  const pageNodes = () => descendants(page());
  const pageButton = label => pageNodes().find(n => n.type === "button" && (n.text === label || n.props["aria-label"] === label));
  const pageBack = () => click(pageButton("返回"));
  const stat = name => contents(pageNodes().find(n => n.props["data-category-stat"] === name).children.find(n => n.type === "dd"));
  const plotDays = () => pageNodes().filter(n => n.props["data-category-date"]);
  const postedIds = () => pageNodes().filter(n => n.type === "button" && n.props["data-event-id"]).map(n => n.props["data-event-id"]);
  const route = async hash => {
    history.pushState({}, "", hash);
    windowEvents.dispatchEvent(new Event("hashchange"));
    await settle();
  };
  async function click(el, times = 1) {
    assert.ok(el, "expected clickable element");
    // Allow a pointer on a nested icon/amount/track to reach the owning button.
    for (let i = 0; i < times; i++) {
      let stopped = false;
      for (let n = el; n && !stopped; n = n.parent) {
        for (const handler of [].concat(n.props.onClick || []))
          handler({ target:el, currentTarget:n, preventDefault() {}, stopPropagation() { stopped = true; } });
      }
    }
    await settle();
  }
  const named = label => buttons().find(n => n.text === label || contents(n) === label);
  const adjust = (node, name, attrs) => {
    assert.ok(node, `missing filter control for ${JSON.stringify(attrs)}`);
    Object.assign(node, attrs);
    for (const fn of node.fixtureHandlers?.get(name) ?? []) fn({ target:node });
  };
  const requests = [];
  let hold, rejectRows = false, includeUnlinked = false;
  const originalFetch = globalThis.fetch;
  const originalQueryAll = document.querySelectorAll;
  const originalEvents = s.events, priorTablet = tablet.value;
  const writeCount = writes.length, priorBook = book.value, priorCurrency = currency.value;
  const priorViewport = [globalThis.innerWidth, globalThis.innerHeight];
  [globalThis.innerWidth, globalThis.innerHeight] = [400, 800];
  const backup = Object.fromEntries(["books", "settings", "catalogs", "tagCatalogs"].map(key => [key, state[key]]));
  const row = (id, path, amount, options = {}) => {
    const { book = 8, metric = "expense", root = path, date = tuesday, currency = "CNY" } = options;
    return { root, path, metric, amount, event: { ...source, id, book, version:2, kind:metric, currency,
      category:path, categoryPath:path, date, time:"08:14", postings:[[3, metric === "expense" ? -amount : amount]],
      expense:metric === "expense" ? amount : 0, income:metric === "income" ? amount : 0, excludeStats:false,
      tags:["行程"], postingLabels:["自动"], note:"测试类别备注" } };
  };
  const activity = [row(123, root, 800), row(124, child, 400, {root}), row(125, otherChild, -200, {root}),
    row(126, solo, 1200), row(127, root, 1600, {book:9}), row(128, root, 8800, {metric:"income"}),
    row(129, root, 2345, {metric:"income", currency:"USD"})];
  const category = (name, parent = "") => ({ name, parent, icon:"legacy:food", color:"#a42020" });
  Object.assign(state, {
    books:[{id:8,name:"合成甲"},{id:9,name:"合成乙"}],
    settings:{ ...state.settings, multiBookEnabled:true, statistics:{order:["category"], customRange:true} },
    catalogs:{ 8:{ expense:{ [root]:category(root), [child]:category("同名明细", root),
      // The loaded catalog can be older than the report. The canonical root is in categoryTotals.
      [otherChild]:category("同名明细", "旧目录"), [solo]:category(solo) }, income:{ [root]:category(root) } },
      9:{ expense:{ [root]:category(root) }, income:{} } },
    tagCatalogs:{ 8:{enabled:true, groups:[], tags:[{name:"行程", color:"#a42020", group:null}]} },
  });
  Object.assign(s, { books:state.books, settings:state.settings, catalogs:state.catalogs, tagCatalogs:state.tagCatalogs });
  book.value = 8;
  currency.value = "CNY";
  tablet.value = false;
  document.querySelectorAll = selector => selector === "[data-category-rank]" ? buttons()
    .filter(n => n.props["data-category-rank"]).map(n => Object.assign(n, {dataset:{
      categoryRank:n.props["data-category-rank"], categoryScope:n.props["data-category-scope"],
    }})) : originalQueryAll?.(selector) ?? [];
  globalThis.fetch = async (url, opts) => {
    const endpoint = url.split("?")[0];
    if (!["/api/v1/report", "/api/v1/report-category"].includes(endpoint)) return originalFetch(url, opts);
    assert.equal(opts.method, "POST");
    const p = JSON.parse(opts.body), drill = endpoint.endsWith("report-category");
    const scope = { books:p.books, accounts:p.accounts, tags:p.tags };
    const calendarMonth = drill ? p.date.slice(0, 7) : "2024-01", calendarYear = Number(calendarMonth.slice(0, 4));
    const start = p.period === "custom" ? p.start : p.period === "year" ? `${calendarYear}-01-01` : p.period === "month" ? `${calendarMonth}-01`
      : !drill || !p.date || (p.date >= baseDay && p.date <= "2024-01-14") ? baseDay : p.date < baseDay ? "2024-01-01" : "2024-01-15";
    const end = p.period === "custom" ? p.end : p.period === "year" ? `${calendarYear}-12-31`
      : p.period === "month" ? new Date(Date.UTC(calendarYear, Number(calendarMonth.slice(5)), 0)).toISOString().slice(0,10) : shift(start, 6);
    const filtered = activity.filter(({event}) => event.currency === p.currency && event.date >= start && event.date <= end &&
      (!p.books.length || p.books.includes(event.book)) && (!p.accounts.length || p.accounts.includes(event.postings[0][0])) &&
      (!p.tags.length || p.tags.includes(event.tags[0])));
    const sum = rows => rows.reduce((n, r) => n + r.amount, 0);
    const totals = mode => filtered.filter(r => r.metric === mode);
    if (drill) {
      requests.push({ p, signal:opts.signal });
      if (hold) await hold;
      const {book, operation, metric, path, descendants} = p.category;
      const rows = totals(metric).filter(r => r.event.book === book && r.event.kind === operation &&
        path === (descendants ? r.root : r.path));
      const response = { rows, amount:sum(rows), start, end, today:tuesday, currency:p.currency };
      if (includeUnlinked && path === solo) {
        response.unlinkedDays = [{date:baseDay, amount:700, count:2}, {date:tuesday, amount:-100, count:1}];
        response.amount += 600;
      }
      if (rejectRows && rows.length) response.rows = [{...rows[0], event:{...rows[0].event, book:666}}];
      return {ok:true, json:async () => response};
    }
    return {ok:true, json:async () => ({ start, end, scope, currency:p.currency,
      expense:sum(totals("expense")), income:sum(totals("income")), components:{}, matched:filtered.length, days:[],
      categoryTotals:filtered.map(({event, ...item}) => ({...item, book:event.book, operation:event.kind, count:1})) })};
  };
  try {
    await route("#reports");
    await click(named("周"));
    const leafless = marker(8, "expense", solo);
    assert.ok(leafless, "the actual category rank body is a navigation button");
    window.scrollY = 416;
    const track = descendants(leafless).find(n => n.props.class === "track");
    await click(track, 2);
    assert.ok(page(), "the rank opens an independent category statistics page");
    assert.equal(requests.length, 1, "double activation pushes one detail and one request");
    assert.equal(requests[0].p.period, "week");
    assert.equal(requests[0].p.category.path, solo);
    assert.equal(requests[0].p.category.metric, "expense");
    assert.ok(!all().some(n => n.type === "nav" && ["主导航", "侧栏导航"].includes(n.props["aria-label"])));
    assert.equal(pageNodes().find(n => n.type === "h1").props.title, solo);
    assert.deepEqual(["总金额", "账单数", "平均每笔", "平均每日"].map(stat), ["¥12.00", "1", "¥12.00", "¥12.00"]);
    assert.match(contents(pageNodes().find(n => "data-category-trend-mean" in n.props)), /¥6\.00/);
    assert.equal(plotDays().length, 7);
    assert.equal(plotDays()[1].props["aria-pressed"], true);
    assert.deepEqual(postedIds(), [126]);
    assert.match(contents(pageNodes().find(n => n.props["data-event-id"] === 126)), /测试类别备注[\s\S]*#行程[\s\S]*自动[\s\S]*-¥12\.00/);
    await click(plotDays()[0]);
    assert.equal(plotDays()[0].props["aria-pressed"], true);
    await click(pageButton(`查看 ${baseDay} 账单`));
    assert.deepEqual(postedIds(), [], "selected empty day does not open another day's rows");
    history.back();
    await settle();
    assert.ok(page(), "browser Back from bills returns to the same category statistics");
    assert.equal(plotDays()[0].props["aria-pressed"], true);
    await click(plotDays()[1]);
    await click(pageButton(`查看 ${tuesday} 账单`));
    assert.deepEqual(postedIds(), [126]);
    await pageBack();
    await click(pageButton("下一统计周期"));
    assert.equal(requests.at(-1).p.date, "2024-01-15");
    assert.deepEqual([stat("总金额"), stat("账单数"), stat("平均每日")], ["¥0.00", "0", "¥0.00"]);
    assert.match(contents(pageNodes().find(n => "data-category-trend-mean" in n.props)), /¥0\.00/);
    await click(pageButton("上一统计周期"));
    assert.equal(requests.at(-1).p.date, "2024-01-14");
    assert.equal(stat("总金额"), "¥12.00");
    await pageBack();
    assert.equal(!!page(), false);
    assert.equal(document.activeElement === leafless, true, "return focuses the same source row");
    assert.equal(window.scrollY, 416);
    assert.equal(named("周").props["aria-pressed"], true);

    includeUnlinked = true;
    await click(leafless);
    assert.deepEqual([stat("总金额"), stat("统计笔数"), stat("平均每笔"), stat("平均每日")], ["¥18.00", "4", "¥4.50", "¥9.00"]);
    assert.deepEqual(plotDays().slice(0, 2).map(day => day.props["aria-label"]), [`${baseDay} ¥7.00`, `${tuesday} ¥11.00`]);
    const unlinked = date => pageNodes().find(n => n.props["data-category-unlinked-day"] === date);
    assert.equal(unlinked(baseDay)?.type, "div", "historical subtotal has no transaction button");
    assert.match(contents(unlinked(baseDay)), /仅有汇总.*2.*¥7\.00/);
    assert.match(contents(unlinked(tuesday)), /仅有汇总.*1.*-¥1\.00/);
    assert.deepEqual(postedIds(), [126]);
    await click(plotDays()[0]);
    await click(pageButton(`查看 ${baseDay} 账单`));
    assert.equal(unlinked(baseDay)?.type, "div", "single-day details retain a subtotal with no original event");
    assert.equal(unlinked(tuesday), undefined);
    assert.deepEqual(postedIds(), []);
    await pageBack();
    await pageBack();
    includeUnlinked = false;

    // Independent arrow, exact secondary path, same-name direct row, and all-level mode.
    const head = marker(8, "expense", root, "root"), expand = arrow(root);
    assert.ok(head && expand && head !== expand, "root body and chevron are separate buttons");
    assert.match(contents(head), /¥10\.00[\s\S]*3\s*笔/, "ranking uses the server's canonical root and count");
    assert.equal(expand.props["aria-expanded"], false);
    await click(descendants(head).find(n => n.type === "b"));
    assert.equal(expand.props["aria-expanded"], false, "root subject opens without expanding its group");
    await pageBack();
    const beforeArrow = requests.length;
    await click(descendants(expand).find(n => n.type === "svg") ?? expand);
    assert.equal(!!page(), false);
    assert.equal(requests.length, beforeArrow);
    assert.equal(expand.props["aria-expanded"], true);
    const childButton = marker(8, "expense", child, "exact");
    await click(childButton);
    assert.deepEqual(requests.at(-1).p.category, {book:8, operation:"expense", metric:"expense", path:child, descendants:false});
    assert.equal(stat("总金额"), "¥4.00");
    await pageBack();
    assert.equal(expand.props["aria-expanded"], true);
    assert.equal(document.activeElement === childButton, true);
    await click(marker(8, "expense", root, "exact"));
    assert.equal(stat("总金额"), "¥8.00");
    await pageBack();
    await click(descendants(head).find(n => n.props.class === "track"));
    assert.equal(requests.at(-1).p.category.descendants, true);
    assert.equal(stat("总金额"), "¥10.00");
    assert.equal(stat("账单数"), "3");
    assert.equal(expand.props["aria-expanded"], true);
    const dayHead = pageNodes().find(n => n.type === "button" && n.props.class === "category-day-heading");
    await click(dayHead);
    assert.equal(dayHead.props["aria-expanded"], false);
    await click(dayHead);
    await click(pageButton("账单"));
    assert.deepEqual(postedIds(), [123, 124, 125]);
    const receipt = pageNodes().find(n => n.props["data-event-id"] === 123);
    for (const mobile of [true, false]) {
      phone.value = mobile;
      await settle();
      await click(receipt);
      const bills = all().filter(n => n.type === "dialog" && /^(账单|流水)详情$/.test(n.props["aria-label"]));
      assert.deepEqual(bills.map(n => n.props["aria-label"]), ["账单详情"]);
      const [modal] = bills;
      assert.equal(modal.open, true);
      const fields = descendants(modal);
      assert.equal(fields.filter(n => n.type === "h2" && contents(n) === "账单详情").length, 1);
      assert.deepEqual(fields.filter(n => n.props["data-bill-action"]).map(n => n.props["data-bill-action"]), ["correct", "deleteEntry", "refund", "saveTemplate"]);
      assert.equal(fields.filter(n => n.props["data-bill-group"]).length, 6);
      assert.equal(fields.filter(n => n.props.role === "switch").length, 3);
      assert.doesNotMatch(contents(modal), /流水详情|#123|服务器实际执行|凭证附件/);
      history.back();
      await settle();
      assert.equal(!!modal.open, false);
      assert.equal(document.activeElement === receipt, true);
    }
    assert.ok(page());
    await pageBack();
    await pageBack();
    assert.equal(document.activeElement === head, true);
    assert.equal(expand.props["aria-expanded"], true);
    await click(childButton);
    s.events = [...s.events];
    await settle();
    assert.equal(stat("总金额"), "¥4.00");
    await pageBack();
    const refreshedChild = marker(8, "expense", child, "exact");
    assert.ok(refreshedChild && refreshedChild !== childButton);
    assert.equal(arrow(root).props["aria-expanded"], true);
    assert.equal(document.activeElement === refreshedChild, true);
    const level = () => buttons().find(n => /^(一级分类|全部分类)/.test(contents(n)));
    await click(level());
    assert.equal(!!arrow(root), false);
    const exactRank = marker(8, "expense", otherChild, "exact");
    const exactChevron = descendants(exactRank).find(n => n.props.class === "rank-link-icon");
    await click(exactChevron);
    assert.equal(stat("总金额"), "-¥2.00");
    await pageBack();
    assert.equal(document.activeElement === exactRank, true);
    assert.match(contents(level()), /全部分类/);

    // Set the real report filter sheet, then navigate an identically named row from the other book.
    await click(buttons().find(n => n.props.class === "filter"));
    const field = key => descendants(all().find(n => n.props["data-filter"] === key));
    await click(field("books").find(n => n.text === "重置筛选"));
    adjust(field("accounts").find(n => n.type === "input" && n.props.value === 3), "change", {_value:3, checked:true});
    adjust(field("tags").find(n => n.type === "input" && n.props.value === "行程"), "change", {_value:"行程", checked:true});
    await click(named("完成"));
    const bookB = marker(9, "expense", root, "exact");
    await click(bookB);
    assert.equal(stat("总金额"), "¥16.00");
    const scoped = requests.at(-1).p;
    assert.deepEqual([scoped.books, scoped.accounts, scoped.tags, scoped.currency, scoped.category.book], [[], [3], ["行程"], "CNY", 9]);
    await pageBack();
    await click(buttons().find(n => n.text === "收入" && String(n.parent?.props.class).includes("category-tabs")));
    await click(marker(8, "income", root, "exact"));
    assert.equal(page().props["data-metric"], "income");
    assert.equal(stat("总金额"), "¥88.00");
    assert.equal(requests.at(-1).p.category.operation, "income");
    await pageBack();
    await click(named("自定义"));
    const form = all().find(n => n.props.class === "range-fields");
    const inputs = descendants(form).filter(n => n.type === "input");
    adjust(inputs[0], "input", {value:baseDay});
    adjust(inputs[1], "input", {value:"2024-01-11"});
    form.props.onSubmit({preventDefault() {}});
    await settle();
    await click(marker(8, "income", root, "exact"));
    assert.deepEqual(plotDays().map(n => n.props["data-category-date"]), [baseDay, tuesday, "2024-01-10", "2024-01-11"]);
    await click(pageButton("下一统计周期"));
    assert.deepEqual([requests.at(-1).p.start, requests.at(-1).p.end], ["2024-01-12", "2024-01-15"]);
    await pageBack();
    await click(named("年"));
    await click(marker(8, "income", root, "exact"));
    assert.equal(plotDays().length, 366);
    await click(pageButton("下一统计周期"));
    assert.equal(requests.at(-1).p.date, "2025-01-01");
    assert.equal(plotDays().length, 365);
    await pageBack();
    await click(named("月"));
    await click(marker(8, "income", root, "exact"));
    assert.equal(plotDays().length, 31);
    await click(pageButton("下一统计周期"));
    assert.equal(requests.at(-1).p.date, "2024-02-01");
    assert.equal(plotDays().length, 29);
    await pageBack();
    assert.equal(named("月").props["aria-pressed"], true);
    currency.value = "USD";
    await settle();
    await click(marker(8, "income", root, "exact"));
    assert.equal(requests.at(-1).p.currency, "USD");
    assert.match(stat("总金额"), /23\.45$/);
    await pageBack();
    currency.value = "CNY";
    await settle();

    // A same-user book switch or Back while a read is pending cannot display the result.
    let release;
    hold = new Promise(done => { release = done; });
    await click(marker(8, "income", root, "exact"));
    const obsolete = requests.at(-1);
    history.back();
    await settle();
    assert.equal(obsolete.signal.aborted, true);
    hold = undefined;
    release();
    await settle();
    assert.equal(!!page(), false);
    hold = new Promise(done => { release = done; });
    await click(marker(8, "income", root, "exact"));
    const otherBookSwitch = requests.at(-1);
    book.value = 9;
    await settle();
    assert.equal(otherBookSwitch.signal.aborted, true);
    hold = undefined;
    release();
    await settle();
    assert.equal(!!page(), false);
    book.value = 8;
    await settle();
    rejectRows = true;
    await click(marker(8, "income", root, "exact"));
    assert.deepEqual(postedIds(), []);
    assert.ok(pageNodes().some(n => n.props.role === "alert"));
    await pageBack();
    rejectRows = false;

    // The other real Reports consumer is the tablet ledger homepage.
    tablet.value = true;
    await route("#books");
    const homeReports = all().find(n => String(n.props.class).includes("home-report"));
    assert.ok(homeReports);
    const homeRank = descendants(homeReports).find(n => n.props["data-category-rank"] === rankId(8, "expense", root));
    await click(homeRank);
    assert.ok(page());
    assert.deepEqual([requests.at(-1).p.period, requests.at(-1).p.books, stat("总金额")], ["month", [8], "¥10.00"]);
    await pageBack();
    assert.equal(location.hash, "#books");
    assert.equal(document.activeElement === homeRank, true);
    assert.equal(writes.length, writeCount);
  } finally {
    globalThis.fetch = originalFetch;
    document.querySelectorAll = originalQueryAll;
    Object.assign(state, backup);
    Object.assign(s, backup);
    currency.value = priorCurrency;
    book.value = priorBook;
    tablet.value = priorTablet;
    phone.value = priorPhone;
    s.events = originalEvents;
    [globalThis.innerWidth, globalThis.innerHeight] = priorViewport;
    await settle();
  }
  const file = new URL("../ui/CategoryReport.vue", import.meta.url);
  const {descriptor} = parse(readFileSync(file, "utf8"));
  const style = descriptor.styles.find(s => s.scoped);
  assert.ok(style);
  const {code, errors} = compileStyle({source: style.content, filename: file.pathname, id: "data-v-category-fixture", scoped:true});
  assert.equal(errors.length, 0);
  assert.match(code, /\.category-report\[data-v-category-fixture\][^}]*position: fixed[^}]*inset: 0/);
  assert.match(code, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(code, /scaleX\(/);
  console.log("Category statistics: actual routing, exact scopes, controls, averages, authenticated read boundary, focus and zero writes passed.");
}
