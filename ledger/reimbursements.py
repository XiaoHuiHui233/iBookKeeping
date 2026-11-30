from collections import defaultdict
from datetime import date
from django.http import JsonResponse
from django.views.decorators.cache import never_cache

from .categories import event_path
from .service import currency_quantum, event, lookup, money, require, snapshot, supported_currency


def validate_batch(p):
    require(set(p) - {"time"} == {"owner", "book", "currency", "account", "date", "items"}, "结算字段无效")
    require(all(type(p[k]) is int for k in ("owner", "book")), "编号无效")
    require(isinstance(p["date"], str) and date.fromisoformat(p["date"]).isoformat() == p["date"], "日期无效")
    require(type(p["account"]) is int or ("time" in p and p["account"] is None), "账户无效")
    if "time" in p:
        from datetime import time
        require(isinstance(p["time"], str) and len(p["time"]) == 5 and time.fromisoformat(p["time"]).isoformat(timespec="minutes") == p["time"], "时间无效")
    currency = supported_currency(p["currency"])
    items = p["items"]
    require(isinstance(items, list) and 1 <= len(items) <= 500, "请选择1至500条报销")
    seen = set()
    for item in items:
        require(isinstance(item, dict) and set(item) == {"id", "remaining", "amount", "close"}, "结算行无效")
        require(type(item["id"]) is int and item["id"] not in seen, "报销编号无效或重复")
        seen.add(item["id"])
        require(type(item["remaining"]) is int and item["remaining"] > 0, "余额无效")
        require(type(item["close"]) is bool and isinstance(item["amount"], str), "结算格式无效")
        n = money(item["amount"], signed=True, currency=currency)
        require((n > 0 or n == 0 and item["close"]) and n % currency_quantum(currency) == 0, "实收金额无效")


def settle_batch(s, p):
    require(s["settings"].get("claims", True), "报销已关闭")
    if p["account"] is not None:
        account = lookup(s["accounts"], p["account"])
        require(account["currency"] == p["currency"] and ("time" not in p or not account.get("placeholder"))
                and account.get("assetBook") in (None, p["book"]), "账户范围或币种不符")
    batch = s["seq"] + 1 if "time" in p else None
    pending = []
    for item in p["items"]:
        claim = lookup(s["claims"], item["id"])
        source = lookup(s["events"], claim["event"])
        require(source["kind"] in ("expense", "installment") and source["book"] == p["book"] and source["currency"] == p["currency"], "原支出范围不符")
        require(p["date"] >= source["date"] and claim["remaining"] == item["remaining"], "日期或余额已变化")
        if "time" in p and p["date"] == source["date"]:
            require(p["time"] >= source.get("time", "00:00"), "报销时间早于原单")
        amount = money(item["amount"], signed=True, currency=p["currency"])
        pending.append((claim, source, amount, item["close"]))
    for claim, source, amount, close in pending:
        post_settlement(s, claim, source, p, amount, close, batch=batch)
    return {}


def post_settlement(s, claim, source, p, amount, close, batch=None):
    covered = min(amount, claim["remaining"])
    restored = claim["remaining"] if close else covered
    receipt = event(s, {**p, "book": source["book"], "category": source["category"], "tags": source["tags"]},
                    "receipt", [[p["account"], amount]] if p["account"] is not None else [], expense=-covered, income=amount - covered,
                    claim=claim["id"], allocated=covered,
                    **({"settlementBatch": batch, "settledMinor": restored} if batch is not None else {}))
    claim["remaining"] = 0 if close else claim["remaining"] - covered
    claim.setdefault("settlements", []).append(receipt["id"])
    if "status" in claim:
        claim["status"] = "pending" if claim["remaining"] else "settled"
    return claim


def linked_receipts(state):
    return set(state.get("reimbursementReceiptInventory", [])) | {
        ident for claim in state["claims"] for ident in claim.get("receiptEvents", [])
    }


def visible_bill_rows(state, events):
    linked = linked_receipts(state)
    settings = state["settings"]
    for event in events:
        if event["kind"] == "receipt" or event["id"] in linked:
            if not settings.get("showReceipts", True):
                continue
        elif event["kind"] == "refund" and not settings.get("showRefundReceipts", True):
            continue
        yield event


def reimbursement_list(s, book, p):
    lookup(s["books"], book)
    currency = supported_currency(p.get("currency", "CNY"))
    status = p.get("status", "pending")
    require(status in ("all", "pending", "settled"), "状态无效")
    month = p.get("month")
    if month:
        require(date.fromisoformat(month + "-01").isoformat()[:7] == month, "月份无效")
    events = {e["id"]: e for e in s["events"]}
    accounts = {a["id"]: {"id": a["id"], "name": a["name"]} for a in s["accounts"]}
    native_receipts = defaultdict(list)
    refunds = defaultdict(int)
    for e in events.values():
        if e["kind"] == "receipt" and "claim" in e:
            native_receipts[e["claim"]].append(e["id"])
        if e.get("original"):
            refunds[e["original"]] += e.get("refunded", 0)
    rows = []
    from .reports import bounds, received_minor
    prefs = s["settings"].get("timePreferences", {})
    months = {}
    query = p.get("q", "").strip().casefold()
    for c in s["claims"]:
        e = events[c["event"]]
        period = bounds(date.fromisoformat(e["date"]), "month", prefs)[0].isoformat()[:7]
        current = "pending" if c["remaining"] else "settled"
        if e["book"] != book or e["currency"] != currency or month and period != month or status not in ("all", current):
            continue
        receipt_ids = dict.fromkeys([*c.get("settlements", []), *native_receipts[c["id"]]])
        receipts = [events[i] for i in receipt_ids if i in events and events[i]["kind"] == "receipt"
                    and events[i].get("claim", c["id"]) == c["id"] and events[i]["book"] == book
                    and events[i]["currency"] == currency]
        actual = c.get("actual")
        received = actual
        unknown_prior = actual is None and bool(c.get("receiptEvents"))
        if receipts and not unknown_prior:
            received = (received or 0) + sum(received_minor(r) for r in receipts)
            actual = (actual or 0) + sum(r["allocated"] + r["income"] for r in receipts)
        original = c.get("original", e.get("gross", e["expense"]))
        expense = c.get("expense", e["expense"] - refunds[e["id"]])
        display = c.get("displayMinor", c["remaining"] if current == "pending" else actual)
        if receipts:
            display = c["remaining"] if current == "pending" else actual
        if display is None:
            display = expense
        paren = c.get("parenMinor", original if current == "settled" and original != display else None)
        source = [accounts[i] for i, change in e["postings"] if change < 0]
        historical_ids = c.get("receiptEvents", [])
        dest_ids = list(c.get("destinationAccounts", []))
        dest_ids.extend(events[i]["postings"][0][0] for i in historical_ids)
        dest_ids.extend(ident for r in receipts for ident, _ in r["postings"])
        dest = [accounts[i] for i in dict.fromkeys(dest_ids)]
        category = event_path(s, e)
        note = e.get("note", "")
        amounts = [original, expense, actual, received, display, paren, c["remaining"]]
        numbers = [f"{n//100}.{n%100:02}" for n in amounts if n is not None]
        numeric_query = query.strip("¥￥$€£₩ ").replace(",", "")
        if query and not any(query in t.casefold() for t in [category, note, *(a["name"] for a in source + dest)]) and not (
            numeric_query and any(numeric_query in n for n in numbers)
        ):
            continue
        rows.append(dict(id=c["id"], event=e["id"], book=book, date=e["date"], category=category,
                         note=note, currency=currency, status=current, original=original, expense=expense,
                         receivedMinor=received, actual=actual, remaining=c["remaining"], sourceAccounts=source, destinationAccounts=dest,
                         receiptEvents=historical_ids + [r["id"] for r in receipts], displayMinor=display,
                         parenMinor=paren, canSettle=current == "pending" and s["settings"].get("claims", True)))
        group = months.setdefault(period, dict(month=period, count=0, pending=0, actual=0,
                                               receivedMinor=0, unknownActual=0, displayMinor=0, expense=0))
        group["count"] += 1
        group["pending"] += c["remaining"]
        group["receivedMinor"] += received or 0
        group["actual"] += actual or 0
        group["unknownActual"] += current == "settled" and actual is None
        group["displayMinor"] += display
        group["expense"] += expense
    rows.sort(key=lambda r: (r["date"], r["event"]), reverse=True)
    return dict(rows=rows, months=[months[m] for m in sorted(months, reverse=True)])


@never_cache
def reimbursement_view(request, ident):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "请先登录"}, status=401)
    if request.method != "GET":
        return JsonResponse({"error": "仅接受查询"}, status=405)
    try:
        require(request.GET.get("owner", str(request.user.pk)) == str(request.user.pk), "登录账户已切换")
        return JsonResponse(reimbursement_list(snapshot(request.user), ident, request.GET))
    except (ValueError, KeyError, TypeError) as exc:
        return JsonResponse({"error": str(exc)}, status=400)
