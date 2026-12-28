"""Replayable, book-specific evidence for imported revolving credit display only."""
from copy import deepcopy
from uuid import uuid4
import re

from django.db import transaction

from .credit_accounts import credit_profile, iso_date
from .entries import has_accounting_revisions
from .historical_loan_plan import DIGEST, MAX_AMOUNT, canonical, check, digest, integer
from .models import Ledger

ACTION = "legacy-credit-display-v1"
KEY_PREFIX = ACTION + ":"
COLLECTION = "creditDisplayEvidence"
SCHEDULE_FIELDS = frozenset(("statementMode", "statementDay", "statementIncludesDay",
                             "repaymentMode", "repaymentDay", "repaymentOffsetDays"))
REQUIRED = {"version", "book", "account", "sourceId", "currency", "validFrom", "validThrough"}
OPTIONAL = {"schedule", "limit", "observation", "holds", "groupQuota", "repaymentBenefits"}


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


def _benefit_matches(events, profile, item, members):
    account, book, currency = (profile[k] for k in ("account", "book", "currency"))

    def receipt(endpoint, kinds):
        e = events.get(endpoint["event"])
        if (not e or e["book"] != book or e["kind"] not in kinds or has_accounting_revisions(e) or
                e.get("historical", {}).get("source_ids") != endpoint["sourceIds"]):
            return None
        if any(i in members and i != account for i, _ in e["postings"]):
            return None  # not an external payment (or benefit) for this card
        legs = [n for i, n in e["postings"] if i == account]
        if len(legs) != 1 or legs[0] <= 0:
            return None
        if e["kind"] == "income" and (e["currency"] != currency or e["postings"] != [[account, legs[0]]]
                                      or e.get("income") != legs[0] or e.get("expense", 0) != 0):
            return None
        return legs[0]

    return (receipt(item["payment"], ("transfer", "repayment")) is not None and
            receipt(item["bonus"], ("income", "transfer", "repayment")) == item["amount"])


def repayment_benefits(state, profiles, members):
    """Live event IDs and amounts, never private source identifiers."""
    profiles = [p for p in profiles if p and p.get("repaymentBenefits")]
    if not profiles:
        return {}
    events = {e["id"]: e for e in state["events"]}
    return {item["payment"]["event"]: dict(bonus=item["bonus"]["event"], amount=item["amount"], currency=p["currency"])
            for p in profiles for item in p["repaymentBenefits"] if _benefit_matches(events, p, item, members)}


def validate_benefits(state, profile, items):
    from .transfer_endpoints import source_id

    check(type(items) is list and len(items) <= 1000, "历史还款优惠清单无效")
    if not items:
        return
    events = {e["id"]: e for e in state["events"]}
    used = set()
    for item in items:
        shape(item, {"payment", "bonus", "amount"})
        integer(item["amount"], 1, MAX_AMOUNT)
        for name in ("payment", "bonus"):
            endpoint = item[name]
            shape(endpoint, {"event", "sourceIds"})
            ident = integer(endpoint["event"])
            sources = endpoint["sourceIds"]
            check(type(sources) is list and 0 < len(sources) <= 100 and all(source_id(s) for s in sources)
                  and ident not in used, "历史还款优惠来源缺失或重复")
            used.add(ident)
        check(_benefit_matches(events, profile, item, {profile["account"]}), "历史还款优惠来源、账本、账户或入账额不符")


def group_quota_accounts(state, book, anchor, quota):
    """Confirm the whole current row within an explicit imported group."""
    from .asset_preferences import archived_account_ids, settings_for

    check(type(quota["members"]) is list and len(quota["members"]) >= 2, "合并信用成员无效")
    accounts = {}
    for member in quota["members"]:
        shape(member, {"account", "sourceId", "currency"})
        a = target(state, book, member["account"])
        check(a["id"] not in accounts and a["currency"] == member["currency"] and a["source_id"] == member["sourceId"],
              "合并信用成员、币种或来源不符")
        accounts[a["id"]] = a
    ids = set(accounts)
    # Only the original membership authorizes relationships. As in the asset
    # lists, a renamed/reassigned member can split out without rewriting it.
    matches = [group for group in state.get("accountPresentationGroups", ()) if ids.intersection(group)]
    check(anchor == min(ids) and len(matches) == 1, "须在最小账户 ID 绑定完整的现有合并组")
    archived = set(archived_account_ids(state, book))
    folders = settings_for(state, book).get("folders", {})

    def scope(a):
        ident = a["id"]
        folder = next((name for name, members in folders.items() if ident in members), None)
        return a.get("name"), a.get("kind"), a.get("assetBook"), bool(a.get("visible")), ident in archived, folder

    original = set(matches[0])
    expected_scope = scope(accounts[anchor])
    current = {a["id"] for a in state["accounts"] if a["id"] in original and not a.get("placeholder")
               and a.get("assetBook") in (None, book) and scope(a) == expected_scope}
    check(ids == current and len({a["currency"] for a in accounts.values()}) == len(accounts), "合并信用账户身份或成员不符")
    return accounts


def validate_group_quota(state, book, anchor, quota, start, end):
    shape(quota, {"members"}, {"mode", "limitCny", "observation"})
    mode = quota.get("mode")
    check(("mode" not in quota or mode in ("shared", "independent")) and
          (mode == "shared" or "limitCny" not in quota) and
          (mode == "independent" or "limitCny" in quota or "observation" in quota), "合并信用额度口径无效")
    accounts = group_quota_accounts(state, book, anchor, quota)
    if "limitCny" in quota:
        integer(quota["limitCny"], 0, MAX_AMOUNT)
    if "observation" in quota:
        obs = quota["observation"]
        shape(obs, {"date", "balances", "availableCny"})
        check(start <= iso_date(obs["date"]) <= end, "合并可用额观测不在信用资料有效期")
        shape(obs["balances"], {str(ident) for ident in accounts})
        from .asset_preferences import book_balances

        balances = book_balances(state, book, accounts.values(), obs["date"])
        check(all(integer(obs["balances"][str(ident)], -MAX_AMOUNT, MAX_AMOUNT) == balance
                  for ident, balance in balances.items()), "合并可用额观测的各原币余额与账本不符")
        integer(obs["availableCny"], -MAX_AMOUNT, MAX_AMOUNT)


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
    if "groupQuota" in profile:
        validate_group_quota(state, book, account, profile["groupQuota"], start, end)
    benefits = profile.get("repaymentBenefits", [])
    validate_benefits(state, profile, benefits)
    holds = profile.get("holds", [])
    check(type(holds) is list and len(holds) <= 1000, "历史分期占额资料无效")
    check(profile.keys() & {"schedule", "limit", "observation", "groupQuota"} or holds or benefits, "没有可绑定的信用展示资料")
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


def verified_profile(state, book, account):
    profile = current(state, book, account["id"])
    if profile:
        try:
            # Evidence for the schedule/limit survives ordinary transactions;
            # observations and installment evidence are checked individually.
            row = target(state, book, account["id"])
        except ValueError:
            return None
        if (row["currency"], row["source_id"]) == (profile["currency"], profile["sourceId"]):
            return profile
    return None


def active(state, book, account, as_of):
    profile = verified_profile(state, book, account)
    return profile if profile and profile["validFrom"] <= as_of <= profile["validThrough"] else None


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
