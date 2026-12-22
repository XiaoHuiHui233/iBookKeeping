from django.utils import timezone
from .asset_preferences import settings_for, visible_events
from datetime import date, timedelta
from calendar import monthrange
from .categories import catalogs, event_path
from .historical_loan_plan import balance_projection
from .service import require, supported_currency
from .valuation import summarize_balances


def received_minor(receipt):
    return sum(change for _, change in receipt["postings"])


def month_anchor(day, start):
    return day.replace(day=min(start, monthrange(day.year, day.month)[1]))


def month_bounds(month, start):
    next_month = month.replace(day=28) + timedelta(days=4)
    return month_anchor(month, start), month_anchor(next_month, start) - timedelta(days=1)


def bounds(day, period, prefs=None):
    prefs = prefs or {}
    if period == "week":
        start = day - timedelta(days=(day.weekday() + 1 - prefs.get("weekStart", 1)) % 7)
        return start, start + timedelta(days=6)
    if period == "year":
        return date(day.year, 1, 1), date(day.year, 12, 31)
    require(period == "month", "统计期间无效")
    anchor = prefs.get("monthStart", 1)
    month = day if day >= month_anchor(day, anchor) else day.replace(day=1) - timedelta(days=1)
    return month_bounds(month, anchor)


def report_bounds(s, p):
    period = p.get("period", "month")
    if period == "custom":
        start, end = (date.fromisoformat(p[key]) for key in ("start", "end"))
        require(all(p[key] == value.isoformat() for key, value in (("start", start), ("end", end)))
                and 0 <= (end - start).days < 366, "请选择连续 1 至 366 天")
    else:
        start, end = bounds(date.fromisoformat(p["date"]), period, s["settings"].get("timePreferences"))
    return start, end


def report_events(s, p, start, end, currency):
    """The same posted-event scope for charts, rankings and category receipts."""
    books, accounts, tags = (p.get(k) or () for k in ("books", "accounts", "tags"))
    for e in visible_events(s):
        if books and e["book"] not in books:
            continue
        if not start <= e["date"] <= end or e["currency"] != currency:
            continue
        if accounts and not any(i in accounts for i, _ in e["postings"]):
            continue
        if tags and not set(e["tags"]).intersection(tags):
            continue
        yield e


def category_contributions(s, event):
    """One contribution per event and identity; never use the individual legs."""
    if event.get("excludeStats") or not (event["income"] or event["expense"]):
        return
    path = event_path(s, event)
    operation = "income" if event["kind"] == "income" else "expense"
    if event["income"]:
        yield "income", operation, path, event["income"]
    if event["expense"]:
        if event["kind"] in ("transfer", "repayment", "principal"):
            for label, key in (("手续费", "fee"), ("房贷利息", "interest")):
                if event.get(key):
                    yield "expense", "", label, event[key]
        else:
            yield "expense", operation, path, event["expense"]


def category_root(definitions, book, operation, path):
    row = definitions.get(str(book), {}).get(operation, {}).get(path)
    return (row["parent"] or path) if row is not None else path.partition("/")[0] or path


def category_report(s, p):
    category = p.get("category")
    require(type(category) is dict, "分类无效")
    book, metric, operation, path, descendants = (category.get(k) for k in (
        "book", "metric", "operation", "path", "descendants"))
    require(type(book) is int and any(b["id"] == book for b in s["books"]), "账本无效")
    require(s["settings"].get("multiBookEnabled") is True or s["books"][0]["id"] == book, "账本无效")
    require(metric in ("income", "expense") and operation in ("income", "expense", "")
            and type(path) is str and type(descendants) is bool, "分类无效")
    for key, item_type in (("books", int), ("accounts", int), ("tags", str)):
        values = p.get(key, [])
        require(type(values) is list and all(type(value) is item_type for value in values), "统计筛选无效")
    require(not p.get("books") or book in p["books"], "分类不在统计账本范围内")
    start, end = (d.isoformat() for d in report_bounds(s, p))
    currency = supported_currency(p.get("currency", "CNY"))
    definitions = catalogs(s) if descendants else None
    rows = []
    for event in report_events(s, {**p, "books": [book]}, start, end, currency):
        amounts = [amount for direction, op, key, amount in category_contributions(s, event)
                   if direction == metric and op == operation and path == (
                       category_root(definitions, book, op, key) if definitions is not None else key)]
        if amounts:
            rows.append((event, sum(amounts)))
    rows.sort(key=lambda row: (row[0]["date"], row[0].get("time") or "", row[0]["id"]), reverse=True)
    return dict(start=start, end=end, today=timezone.localdate().isoformat(), currency=currency,
                amount=sum(amount for _, amount in rows)), rows


def report(s, p, compare=True, *, definitions=None):
    period = p.get("period", "month")
    start, end = report_bounds(s, p)
    if definitions is None:
        definitions = catalogs(s)
    currency = supported_currency(p.get("currency", "CNY"))
    valued_accounts = [
        a
        for a in s["accounts"]
        if (p.get("convert") or a["currency"] == currency)
        and a["included"]
        and (not p.get("accounts") or a["id"] in p["accounts"])
    ]
    accounts = dict.fromkeys((a["id"] for a in valued_accounts), 0)
    loan_balances = balance_projection(s, set(p.get("books") or ()))
    days = {}
    for i in range((end - start).days + 1):
        key = (start + timedelta(days=i)).isoformat()
        days[key] = dict(date=key, expense=0, income=0, activity=0)
    changes = {}
    category_totals = {}

    ranks = {}
    root_ranks = {}
    components = dict(refund=0, refundIncome=0, discount=0, fee=0)
    receipts = 0
    matched = 0
    today = timezone.localdate().isoformat()
    cutoff_books = set()
    for book in s["books"]:
        prefs = settings_for(s, book["id"])
        if prefs["enabled"] and prefs["throughToday"]:
            cutoff_books.add(book["id"])
    # Account visibility filters bill rows, not owned assets or liabilities.
    for e in s["events"]:
        if p.get("books") and e["book"] not in p["books"]:
            continue
        dt = e["date"]
        if dt > end.isoformat():
            continue
        for ident, delta in e["postings"]:
            if ident in accounts and (dt <= today or e["book"] not in cutoff_books):
                if dt < start.isoformat():
                    accounts[ident] += delta
                else:
                    changes.setdefault(dt, []).append((ident, delta))
    for e in report_events(s, p, start.isoformat(), end.isoformat(), currency):
        dt = e["date"]
        days[dt]["activity"] += 1
        matched += 1
        if e.get("excludeStats"):
            continue
        for k in ("expense", "income"):
            days[dt][k] += e[k]
        for direction, op, path, amount in category_contributions(s, e):
            book = e["book"]
            identity = (book, op, path, direction)
            row = category_totals.get(identity)
            if row is None:
                row = category_totals[identity] = dict(book=book, operation=op, path=path, metric=direction,
                    root=category_root(definitions, book, op, path), amount=0, count=0)
            row["amount"] += amount
            row["count"] += 1
            if direction == "expense":
                ranks[path] = ranks.get(path, 0) + amount
                root = row["root"]
                root_ranks[root] = root_ranks.get(root, 0) + amount
        components["refund"] += e.get("refunded", 0)
        components["discount"] += e.get("discount", 0)
        components["fee"] += e.get("fee", 0)
        if e["kind"] == "refund":
            components["refundIncome"] += e["income"]
        if e["kind"] == "receipt":
            receipts += received_minor(e)
    for dt, row in days.items():
        for ident, delta in changes.get(dt, []):
            accounts[ident] += delta
        row["surplus"] = row["income"] - row["expense"]
        values = {**accounts, **loan_balances(accounts, dt)}
        totals = summarize_balances(s, valued_accounts, values, currency, dt, convert=bool(p.get("convert")))
        if p.get("convert"):
            row.update(totals)
        else:
            row.update({key: totals[key] for key in ("assets", "debt", "net")})
    result = dict(
        matched=matched,
        scope={k: p.get(k, []) for k in ("books", "accounts", "tags")},
        converted=bool(p.get("convert")),
        start=start.isoformat(),
        end=end.isoformat(),
        currency=currency,
        days=list(days.values()),
        categoryTotals=list(category_totals.values()),
        ranks=ranks,
        rootRanks=root_ranks,
        receipts=receipts,
        components=components,
        expense=sum(x["expense"] for x in days.values()),
        income=sum(x["income"] for x in days.values()),
    )
    if compare:
        prior = {**p, "date": (start - timedelta(days=1)).isoformat()}
        if period == "custom":
            prior.update(start=(start - timedelta(days=len(days))).isoformat(), end=prior["date"])
        prev = report(s, prior, False, definitions=definitions)
        result.update(previousStart=prev["start"], previousEnd=prev["end"])
        result["previousExpense"] = prev["expense"]
    return result
