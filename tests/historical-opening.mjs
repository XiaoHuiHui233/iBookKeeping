import assert from "node:assert/strict";

export function openingFixture(book) {
  const account = {id:81, name:"夹具话费账户", kind:"钱包", currency:"CNY", included:true, visible:false,
    importedBadge:{type:"preset", label:"话费"}, balance:11934};
  const source = {id:82, name:"夹具充值来源", kind:"银行", currency:"CNY", included:true, visible:true, balance:-10800};
  const make = (id, date, kind, postings, note, fields = {}) => ({id, book, date, kind, postings, note,
    time:"12:14:18", timezone:"Asia/Shanghai", currency:"CNY", expense:0, income:0,
    tags:["对账夹具"], ...fields});
  const events = [
    make(921,"2022-02-01","transfer",[[82,-4000],[81,4000]],"保留充值备注\n转账；原优惠：2（元数据）"),
    make(922,"2022-02-01","transfer",[[81,200]],"保留单边备注\n转账；缺失对方账户，待核对", {missingTransferSide:"out"}),
    make(923,"2022-03-01","income",[[81,100]],"转账优惠", {category:"转入", income:100}),
    make(924,"2022-03-01","transfer",[[82,-5000],[81,5000]],""),
    make(925,"2022-03-15","transfer",[[82,-2000],[81,2000]],"转账；原优惠：2（元数据）"),
    make(926,"2022-03-15","income",[[82,200]],"对方账户实收", {income:200}),
    make(927,"2022-04-07","expense",[[81,-600]],"保留通讯备注\n原优惠：1.25（元数据）", {category:"通讯", expense:600}),
    make(961,"2022-01-08","opening",[[81,1234]],"", {time:"09:10:11", tags:[]}),
  ];
  const binding = {book, account:81, event:961, discounts:[
    {event:921, discount:200, bonusEvent:922, bonusFirst:false},
    {event:924, discount:100, bonusEvent:923, bonusFirst:true},
    {event:925, discount:200, bonusEvent:null, bonusFirst:false},
    {event:927, discount:125, bonusEvent:null, bonusFirst:false},
  ], notes:{921:"保留充值备注", 922:"保留单边备注", 925:"", 927:"保留通讯备注"}};
  return {account, source, events, binding};
}

export async function assertOpeningView({all, descendants, contents, settle}) {
  const periods = all().filter(e => e.type === "details" && e.props.class === "account-period");
  assert.equal(periods.length, 4);
  assert.deepEqual(periods.map(e => Boolean(e.props.open)), [true,false,false,false]);
  // The in-memory DOM does not synthesize native <details> toggles.
  for (const period of periods.slice(1)) {
    period.props.onToggle({currentTarget:{open:true}});
    await settle();
    assert.equal(period.props.open, true);
  }
  const rows = periods.flatMap(period => descendants(period).filter(e => e.props["data-event-id"] != null));
  assert.equal(rows.map(e => e.props["data-event-id"]).join(","), "927,925,923,924,921,922,961");
  const row = id => rows.find(el => el.props["data-event-id"] === id);
  assert.deepEqual(rows.map(e => descendants(e).find(n => n.props.class === "account-posting-amount")?.children
    .filter(n => n.type === "small").map(contents).at(-1)),
  ["余额 ¥119.34","余额 ¥125.34","余额 ¥105.34","余额 ¥104.34","余额 ¥54.34","余额 ¥14.34","余额 ¥12.34"]);
  assert.match(contents(periods.at(-1)), /01月01日 - 01月31日.*流出: ¥0\.00.*流入: ¥0\.00/);
  assert.match(contents(periods[1]), /03月01日 - 03月31日.*流入: ¥71\.00/);
  const opening = contents(row(961));
  assert.match(opening, /账户创建.*09:10.*初始余额为 ¥12\.34.*¥12\.34余额 ¥12\.34/);
  assert.doesNotMatch(opening, /\+/);
  const expense = row(927);
  assert.equal(contents(descendants(expense).find(e => e.type === "del")), "¥7.25");
  assert.match(contents(expense), /通讯.*保留通讯备注.*对账夹具.*优惠 ¥1\.25.*-¥6\.00/);
  assert.match(contents(row(921)), /充值.*夹具充值来源 → 夹具话费账户.*保留充值备注.*优惠 ¥2\.00.*\+¥40\.00/);
  assert.match(contents(row(922)), /充值优惠.*\[外部账户\] → 夹具话费账户.*保留单边备注.*\+¥2\.00/);
  assert.match(contents(row(923)), /充值优惠.*\+¥1\.00/);
  assert.match(contents(row(925)), /充值.*优惠 ¥2\.00.*\+¥20\.00/);
  assert.ok(rows.every(el => !/原优惠：|（元数据）|待核对/.test(contents(el))));
  for (const [id, color] of [[921, "#f9bf42"], [922, "#6cc073"], [923, "#6cc073"]]) {
    const icon = descendants(row(id)).find(e => e.props.class === "system-symbol");
    assert.equal(icon?.props.style.backgroundColor, color);
  }
}