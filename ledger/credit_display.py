"""Replayable, book-specific evidence for imported revolving credit display only."""
from copy import deepcopy
from uuid import uuid4
import re

from django.db import transaction

from .credit_accounts import credit_profile, iso_date
from .historical_loan_plan import DIGEST, MAX_AMOUNT, canonical, check, digest, integer
from .models import Ledger

ACTION = "legacy-credit-display-v1"
KEY_PREFIX = ACTION + ":"
COLLECTION = "creditDisplayEvidence"
SCHEDULE_FIELDS = frozenset(("statementMode", "statementDay", "statementIncludesDay",
                             "repaymentMode", "repaymentDay", "repaymentOffsetDays"))
REQUIRED = {"version", "book", "account", "sourceId", "currency", "validFrom", "validThrough"}
OPTIONAL = {"schedule", "limit", "observation", "holds"}


def shape(row, required, optional=None):
    check(type(row) is dict and required <= row.keys() <= required | (optional or set()), "信用展示字段无效")


def target(state, book, account):
    integer(book)
    integer(account)
    row = next((a for a in state["accounts"] if a["id"] == account), None)
    check(any(b["id"] == book for b in state["books"]) and row is not None
          and row.get("assetBook") in (None, book) and not row.get("placeholder")
          and credit_profile(row, state.get("mortgages", ())) == "revolving", "历史信用账本或账户不符")
    source = row.get("source_id")
    check(type(source) is str and source.strip() and sum(a.get("source_id") == source for a in state["accounts"]) == 1,
          "历史信用来源缺失或不唯一")
    return row


def credit_balance(events, account):
    return sum(delta for event in events for ident, delta in event["postings"] if ident == account)


def historical_purchase(plan):
    p = plan["params"]
    return (plan.get("format") == 2 and plan.get("continuationVersion") and not plan.get("generation")
            and p["mode"] == "purchase" and not p["upfront"])


def hold_matches(state, plan, hold, account, book, currency):
    batch = state.get("historicalInstallments", {})
    p = plan["params"]
    return (historical_purchase(plan) and plan["id"] == hold["plan"] and plan.get("sourceKey") == hold["sourceKey"]
            and (p["book"], p["account"], p["currency"]) == (book, account, currency)
            and batch.get("book") == book and sum(c.get("key") == hold["sourceKey"] for c in batch.get("cards", [])) == 1)


def validate(state, profile):
    from .service import apply_account_display

    shape(profile, REQUIRED, OPTIONAL)
    integer(profile["version"], 1, 1)
    book, account = profile["book"], profile["account"]
    row = target(state, book, account)
    check(row["currency"] == profile["currency"] and row["source_id"] == profile["sourceId"], "历史信用来源或币种不符")
    start, end = iso_date(profile["validFrom"]), iso_date(profile["validThrough"])
    check(2 <= start.year <= end.year <= 9997 and start <= end, "信用资料有效期无效")
    if "schedule" in profile:
        schedule = profile["schedule"]
        shape(schedule, set(), SCHEDULE_FIELDS)
        check(schedule and (schedule.get("statementMode") == "monthEnd" or
                            bool({"statementDay", "repaymentDay"} & schedule.keys())), "缺少已核实账单日或还款日")
        # Use exactly the existing account-calendar validation without altering an account.
        apply_account_display(dict(row), {"accountDisplay": {"version": 1, **schedule}})
    if "limit" in profile:
        integer(profile["limit"], 0, MAX_AMOUNT)
    if "observation" in profile:
        observation = profile["observation"]
        shape(observation, {"date", "balance", "available"})
        check(start <= iso_date(observation["date"]) <= end, "观测日期不在信用资料有效期")
        balance = credit_balance((e for e in state["events"] if e["book"] == book and e["date"] <= observation["date"]), account)
        check(integer(observation["balance"], -MAX_AMOUNT, MAX_AMOUNT) == balance, "观测的原币余额与账本不符")
        integer(observation["available"], -MAX_AMOUNT, MAX_AMOUNT)
    holds = profile.get("holds", [])
    check(type(holds) is list and len(holds) <= 1000, "历史分期占额资料无效")
    check(profile.keys() & {"schedule", "limit", "observation"} or holds, "没有可绑定的信用展示资料")
    plans = {p["id"]: p for p in state["installments"]}
    used = set()
    for hold in holds:
        shape(hold, {"plan", "sourceKey", "occupies"})
        ident = integer(hold["plan"])
        key = hold["sourceKey"]
        check(type(key) is str and 0 < len(key) <= 200 and key.strip() and type(hold["occupies"]) is bool
              and ident not in used and ident in plans and hold_matches(state, plans[ident], hold, account, book, row["currency"]),
              "占额资料未对应唯一迁入分期")
        used.add(ident)


def current(state, book, account):
    return next((p for p in state.get(COLLECTION, ()) if (p["book"], p["account"]) == (book, account)), None)


def active(state, book, account, as_of):
    profile = current(state, book, account["id"])
    if profile and profile["validFrom"] <= as_of <= profile["validThrough"]:
        try:
            # Evidence for the schedule/limit survives ordinary transactions;
            # observations and installment evidence are checked individually.
            row = target(state, book, account["id"])
        except ValueError:
            return None
        if (row["currency"], row["source_id"]) == (profile["currency"], profile["sourceId"]):
            return profile
    return None


def status(state, profile):
    if profile is None:
        return {"status": "missing"}
    result = dict(digest=digest(profile), validFrom=profile["validFrom"], validThrough=profile["validThrough"],
                  fields=sorted(profile.keys() & OPTIONAL))
    try:
        validate(state, profile)
    except ValueError as exc:
        return dict(status="stale", reason=str(exc), **result)
    return dict(status="valid", **result)


def read(ledger, book, account):
    target(ledger.state, book, account)
    return status(ledger.state, current(ledger.state, book, account))


def signature(ledger, body):
    from django.utils.crypto import salted_hmac
    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), body]), algorithm="sha256").hexdigest()


def validate_update(state, profile, previous):
    validate(state, profile)
    old = current(state, profile["book"], profile["account"])
    check(previous == (digest(old) if old is not None else None), "信用资料已变，请重新读回摘要")
    return old


def append(ledger, entry):
    from django.utils.crypto import constant_time_compare

    envelope = entry["payload"]
    shape(envelope, {"profile", "previous", "revision", "signature"})
    body = {key: value for key, value in envelope.items() if key != "signature"}
    signed = envelope["signature"]
    check(type(body["revision"]) is str and re.fullmatch(r"[0-9a-f]{32}", body["revision"])
          and type(signed) is str and DIGEST.fullmatch(signed) and entry["action"] == ACTION
          and entry["key"] == KEY_PREFIX + digest(body) and constant_time_compare(signed, signature(ledger, body)), "信用展示日志签名无效")
    check(not ledger.command_set.filter(key=entry["key"]).exists(), "信用展示日志已回放")
    state, profile = ledger.state, body["profile"]
    old = validate_update(state, profile, body["previous"])
    ledger.state = {**state, COLLECTION: [p for p in state.get(COLLECTION, ()) if p is not old] + [deepcopy(profile)]}
    ledger.save(update_fields=["state"])
    result = dict(digest=digest(profile))
    ledger.command_set.create(key=entry["key"], action=ACTION, payload=envelope, result=result)
    return result


@transaction.atomic
def record(ledger, entry):
    return append(Ledger.objects.select_for_update().get(pk=ledger.pk), entry)


@transaction.atomic
def operate(ledger, book, account, profile, previous=None, *, commit=False):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    shape(profile, REQUIRED, OPTIONAL)
    check((profile["book"], profile["account"]) == (book, account), "载荷与指定账本或账户不符")
    check(previous is None or type(previous) is str and DIGEST.fullmatch(previous), "原资料摘要无效")
    old = current(locked.state, book, account)
    if old is not None and canonical(old) == canonical(profile):
        validate(locked.state, profile)
        return dict(status="unchanged" if commit else "validated", digest=digest(profile))
    if not commit:
        validate_update(locked.state, profile, previous)
        return dict(status="validated", digest=digest(profile))
    body = dict(profile=profile, previous=previous, revision=uuid4().hex)
    entry = dict(action=ACTION, key=KEY_PREFIX + digest(body), payload={**body, "signature": signature(locked, body)})
    return dict(status="applied", **append(locked, entry))
