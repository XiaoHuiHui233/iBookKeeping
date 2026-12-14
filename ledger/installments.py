"""Versioned installment commands. Legacy schedules retain their original interpreter."""

from .plans import advance
from .service import add, currency_quantum, event, lookup, money, require
from .asset_preferences import validate_selection
from .categories import catalogs, validate_new_path
from .tags import catalog, color_version, validate_selection as validate_tags

ACTIONS = {
    "createInstallment",
    "editInstallment",
    "renameInstallment",
    "rebuildInstallment",
    "finishInstallment",
    "archiveInstallment",
    "deleteInstallment",
}
FIELDS = set(
    "name mode book account currency event category note tags reimbursable excludeStats excludeBudget amount interest count startOrdinal date releaseAmount upfront interestFirst interestQuotaFirst rounding digits roundFirst".split()
)


def allocate(total, count, digits, method, first, quantum):
    # Calculate the regular term in thousandths, then reconcile to spendable units.
    step = 10 ** (3 - digits)
    divisor = count * step
    adjustment = {"down": 0, "half": divisor // 2, "up": divisor - 1}[method]
    mills = (total * 10 + adjustment) // divisor * step
    regular = ((mills + 5 * quantum) // (10 * quantum)) * quantum
    parts = []
    left = total
    for _ in range(count - 1):
        part = min(regular, left)
        parts.append(part)
        left -= part
    parts.append(left)
    return parts[::-1] if first else parts


def build(s, p, ident=None, tag_version=None, *, partial=False, create_tags=False):
    for key in ("book", "account", "count", "digits", "startOrdinal"):
        require(type(p.get(key)) is int, "编号、精度或期数无效")
    lookup(s["books"], p["book"])
    account = lookup(s["accounts"], p["account"])
    validate_selection(s, "expense", p)
    code = account["currency"]
    require(
        code == p["currency"] and not account.get("placeholder"),
        "请选择币种相符的可用账户",
    )
    require(
        isinstance(p.get("name"), str) and 0 < len(p["name"].strip()) <= 120,
        "请填写分期名称",
    )
    require(isinstance(p.get("note", ""), str), "备注无效")
    require(p["mode"] in ("purchase", "bill"), "分期类型无效")
    require(
        p["rounding"] in ("half", "down", "up") and 0 <= p["digits"] <= 3,
        "余数计算规则无效",
    )
    for key in (
        "upfront",
        "roundFirst",
        "interestFirst",
        "interestQuotaFirst",
        "reimbursable",
        "excludeStats",
        "excludeBudget",
    ):
        require(type(p.get(key, False)) is bool, "开关值无效")
    count, start = p["count"], p["startOrdinal"]
    require(1 <= start <= count <= 600, "起始期次或总期数无效")
    total = money(p["amount"], currency=code)
    fee = money(p.get("interest", "0"), True, currency=code)
    release = money(p.get("releaseAmount", "0"), True, currency=code)
    require(
        0 <= release <= total and fee >= 0, "恢复额度须在零与本金之间，利息不能为负"
    )
    require(not release or account["kind"] == "信贷", "只有信贷账户可恢复额度")
    if p["mode"] == "bill":
        require(
            not any(
                p.get(k)
                for k in ("category", "excludeStats", "excludeBudget", "reimbursable")
            ),
            "账单分期保留原消费分类与标记",
        )
        require(type(p.get("event")) is int, "请选择关联原消费")
        source = lookup(s["events"], p.get("event"))
        require(
            account["kind"] == "信贷"
            and source["kind"] == "expense"
            and source["book"] == p["book"]
            and source["date"] <= p["date"]
            and source["postings"] == [[account["id"], -source["expense"]]]
            and (total <= source["expense"] if partial else total == source["expense"])
            and not any(e.get("original") == source["id"] for e in s["events"])
            and not any(c["event"] == source["id"] for c in s["claims"]),
            "请核对原消费日期、账户、退款或报销状态及本金上限",
        )
        require(
            not any(
                plan["id"] != ident and plan["params"].get("event") == source["id"]
                for plan in s["installments"]
            ),
            "原消费已关联分期",
        )
    else:
        require(not p.get("event"), "消费分期不能关联原账单")
        path = p.get("category") or "其他"
        validate_new_path(s, p["book"], "expense", path)
        choices = catalogs(s).get(str(p["book"]), {}).get("expense", {})
        require(
            path == "其他" or path in choices and not choices[path]["hidden"],
            "请选择账本中的可用支出分类",
        )
        require(
            not p.get("reimbursable") or s["settings"]["claims"], "请先启用报销功能"
        )
    tags = catalog(s, p["book"])
    require(
        tag_version is None or tags["version"] == tag_version,
        "标签已更新，请重新打开分期",
    )
    selected = p.get("tags", [])
    if create_tags and color_version.get() and selected:
        # The original raw version was checked above, before allocating colors.
        validate_tags(s, "installment", {"tags": selected}, p["book"])
        tags = catalog(s, p["book"])
    available = {
        item["name"]
        for item in tags["tags"]
        if tags["enabled"] and not item["archived"]
    }
    require(
        isinstance(selected, list)
        and all(isinstance(t, str) and t in available for t in selected),
        "请选择可用标签",
    )
    args = (count, p["digits"], p["rounding"], p["roundFirst"], currency_quantum(code))
    principals, fees = allocate(total, *args), allocate(fee, *args)
    return [
        dict(
            date=advance(p["date"], "month", i),
            principal=n,
            interest=(fee if i == 0 else 0) if p["interestFirst"] else fees[i],
            quotaInterest=fees[i],
            skipped=i + 1 < start,
            posted=None,
        )
        for i, n in enumerate(principals)
    ]


def change(s, action, data):
    require(action != "rebuildInstallment", "重建须使用账本锁和确认凭据")
    plan = None
    if action != "createInstallment":
        require(
            all(type(data.get(k)) is int for k in ("id", "book", "version")),
            "分期、账本或版本编号无效",
        )
        plan = lookup(s["installments"], data["id"])
        require(
            plan["params"]["book"] == data["book"]
            and plan.get("version", 1) == data["version"],
            "账本或期表版本已改变",
        )
        require(not plan["archived"], "分期已归档")
        if action == "archiveInstallment":
            require(not plan["next"], "还有未入账期次")
            plan.update(archived=True, version=data["version"] + 1)
            return plan
        require(plan.get("format") == 2 or action == "renameInstallment", "历史分期保留原期表")
        if action == "finishInstallment":
            require(plan["next"], "分期已完成")
            for row in plan["rows"]:
                if not row["skipped"] and not row["posted"]:
                    row["stopped"] = True
            plan.update(next=None, version=plan["version"] + 1)
            return plan
        from .service import replaying
        metadata = action == "renameInstallment" or action == "editInstallment" and not replaying.get()
        if metadata:
            require(set(data) <= {"id", "book", "owner", "version", "name", "note"}, "修改期表须先预览并确认重建")
        require(metadata or not plan.get("continuationVersion"), "历史续期的原期表受保护")
        has_entries = any(e.get("plan") == plan["id"] for e in s["events"])
        if metadata or (has_entries or not plan["next"]) and action == "editInstallment":
            mutable = {"name", "note"}
            current = plan["params"]
            require(
                all(
                    type(data[k]) is type(current.get(k)) and data[k] == current[k]
                    for k in FIELDS.intersection(data) - mutable
                ),
                "已有流水，仅可修改名称与后续备注",
            )
            require(
                isinstance(data.get("name"), str)
                and 0 < len(data["name"].strip()) <= 120
                and isinstance(data.get("note", ""), str),
                "名称或备注无效",
            )
            plan["params"] = {
                **current,
                "name": data["name"],
                "note": data.get("note", ""),
            }
            plan["version"] = plan.get("version", 1) + 1
            return plan
        require(not has_entries, "已有欠款或已入账流水，无法删除")
        if action == "deleteInstallment":
            require(plan["next"], "已完结，请归档以保留额度记录")
            s["installments"].remove(plan)
            return plan
    p = {k: v for k, v in data.items() if k in FIELDS}
    rows = build(s, p, plan["id"] if plan else None, data.get("tagVersion"), create_tags=action == "createInstallment")
    active = [r for r in rows if not r["skipped"]]
    fields = dict(params=p, rows=rows, next=active[0]["date"], archived=False, format=2)
    if plan:
        plan.update(**fields, version=plan["version"] + 1)
    else:
        plan = add(s, "installments", **fields, version=1)
    if p["upfront"] and p["mode"] == "purchase":
        event(
            s,
            p,
            "principal",
            [[p["account"], -sum(r["principal"] for r in active)]],
            plan=plan["id"],
        )
    return plan


def quota_adjustment(plan):
    p = plan["params"]
    # Stopping generation does not settle the unposted principal or release credit.
    pending = [r for r in plan["rows"] if not r["posted"] and not r["skipped"]]
    principal = sum(r["principal"] for r in pending)
    total = money(p["amount"])
    quantum = currency_quantum(p["currency"])
    released = (
        money(p.get("releaseAmount", "0"), True)
        * principal
        // (total * quantum)
        * quantum
    )
    reserved = principal if p["mode"] == "purchase" and not p["upfront"] else 0
    pending_interest = sum(r["interest"] for r in pending)
    future_quota = (
        0 if p["interestQuotaFirst"] else sum(r["quotaInterest"] for r in pending)
    )
    # Only generated terms participate, including when first-term fees were skipped.
    active = [r for r in plan["rows"] if not r["skipped"]]
    difference = sum(r["interest"] - r["quotaInterest"] for r in active)
    if not p["interestQuotaFirst"] and pending:
        future_quota = max(0, future_quota + min(0, difference))
    return reserved - released + pending_interest - future_quota
