"""Versioned, presentation-only bindings to existing imported loan evidence."""
import hashlib
import json
import re
from copy import deepcopy
from uuid import uuid4

from django.db import transaction

from .credit_accounts import credit_profile, iso_date
from .models import Ledger

ACTION = "legacy-loan-plan-v1"
KEY_PREFIX = ACTION + ":"
COLLECTION = "historicalLoanPlans"
FIELDS = {"version", "book", "account", "sourceId", "currency", "principal", "totalPeriods",
          "paidPeriods", "settledOn", "installments", "payments", "adjustments"}
STAGE_FIELDS = {"openingEvent", "balanceEvent", "firstRepaymentDate", "rate", "method",
                "remainingPrincipal", "remainingInterest"}
DIGEST = re.compile(r"[0-9a-f]{64}")
MAX_AMOUNT = 10**14 - 1  # same limit as service.money; well within JS safe integer range


def check(condition, message):
    if not condition:
        raise ValueError(message)


def shape(row, required, optional=()):
    check(type(row) is dict and required <= row.keys() <= required | set(optional), "历史贷款字段无效")


def integer(value, low=1, high=2**53 - 1):
    check(type(value) is int and low <= value <= high, "历史贷款整数值超出范围")
    return value


def amount(value, *, unknown=False, positive=False):
    if value is None and unknown:
        return None
    return integer(value, int(positive), MAX_AMOUNT)


def rate(value):
    check(type(value) is str and re.fullmatch(r"(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,8})?", value), "历史贷款利率无效")


def target(state, book, account):
    check(any(b["id"] == book for b in state["books"]), "历史贷款账本不符")
    row = next((a for a in state["accounts"] if a["id"] == account), None)
    check(row is not None and row.get("assetBook") in (None, book) and not row.get("placeholder")
          and credit_profile(row, state.get("mortgages", ())) == "loan"
          and type(row.get("source_id")) is str and row["source_id"].strip(), "历史贷款账户不符")
    return row


def receipt_ids(plan):
    return {key for p in plan["payments"] for key in (p["principalEvent"], p["interestEvent"]) if key is not None}


def plan_shape(plan):
    shape(plan, FIELDS, {"stage"})
    version = integer(plan["version"], 1, 2)
    check(("stage" in plan) == (version == 2), "历史贷款版本与阶段证据不符")


def validate(state, plan, *, events=None):
    plan_shape(plan)
    book, account = integer(plan["book"]), integer(plan["account"])
    row = target(state, book, account)
    check(row["currency"] == plan["currency"] and row["source_id"] == plan["sourceId"], "历史贷款来源或币种不符")
    check(sum(a.get("source_id") == row["source_id"] for a in state["accounts"]) == 1, "历史贷款来源不唯一")
    principal = amount(plan["principal"], positive=True)
    count = integer(plan["totalPeriods"], 1, 600)
    paid_count = integer(plan["paidPeriods"], 0, count)
    close = plan["settledOn"]
    if close is not None:
        iso_date(close)
    stage = plan.get("stage")
    if "stage" in plan:
        shape(stage, STAGE_FIELDS)
        check(not any(m["liability"] == account for m in state.get("mortgages", ())), "原生贷款不能绑定迁入阶段")
        opening_id, balance_id = integer(stage["openingEvent"]), integer(stage["balanceEvent"])
        iso_date(stage["firstRepaymentDate"])
        rate(stage["rate"])
        check(stage["method"] in ("等额本息", "等额本金"), "历史贷款还款方式无效")
        snapshot_principal = amount(stage["remainingPrincipal"])
        quoted_interest = amount(stage["remainingInterest"], unknown=True)
        check(close is None or quoted_interest in (None, 0), "结清阶段不能有剩余利息")
    for field, limit in (("installments", count), ("payments", 1800), ("adjustments", 1200)):
        check(type(plan[field]) is list and len(plan[field]) <= limit, "历史贷款记录数无效")

    periods = {}
    for item in plan["installments"]:
        shape(item, {"period", "date", "status", "principal", "interest", "rate"})
        number = integer(item["period"], 1, count)
        iso_date(item["date"])
        check(number not in periods and item["status"] in ("paid", "remaining", "waived"), "历史贷款期数或状态无效")
        check((close is None or item["status"] != "remaining") and
              (item["status"] != "waived" or close is not None), "历史贷款结清状态与期表不符")
        if stage is not None:
            first = stage["firstRepaymentDate"]
            check((number <= paid_count) == (item["status"] == "paid"), "期次状态与阶段连续已还期数不符")
            check(item["date"] >= first and (number != 1 or item["date"] == first), "期表与阶段首次还款日不符")
        amount(item["principal"], unknown=True)
        amount(item["interest"], unknown=True)
        if item["rate"] is not None:
            rate(item["rate"])
        periods[number] = item
    known_paid = sum(r["status"] == "paid" for r in periods.values())
    check(known_paid <= paid_count <= known_paid + count - len(periods), "历史贷款已还期数不符")
    for left, right in zip(sorted(periods), sorted(periods)[1:]):
        check(periods[left]["date"] <= periods[right]["date"], "历史贷款计划日期顺序无效")

    accounts = {a["id"]: a for a in state["accounts"]}
    currency = row["currency"]
    if events is None:
        events = {e["id"]: e for e in state["events"]}
    def source(ident, day, kind, used):
        e = events.get(integer(ident))
        check(ident not in used and e is not None and e["book"] == book and e["kind"] == kind
              and e["date"] == day and e.get("currency") == currency, "历史贷款流水来源不符或重复")
        used.add(ident)
        return e

    used = set()
    payments = {}
    for item in plan["payments"]:
        shape(item, {"date", "principal", "interest", "principalEvent", "interestEvent"},
              {"periods", "remainingInterestAfter"} if stage is not None else {"periods"})
        day = item["date"]
        iso_date(day)
        check(close is None or day <= close, "结清日后不能绑定还款")
        p, i = amount(item["principal"], positive=True), amount(item["interest"])
        linked = item.get("periods", [])
        check(type(linked) is list and len(linked) <= count and
              all(integer(k, 1, count) in periods for k in linked) and len(linked) == len(set(linked)), "历史贷款还款期数引用无效")
        if stage is not None:
            check(all(periods[k]["status"] == "paid" for k in linked), "原还款不能关联未还期次")
            if "remainingInterestAfter" in item:
                amount(item["remainingInterestAfter"])
        event = source(item["principalEvent"], day, "repayment", used)
        postings = event["postings"]
        check(event["expense"] == event["income"] == 0 and len(postings) == 2
              and [account, p] in postings, "历史贷款本金入账不符")
        check(any(aid != account and debit == -p and accounts.get(aid, {}).get("currency") == currency
                  for aid, debit in postings), "历史贷款本金出账不符")
        if i == 0:
            check(item["interestEvent"] is None, "零利息不能绑定支出流水")
        else:
            expense = source(item["interestEvent"], day, "expense", used)
            legs = expense["postings"]
            check(expense["expense"] == i and expense["income"] == 0 and (not legs or
                  len(legs) == 1 and legs[0][0] != account and legs[0][1] == -i
                  and accounts.get(legs[0][0], {}).get("currency") == currency), "历史贷款利息出账不符")
        payments[event["id"]] = item

    balance = 0
    timeline = {}
    close_balance = None
    loan_events = sorted((e for e in events.values() if e["book"] == book and
                          any(aid == account and (n or stage is None) for aid, n in e["postings"])),
                         key=lambda e: (e["date"], e.get("time") or "00:00", e["id"]))
    stage_started = False
    for event in loan_events:
        before = balance
        balance += sum(n for aid, n in event["postings"] if aid == account)
        if stage is not None:
            if event["id"] == opening_id:
                check(balance == -principal and event["date"] <= stage["firstRepaymentDate"] and
                      (close is None or close >= event["date"]), "阶段起始分录与本金或日期不符")
                check(event["id"] not in payments, "阶段起始分录不能算入本阶段已还")
                stage_started = True
            elif event["id"] in payments:
                check(stage_started, "阶段前的还款不能算入本阶段已还")
            if stage_started:
                check(-principal <= balance <= 0, "阶段本金变动超出阶段本金")
        if event["id"] in payments:
            timeline[event["id"]] = dict(payments[event["id"]], balanceBefore=max(0, -before), balanceAfter=max(0, -balance))
        if close is not None and event["date"] <= close:
            close_balance = balance
    if close is not None:
        check(balance == close_balance == 0 and any(p["date"] == close for p in payments.values()), "结清日期或实际欠款余额不符")
    if stage is not None:
        check(stage_started and loan_events[-1]["id"] == balance_id, "阶段余额锚点不是当前贷款最后一笔本金分录")
        check(balance == -snapshot_principal, "阶段汇总与当前账本剩余本金不符")
        after = payments.get(balance_id, {}).get("remainingInterestAfter")
        check(after is None or quoted_interest is None or after == quoted_interest, "末笔还后利息与阶段汇总不符")
        if quoted_interest is None:
            quoted_interest = after
        check(close is not None or (balance < 0 and paid_count < count and
                                    (paid_count == 0 or snapshot_principal < principal)), "在贷阶段余额或剩余期数不符")

    adjustments = set()
    close_count = 0
    for item in plan["adjustments"]:
        shape(item, {"id", "kind", "date"}, {"period", "rateBefore", "rateAfter", "principal", "interest",
                                               "balanceBefore", "balanceAfter", "principalEvent"})
        ident, kind = item["id"], item["kind"]
        check(type(ident) is str and re.fullmatch(r"[A-Za-z0-9_.:-]{1,100}", ident)
              and ident not in adjustments and kind in ("rate", "custom", "settlement"), "历史贷款调整编号或类型无效")
        adjustments.add(ident)
        iso_date(item["date"])
        check(close is None or item["date"] <= close, "结清日后不能绑定调整")
        if "period" in item:
            integer(item["period"], 1, count)
        for key in ("rateBefore", "rateAfter"):
            if key in item:
                rate(item[key])
        check(kind != "rate" or "rateAfter" in item, "利率调整缺少新利率")
        check(kind != "custom" or len(item) > 3, "自定义调整缺少已确认内容")
        for key in ("principal", "interest", "balanceBefore", "balanceAfter"):
            if key in item:
                amount(item[key])
        if "principalEvent" in item:
            payment = payments.get(integer(item["principalEvent"]))
            check(payment is not None and payment["date"] == item["date"], "历史调整引用的还款不符")
        if kind == "settlement":
            check(item["date"] == close and item.get("balanceAfter", 0) == 0, "提前结清标记与结清日期不符")
            close_count += 1
    check(close_count <= 1, "结清标记不能重复")

    paid_principal = amount(sum(p["principal"] for p in payments.values()))
    paid_interest = amount(sum(p["interest"] for p in payments.values()))
    remaining_principal = amount(max(0, -balance))
    check(paid_principal <= principal and paid_principal + remaining_principal <= MAX_AMOUNT, "历史贷款本金不符")
    complete = paid_principal + remaining_principal == principal
    remaining = [r for r in periods.values() if r["status"] == "remaining"]
    remaining_interest = 0 if close is not None else None
    if stage is not None:
        check(paid_principal + remaining_principal <= principal, "已核对还款及剩余本金超过阶段本金")
        if close is None:
            remaining_interest = quoted_interest
            check(sum(r["principal"] or 0 for r in remaining) <= remaining_principal and
                  (quoted_interest is None or sum(r["interest"] or 0 for r in remaining) <= quoted_interest),
                  "已核对待还期表超过阶段余额")
    if close is None and len(remaining) == count - paid_count and all(
            r["principal"] is not None and r["interest"] is not None for r in remaining):
        check(sum(r["principal"] for r in remaining) == remaining_principal, "历史贷款剩余本金与期表不符")
        full_interest = amount(sum(r["interest"] for r in remaining))
        check(remaining_interest is None or remaining_interest == full_interest, "阶段剩余利息与完整期表不符")
        remaining_interest = full_interest
    if stage is not None:
        if remaining_interest is not None:
            amount(remaining_principal + remaining_interest)
        for p in timeline.values():
            if "remainingInterestAfter" in p:
                amount(p["balanceAfter"] + p["remainingInterestAfter"])
    totals = dict(paidPrincipal=paid_principal, paidInterest=paid_interest, paidComplete=complete,
                  remainingPrincipal=remaining_principal, remainingInterest=remaining_interest,
                  total=amount(principal + paid_interest + remaining_interest) if complete and remaining_interest is not None else None)
    stage_view = {} if stage is None else dict(
        stage={**{k: stage[k] for k in ("firstRepaymentDate", "rate", "method")},
               "stageKey": digest([book, account, stage["openingEvent"]])},
        nextPeriod=None if close is not None else paid_count + 1)
    return {**{k: v for k, v in plan.items() if k not in ("sourceId", "installments", "payments", "adjustments", "stage")},
            **stage_view,
            "installments": [periods[k] for k in sorted(periods)], "payments": list(timeline.values()),
            "adjustments": sorted(plan["adjustments"], key=lambda a: (a["date"], a["id"])), "totals": totals}


def projection(state, book=None):
    """Revalidate at read time, so deleting/correcting a source never displays stale figures."""
    plans = state.get(COLLECTION, [])
    if not plans:
        return []
    events = {e["id"]: e for e in state["events"]}
    result = []
    for plan in plans:
        if book is not None and plan["book"] != book:
            continue
        try:
            result.append(validate(state, plan, events=events))
        except ValueError:
            continue
    return result


def balance_projection(state, books=None):
    """Prepare dated, read-only loan valuations for a book, or a set of books.

    An account's raw balance is never replaced in the journal. Unknown or
    stale interest is left out rather than predicted from the current rate.
    """
    from bisect import bisect_right

    signed = state.get(COLLECTION, ())
    native = state.get("mortgages", ())
    candidates = {p["account"] for p in signed if not books or p["book"] in books}
    candidates.update(p["liability"] for p in native if not books or p["book"] in books)
    if not candidates:
        return lambda balances, day, **kwargs: {}
    accounts = {a["id"]: a for a in state["accounts"] if a["id"] in candidates}
    events = {e["id"]: e for e in state["events"]}
    movements = {}
    for e in events.values():
        if books and e["book"] not in books:
            continue
        for ident, delta in e["postings"]:
            if ident in accounts and delta:
                movements.setdefault(ident, {}).setdefault(e["book"], []).append(
                    (e["date"], e.get("time") or "00:00", e["id"]))
    for by_book in movements.values():
        for rows in by_book.values():
            rows.sort()
    quotes = {}

    def quote(ident, book, principal, interest, since, *, until=None, anchor=None):
        if (type(principal) is int and principal > 0 and type(interest) is int and interest >= 0
                and principal + interest <= MAX_AMOUNT):
            quotes.setdefault(ident, []).append((book, principal, interest, since, until, anchor))

    for plan in signed:
        book, ident = plan["book"], plan["account"]
        if books and book not in books:
            continue
        try:
            view = validate(state, plan, events=events)
        except ValueError:
            continue
        totals = view["totals"]
        rows = movements.get(ident, {}).get(book, ())
        if not rows:
            continue
        adjustments = {row["date"] for row in view["adjustments"]}
        payments = view["payments"]
        # A full future schedule has a known end. A sparse signed snapshot
        # can still prove the interest sum, but its last known row is not its end.
        remaining = [row for row in view["installments"] if row["status"] == "remaining"]
        until = None
        if remaining and len(remaining) == view["totalPeriods"] - view["paidPeriods"]:
            until = max(row["date"] for row in remaining)
        if "stage" in plan:
            anchor = plan["stage"]["balanceEvent"]
            # Earlier receipts prove the amount on that receipt date only.
            # They do not prove the schedule stayed unchanged until the next one.
            for payment in payments:
                if payment["principalEvent"] == anchor:
                    continue
                cutoff = payment["date"]
                if cutoff not in adjustments:
                    quote(ident, book, payment["balanceAfter"], payment.get("remainingInterestAfter"), cutoff,
                          until=cutoff, anchor=payment["principalEvent"])
        else:
            anchor = rows[-1][2]
            if not any(p["principalEvent"] == anchor for p in payments) and not (len(rows) == 1 and not payments):
                continue
        evidence = [events[anchor]["date"], *adjustments]
        evidence.extend(events[i]["date"] for i in receipt_ids(plan))
        quote(ident, book, totals["remainingPrincipal"], totals["remainingInterest"], max(evidence), until=until, anchor=anchor)

    active = {}
    for plan in native:
        ident, book = plan["liability"], plan["book"]
        account = accounts.get(ident)
        if ((not books or book in books) and account and account.get("assetBook") in (None, book)
                and plan["currency"] == account["currency"] and plan["remaining"] > 0):
            active.setdefault(ident, []).append(plan)
    for ident, plans in active.items():
        if len(plans) != 1:
            continue
        plan = plans[0]
        rows = plan.get("rows")
        if (rows and all(type(r.get(field)) is int and r[field] >= 0 for r in rows for field in ("principal", "interest"))
                and sum(r["principal"] for r in rows) == plan["remaining"]
                and all(isinstance(r.get("date"), str) for r in rows)):
            quote(ident, plan["book"], plan["remaining"], sum(r["interest"] for r in rows),
                  plan["lastDate"], until=max(r["date"] for r in rows))

    def at(balances, day, *, include_future=False):
        result = {}
        for ident, options in quotes.items():
            if balances.get(ident, 0) >= 0:
                continue
            by_book = movements.get(ident, {})
            matching = []
            for book, principal, interest, since, until, anchor in options:
                if balances[ident] != -principal or since > day or (until and until < day):
                    continue
                rows = by_book.get(book, ())
                end = bisect_right(rows, day, key=lambda row: row[0])
                if not end or (include_future and end != len(rows)):
                    continue
                last_day, _, last_event = rows[end - 1]
                if last_day > since or (anchor is not None and last_event != anchor):
                    continue
                # A shared account with postings in another selected book is
                # not the same liability as the quoted book-only balance.
                if any(other != book and (include_future or changes[0][0] <= day)
                       for other, changes in by_book.items()):
                    continue
                matching.append(-(principal + interest))
            if len(matching) == 1:
                result[ident] = matching[0]
        return result

    return at


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def current(state, book, account):
    return next((p for p in state.get(COLLECTION, []) if (p["book"], p["account"]) == (book, account)), None)


def validate_update(state, plan, previous):
    validate(state, plan)  # including range/overflow checks of the published figures
    ident = (plan["book"], plan["account"])
    old = current(state, *ident)
    check(previous == (digest(old) if old is not None else None), "历史贷款已改变，请重新读回摘要")
    ids = receipt_ids(plan)
    check(not any((p["book"], p["account"]) != ident and ids.intersection(receipt_ids(p))
                  for p in state.get(COLLECTION, [])), "源流水已绑定到另一计划")
    return old


def signature(ledger, body):
    from django.utils.crypto import salted_hmac

    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), body]), algorithm="sha256").hexdigest()


def append(ledger, entry):
    from django.utils.crypto import constant_time_compare

    envelope = entry["payload"]
    shape(envelope, {"plan", "previous", "revision", "signature"})
    body = {k: envelope[k] for k in ("plan", "previous", "revision")}
    plan, previous = body["plan"], body["previous"]
    check(type(body["revision"]) is str and re.fullmatch(r"[0-9a-f]{32}", body["revision"])
          and type(envelope["signature"]) is str and DIGEST.fullmatch(envelope["signature"])
          and entry["action"] == ACTION and entry["key"] == KEY_PREFIX + digest(body)
          and constant_time_compare(envelope["signature"], signature(ledger, body)), "历史贷款日志签名无效")
    check(not ledger.command_set.filter(key=entry["key"]).exists(), "历史贷款日志已经回放")
    state = ledger.state
    old = validate_update(state, plan, previous)
    plans = [p for p in state.get(COLLECTION, []) if p is not old] + [deepcopy(plan)]
    ledger.state = {**state, COLLECTION: plans}
    ledger.save(update_fields=["state"])
    result = dict(digest=digest(plan))
    ledger.command_set.create(key=entry["key"], action=ACTION, payload=envelope, result=result)
    return result


@transaction.atomic
def record(ledger, entry):
    """Restore one previously signed revision through the existing backup replay."""
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    return append(locked, entry)


def read(ledger, book, account):
    target(ledger.state, book, account)
    plan = current(ledger.state, book, account)
    if plan is None:
        return dict(status="missing")
    result = dict(digest=digest(plan), installments=len(plan["installments"]),
                  payments=len(plan["payments"]), adjustments=len(plan["adjustments"]))
    try:
        validate(ledger.state, plan)
    except ValueError as exc:
        return dict(status="stale", reason=str(exc), **result)
    return dict(status="valid", **result)


@transaction.atomic
def operate(ledger, book, account, plan, previous=None, *, commit=False):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    plan_shape(plan)
    check((plan["book"], plan["account"]) == (book, account), "载荷与指定账本或账户不符")
    check(previous is None or type(previous) is str and DIGEST.fullmatch(previous), "原计划摘要无效")
    old = current(locked.state, book, account)
    if old is not None and canonical(old) == canonical(plan):
        validate(locked.state, plan)
        return dict(status="unchanged" if commit else "validated", digest=digest(plan))
    if not commit:
        validate_update(locked.state, plan, previous)
        return dict(status="validated", digest=digest(plan))
    body = dict(plan=plan, previous=previous, revision=uuid4().hex)
    entry = dict(action=ACTION, key=KEY_PREFIX + digest(body), payload={**body, "signature": signature(locked, body)})
    return dict(status="applied", **append(locked, entry))
