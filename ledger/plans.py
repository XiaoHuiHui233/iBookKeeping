import re
from pathlib import Path
from datetime import date, timedelta, datetime, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from calendar import monthrange
from django.utils import timezone
from .recurrence import end_cutoff, next_date, future_date, legacy_month_days
from .transfers import without_category
from .service import SETTING_FLAGS, add, check_precision, event, lookup, money, ordinary, replaying, require, supported_currency


def due_now(p, day, stamp=None):
    try:
        zone = ZoneInfo(p.get("timezone", "Asia/Shanghai"))
        clock = time.fromisoformat(p.get("time", "00:00"))
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise ValueError("时区或执行时间无效") from exc
    scheduled = datetime.combine(date.fromisoformat(day), clock, zone)
    return scheduled <= (stamp or timezone.now())


def advance(start, period, index):
    d = date.fromisoformat(start)
    if period in ("day", "week"):
        return (d + timedelta(days=index * (7 if period == "week" else 1))).isoformat()
    if period == "year":
        index *= 12
    else:
        require(period == "month", "未知周期")
    year, m = divmod(d.year * 12 + d.month - 1 + index, 12)
    return date(year, m + 1, min(d.day, monthrange(year, m + 1)[1])).isoformat()


def split(total, count, first):
    parts = [total // count] * count
    parts[0 if first else -1] += total % count
    return parts


def schedule(p, currency=None):
    count = int(str(p["count"]))
    require(1 <= count <= 600, "期数须在 1 至 600 之间")
    principal = split(money(p["amount"]), count, p.get("roundFirst"))
    interest = money(p.get("interest", "0"), True)
    require(interest >= 0, "利息不能为负")
    fees = (
        ([interest] + [0] * (count - 1))
        if p.get("interestFirst")
        else split(interest, count, p.get("roundFirst"))
    )
    return [
        dict(
            date=advance(p["date"], "month", i),
            principal=check_precision(n, currency),
            interest=check_precision(fees[i], currency),
            posted=None,
        )
        for i, n in enumerate(principal)
    ]


ARCHIVED_PLAN_FIELDS = set(
    "name kind start end time endClock currency initial target saved period count unit "
    "sourceRecordTransfer checks icon iconColor".split()
)


def archived_date(value):
    require(isinstance(value, str) and date.fromisoformat(value).isoformat() == value, "日期格式无效")
    return value


def decimal_amount(cents):
    return f"{cents // 100}.{cents % 100:02d}"


def archived_plan(book, p):
    require(isinstance(p, dict) and p.keys() == ARCHIVED_PLAN_FIELDS, "历史计划字段无效")
    require(isinstance(p["name"], str) and p["name"].strip(), "计划名称无效")
    fixed = p["kind"] == "fixed"
    require(fixed or p["kind"] == "flexible", "历史计划类型无效")
    start, end = archived_date(p["start"]), archived_date(p["end"])
    for clock in (p["time"], p["endClock"]):
        require(isinstance(clock, str) and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock), "时间无效")
    require((start, p["time"]) <= (end, p["endClock"]), "截止时间无效")
    require(isinstance(p["currency"], str), "币种无效")
    supported_currency(p["currency"])
    for key in ("initial", "saved", "target"):
        require(type(p[key]) is int and p[key] >= 0, "金额须为非负整数分")
        check_precision(p[key], p["currency"])
    require(p["target"] > 0, "计划目标无效")
    if fixed:
        require(p["period"] in ("day", "week", "month", "year"), "周期无效")
        for key in ("count", "unit"):
            require(type(p[key]) is int and p[key] > 0, "期数或定额无效")
        check_precision(p["unit"], p["currency"])
    else:
        require(all(p[k] is None for k in ("period", "count", "unit")), "灵活计划不能设置定额")
    require(p["sourceRecordTransfer"] is None or type(p["sourceRecordTransfer"]) is bool, "原转账设置无效")
    icon = p["icon"]
    if icon not in ("coins", "legacy:coins", "drop", "legacy:drop"):
        require(isinstance(icon, str), "不支持该计划图标")
        match = re.fullmatch(r"linear:([1-9][0-9]*-[1-9][0-9]*-[1-9][0-9]*)", icon)
        masks = Path(__file__).resolve().parents[1] / "dist" / "linear-masks"
        require(match and len(match[1]) <= 251 and (masks / (match[1] + ".png")).is_file(), "不支持该计划图标")
    require(isinstance(p["iconColor"], str) and re.fullmatch(r"#[0-9a-fA-F]{6}", p["iconColor"]), "图标颜色无效")
    require(isinstance(p["checks"], list), "打卡明细无效")
    checks = []
    undated = p["saved"] - p["initial"]
    for check in p["checks"]:
        require(isinstance(check, dict) and check.keys() == {"date", "amount"}, "打卡字段无效")
        require(start <= archived_date(check["date"]) <= end, "打卡日期超出计划范围")
        require(type(check["amount"]) is int and check["amount"] > 0, "打卡金额无效")
        check_precision(check["amount"], p["currency"])
        undated -= check["amount"]
        checks.append(dict(**check, event=None))
    require(undated >= 0, "已存金额低于起始金额与打卡之和")
    params = {k: p[k] for k in ("name", "kind", "currency", "end", "time", "endClock", "period",
                                 "count", "icon", "iconColor", "sourceRecordTransfer")}
    params.update(book=book, group="savings", date=start, initial=decimal_amount(p["initial"]),
                  target=decimal_amount(p["target"]), recordTransfer=False)
    if fixed:
        params["amount"] = decimal_amount(p["unit"])
    return dict(name=p["name"], kind=p["kind"], start=start, end=end, target=p["target"],
                saved=p["saved"], currency=p["currency"], archived=True, checks=checks,
                historicalUndated=undated, parameters=params)


def import_archived_savings(s, p):
    require(isinstance(p, dict) and p.keys() == {"version", "book", "plans"}, "导入字段无效")
    require(type(p["version"]) is int and p["version"] == 1, "不支持的导入版本")
    require(type(p["book"]) is int, "账本编号无效")
    lookup(s["books"], p["book"])
    require(isinstance(p["plans"], list) and p["plans"], "缺少历史计划")
    rows = [archived_plan(p["book"], plan) for plan in p["plans"]]
    identities = {(r["name"], r["start"], r["kind"]) for r in s["savings"]}
    for row in rows:
        identity = row["name"], row["start"], row["kind"]
        require(identity not in identities, "历史计划重复")
        identities.add(identity)
    return [add(s, "savings", **row)["id"] for row in rows]


def saving(s, p):
    kind = p["kind"]
    require(kind in ("fixed", "flexible", "52-week", "365-day"), "未知计划")
    start = p["date"]
    date.fromisoformat(start)
    currency = supported_currency(p.get("currency", "CNY"))
    saved = money(p.get("initial", "0"), True, currency=currency)
    require(saved >= 0, "起始金额不能为负")
    if kind == "flexible":
        target = money(p["target"], currency=currency)
        end = date.fromisoformat(p["end"]).isoformat()
    else:
        count = {"52-week": 52, "365-day": 365}.get(kind, int(str(p.get("count", 12))))
        require(1 <= count <= 1200, "期数无效")
        unit = money(p["amount"], currency=currency)
        target = saved + unit * count
        if kind != "fixed":
            increment = money(p.get("increment", p["amount"]), True, currency=currency)
            require(increment >= 0, "递增金额不能为负")
            target += increment * count * (count - 1) // 2
        period = {"52-week": "week", "365-day": "day"}.get(
            kind, p.get("period", "month")
        )
        end = advance(start, period, count - 1)
    require(end >= start and p["name"].strip(), "名称或截止日期无效")
    if p.get("recordTransfer"):
        require(p["account"] != p["to"], "两个账户须不同")
        for key in ("account", "to"):
            require(lookup(s["accounts"], p[key])["currency"] == p["currency"], "账户币种须与计划一致")
    return add(
        s,
        "savings",
        name=p["name"],
        kind=kind,
        start=start,
        end=end,
        target=target,
        saved=saved,
        currency=currency,
        parameters=p,
        checks=[],
        archived=False,
    )


def last_due(s, r):
    return lookup(s["events"], r["history"][-1])["date"] if r["history"] else None


def validate_rule(s, p, rule=None):
    previous = rule["params"] if rule else None
    require(p["operation"] in ("expense", "income", "transfer", "repayment"), "无效周期类型")
    require(0 <= int(str(p.get("count", 0))) <= 100000, "次数无效")
    require(not {"reimburse", "reimbursement"}.intersection(p), "未知报销字段")
    flag = p.get("reimbursable", False)
    require(type(flag) is bool, "是否报销须为开关值")
    if flag:
        require(p["operation"] == "expense", "仅支出可标为待报销")
        retained = rule and not rule["next"] and not rule.get("noMatchingDate") and previous.get("reimbursable")
        require(s["settings"].get("claims", True) or retained, "请先启用报销功能")
    if "interval" in p:
        require(time.fromisoformat(p.get("time", "00:00")).tzinfo is None, "执行时刻请使用规则时区")
        if p["operation"] in ("expense", "income") and p.get("category", "其他") != "其他" and not (
            previous and all(p.get(k) == previous.get(k) for k in ("book", "operation", "category"))
        ):
            from .categories import catalogs, RETIRED_EXPENSE_PATHS
            choices = catalogs(s, legacy=replaying.get()).get(str(p["book"]), {}).get(p["operation"], {})
            retired = replaying.get() and p["operation"] == "expense" and p["category"] in RETIRED_EXPENSE_PATHS
            require(not choices[p["category"]]["hidden"] if p["category"] in choices else retired, "请选择该账本的可用分类")
    if "interval" in p and p.get("account") and p.get("currency"):
        require(lookup(s["accounts"], p["account"])["currency"] == p["currency"], "账户币种不匹配")


def validate_month_pattern(p):
    if p["period"] == "month":
        # A cutoff may legitimately end a rule before its first occurrence.
        require(next_date({**p, "endDate": None}, p["date"]) is not None,
                "所选月份和日期没有可执行的期次")


def pending_claim(s, e):
    require(
        s["settings"].get("claims", True)
        and e["kind"] == "expense"
        and not any(c["event"] == e["id"] for c in s["claims"]),
        "该流水无法标为报销",
    )
    balance = e["expense"] - sum(
        x.get("refunded", 0) for x in s["events"] if x.get("original") == e["id"]
    )
    require(balance > 0, "无可报销余额")
    return add(s, "claims", event=e["id"], remaining=balance, settlements=[])


def post_term(s, r, q):
    row = next(x for x in r["rows"] if not x["posted"] and not x.get("skipped") and not x.get("stopped"))
    principal = row["principal"] if q["mode"] == "purchase" else 0
    fee = row["interest"]
    row["posted"] = event(
        s,
        q,
        "installment",
        [[q["account"], -fee - (0 if q.get("upfront") else principal)]],
        expense=principal + fee,
        plan=r["id"],
    )["id"]
    if r.get("format") == 2:
        r["version"] += 1
        if q.get("reimbursable") and principal + fee:
            add(s, "claims", event=row["posted"], remaining=principal + fee, settlements=[])
    r["next"] = next((x["date"] for x in r["rows"] if not x["posted"] and not x.get("skipped") and not x.get("stopped")), None)


def workflow(s, action, p, stamp=None):
    from .installments import ACTIONS, change
    if action in ACTIONS:
        return change(s, action, p)
    if action.startswith("mortgage"):
        from .mortgage import workflow as mortgage_workflow

        return mortgage_workflow(s, action, p)
    if action in ("rule", "editRule") and "newTags" in p:
        p = p.copy()
        names = p.pop("newTags")
        tags = p.get("tags", [])
        require(isinstance(tags, list) and isinstance(names, list) and all(
            isinstance(name, str) and name.strip() and name in tags
            for name in names
        ), "标签无效")
        catalog = s["settings"]["tags"]
        catalog.extend(name for name in names if name not in catalog)
    if action == "rule":
        # Validate both legs and all entry fields before scheduling a future entry.
        from copy import deepcopy

        if p["operation"] in ("transfer", "repayment"):
            p = without_category(p)
        validate_rule(s, p)
        entry = ordinary(deepcopy(s), p["operation"], p)
        require(not p.get("reimbursable") or entry["expense"] > 0, "无可报销余额")
        count = int(str(p.get("count", 0)))
        due_now(p, p["date"])
        validate_month_pattern(p)
        return add(
            s,
            "rules",
            params=p,
            next=future_date(p, stamp, None) if stamp and p.get("backfill") is False else next_date(p, p["date"]),
            remaining=count or None,
            paused=False,
            index=0,
            history=[],
            version=1,
        )
    if action in ("pause", "resume", "editRule", "deleteRule"):
        r = lookup(s["rules"], p["id"])
        require(not r.get("removed"), "规则已删除")
        if "version" in p:
            require(p["version"] == r["version"], "规则已更改，请重新打开")
        if "expectedNext" in p:
            require((p["expectedNext"], p["expectedPaused"]) == (r["next"], r["paused"]), "规则已更改，请重新打开")
        if action == "editRule":
            from copy import deepcopy
            require(stamp is None or "version" in p, "缺少规则版本")
            fields = ("amount", "category", "note") if stamp is None else (
                "amount", "category", "note", "operation", "book", "account", "to", "received",
                "reimbursable", "name", "currency", "tags", "excludeBudget", "excludeStats", "date", "time",
                "timezone", "endDate", "endTime", "period", "interval", "weekdays", "monthDays", "count")
            new = {**r["params"], **{k: p[k] for k in fields if k in p}}
            if new["operation"] in ("transfer", "repayment"):
                new = without_category(new)
            if stamp:
                require(not {"reimburse", "reimbursement"}.intersection(p), "未知报销字段")
                if new["operation"] != "expense" and "reimbursable" not in p:
                    new.pop("reimbursable", None)
                validate_rule(s, new, r)
            entry = ordinary(deepcopy(s), new["operation"], new, retained_category=all(
                new.get(k) == r["params"].get(k) for k in ("book", "operation", "category")))
            require(not new.get("reimbursable") or entry["expense"] > 0, "无可报销余额")
            due_now(new, new["date"])
            active_schedule = r["next"] is not None or r.get("noMatchingDate", False)
            if active_schedule:
                validate_month_pattern(new)
            next_date(new, new["date"])
            if stamp and active_schedule:
                r.pop("noMatchingDate", None)
                previous = r["params"]
                cutoff = end_cutoff(previous)
                zone = ZoneInfo(previous.get("timezone", "Asia/Shanghai"))
                expired = cutoff and stamp.astimezone(zone).replace(tzinfo=None) > cutoff
                r["next"] = None if expired else future_date(new, stamp, r.get("lastDue") or last_due(s, r))
                if "count" in p:
                    r["remaining"] = int(str(p["count"])) or None
                if "paused" in p:
                    require(type(p["paused"]) is bool, "暂停状态无效")
                    r["paused"] = p["paused"]
            r.update(params=new, version=r["version"] + 1)
        elif action == "deleteRule":
            r.update(removed=True, paused=True, version=r["version"] + 1)
        elif action == "pause":
            if "interval" in r["params"] and not r["paused"]:
                r["version"] += 1
            r["paused"] = True
        else:
            if "interval" in r["params"] and r["paused"]:
                r["version"] += 1
            if stamp and r["next"]:
                if r["params"]["period"] == "month" and next_date(
                    {**r["params"], "endDate": None}, r["next"]
                ) is None:
                    r["noMatchingDate"] = True
                r["next"] = future_date(r["params"], stamp, r.get("lastDue") or last_due(s, r))
            elif not stamp:
                while r["next"] and r["next"] < p["date"]:
                    r["index"] += 1
                    r["next"] = advance(r["params"]["date"], r["params"]["period"], r["index"])
            r["paused"] = False
        return r
    if action in ("reviseInstallment", "undoInstallment"):
        from .revisions import revise

        require(replaying.get(), "请使用重建预览")
        require(lookup(s["installments"], p["id"]).get("format") != 2, "请使用新版分期编辑")
        return revise(s, action, p)
    if action == "installment":
        if p.get("category") and not replaying.get():
            from .categories import validate_new_path
            validate_new_path(s, p["book"], "expense", p["category"])
        rows = schedule(p, lookup(s["accounts"], p["account"])["currency"])
        due_now(p, p["date"])
        require(
            p.get("backfill", True) or p["date"] >= timezone.localdate().isoformat(),
            "关闭补记时，首期日期须为今天或之后",
        )
        require(p["mode"] in ("purchase", "bill"), "分期类型无效")
        account = lookup(s["accounts"], p["account"])
        if p["mode"] == "bill":
            source = lookup(s["events"], p.get("event"))
            require(
                account["kind"] == "信贷"
                and source["kind"] == "expense"
                and source["book"] == p["book"]
                and source["date"] <= rows[0]["date"]
                and source["postings"]
                == [[account["id"], -sum(row["principal"] for row in rows)]],
                "请选择本账户同账本、金额相符的已入账信用消费",
            )
            require(
                not any(
                    plan["params"].get("event") == source["id"]
                    for plan in s["installments"]
                    if plan["params"]["mode"] == "bill"
                ),
                "该消费已办理账单分期",
            )
        lookup(s["books"], p["book"])
        plan = add(
            s, "installments", params=p, rows=rows, next=rows[0]["date"], archived=False
        )
        if p["mode"] == "purchase" and p.get("upfront"):
            event(
                s,
                p,
                "principal",
                [[p["account"], -sum(r["principal"] for r in rows)]],
                plan=plan["id"],
            )
        return plan
    if action == "alignRuleDate":
        r = lookup(s["rules"], p["id"])
        require(p.get("version") == r["version"], "规则版本已改变")
        require(r["params"]["period"] == "month" and r["next"] and r["next"] == p["due"], "期次已改变")
        require(not r["paused"] and s["settings"]["recurring"], "周期已暂停")
        corrected = next_date(r["params"], r["next"])
        require(corrected != r["next"], "期次已匹配")
        if corrected is None and next_date({**r["params"], "endDate": None}, r["next"]) is None:
            r["noMatchingDate"] = True
        r["next"] = corrected
        return r
    if action == "tick":
        group = p["group"]
        require(group in ("rules", "installments"), "无效计划组")
        r = lookup(s[group], p["id"])
        if r.get("continuationVersion") and replaying.get():
            require(stamp and timezone.is_aware(stamp), "缺少排期执行时刻")
        require(p.get("generation", 0) == r.get("generation", 0), "期表已重建")
        require(due_now(r["params"], p["due"], stamp), "尚未到期")
        require(r["next"] == p["due"], "期次已改变")
        q = {**r["params"], "date": p["due"]}
        if group == "rules":
            require(not r["paused"] and s["settings"]["recurring"], "周期已暂停")
            if q["period"] == "month" and not legacy_month_days.get():
                require(next_date(r["params"], p["due"]) == p["due"], "期次已改变")
            entry = ordinary(s, q["operation"], q, retained_category=True)
            if q.get("reimbursable"):
                pending_claim(s, entry)
            entry.update(rule=r["id"], version=r["version"])
            r["history"].append(entry["id"])
            if "interval" in q:
                r["version"] += 1
                entry.update(occurrenceId=f"schedule/rules/{r['id']}/{p['due']}", time=q.get("time", "00:00"))
            r["lastDue"] = p["due"]
            r["index"] += 1
            if r["remaining"] is not None:
                r["remaining"] -= 1
            r["next"] = (
                None
                if r["remaining"] == 0 or p["due"] == date.max.isoformat()
                else next_date(r["params"], (date.fromisoformat(p["due"]) + timedelta(days=1)).isoformat())
            )
        else:
            post_term(s, r, q)
        return r
    if action == "claim":
        e = lookup(s["events"], p["event"])
        if "version" in p:
            from .entries import check_bill_version
            check_bill_version(s, e, p)
        if not replaying.get():
            require(p.get("book", e["book"]) == e["book"] and p.get("currency", e["currency"]) == e["currency"], "原支出范围不符")
        return pending_claim(s, e)
    if action == "settle":
        c = lookup(s["claims"], p["id"])
        e = lookup(s["events"], c["event"])
        if not replaying.get():
            require(s["settings"].get("claims", True) and p.get("book", e["book"]) == e["book"]
                    and p.get("currency", e["currency"]) == e["currency"], "功能已关闭或原支出范围不符")
        require(
            p["date"] >= e["date"]
            and c["remaining"] > 0
            and lookup(s["accounts"], p["account"])["currency"] == e["currency"],
            "报销已结清或币种不一致",
        )
        n = money(p["amount"], currency=e["currency"])
        from .reimbursements import post_settlement
        return post_settlement(s, c, e, p, n, p.get("close", False))
    if action == "saving":
        return saving(s, p)
    if action == "editArchivedSaving":
        require(s["settings"].get("savingsEnabled", True), "存钱功能已关闭")
        require(p.keys() == {"owner", "book", "id", "changes"} and
                all(type(p[k]) is int for k in ("owner", "book", "id")), "归档编辑范围无效")
        plan = lookup(s["savings"], p["id"])
        lookup(s["books"], p["book"])
        require(s["settings"].get("multiBookEnabled") or s["books"][0]["id"] == p["book"], "账本不可用")
        params = plan["parameters"]
        require(plan["archived"] and params.get("book") == p["book"], "归档计划范围不符")
        changes = p["changes"]
        require(isinstance(changes, dict) and changes and changes.keys() <= {"name", "icon", "iconColor"}, "归档编辑字段无效")
        if "name" in changes:
            require(isinstance(changes["name"], str) and changes["name"].strip(), "计划名称无效")
        if "icon" in changes or "iconColor" in changes:
            from .category_files import valid_icon
            require((valid_icon(changes.get("icon")) or changes.get("icon") in ("legacy:coins", "legacy:drop")) and isinstance(changes.get("iconColor"), str)
                    and re.fullmatch(r"#[0-9a-fA-F]{6}", changes["iconColor"]), "计划图标无效")
            params.pop("iconImage", None)
        params.update(changes)
        plan["name"] = params["name"]
        return plan
    if action == "checkin":
        plan = lookup(s["savings"], p["id"])
        n = money(p["amount"], currency=plan["currency"])
        require(not plan["archived"], "计划已归档")
        ref = p.get("event")
        params = plan["parameters"]
        if not ref and params.get("recordTransfer"):
            transfer = ordinary(s, "transfer", dict(book=params["book"], date=p["date"], amount=p["amount"],
                                                     account=params["account"], to=params["to"], note=plan["name"]))
            ref = transfer["id"]
        if ref:
            e = lookup(s["events"], ref)
            require(
                e["kind"] == "transfer"
                and len(e["postings"]) == 2
                and e["postings"][1][1] == n
                and lookup(s["accounts"], e["postings"][1][0])["currency"]
                == plan["currency"],
                "关联转账不匹配",
            )
            require(
                not any(
                    c.get("event") == ref for x in s["savings"] for c in x["checks"]
                ),
                "该流水已关联",
            )
        plan["checks"].append(
            dict(date=date.fromisoformat(p["date"]).isoformat(), amount=n, event=ref)
        )
        plan["saved"] += n
        return plan
    if action == "archive":
        require(p["group"] in ("savings", "installments"), "未知计划")
        plan = lookup(s[p["group"]], p["id"])
        require(plan.get("format") != 2, "请使用新版归档操作")
        require(not plan.get("next"), "还有未入账期次")
        plan["archived"] = True
        return plan
    if action == "settings":
        if "timePreferences" in p:
            from .service import validate_time_preferences
            validate_time_preferences(p)
            s["settings"].setdefault("timePreferences", {}).update(p["timePreferences"])
        if "location" in p:
            from .service import validate_location_settings
            validate_location_settings(p)
            s["settings"].setdefault("location", {}).update(p["location"])
        if "statistics" in p:
            from .statistics import update
            update(s["settings"], p["statistics"])
        if p.get("claims") is False:
            require(not any(r.get("format") == 2 and r["next"] and r["params"].get("reimbursable")
                            for r in s["installments"]), "请先结束待报销的分期")
            require(not any(r["next"] and not r.get("removed") and r["params"].get("reimbursable")
                            for r in s["rules"]), "请先关闭未结束周期规则中的是否报销")
        for k in SETTING_FLAGS:
            if k in p:
                require(type(p[k]) is bool, "开关值无效")
                s["settings"][k] = p[k]
        for k in ("categories", "tags"):
            if k in p:
                require(
                    isinstance(p[k], list)
                    and all(isinstance(x, str) and x.strip() for x in p[k]),
                    "名称无效",
                )
                s["settings"][k] = list(dict.fromkeys(p[k]))
        return {}
    if action == "manageBudget":
        from .budgets import manage
        return manage(s, p)
    if action == "budget":
        config = s["settings"].get("budgetConfig", {}).get(str(p["book"]))
        if config is not None:
            config["version"] += 1
        supported_currency(p["currency"])
        lookup(s["books"], p["book"])
        n = money(p["amount"], True, currency=p["currency"])
        require(n >= 0, "预算不能为负")
        s["settings"]["budgets"][
            f"{p['book']}/{date.fromisoformat(p['date']).strftime('%Y-%m')}/{p['currency']}"
        ] = n
        return {}
    raise ValueError("未知操作")
