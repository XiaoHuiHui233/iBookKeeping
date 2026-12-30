from .service import lookup, replaying, require

DEFAULTS = dict(enabled=True, remind=True, byCategory=True, byLast=False, throughToday=True,
                chooseHidden=False, hiddenBills=False, repayment=True, loans=True,
                loansOnAssetHome=True, assignBook=False)
ASSET_GROUPS = ("资金账户", "信用账户", "充值账户", "理财账户", "应收账户", "应付账户")


def settings_for(s, book):
    return {**DEFAULTS, **s["settings"].get("assetBooks", {}).get(str(book), {})}


def opted_out(account):
    from .credit_accounts import credit_profile

    return account.get("accountDisplay", {}).get("selectable") is False and (
        account.get("kind") == "银行" and account.get("subtype") == "储蓄卡"
        or credit_profile(account) in ("revolving", "loan")
    )


def archived_account_ids(s, book):
    return s["settings"].get("assetBooks", {}).get(str(book), {}).get("archivedAccounts", ())


def remove_unused_account(s, account, native_opening, protected):
    ident = account["id"]
    # A native create always emits a zero opening even when no amount was
    # entered. Only that blank, journal-proven placeholder may be removed;
    # historical, annotated and referenced postings still protect the account.
    opening_fields = set("id book date time timezone kind postings expense income currency category note tags location".split())
    opening = next((e for e in s["events"] if native_opening is not None and e["id"] == native_opening
                    and e["kind"] == "opening" and e["postings"] == [[ident, 0]]
                    and e["currency"] == account["currency"] and e.keys() <= opening_fields
                    and e.get("category") == "其他" and not any(e.get(k) for k in ("expense", "income", "note", "tags", "location"))), None)
    if opening is not None:
        from .entries import linked_events
        require(opening["id"] not in protected, "账户期初流水关联附件或历史记录，无法删除；可改为归档")
        require(opening["id"] not in linked_events(s), "账户期初流水已有引用，无法删除；可改为归档")
    # Inspect all books and transaction revisions, not the current projection.
    require(not account.get("balance") and not any(
        any(posting[0] == ident for posting in version.get("postings", ()))
        for event in s["events"] for version in (event, *event.get("revisions", ()))
        if version is not opening
    ), "账户已有流水，无法删除；可改为归档")
    require(not account.get("source_id") and "importedBadge" not in account,
            "账户关联迁移历史，无法删除；可改为归档")
    references = [row.get("params", {}) for group in ("rules", "installments") for row in s[group]]
    references += [row.get("parameters", {}) for row in s["savings"]]
    references += s.get("mortgages", [])
    references += [row.get("fields", {}) for row in s.get("transactionTemplates", [])]
    require(not any(ident in (row.get("account"), row.get("to"), row.get("liability")) for row in references),
            "账户已被计划或模板引用，无法删除；可改为归档")
    require(not any(ident in group for group in s.get("accountPresentationGroups", [])),
            "账户属于合并账户组，无法删除；可改为归档")
    asset_books = s["settings"].get("assetBooks", {})
    require(not any(ident in (prefs.get("expense"), prefs.get("income")) for prefs in asset_books.values()),
            "账户设为默认记账账户，无法删除；可改为归档")
    for prefs in asset_books.values():
        for key in ("accountOrder", "archivedAccounts"):
            if key in prefs:
                prefs[key] = [i for i in prefs[key] if i != ident]
        for name, accounts in prefs.get("folders", {}).items():
            prefs["folders"][name] = [i for i in accounts if i != ident]
        for groups in prefs.get("rowOrder", {}).values():
            for name, order in groups.items():
                groups[name] = [i for i in order if i != ident]
    s["accounts"].remove(account)
    if opening is not None:
        s["events"].remove(opening)


def update(s, p, *, native_opening=None, protected=()):
    require(type(p.get("book")) is int, "账本无效")
    book = lookup(s["books"], p["book"])["id"]
    changes = p.get("changes")
    require(isinstance(changes, dict) and changes, "设置无效")
    ids = {a["id"] for a in s["accounts"] if a.get("assetBook") in (None, book) and not a.get("placeholder")}
    prefs = settings_for(s, book)
    archived_ids = archived_account_ids(s, book)
    select_hidden = changes.get("chooseHidden", prefs["chooseHidden"]) is True
    selectable = ids if select_hidden else ids.intersection(a["id"] for a in s["accounts"] if a.get("visible", True))
    if not replaying.get():
        selectable = selectable.difference(archived_ids, (a["id"] for a in s["accounts"] if opted_out(a)))
    if "organize" in changes:
        command = changes["organize"]
        require(len(changes) == 1 and type(command) is dict, "分组操作无效")
        operation = command.get("operation")
        folders = prefs.get("folders", {})
        if operation == "rowOrder":
            view, group, order = (command.get(k) for k in ("view", "group", "ids"))
            require(command.keys() == {"operation", "view", "group", "ids"}
                    and view in ("visible", "hidden") and type(group) is str, "排序范围无效")
            available = {a["id"] for a in s["accounts"] if a["id"] in ids and a["id"] not in archived_ids
                         and a.get("visible", True) is (view == "visible")}
            folder_ids = {ident: name for name, members in folders.items() for ident in members}
            require(type(order) is list and order and all(type(i) is int and i in available
                    and folder_ids.get(i) == (group if group in folders else None) for i in order)
                    and len(set(order)) == len(order), "账户排序已变更，请刷新")
            # Unclassified imports use their literal kind as a section name.
            if group not in ASSET_GROUPS and group not in folders:
                require(all(a.get("kind", "") == group for a in s["accounts"] if a["id"] in order), "排序范围无效")
            settings = s["settings"].setdefault("assetBooks", {}).setdefault(str(book), {})
            settings.setdefault("rowOrder", {}).setdefault(view, {})[group] = order
            return {}
        if operation in ("hide", "unhide", "delete", "deleteVisible", "deleteArchived"):
            ident = command.get("account")
            require(command.keys() == {"operation", "account"} and type(ident) is int and ident in ids,
                    "账户不属于当前账本或不可用")
            account = lookup(s["accounts"], ident)
            if operation == "deleteArchived":
                require(ident in archived_ids, "账户不在已归档账户中，请刷新")
                # An archived account's history is never removed as part of deletion,
                # including an otherwise disposable native opening record.
                remove_unused_account(s, account, None, protected)
                return account
            from_visible = operation in ("hide", "deleteVisible")
            require(account.get("visible", True) is from_visible and ident not in archived_ids,
                    "账户不在当前资产列表中，请刷新" if from_visible else "账户不在已隐藏资产中，请刷新")
            if operation in ("hide", "unhide"):
                account["visible"] = not from_visible
            else:
                remove_unused_account(s, account, native_opening, protected)
            return account
        settings = s["settings"].setdefault("assetBooks", {}).setdefault(str(book), {})
        folders = settings.get("folders", {})
        if operation == "create":
            name = command.get("name")
            require(type(name) is str and name == name.strip() and 0 < len(name) <= 60
                    and name not in ASSET_GROUPS
                    and name not in folders and all(name != a.get("kind") for a in s["accounts"]), "分组名称无效或已存在")
            settings["folders"] = {**folders, name: []}
        else:
            ident = command.get("account")
            require(type(ident) is int and ident in ids, "账户无效")
            if operation == "move":
                name = command.get("name")
                require(name is None or type(name) is str and name in folders, "分组无效")
                updated = {k: [i for i in rows if i != ident] for k, rows in folders.items()}
                if name is not None:
                    updated[name].append(ident)
                settings["folders"] = updated
            else:
                require(operation in ("archive", "restore"), "归档操作无效")
                archived = [i for i in settings.get("archivedAccounts", []) if i != ident]
                settings["archivedAccounts"] = archived + ([ident] if operation == "archive" else [])
        return {}
    for key, value in changes.items():
        if key in ("expense", "income"):
            require(value is None or type(value) is int and value in selectable, "账户无效")
        elif key == "groups":
            require(isinstance(value, list) and all(isinstance(x, str) for x in value)
                    and sorted(value) in (sorted(["资金账户","信用账户","充值账户","理财账户"]),
                                          sorted(["资金账户","信用账户","充值账户","理财账户","应收账户","应付账户"])), "分组无效")
        elif key == "accountOrder":
            require(isinstance(value, list) and all(type(x) is int and x in ids for x in value)
                    and len(set(value)) == len(value), "排序无效")
        else:
            require(key in DEFAULTS and type(value) is bool, "设置无效")
    s["settings"].setdefault("assetBooks", {}).setdefault(str(book), {}).update(changes)
    return {}


def visible_events(s):
    hidden = {a["id"] for a in s["accounts"] if not a.get("visible", True)}
    show = set()
    for book in s["books"]:
        prefs = settings_for(s, book["id"])
        if not prefs["enabled"] or prefs["hiddenBills"]:
            show.add(book["id"])
    return (e for e in s["events"] if e["book"] in show or
            (all(ident not in hidden for ident, _ in e["postings"]) and
             not hidden.intersection(e.get("cardRepayment", {}).get("members", ()))))


def book_balances(s, book, accounts, cutoff=None):
    balances = {a["id"]: 0 for a in accounts}
    for event in s["events"]:
        if event["book"] != book or cutoff is not None and event["date"] > cutoff:
            continue
        for ident, delta in event["postings"]:
            if ident in balances:
                balances[ident] += delta
    return balances


def summary(s, book, currency):
    from django.utils import timezone
    from .valuation import converted_balances, valuation_totals
    from .historical_loan_plan import balance_projection
    lookup(s["books"], book)
    day = timezone.localdate().isoformat()
    prefs = settings_for(s, book)
    accounts = [a for a in s["accounts"] if a.get("assetBook") in (None, book)]
    include_future = not (prefs["enabled"] and prefs["throughToday"])
    balances = book_balances(s, book, accounts, None if include_future else day)
    display = balance_projection(s, {book})(balances, day, include_future=include_future)
    values = {**balances, **display}
    from .card_cny import stock_projection
    cutoff = "9999-12-31" if include_future else day
    credit_values = stock_projection(s, [book])(cutoff, {a["id"]: a for a in accounts}, split_inclusion=True)
    cny = converted_balances(s, accounts, values, "CNY", day, fixed=credit_values)
    included = [a for a in accounts if a["included"]]
    converted = cny if currency == "CNY" else converted_balances(s, included, values, currency, day)
    native_accounts = [a for a in included if a["currency"] == currency or currency == "CNY" and a["id"] in credit_values]
    native_values = {**values, **credit_values} if currency == "CNY" else values
    return {
        **valuation_totals(included, converted, currency, day),
        "native": valuation_totals(native_accounts, native_values, currency, day),
        "balances": balances,
        # Decimal integer strings keep exact cents even for large FX results.
        # Nonzero amounts without a recorded quote are null, never zero.
        "balancesCny": {ident: None if n is None else str(n) for ident, n in cny.items()},
        **({"loanDisplay": {ident: {"balance": n, "cny": None if cny[ident] is None else str(cny[ident])}
                            for ident, n in display.items()}} if display else {}),
    }


def book_state(s, book):
    lookup(s["books"], book)
    accounts = {a["id"]: {**a, "balance":0} for a in s["accounts"] if a.get("assetBook") in (None, book)}
    events = [e for e in s["events"] if e["book"] == book]
    for e in events:
        for ident, delta in e["postings"]:
            if ident in accounts:
                accounts[ident]["balance"] += delta
    return {**s,"accounts":list(accounts.values()),"events":events,
            "installments":[i for i in s["installments"] if i.get("params", {}).get("book") == book]}


def validate_selection(s, action, p):
    retained = set()
    if action == "correct":
        old = lookup(s["events"], p["id"])
        require(old["book"] == p["book"], "不能移动原流水")
        retained = {ident for ident, _ in old["postings"]}
        action = old["kind"]
    keys = ("account", "to") if action in ("transfer", "repayment") else ("account",)
    for key in keys:
        if p.get(key) is None:
            continue
        account = lookup(s["accounts"], p[key])
        require(account.get("assetBook") in (None, p["book"]), "账户不属于当前账本")
        require(account["id"] in retained or not (account.get("placeholder") or opted_out(account)),
                "该账户不可用于记账")


def edit_assignment(s, account, p):
    current = account.get("assetBook")
    require(current in (None, p.get("book")), "账户不属于当前账本")
    if "assetBook" not in p or p["assetBook"] == current:
        return
    book = lookup(s["books"], p["book"])["id"]
    prefs = settings_for(s, book)
    require(prefs["enabled"] and prefs["assignBook"], "请先开启账户归属")
    target = p["assetBook"]
    if target is not None:
        require(type(target) is int and target == book, "归属账本无效")
        ident = account["id"]
        require(not any(e["book"] != target and any(i == ident for i, _ in e["postings"])
                        for e in s["events"]), "账户已有关联其他账本的流水")
        plans = [r["params"] for r in s["rules"] if not r.get("removed")]
        plans.extend(i.get("params", {}) for i in s["installments"])
        plans.extend(i.get("parameters", {}) for i in s["savings"])
        plans.extend(s.get("mortgages", []))
        require(not any(plan.get("book") != target and ident in
                        (plan.get("account"), plan.get("to"), plan.get("liability"))
                        for plan in plans), "账户已有关联其他账本的计划")
    account["assetBook"] = target


def scoped_bootstrap(s, book):
    projected = book_state(s, book)
    projected.pop("creditGroupConfigurations", None)  # read via the exact-group projection
    if "historicalInstallments" in projected and projected["historicalInstallments"]["book"] != book:
        del projected["historicalInstallments"]
    if "accountPresentationGroups" in s:
        allowed = {a["id"] for a in projected["accounts"]}
        projected["accountPresentationGroups"] = [
            members for group in s["accountPresentationGroups"]
            if len(members := [ident for ident in group if ident in allowed]) >= 2
        ]
    events = {e["id"] for e in projected["events"]}
    settings = {**s["settings"]}
    for field in ("assetBooks", "budgetConfig", "categoryCatalog", "categoryOrder", "bookCurrencies"):
        if field in settings:
            settings[field] = {k:v for k,v in settings[field].items() if k == str(book)}
    settings["budgets"] = {k:v for k,v in settings["budgets"].items() if k.startswith(f"{book}/")}
    if "tagBooks" in s:
        projected["tagBooks"] = {k:v for k,v in s["tagBooks"].items() if k == str(book)}
    projected.update(
        settings=settings,
        transactionTemplates=[t for t in s.get("transactionTemplates", []) if t["book"] == book],
        rules=[r for r in s["rules"] if r.get("params", {}).get("book") == book],
        claims=[c for c in s["claims"] if c["event"] in events],
        savings=[p for p in s["savings"] if p.get("parameters", {}).get("book") == book],
        mortgages=[m for m in s.get("mortgages", []) if m["book"] == book],
    )
    return projected
