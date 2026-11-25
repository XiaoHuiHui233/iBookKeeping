"""Book-scoped budget projections and journal commands. Amounts use ledger cents."""

from datetime import date
from .categories import catalogs, event_path
from .reports import bounds
from .service import lookup, money, require, supported_currency


def enabled(settings, book):
    config = settings.get("budgetConfig", {}).get(str(book), {})
    return config.get(
        "enabled", any(k.startswith(f"{book}/") for k in settings["budgets"])
    )


def period_key(book, period, start, currency):
    stamp = start.isoformat()
    token = stamp[:7] if period == "month" else f"{period}:{stamp}"
    return f"{book}/{token}/{currency}"


def total(settings, book, period, start, currency):
    config = settings.get("budgetConfig", {}).get(str(book), {})
    key = period_key(book, period, start, currency)
    return settings["budgets"].get(
        key, config.get("defaults", {}).get(f"{period}/{currency}")
    )


def spending(events, scope):
    originals = {e["id"]: e for e in scope if e["kind"] == "expense"}
    for event in events:
        original = (
            originals.get(event.get("original"), event)
            if event["kind"] == "refund"
            else event
        )
        if (
            event["expense"]
            and not event.get("excludeBudget")
            and not original.get("excludeBudget")
        ):
            yield original, event["expense"]


def configuration(state, p):
    book = p["book"]
    require(type(book) is int, "账本无效")
    lookup(state["books"], book)
    period, currency = p["period"], supported_currency(p["currency"])
    start, end = bounds(date.fromisoformat(p["date"]), period)
    settings = state["settings"]
    config = settings.get("budgetConfig", {}).get(str(book), {})
    key = period_key(book, period, start, currency)
    return dict(
        enabled=enabled(settings, book),
        version=config.get("version", 0),
        start=start.isoformat(),
        end=end.isoformat(),
        total=total(settings, book, period, start, currency),
        amounts=config.get("categories", {}).get(key, {}),
    )


def overview(state, p):
    view = configuration(state, p)
    book, currency = p["book"], p["currency"]
    categories = catalogs(state)[str(book)]["expense"]
    scope = [
        e for e in state["events"] if e["book"] == book and e["currency"] == currency
    ]
    used, by_path = 0, {}
    for event, expense in spending(
        (e for e in scope if view["start"] <= e["date"] <= view["end"]), scope
    ):
        used += expense
        path = event_path(state, event)
        for node in (path, categories.get(path, {}).get("parent")):
            if node:
                by_path[node] = by_path.get(node, 0) + expense
    return {**view, "used": used, "spending": by_path}


def manage(state, p):
    view = configuration(state, p)
    require(
        type(p.get("version")) is int and p["version"] == view["version"],
        "预算已变化，请刷新",
    )
    book, period, currency = p["book"], p["period"], p["currency"]
    settings = state["settings"]
    config = settings.setdefault("budgetConfig", {}).setdefault(str(book), {})
    config.setdefault("enabled", view["enabled"])
    if "expectedTotal" in p:
        require(view["total"] == p["expectedTotal"], "预算已变化，请刷新")
    op = p["op"]
    key = period_key(book, period, date.fromisoformat(view["start"]), currency)
    path = p.get("path", "")
    if op == "toggle":
        require(type(p["enabled"]) is bool, "开关值无效")
        config["enabled"] = p["enabled"]
    else:
        require(view["enabled"], "请先开启预算")
        categories = catalogs(state)[str(book)]["expense"]
        require(path == "" or path in categories, "分类无效")
        if op == "default":
            require(not path and view["total"] is not None, "请先设置总预算")
            config.setdefault("defaults", {})[f"{period}/{currency}"] = view["total"]
        else:
            if op == "sum":
                require(not path or not categories[path]["parent"], "请选择一级分类")
                value = sum(
                    view["amounts"].get(k, 0)
                    for k, row in categories.items()
                    if row["parent"] == path
                )
                require(value < 10**14, "合计超过预算上限")
            else:
                require(op == "set", "预算操作无效")
                value = (
                    None
                    if p["amount"] is None
                    else money(p["amount"], True, currency=currency)
                )
                require(value is None or value >= 0, "预算不能为负")
            mapping = (
                config.setdefault("categories", {}).setdefault(key, {})
                if path
                else settings["budgets"]
            )
            target = path or key
            if value is None:
                mapping.pop(target, None)
            else:
                mapping[target] = value
    config["version"] = view["version"] + 1
    return {}
