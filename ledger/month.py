from .asset_preferences import visible_events
from collections import defaultdict
from datetime import date
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from .reimbursements import linked_receipts, visible_bill_rows
from .entries import (
    delete_block_reason,
    edit_block_reason,
    latest_adjustments,
    linked_events,
    protected_events,
)
from .budgets import enabled, spending, total
from .categories import display_event
from .extras.models import HistoryItem
from .service import lookup, snapshot, require, supported_currency


def historical_terms(rows, owner):
    sources = {
        source: row["id"]
        for row in rows
        for source in row.get("historical", {}).get("source_ids", [])
    }
    if not sources or owner is None:
        return {}
    items = HistoryItem.objects.filter(archive__ledger__owner=owner)
    legs = items.filter(kind="leg", reference__in=sources, data__status="native")
    posted = {
        ref: event
        for ref, event in legs.values_list("reference", "event")
        if event == sources[ref]
    }
    terms = defaultdict(set)
    for ref, data in items.filter(kind="ordinal", reference__in=posted).values_list(
        "reference", "data"
    ):
        ordinal, total = data.get("ordinal"), data.get("term")
        if (
            str(data.get("id")) == ref
            and type(ordinal) is int
            and type(total) is int
            and 1 <= ordinal <= total
        ):
            terms[posted[ref]].add((ordinal, total))
    return {
        event: next(iter(values)) for event, values in terms.items() if len(values) == 1
    }


def posting_rows(state, rows, owner):
    plan_ids = {row.get("plan") for row in rows if row["kind"] == "installment"}
    terms = {
        (plan["id"], term["posted"]): (ordinal, len(plan["rows"]))
        for plan in state["installments"]
        if plan["id"] in plan_ids
        for ordinal, term in enumerate(plan["rows"], 1)
        if term["posted"]
    }
    from .attachments import image_candidates

    images = image_candidates(owner) if state["settings"].get("showBillImages") is True else {}
    migrated = historical_terms(rows, owner)
    adjusted = latest_adjustments(state)
    linked = linked_events(state)
    protected = protected_events(owner) if owner else set()
    claimed = {c["event"] for c in state["claims"]}
    refunded = defaultdict(int)
    for entry in state["events"]:
        if entry.get("original"):
            refunded[entry["original"]] += entry.get("refunded", 0)

    def action_flags(row):
        edit_reason = edit_block_reason(row, linked)
        delete_reason = delete_block_reason(row, edit_reason, protected, adjusted)
        return {
            "canEdit": not edit_reason,
            "editBlockReason": edit_reason,
            "deleteBlockReason": delete_reason,
            "canDelete": not delete_reason,
            "canRefund": state["settings"].get("refundEnabled", True)
            and row["kind"] == "expense"
            and row["id"] not in claimed
            and row["expense"] > refunded[row["id"]],
        }

    rule_history = {event for rule in state["rules"] for event in rule.get("history", [])}
    receipts = linked_receipts(state)
    result = []
    for row in rows:
        scheduled = terms.get((row.get("plan"), row["id"]))
        labels = ["自动"] if row.get("rule") or row["id"] in rule_history or scheduled else []
        term = scheduled or migrated.get(row["id"])
        if term:
            labels.append(f"分期{term[0]}/{term[1]}")
        row = display_event(state, row)
        if row["kind"] == "receipt" or row["id"] in receipts:
            row = {**row, "isReimbursementReceipt": True}
        if row.get("revisions"):
            row = {
                **row,
                "revisions": [
                    {**action_flags(previous), **previous}
                    for previous in row["revisions"]
                    if previous.get("book", row["book"]) == row["book"]
                ],
            }
        row = {**row, **action_flags(row)}
        if row["id"] in images:
            row["imageReceipt"] = images[row["id"]]
        result.append({**row, "postingLabels": labels} if labels else row)
    return result


def month_page(s, book, p, owner=None):
    lookup(s["books"], book)
    month = p["month"]
    date.fromisoformat(month + "-01")
    currency = supported_currency(p.get("currency", "CNY"))
    scope = [e for e in visible_events(s) if e["book"] == book and e["currency"] == currency]
    events = [e for e in scope if e["date"].startswith(month)]
    days = {}
    for e in events:
        day = days.setdefault(e["date"], dict(expense=0, income=0))
        if e.get("excludeStats"):
            continue
        if e["expense"]:
            day["hasExpense"] = True
        if e["income"]:
            day["hasIncome"] = True
        day["expense"] += e["expense"]
        day["income"] += e["income"]
    journal = [e for e in s["events"] if e["book"] == book and e["currency"] == currency]
    monthly = [e for e in journal if e["date"].startswith(month)]
    receipts = [e for e in monthly if e["kind"] == "receipt"]
    day_filter = p.get("day")
    selected = (e for e in events if not day_filter or e["date"] == day_filter)
    claim_scope = journal if s["settings"].get("allClaims", True) else (
        e for e in monthly if not day_filter or e["date"] == day_filter
    )
    claim_ids = {e["id"] for e in claim_scope}
    rows = sorted(
        visible_bill_rows(s, selected),
        key=lambda e: (e["date"], e.get("time", "00:00"), e["id"]),
        reverse=True,
    )
    after = p.get("after")
    if after:
        ident = int(after)
        index = next((i for i, e in enumerate(rows) if e["id"] == ident), None)
        require(index is not None, "流水已变化，请刷新")
        rows = rows[index + 1 :]
    limit = 50
    return dict(
        rows=posting_rows(s, rows[:limit], owner),
        after=rows[limit - 1]["id"] if len(rows) > limit else None,
        days=days,
        expense=sum(e["expense"] for e in events if not e.get("excludeStats")),
        budgetExpense=sum(n for _, n in spending(monthly, journal)),
        income=sum(e["income"] for e in events if not e.get("excludeStats")),
        budget=total(s["settings"], book, "month", date.fromisoformat(month + "-01"), currency) if enabled(s["settings"], book) else None,
        pending=sum(c["remaining"] for c in s["claims"] if c["event"] in claim_ids) if s["settings"].get("claims", True) else 0,
        received=sum(e["postings"][0][1] for e in receipts),
        allocated=sum(e["allocated"] for e in receipts),
    )


@never_cache
def month_view(request, ident):
    if not request.user.is_authenticated:
        return JsonResponse(dict(error="请先登录"), status=401)
    if request.method != "GET":
        return JsonResponse(dict(error="仅接受查询"), status=405)
    try:
        require(request.GET.get("owner", str(request.user.pk)) == str(request.user.pk), "登录账户已切换")
        return JsonResponse(
            month_page(snapshot(request.user), ident, request.GET, request.user)
        )
    except (ValueError, KeyError, TypeError) as exc:
        return JsonResponse(dict(error=str(exc)), status=400)
