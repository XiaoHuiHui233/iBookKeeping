import assert from "node:assert/strict";

export const payable = {id: 9561, assetBook: 8, name: "合成付款卡", kind: "银行", currency: "CNY", visible: true};
export const prepaid = {id: 9562, assetBook: 8, name: "尾号 1234", kind: "钱包", currency: "CNY", visible: true,
  importedBadge: {type: "preset", label: "话费"}};
export const principal = {id: 9563, book: 8, owner: 7, kind: "transfer", date: "2026-02-03", time: "04:05:06",
  currency: "CNY", version: 4, gross: 900, fee: 50, expense: 50, income: 0, note: "", tags: [],
  postings: [[payable.id, -950], [prepaid.id, 900]], canSetTransferBenefit: true, canEdit: true, canDelete: true,
  transferBenefit: {mode: "credit", amount: 125, account: prepaid.id, currency: "CNY", incomeId: 9564}};
export const income = {id: 9564, book: 8, owner: 7, kind: "income", category: "转账优惠", benefitOf: principal.id,
  date: principal.date, time: principal.time, currency: "CNY", expense: 0, income: 125, note: "", tags: [],
  postings: [[prepaid.id, 125]], canEdit: false, canDelete: false, canRefund: false};

export async function assertTransferBenefitDetail({open, bill, nodes, text, invoke, writes, close}) {
  const field = name => nodes(bill()).find(el => el.props["data-bill-field"] === name);
  const value = name => field(name)?.children.find(el => String(el.props.class).includes("bill-value"))?.props.title;
  const start = writes.length;
  const trigger = await open(principal.id);
  const state = history.state;
  assert.equal(value("类型"), "充值");
  assert.equal(value("时间"), "2026年02月03日 04:05");
  assert.equal(value("转入账户"), "尾号 1234 (话费)");
  assert.equal(field("转入金额"), undefined, "same-currency principal is not repeated");
  assert.equal(value("金额"), "¥9.00", "the paying leg includes a fee; the principal does not");
  assert.match(value("优惠"), /¥1\.25.*尾号 1234 \(话费\)/);
  const linked = () => nodes(bill()).find(el => el.type === "button" && text(el).includes("查看关联收入"));
  assert.ok(linked() && linked() !== field("优惠"), "the read and edit entrances are separate");
  await invoke(linked());
  assert.equal(history.state, state, "the associated view retains the originating receipt's history entry");
  assert.ok(document.activeElement === nodes(bill()).find(el => el.props.class === "bill-back"), "switching receipts focuses the new detail");
  assert.equal(value("类型"), "充值优惠");
  assert.equal(value("账本"), "默认账本");
  assert.equal(value("时间"), "2026年02月03日 04:05");
  assert.equal(value("金额"), "¥1.25");
  assert.match(value("货币"), /CNY/);
  assert.equal(value("账户"), "尾号 1234 (话费)");
  const controls = nodes(bill()).filter(el => el.props["data-bill-action"]);
  assert.deepEqual(controls.map(el => el.props["data-bill-action"]), ["correct", "deleteEntry"]);
  assert.equal(nodes(bill()).some(el => el.props.role === "switch" || el.props.class === "bill-more"), false);
  assert.equal(field("优惠"), undefined, "the generated receipt is never a benefit editor");
  const orig = nodes(bill()).find(el => el.type === "button" && el.props["aria-label"] === "查看原始账单");
  assert.ok(orig, "original-receipt card is actionable");
  assert.match(text(orig), /原始账单.*类型.*充值.*金额.*¥9\.00.*时间.*2026年02月03日 04:05.*备注.*无/);
  await invoke(controls[0]);
  const alert = () => nodes(bill()).find(el => el.props.role === "alert");
  assert.match(text(alert()), /此账单不支持修改/);
  await invoke(controls[1]);
  assert.match(text(alert()), /请.*原始账单/);
  assert.equal(writes.length, start);
  await invoke(orig);
  assert.equal(value("类型"), "充值");
  assert.equal(value("金额"), "¥9.00");
  assert.ok(document.activeElement === nodes(bill()).find(el => el.props.class === "bill-back"));
  await close();
  assert.ok(document.activeElement === trigger, "closing the pair restores the real row that opened it");
}

export async function assertTransferBenefitSheet({open, bill, nodes, text, invoke, writes, close, top, settle, installWrite, replaceBenefit}) {
  const field = name => nodes(bill()).find(el => el.props["data-bill-field"] === name);
  const receipt = await open(principal.id);
  const start = writes.length;
  const historyReceipt = history.state;
  const openSheet = async () => {
    assert.equal(field("优惠").type, "button", "an eligible original receipt edits via its own benefit field");
    await invoke(field("优惠"));
    assert.equal(top().props["aria-label"], "填写金额");
    assert.ok(top() !== bill());
    return top();
  };
  const panel = await openSheet();
  const control = (predicate) => {
    const el = nodes(top()).find(predicate);
    assert.ok(el, String(predicate));
    return el;
  };
  const named = label => control(el => el.props["aria-label"] === label);
  assert.equal(document.activeElement?.props["aria-label"], "优惠金额");
  assert.equal(named("受益账户").props.value, prepaid.id);
  await invoke(named("关闭"));
  assert.ok(!panel.open && top() === bill() && document.activeElement === field("优惠"));
  assert.equal(history.state, historyReceipt);
  await openSheet();
  history.back();
  await settle();
  assert.ok(top() === bill() && document.activeElement === field("优惠"));
  await openSheet();
  for (const handler of [].concat(top().props.onCancel)) handler({preventDefault() {}, stopPropagation() {}});
  await settle();
  assert.ok(top() === bill() && document.activeElement === field("优惠"));
  assert.equal(writes.length, start);

  const deferred = Promise.withResolvers();
  let responseCount = 0;
  installWrite(async ({action, data}) => {
    assert.equal(action, "setTransferBenefit");
    if (++responseCount === 1) await deferred.promise;
    if (responseCount === 4) {
      replaceBenefit({version: 8, transferBenefit: {mode: "credit", amount: 275, account: prepaid.id, currency: "CNY", incomeId: income.id}});
      return {ok: false, status: 409, json: async () => ({error: "合成账单版本冲突"})};
    }
    return data;
  });
  await openSheet();
  const select = (label, value) => named(label).props.onChange({currentTarget: {value: String(value)}});
  select("受益账户", payable.id);
  await settle();
  assert.equal(named("受益账户").props.value, payable.id);
  const keyboard = () => named("优惠金额");
  const ops = label => control(el => el.type === "button" && text(el).trim() === label && !el.props["aria-label"]);
  for (const label of ["+", "×", "−", "÷"]) assert.ok(ops(label));
  await invoke(named("清空"));
  await invoke(named("2"));
  await invoke(ops("×"));
  await invoke(named("3"));
  const enter = (repeat = false) => top().props.onKeydown({key: "Enter", target: keyboard(), repeat, preventDefault(){}, stopPropagation(){}});
  enter(true);
  assert.equal(writes.length, start, "holding Enter does not start or repeat a write");
  enter();
  enter();
  const complete = control(el => el.type === "button" && String(el.props.class).includes("equals"));
  await invoke(complete);
  assert.equal(writes.length, start + 1, "both finish controls and physical Enter share one in-flight guard");
  assert.deepEqual(writes.at(-1).data, {owner: 7, book: 8, id: principal.id, version: 4, mode: "credit", amount: "6.00", account: payable.id});
  deferred.resolve();
  await settle();
  assert.ok(top() === bill() && document.activeElement === field("优惠"));
  assert.match(text(field("优惠")), /¥6\.00.*合成付款卡/);

  await openSheet();
  select("优惠方式", "instant");
  await settle();
  assert.deepEqual(nodes(named("受益账户")).filter(el => el.type === "option").map(el => el.props.value), [payable.id]);
  await invoke(named("清空"));
  await invoke(named("9"));
  await invoke(named("9"));
  await invoke(named("保存转账优惠"));
  assert.equal(writes.length, start + 1, "instant benefit cannot exceed the original principal");
  assert.match(text(top()), /不能超过本金/);
  await invoke(named("清空"));
  await invoke(named("9"));
  await invoke(control(el => el.type === "button" && String(el.props.class).includes("equals")));
  assert.equal(writes.at(-1).data.version, 5);
  assert.equal(writes.at(-1).data.mode, "instant");
  assert.equal(writes.at(-1).data.account, payable.id);
  assert.match(text(field("金额")), /¥9\.00/, "the net debit is not the original principal");
  assert.equal(nodes(bill()).some(el => el.type === "button" && text(el).includes("查看关联收入")), false);

  await openSheet();
  await invoke(named("清空"));
  await invoke(named("0"));
  await invoke(named("保存转账优惠"));
  assert.deepEqual(writes.at(-1).data, {owner: 7, book: 8, id: principal.id, version: 6, mode: "instant", amount: "0", account: null});
  assert.match(text(field("优惠")), /优惠无/);
  assert.equal(responseCount, 3);

  const conflicted = await openSheet();
  await invoke(named("5"));
  await invoke(named("保存转账优惠"));
  assert.equal(writes.at(-1).data.version, 7);
  assert.ok(top() === conflicted, "a conflict keeps the explicit editor open");
  assert.match(text(conflicted), /合成账单版本冲突.*已读取当前优惠/);
  assert.equal(keyboard().value, "2.75", "the conflicted draft is replaced by the verified server amount");
  assert.equal(named("受益账户").props.value, prepaid.id);
  assert.match(text(field("优惠")), /¥2\.75/);
  const oldKey = writes.at(-1).key;
  await invoke(named("清空"));
  await invoke(named("4"));
  await invoke(named("保存转账优惠"));
  assert.equal(writes.at(-1).data.version, 8);
  assert.notEqual(writes.at(-1).key, oldKey);
  assert.equal(writes.at(-1).data.amount, "4.00");
  assert.match(text(field("优惠")), /¥4\.00/);
  await close();
  assert.ok(document.activeElement === receipt);
}

export async function assertTransferBenefitAccount({open, bill, nodes, text, invoke, writes, close, top, settle, reload}) {
  const trigger = await open(principal.id);
  const scope = history.state;
  const field = name => nodes(bill()).find(el => el.props["data-bill-field"] === name);
  const link = () => nodes(bill()).find(el => el.type === "button" && text(el).includes("查看关联收入"));
  const start = writes.length;
  assert.ok(scope.accountTransaction, "the test came from a real account posting");
  await invoke(link());
  assert.match(text(field("金额")), /¥1\.25/);
  await reload({...income, income: 150, postings: [[prepaid.id, 150]]});
  assert.equal(history.state, scope);
  assert.match(text(field("金额")), /¥1\.50/, "an account refresh keeps the current associated receipt rather than resetting to the anchor");
  await invoke(nodes(bill()).find(el => el.props["aria-label"] === "查看原始账单"));
  assert.match(text(field("金额")), /¥9\.00/);
  await invoke(field("优惠"));
  assert.equal(top().props["aria-label"], "填写金额");
  history.back();
  await settle();
  assert.equal(history.state, scope);
  assert.ok(top() === bill() && document.activeElement === field("优惠"));
  await close();
  assert.ok(document.activeElement === trigger, "the actual account posting retains its focus even though the child was posted elsewhere");
  assert.equal(writes.length, start);
}

export async function assertTransferBenefitMask({open, bill, nodes, text, invoke, writes, close}) {
  const field = name => nodes(bill()).find(el => el.props["data-bill-field"] === name);
  const link = () => nodes(bill()).find(el => el.type === "button" && text(el).includes("查看关联收入"));
  const start = writes.length;
  await open(principal.id);
  assert.equal(field("优惠").type, "div");
  assert.match(text(field("优惠")), /••••/);
  assert.doesNotMatch(text(bill()), /¥9\.00|¥1\.50/);
  await invoke(link());
  assert.match(text(field("金额")), /••••/);
  const original = nodes(bill()).find(el => el.props["aria-label"] === "查看原始账单");
  assert.match(text(original), /金额••••/);
  assert.doesNotMatch(text(bill()), /¥9\.00|¥1\.50/);
  await close();
  assert.equal(writes.length, start);
}

export async function assertTransferBenefitBoundaries({open, bill, nodes, text, invoke, writes, close, project, top, settle, all, switchBook, useWrite, historyDepth}) {
  const field = name => nodes(bill()).find(el => el.props["data-bill-field"] === name);
  const named = label => nodes(top()).find(el => el.props["aria-label"] === label);
  const hasLink = () => nodes(bill()).some(el => el.type === "button" && text(el).includes("查看关联收入"));
  const start = writes.length;
  for (const candidate of [{...income, book: 9}, {...income, owner: 99}, {...income, benefitOf: 9999}]) {
    await project([principal, candidate]);
    await open(principal.id);
    assert.equal(hasLink(), false, "only exact reciprocal IDs in the same book and owner can link");
    await close();
  }
  const {benefitOf: _legacyReference, ...legacy} = income;
  const {transferBenefit: _legacyBenefit, canSetTransferBenefit: _legacyCapability, ...legacyTransfer} = principal;
  await project([legacyTransfer, {...legacy, canEdit: true}]);
  await open(principal.id);
  assert.equal(field("优惠").type, "div");
  await close();
  await open(income.id);
  assert.equal(named("查看原始账单"), undefined);
  assert.equal(field("优惠").props["data-bill-field"], "优惠", "a same-category legacy income stays a normal income receipt");
  await close();

  await project([principal, income], [{...payable, visible: false}, prepaid]);
  await open(income.id);
  assert.equal(named("查看原始账单"), undefined, "a standalone visible income cannot expose a hidden account's bill");
  assert.doesNotMatch(text(bill()), /合成付款卡/);
  await close();
  await project([principal, income], undefined, {archivedAccounts: [prepaid.id]});
  await open(principal.id);
  assert.equal(field("优惠").type, "div");
  assert.equal(hasLink(), false, "ordinary ledger entry cannot use a benefit link to enter archive history");
  await close();

  const dollar = {...prepaid, currency: "USD"};
  const originalDollar = {...principal, transferBenefit: {...principal.transferBenefit, currency: "USD"}};
  await project([originalDollar, {...income, currency: "USD"}], [payable, dollar]);
  const beforeReceipt = historyDepth();
  await open(principal.id);
  assert.match(text(field("优惠")), /\$1\.25/);
  const edit = action => nodes(bill()).find(el => el.props["data-bill-action"] === action);
  await invoke(edit("correct"));
  assert.equal(all().some(el => el.props["aria-label"] === "优惠方式" || el.props["data-tool"] === "优惠"), false);
  await invoke(all().find(el => el.props.class === "entry-close"));
  assert.equal(writes.length, start);
  await invoke(edit("deleteEntry"));
  assert.match(text(top()), /同时撤销转账优惠和关联收入/);
  await invoke(nodes(top()).find(el => el.type === "button" && text(el) === "取消"));
  await invoke(field("优惠"));
  assert.match(named("优惠金额").props.placeholder, /USD/);
  named("受益账户").props.onChange({currentTarget: {value: String(payable.id)}});
  await settle();
  assert.match(named("优惠金额").props.placeholder, /CNY/);
  assert.equal(named("优惠金额").value, "", "an amount is not silently reinterpreted in a different currency");
  await invoke(named("保存转账优惠"));
  assert.equal(writes.length, start, "an empty field after a currency change does not silently erase a saved benefit");
  assert.match(text(top()), /请填写优惠金额/);

  const inFlight = Promise.withResolvers();
  useWrite(() => inFlight.promise);
  await invoke(named("2"));
  named("保存转账优惠").props.onClick();
  assert.equal(writes.length, start + 1);
  assert.equal(writes.at(-1).data.book, 8);
  const oldSheet = top();
  assert.equal(historyDepth(), beforeReceipt + 2, "the bill and its drawer own one history step each");
  await switchBook(9);
  assert.equal(oldSheet.open, false);
  assert.equal(historyDepth(), beforeReceipt, "changing books retires both history steps instead of leaving dead Back stops");
  assert.equal(all().some(el => el.props["aria-label"] === "账单详情" || el.props["aria-label"] === "填写金额"), false);
  inFlight.resolve({ok: false, status: 409, json: async () => ({error: "不得显示在新账本的错误"})});
  await settle();
  assert.equal(all().some(el => el.props.role === "alert" && text(el).includes("不得显示")), false);
  assert.equal(writes.length, start + 1);
  await switchBook(8);
}
