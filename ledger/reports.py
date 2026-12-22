from django.utils import timezone
from .asset_preferences import settings_for, visible_events
from datetime import date, timedelta
from calendar import monthrange
from .categories import event_path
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


def report(s, p, compare=True):
    period = p.get("period", "month")
    if period == "custom":
        start, end = (date.fromisoformat(p[key]) for key in ("start", "end"))
        require(all(p[key] == value.isoformat() for key, value in (("start", start), ("end", end)))
                and 0 <= (end - start).days < 366, "请选择连续 1 至 366 天")
    else:
        start, end = bounds(date.fromisoformat(p["date"]), period, s["settings"].get("timePreferences"))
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
    def record(book, metric, key, amount, operation):
        identity = (book, operation, key, metric)
        row = category_totals.get(identity)
        if row is None:
            row = category_totals[identity] = dict(book=book, operation=operation, path=key,
                                                   metric=metric, amount=0, count=0)
        row["amount"] += amount
        row["count"] += 1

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
    for e in visible_events(s):
        if p.get("books") and e["book"] not in p["books"]:
            continue
        dt = e["date"]
        if dt not in days or e["currency"] != currency:
            continue
        if p.get("accounts") and not any(i in p["accounts"] for i, _ in e["postings"]):
            continue
        if p.get("tags") and not set(e["tags"]).intersection(p["tags"]):
            continue
        days[dt]["activity"] += 1
        matched += 1
        if e.get("excludeStats"):
            continue
        for k in ("expense", "income"):
            days[dt][k] += e[k]
        path = event_path(s, e)
        operation = "income" if e["kind"] == "income" else "expense"
        if e["income"]:
            record(e["book"], "income", path or "其他", e["income"], operation)
        if e["expense"]:
            if e["kind"] in ("transfer", "repayment", "principal"):
                charges = [("手续费", e.get("fee", 0)), ("房贷利息", e.get("interest", 0))]
            else:
                charges = [(path, e["expense"])]
            for label, amount in charges:
                if amount:
                    record(e["book"], "expense", label, amount, "" if e["kind"] in ("transfer", "repayment", "principal") else operation)
                    ranks[label] = ranks.get(label, 0) + amount
                    definition = s["settings"].get("categoryCatalog", {}).get(str(e["book"]), {}).get(operation, {}).get(label, {})
                    root = definition.get("parent", label.partition("/")[0]) or label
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
        prev = report(s, prior, False)
        result.update(previousStart=prev["start"], previousEnd=prev["end"])
        result["previousExpense"] = prev["expense"]
    return result
