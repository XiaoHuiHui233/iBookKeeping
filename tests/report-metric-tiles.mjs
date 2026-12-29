import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileStyle, parse } from "@vue/compiler-sfc";

export async function assertReportMetricTiles({ application, settle, contents, descendants, writes, source, state, windowEvents, store }) {
  const { s, book, currency, tablet, phone } = store;
  const priorPhone = phone.value;
  const nodes = () => application.all();
  const group = key => nodes().find(n => n.props["data-report-metric-group"] === key);
  const tile = label => nodes().find(n => n.props["data-report-metric"] === label);
  const ordered = key => descendants(group(key)).flatMap(n => n.props["data-report-metric"] ?? []);
  const amount = label => contents(descendants(tile(label)).find(n => n.type === "b"));
  const drill = () => nodes().find(n => n.props.class === "metric-drill");
  const drillIds = () => descendants(drill()).flatMap(n => n.props["data-report-metric-event"] ?? []);
  const button = label => nodes().find(n => n.type === "button" && (n.props["aria-label"] === label || contents(n) === label));
  const route = async hash => {
    history.pushState({}, "", hash);
    windowEvents.dispatchEvent(new Event("hashchange"));
    await settle();
  };
  const click = async el => {
    assert.equal(el?.type, "button", "expected an actual button");
    el.props.onClick({ target:el, currentTarget:el, preventDefault() {}, stopPropagation() {} });
    await settle();
  };
  const row = (id, attrs = {}) => ({ ...source, id, book:8, date:"2030-01-20", currency:"CNY", tags:["合成"], excludeStats:false,
    postings:[[3,-500]], note:"合成原流水", ...attrs });
  const events = [row(6100), row(6101,{book:9}), row(6103,{postings:[[4,-500]]}),
    row(6104,{date:"2029-12-31"}), row(6105,{postings:[[80,-500]]}), row(6106,{excludeStats:true}), row(6107,{tags:["其他"]}), row(6108),
    row(6110,{kind:"refund"}), row(6111,{kind:"transfer",currency:"USD",gross:300,canEdit:true,postings:[[81,-300],[3,2145]]}),
    row(6112,{currency:"USD",gross:200,postings:[[81,-200]]}), row(6120,{expense:340,postings:[[3,-340]]}),
    row(6121,{expense:1200,postings:[[3,-1200]]}), row(6122,{kind:"receipt",isReimbursementReceipt:true,income:250,postings:[[3,1450]]}),
    row(6123,{expense:1100,postings:[[3,-1100]]}),
    row(51,{expense:800,postings:[[3,-800]]}), row(52,{expense:1200,postings:[[3,-1200]]}),
    row(53,{kind:"refund",isReimbursementReceipt:true,date:"2030-02-08",postings:[[3,800]]}),
    row(54,{kind:"refund",isReimbursementReceipt:true,date:"2030-02-08",postings:[[3,1300]]}),
    row(55,{expense:500,date:"2030-02-10",postings:[[3,-500]]})];
  const originalFetch = globalThis.fetch;
  const before = Object.fromEntries(["books", "events", "accounts", "settings", "tagCatalogs"].map(key => [key, s[key]]));
  const beforeState = Object.fromEntries(Object.keys(before).map(key => [key, state[key]]));
  const [oldBook, oldCurrency, oldTablet, writeCount] = [book.value, currency.value, tablet.value, writes.length];
  const requestLog = [];
  let legacy = false, noDays = false, verifiedRefund = false, incomplete = false, verifiedClaims = false, migratedClaims = false;
  Object.assign(state, { books:[{id:8,name:"合成甲"},{id:9,name:"合成乙"}], events,
    accounts:[{id:3,name:"合成账户",currency:"CNY"},{id:4,name:"另一账户",currency:"CNY"},{id:80,name:"隐藏账户",currency:"CNY",visible:false},{id:81,name:"外币账户",currency:"USD"}],
    settings:{...s.settings, multiBookEnabled:true, showRefundReceipts:false,
      assetBooks:{8:{enabled:true,hiddenBills:false}}, statistics:{order:["flow","balance","claims","assets","summary"], customRange:true}},
    tagCatalogs:{8:{enabled:true,groups:[],tags:[{name:"合成",color:"#ffcc44",group:null}]}} });
  Object.assign(s, Object.fromEntries(Object.keys(before).map(key => [key, state[key]])));
  book.value = 8;
  currency.value = "CNY";
  tablet.value = false;
  globalThis.fetch = async (url, opts) => {
    if (url.split("?")[0] !== "/api/v1/report") return originalFetch(url, opts);
    const params = JSON.parse(opts.body);
    requestLog.push(params);
    const response = { start:"2030-01-01", end:params.period === "year" ? "2030-12-31" : "2030-01-31",
      today:"2030-03-15", currency:params.currency, scope:{books:params.books,accounts:params.accounts,tags:params.tags},
      matched:2, expense:140045, income:200, components:{refund:710,refundIncome:0,fee:50,discount:80}, receipts:1240,
      days:[{date:"2030-01-20",expense:140045,income:200},{date:"2030-02-28",expense:0,income:0},
        {date:"2030-03-14",expense:0,income:0},{date:"2030-03-20",expense:0,income:0},{date:"2030-04-01",expense:0,income:0}] };
    if (!legacy) {
      response.metricTotals = {支出:140045, 收入:200, 结余:-139845, 退款:verifiedRefund ? 930 : null, 退款入账:verifiedRefund ? 930 : null,
        退款收入:verifiedRefund ? 220 : 0, 手续费:50,
        已报销:null, 报销入账:1240, 报销收入:0, 还款:9700, 收款:0};
      response.metricRows = { 还款:[{eventId:6100,amount:975},{eventId:6100,amount:975}, {eventId:6101,amount:400},
        {eventId:6103,amount:600}, {eventId:6104,amount:700}, {eventId:6105,amount:800},
        {eventId:6106,amount:900}, {eventId:6107,amount:1000}, {eventId:6108,amount:100}, {eventId:6108,amount:200},
        {eventId:6110,amount:500},{eventId:99999,amount:1000}], 转账:[{eventId:6111,amount:2145}], 支出:[{eventId:6112,amount:1437}], 已报销:[{eventId:6100,amount:50}] };
      if (incomplete && params.convert) {
        response.flowMissing = ["JPY", "USD"];
        response.metricTotals.支出 = null;
        delete response.metricTotals.结余;
      }
      if (verifiedClaims) {
        Object.assign(response.metricTotals, {待报销:340, 已报销:2300, 报销入账:1450, 报销收入:250});
        Object.assign(response.metricRows, {待报销:[{eventId:6120,amount:340}],
          已报销:[{eventId:6121,amount:1200},{eventId:6123,amount:1100}],
          报销入账:[{eventId:6122,amount:1450}], 报销收入:[{eventId:6122,amount:250}]});
      }
      if (migratedClaims) {
        // Match the four metrics and authorized IDs of the SQLite projection's migrated claim fixture.
        Object.assign(response.metricTotals, {待报销:300, 已报销:2000, 报销入账:2100, 报销收入:100});
        Object.assign(response.metricRows, {待报销:[{eventId:55,amount:300}],
          已报销:[{eventId:51,amount:800},{eventId:52,amount:1200}],
          报销入账:[{eventId:53,amount:800},{eventId:54,amount:1300}], 报销收入:[]});
      }
    }
    if (noDays) response.days = [];
    return {ok:true,json:async () => response};
  };
  try {
    await route("#reports");
    await click(button("年"));
    assert.deepEqual(nodes().filter(n => n.props["data-report-metric-group"]).map(n => n.props["data-report-metric-group"]),
      ["flow","balance","claims"], "keep user group order");
    assert.deepEqual(ordered("balance"), ["支出","收入","结余","月均支出","退款","退款收入","优惠","手续费"]);
    assert.deepEqual(ordered("claims"), ["待报销","已报销","报销入账","报销收入"]);
    assert.deepEqual(ordered("flow"), ["还款","收款","转账","充值","借入","借出"]);
    assert.equal(amount("支出"), "¥1,400.45");
    assert.equal(amount("结余"), "-¥1,398.45");
    assert.equal(amount("月均支出"), "¥466.82", "empty February counts, future empty April does not");
    assert.equal(amount("退款收入"), "¥0.00");
    assert.equal(amount("退款"), "—", "explicit unknown overrides legacy data");
    assert.equal(amount("充值"), "—", "no evidence is not zero");
    assert.equal(tile("报销入账").type, "div", "a historical aggregate alone is not a detail link");
    assert.equal(amount("优惠"), "—", "a modern response cannot resurrect a legacy aggregate");
    await click(tile("月均支出"));
    const monthly = descendants(drill()).filter(n => n.props["data-report-metric-month"]);
    assert.deepEqual(monthly.map(n => n.props["data-report-metric-month"]), ["2030-01","2030-02","2030-03"]);
    assert.match(contents(monthly[1]), /¥0\.00/);
    assert.deepEqual(drillIds(), [], "the monthly summary never fabricates event rows");
    await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    const toggle = () => descendants(group("claims")).find(n => n.props["aria-expanded"] !== undefined);
    await click(toggle());
    assert.equal(toggle().props["aria-expanded"], false);
    assert.ok(ordered("claims").length < 4);
    assert.equal(ordered("flow").length, 6);

    // The actual sticky header keeps both controls; compactness follows measured title position.
    const main = nodes().find(n => n.type === "main");
    const head = descendants(main).find(n => n.type === "header");
    const title = main.children.find(n => n.type === "h1");
    head.rect = {bottom:66}; title.rect = {bottom:116};
    windowEvents.dispatchEvent(new Event("scroll"));
    await settle();
    assert.ok(!head.props.class.includes("report-title-compact"));
    title.rect = {bottom:65};
    windowEvents.dispatchEvent(new Event("scroll"));
    await settle();
    assert.ok(head.props.class.includes("report-title-compact"));
    assert.ok(button("打开设置"));
    await click(nodes().find(n => n.type === "button" && n.props.class === "filter"));
    const filter = nodes().find(n => n.props.id === "report-sheet-title").parent.parent.parent;
    assert.equal(filter.open, true);
    const choose = value => {
      const el = descendants(filter).find(n => n.type === "input" && n.props.value === value);
      assert.ok(el, `filter option ${value}`);
      el.checked = true;
      el._value = value;
      for (const fn of el.fixtureHandlers.get("change") ?? []) fn({target:el});
    };
    const sectionToggle = key => descendants(descendants(filter).find(n => n.props["data-filter"] === key))
      .find(n => n.type === "button" && n.props["aria-expanded"] !== undefined);
    const openAccounts = sectionToggle("accounts");
    if (!openAccounts.props["aria-expanded"]) await click(openAccounts);
    choose(3);
    await settle();
    choose(81);
    const openTags = sectionToggle("tags");
    if (!openTags.props["aria-expanded"]) await click(openTags);
    choose("合成");
    await click(descendants(filter).find(n => n.type === "button" && contents(n) === "完成"));
    assert.deepEqual([requestLog.at(-1).books,requestLog.at(-1).accounts,requestLog.at(-1).tags], [[8],[3,81],["合成"]]);
    const trigger = tile("还款");
    await click(trigger);
    assert.equal(drill().open, true);
    assert.deepEqual(drillIds(), [6100], "only in-scope visible IDs, with identical duplicates collapsed and conflicts rejected");
    assert.match(contents(drill()), /¥9\.75/);
    assert.match(contents(drill()), /¥97\.00/);
    await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    assert.equal(document.activeElement, trigger);
    assert.equal(toggle().props["aria-expanded"], false);
    assert.equal(requestLog.at(-1).period, "year");
    await click(tile("转账"));
    assert.deepEqual(drillIds(), [6111], "authorized CNY receiving leg may be on a USD movement without conversion");
    assert.match(contents(drill()), /¥21\.45/);
    assert.doesNotMatch(contents(drill()), /¥3\.00/);
    for (const mobile of [false, true]) {
      phone.value = mobile;
      await settle();
      const metricRow = descendants(drill()).find(n => n.props["data-report-metric-event"] === 6111);
      await click(metricRow);
      const original = nodes().find(n => n.open && n.props["aria-label"] === "账单详情");
      assert.ok(original, "the metric's original bill opens at any width");
      assert.match(contents(original), /金额\$3\.00.*转入金额¥21\.45/);
      const parent = drill();
      assert.equal(parent.open, true);
      parent.scrollTop = 93;
      const edit = descendants(original).find(n => n.props["data-bill-action"] === "correct");
      await click(edit);
      assert.ok(!parent.open && !original.open && nodes().some(n => n.props.id === "entry-title"));
      parent.props.onClose(); // Simulate the native close delivery during suspension.
      await settle();
      history.back();
      await settle();
      assert.ok(parent.open && original.open && document.activeElement === edit);
      assert.equal(parent.scrollTop, 93);
      history.back();
      await settle();
      assert.ok(!original.open && parent.open && document.activeElement === metricRow);
    }
    phone.value = false;
    await settle();
    await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    await click(tile("支出"));
    assert.deepEqual(drillIds(), [6112], "an authorized original-currency expense can carry a proven report-currency amount");
    assert.match(contents(drill()), /¥14\.37/);
    await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    assert.equal(writes.length, writeCount);
    verifiedRefund = true;
    await click(button("上期"));
    assert.equal(amount("退款"), "¥9.30", "cash refund, including excess, is separate from refund income");
    assert.equal(amount("退款收入"), "¥2.20");

    incomplete = true;
    await click(button("汇率折算设置"));
    const conversion = nodes().find(n => n.type === "input" && contents(n.parent).includes("按各日有效汇率折算为"));
    assert.ok(conversion, "the report exposes the conversion toggle");
    conversion.checked = true;
    for (const fn of conversion.fixtureHandlers.get("change") ?? []) fn({target:conversion});
    await settle();
    assert.equal(requestLog.at(-1).convert, true);
    assert.equal(amount("支出"), "—", "a proved subtotal must not replace the missing complete expense");
    assert.equal(amount("月均支出"), "—");
    assert.equal(amount("结余"), "—");
    const fxNote = scope => scope.find(n => n.props["data-report-flow-warning"] !== undefined);
    assert.match(contents(fxNote(nodes())), /JPY、USD.*缺少.*只统计已核实金额/);
    await click(tile("支出"));
    assert.deepEqual(drillIds(), [6112]);
    assert.match(contents(fxNote(descendants(drill()))), /只统计已核实金额/);
    assert.match(contents(drill()), /¥14\.37/);
    assert.doesNotMatch(contents(drill()), /¥1,400\.45/);
    await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    await click(nodes().find(n => n.type === "button" && n.props.class === "annual-share"));
    const share = nodes().find(n => n.type === "dialog" && n.open);
    assert.ok(fxNote(descendants(share)), "the shared-report preview must also identify the subtotal");
    await click(descendants(share).find(n => n.props["aria-label"] === "关闭"));
    incomplete = false;

    verifiedClaims = true;
    await click(button("下期"));
    await click(toggle());
    const claimCases = [
      ["待报销", "¥3.40", [[6120, "¥3.40"]]],
      ["已报销", "¥23.00", [[6123, "¥11.00"], [6121, "¥12.00"]]],
      ["报销入账", "¥14.50", [[6122, "¥14.50"]]],
      ["报销收入", "¥2.50", [[6122, "¥2.50"]]],
    ];
    for (const [label, total, contributions] of claimCases) {
      assert.equal(amount(label), total, `${label} uses the precise independent server total`);
      await click(tile(label));
      assert.deepEqual(drillIds(), contributions.map(([id]) => id));
      for (const [id, value] of contributions) {
        const row = descendants(drill()).find(n => n.props["data-report-metric-event"] === id);
        assert.equal(contents(row.children.at(-1)), value, `${label}: contribution is not recomputed from the receipt`);
      }
      await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    }
    verifiedClaims = false;
    migratedClaims = true;
    s.settings.showRefundReceipts = true;
    await click(button("上期"));
    assert.deepEqual(ordered("claims").map(amount), ["¥3.00", "¥20.00", "¥21.00", "¥1.00"]);
    for (const [label, ids] of [["待报销",[55]],["已报销",[52,51]],["报销入账",[54,53]]]) {
      await click(tile(label));
      assert.deepEqual(drillIds(), ids);
      await click(descendants(drill()).find(n => n.type === "button" && contents(n) === "返回"));
    }
    assert.equal(tile("报销收入").type, "div", "a migrated aggregate without an event is not a detail link");
    await click(toggle());

    legacy = true;
    currency.value = "USD";
    await settle();
    assert.equal(requestLog.at(-1).currency, "USD");
    assert.equal(fxNote(nodes()), undefined, "an older report without missing rates gets no spurious warning");
    assert.equal(amount("退款"), "—", "the legacy refund offset does not establish cash received");
    await click(toggle());
    assert.match(amount("报销入账"), /12\.40/);
    assert.equal(amount("还款"), "—", "an old response cannot turn a partial local event cache into a metric total");
    assert.equal(tile("还款").type, "div");
    noDays = true;
    await click(button("周"));
    await click(button("年"));
    assert.equal(amount("月均支出"), "—", "an empty period list has no denominator");
    assert.equal(tile("月均支出").type, "div");
    noDays = false;
    await click(button("周"));
    assert.ok(tile("日均支出"), "nonannual periods keep the daily metric");
    await click(button("自定义"));
    assert.equal(requestLog.at(-1).period, "custom");
    tablet.value = true;
    await settle();
    assert.ok(nodes().some(n => n.type === "select" && n.props["aria-label"] === "统计周期"), "tablet keeps the existing period control");
    assert.equal(ordered("balance").length, 8);
    s.settings.statistics.visible = {flow:false};
    await settle();
    assert.equal(Boolean(group("flow")), false, "hidden groups remain hidden");
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(s, before);
    Object.assign(state, beforeState);
    book.value = oldBook;
    currency.value = oldCurrency;
    tablet.value = oldTablet;
    phone.value = priorPhone;
    await route("#books");
  }
  console.log("Annual metric tiles: order, independent collapse, compact header, filtered event IDs, unknown vs zero and legacy.");
}

// Audit scoped component geometry from the real styles, without a browser.
const filename = "ui/ReportMetricGroup.vue";
const sourceCss = parse(readFileSync(filename, "utf8"), {filename}).descriptor.styles[0].content;
const style = compileStyle({filename, source:sourceCss, id:"data-v-metric-geometry", scoped:true});
assert.equal(style.errors.length, 0);
const css = style.code;
const properties = name => css.match(new RegExp(`${name}\\[data-v-metric-geometry\\]\\s*\\{([^}]+)`))?.[1];
const integer = (rules, property) => Number(rules.match(new RegExp(`(?:^|[;\\s])${property}:\\s*(\\d+)px`))?.[1]);
const groupStyle = properties("\\.report-metric-group");
const gridStyle = properties("\\.metric-tiles");
const tileStyle = properties("\\.metric-tile");
const width = (393 - 2 * 16 - 2 * integer(groupStyle, "padding") - integer(gridStyle, "gap")) / 2;
assert.equal(width, 161.5);
assert.match(gridStyle, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
assert.equal(integer(tileStyle, "min-height"), 56);
assert.match(groupStyle, /light-dark\(var\(--card\), #1c1c1e\)/);
assert.match(css, /\.metric-icon(?:\[data-v-metric-geometry\])? svg\[data-v-metric-geometry\]\s*\{\s*width:\s*11px;/);
assert.match(css, /prefers-reduced-motion:\s*no-preference/);
const shellStyle = readFileSync("ui/style.css", "utf8");
assert.match(shellStyle, /\.reports > \.report-sticky-header\s*\{\s*position:\s*sticky/);
assert.match(shellStyle, /\.report-compact-title\s*\{[^}]*left:\s*50%;[^}]*translateX\(-50%\)/s);
console.log("Report card CSS geometry: 393px → 2×161.5px, 56px minimum, sticky centered title and reduced-motion handling.");
