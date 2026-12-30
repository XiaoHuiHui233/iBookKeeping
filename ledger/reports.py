from django.utils import timezone
from datetime import date, timedelta
from calendar import monthrange
from .categories import catalogs
from .historical_loan_plan import balance_projection
from .report_projection import METRICS, archived_rows, cutoff_books, report_projection, report_scope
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


def category_root(definitions, book, operation, path):
    row = definitions.get(str(book), {}).get(operation, {}).get(path)
    return (row["parent"] or path) if row is not None else path.partition("/")[0] or path


def category_report(s, p, *, owner=None):
    category = p.get("category")
    require(type(category) is dict, "分类无效")
    book, metric, operation, path, descendants = (category.get(k) for k in (
        "book", "metric", "operation", "path", "descendants"))
    require(type(book) is int and any(b["id"] == book for b in s["books"]), "账本无效")
    require(s["settings"].get("multiBookEnabled") is True or s["books"][0]["id"] == book, "账本无效")
    require(metric in ("income", "expense") and operation in ("income", "expense", "")
            and type(path) is str and type(descendants) is bool, "分类无效")
    report_scope(s, p)
    require(not p.get("books") or book in p["books"], "分类不在统计账本范围内")
    start, end = (d.isoformat() for d in report_bounds(s, p))
    currency = supported_currency(p.get("currency", "CNY"))
    definitions = catalogs(s) if descendants else None
    rows = []
    unlinked = {}
    today = timezone.localdate().isoformat()
    for contribution in report_projection(s, {**p, "books": [book]}, start, end, currency, archived_rows(s, owner),
                                          today=today):
        amounts = [amount for (direction, op, key), amount in contribution.categories.items()
                   if direction == metric and op == operation and path == (
                       category_root(definitions, book, op, key) if definitions is not None else key)]
        if amounts:
            if contribution.event is not None and contribution.event["currency"] == currency:
                rows.append((contribution.event, sum(amounts)))
            else:
                day = unlinked.setdefault(contribution.date, dict(date=contribution.date, amount=0, count=0))
                day["amount"] += sum(amounts)
                day["count"] += 1
    rows.sort(key=lambda row: (row[0]["date"], row[0].get("time") or "", row[0]["id"]), reverse=True)
    return dict(start=start, end=end, today=today, currency=currency,
                amount=sum(amount for _, amount in rows) + sum(day["amount"] for day in unlinked.values()),
                unlinkedDays=sorted(unlinked.values(), key=lambda day: day["date"])), rows


def report(s, p, compare=True, *, owner=None, definitions=None, history=None):
    period = p.get("period", "month")
    start, end = report_bounds(s, p)
    if definitions is None:
        definitions = catalogs(s)
    if history is None:
        history = archived_rows(s, owner)
    currency = supported_currency(p.get("currency", "CNY"))
    books, _, _ = report_scope(s, p)
    valued_accounts = [
        a
        for a in s["accounts"]
        if (p.get("convert") or a["currency"] == currency)
        and a["included"]
        and (not p.get("accounts") or a["id"] in p["accounts"])
    ]
    accounts = dict.fromkeys((a["id"] for a in valued_accounts), 0)
    loan_balances = balance_projection(s, books)
    days = {}
    for i in range((end - start).days + 1):
        key = (start + timedelta(days=i)).isoformat()
        days[key] = dict(date=key, expense=0, income=0, activity=0)
    changes = {}
    category_totals = {}

    ranks = {}
    root_ranks = {}
    metric_totals = dict.fromkeys(METRICS, 0)
    uncertain_metrics = set()
    flow_missing = set()
    metric_rows = {label: {} for label in METRICS}
    matched = 0
    today = timezone.localdate().isoformat()
    capped = cutoff_books(s, books)
    # Account visibility filters bill rows, not owned assets or liabilities.
    for e in s["events"]:
        if e["book"] not in books:
            continue
        dt = e["date"]
        if dt > end.isoformat():
            continue
        for ident, delta in e["postings"]:
            if ident in accounts and (dt <= today or e["book"] not in capped):
                if dt < start.isoformat():
                    accounts[ident] += delta
                else:
                    changes.setdefault(dt, []).append((ident, delta))
    for fact in report_projection(s, p, start.isoformat(), end.isoformat(), currency, history,
                                  today=today):
        dt = fact.date
        days[dt]["activity"] += 1
        matched += 1
        if fact.missing_currency:
            flow_missing.add(fact.missing_currency)
        for label, amount in fact.metrics.items():
            if amount is None:
                uncertain_metrics.add(label)
            else:
                metric_totals[label] += amount
                if fact.event is not None:
                    ident = fact.event["id"]
                    metric_rows[label][ident] = metric_rows[label].get(ident, 0) + amount
        for (direction, op, path), amount in fact.categories.items():
            days[dt][direction] += amount
            book = fact.book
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
    cards = None
    if currency == "CNY" and p.get("convert") and s.get("accountPresentationGroups"):
        from .card_cny import stock_projection
        cards = stock_projection(s, books, cutoffs={b: today for b in capped})
    for dt, row in days.items():
        for ident, delta in changes.get(dt, []):
            accounts[ident] += delta
        row["surplus"] = row["income"] - row["expense"]
        values = {**accounts, **loan_balances(accounts, dt)}
        totals = summarize_balances(s, valued_accounts, values, currency, dt, convert=bool(p.get("convert")), cards=cards)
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
        today=today,
        currency=currency,
        days=list(days.values()),
        categoryTotals=list(category_totals.values()),
        ranks=ranks,
        rootRanks=root_ranks,
        receipts=metric_totals["报销入账"],
        components={key: metric_totals[label] for key, label in (
            ("refund", "退款冲抵"), ("refundIncome", "退款收入"), ("discount", "优惠"), ("fee", "手续费"))},
        metricTotals={label: None if label in uncertain_metrics else n for label, n in metric_totals.items()},
        flowMissing=sorted(flow_missing),
        metricRows={label: [dict(eventId=ident, amount=amount) for ident, amount in values.items() if amount]
                    for label, values in metric_rows.items()},
        expense=sum(x["expense"] for x in days.values()),
        income=sum(x["income"] for x in days.values()),
    )
    if compare:
        prior = {**p, "date": (start - timedelta(days=1)).isoformat()}
        if period == "custom":
            prior.update(start=(start - timedelta(days=len(days))).isoformat(), end=prior["date"])
        prev_start, prev_end = (day.isoformat() for day in report_bounds(s, prior))
        previous = report_projection(s, prior, prev_start, prev_end, currency, history, today=today)
        result.update(previousStart=prev_start, previousEnd=prev_end,
                      previousExpense=sum(n for fact in previous for (direction, _, _), n in fact.categories.items()
                                          if direction == "expense"))
    return result
