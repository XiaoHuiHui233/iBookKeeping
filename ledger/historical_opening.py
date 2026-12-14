"""Operator-approved opening for an archived imported phone top-up account.

Normal ledger commands cannot sign or write this action. Backup replay accepts
only a sealed entry for the import owner and the same pre-amendment evidence.
"""
import re
from datetime import time

from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac

from .asset_preferences import archived_account_ids
from .credit_accounts import credit_profile, iso_date
from .historical_loan_plan import MAX_AMOUNT, digest
from .models import Ledger
from .service import add, require, supported_currency
from .transfer_endpoints import baseline_required, canonical, has_native_creation, id_, source_id

ACTION = "legacy-account-opening-v1"
KEY_PREFIX = ACTION + ":"
COLLECTION = "historicalAccountOpenings"
PHONE = "话费"
BADGE = {"type": "preset", "label": PHONE}
TIME = re.compile(r"[0-9]{2}:[0-9]{2}(?::[0-9]{2})?")
SHA256 = re.compile(r"[0-9a-f]{64}")


def exact(row, fields):
    require(type(row) is dict and row.keys() == set(fields.split()), "历史期初字段无效")


def money(value):
    return type(value) is int and abs(value) <= MAX_AMOUNT


def authorize(ledger):
    from .historical import OWNER

    require(ledger.owner.get_username() == OWNER, "历史期初授权不符")
    baseline_required(ledger)


def unpack(entry):
    exact(entry, "action key payload")
    key = entry["key"]
    require(entry["action"] == ACTION and type(key) is str
            and re.fullmatch(re.escape(KEY_PREFIX) + r"[0-9a-f]{32}", key), "历史期初命令无效")
    return key, entry["payload"]


def validate(p):
    exact(p, "version book account sourceId currency date time opening expectedBalance expectedEventIds preset discounts")
    require(type(p["version"]) is int and p["version"] == 1 and id_(p["book"]) and id_(p["account"])
            and source_id(p["sourceId"]) and p["preset"] == PHONE, "历史期初账户标识无效")
    require(type(p["currency"]) is str, "历史期初币种无效")
    supported_currency(p["currency"])
    require(2 <= iso_date(p["date"]).year <= 9998, "历史期初日期无效")
    require(type(p["time"]) is str and TIME.fullmatch(p["time"]), "历史期初时间无效")
    time.fromisoformat(p["time"])
    require(all(money(p[k]) for k in ("opening", "expectedBalance"))
            and money(p["opening"] + p["expectedBalance"]), "历史期初金额无效")
    ids = p["expectedEventIds"]
    require(type(ids) is list and all(id_(i) for i in ids) and len(set(ids)) == len(ids), "历史期初流水清单无效")
    require(type(p["discounts"]) is list and len(p["discounts"]) <= len(ids), "历史期初优惠清单无效")
    used = set()
    for item in p["discounts"]:
        exact(item, "event discount bonusEvent bonusFirst")
        require(id_(item["event"]) and money(item["discount"]) and item["discount"] > 0
                and type(item["bonusFirst"]) is bool, "历史期初优惠字段无效")
        bonus = item["bonusEvent"]
        require(id_(bonus) if bonus is not None else item["bonusFirst"] is False, "历史期初优惠顺序无效")
        linked = {item["event"]} if bonus is None else {item["event"], bonus}
        require(bonus != item["event"] and not linked.intersection(used), "历史期初优惠流水重复")
        used.update(linked)
    require(used.issubset(set(ids)), "历史期初优惠流水未核对")


def timestamp(row):
    clock = row.get("time") or "00:00"
    return row["date"], time.fromisoformat(clock)


def account_target(state, p):
    account, book = p["account"], p["book"]
    require(any(b["id"] == book for b in state["books"]), "历史期初账本不符")
    rows = [a for a in state["accounts"] if a["id"] == account]
    require(len(rows) == 1, "历史期初账户不唯一或不存在")
    row = rows[0]
    # An older restore may lack the private display correction. The operator
    # authorizes only the exact imported generic-asset -> phone classification.
    require(canonical(row.get("source_id")) == canonical(p["sourceId"])
            and sum(str(a.get("source_id")) == str(p["sourceId"]) for a in state["accounts"]
                    if a.get("source_id") is not None) == 1,
            "历史期初账户来源不符或不唯一")
    require(row["currency"] == p["currency"] and row.get("assetBook") in (None, book)
            and not row.get("placeholder") and not credit_profile(row, state.get("mortgages", ()))
            and row.get("kind") in ("钱包", "其他", "日常账户", "其他资产", "充值账户", PHONE)
            and row.get("subtype") in (None, "", "其他资产", PHONE)
            and row.get("importedBadge") in (None, BADGE, {"type": "preset", "label": "其他资产"}),
            "历史期初分类、归属或币种不符")
    return row


def own_legs(row, account):
    return [amount for ident, amount in row["postings"] if ident == account]


def discount_source(row, kind):
    history = row.get("historical", {})
    return (row["kind"] == kind and not row.get("revisions") and bool(history.get("source_ids"))
            and (kind == "income" or history.get("source_type") == {"expense": 3, "transfer": 4}[kind]))


def bonus_receipt(row, account, amount):
    # Some archives encode the actual credit as a transfer; the old iCost
    # importer also preserves the single-leg 转入 / 转账优惠 as native income.
    return discount_source(row, "transfer") or (discount_source(row, "income")
        and row.get("category") == "转入" and row.get("note") == "转账优惠"
        and row["postings"] == [[account, amount]] and row["income"] == amount and row["expense"] == 0)


def basis(ledger, p):
    state, book, account = ledger.state, p["book"], p["account"]
    row = account_target(state, p)
    require(account in archived_account_ids(state, book), "历史期初仅适用于已归档账户")
    require(not has_native_creation(ledger, [account], []), "不能修正原生账户期初")
    events, deltas = {}, {}
    for event in state["events"]:
        own = own_legs(event, account)
        # An old opening could still be present as a revision.
        require(not any(v.get("kind") == "opening" and own_legs(v, account)
                        for v in event.get("revisions", ())), "历史账户已有期初")
        if not own:
            continue
        ident = event["id"]
        require(event["kind"] not in ("opening", "adjust") and event["book"] == book and ident not in events
                and len(own) == 1 and money(own[0]) and timestamp(event) >= timestamp(p),
                "历史账户已有期初或调整，或流水日期、账本、分录不符")
        events[ident], deltas[ident] = event, own[0]
    require(events.keys() == set(p["expectedEventIds"]) and type(row["balance"]) is int
            and sum(deltas.values()) == row["balance"] == p["expectedBalance"], "历史期初流水清单或旧余额不符")
    for binding in p["discounts"]:
        ident, amount, bonus = (binding[k] for k in ("event", "discount", "bonusEvent"))
        source = events[ident]
        if discount_source(source, "expense"):
            require(bonus is None and deltas[ident] < 0 and source["currency"] == p["currency"] and not source.get("fee")
                    and money(-deltas[ident] + amount), "历史支出优惠不符")
            continue
        require(discount_source(source, "transfer") and deltas[ident] > 0, "历史充值优惠来源不符")
        if bonus is not None:
            receipt = events[bonus]
            require(bonus_receipt(receipt, account, amount) and deltas[bonus] == amount
                    and timestamp(receipt) == timestamp(source) and receipt.get("timezone") == source.get("timezone"),
                    "历史充值优惠入账金额或时间不符")
    return row, digest([events[i] for i in sorted(events)])


def sign(ledger, key, body):
    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), key, body]), algorithm="sha256").hexdigest()


def signed_body(ledger, key, envelope):
    exact(envelope, "amendment sourceDigest openingEvent signature")
    body = {k: envelope[k] for k in ("amendment", "sourceDigest", "openingEvent")}
    signature = envelope["signature"]
    require(type(signature) is str and SHA256.fullmatch(signature)
            and constant_time_compare(signature, sign(ledger, key, body)), "历史期初日志签名无效")
    validate(body["amendment"])
    return body


def post(ledger, key, envelope, fingerprint, account):
    p = envelope["amendment"]
    require(fingerprint == envelope["sourceDigest"], "历史期初原流水已改变")
    s = ledger.state
    require(envelope["openingEvent"] == s["seq"] + 1 and s["seq"] + 1 < 2**53
            and not any(e["id"] == envelope["openingEvent"] for e in s["events"]), "历史期初流水编号不符")
    # Use the normal monotonic ID allocation, but do not run any normal write,
    # scheduler, date normalization or archive toggle to insert this posting.
    opening = add(s, "events", book=p["book"], date=p["date"], time=p["time"], timezone="Asia/Shanghai", kind="opening",
                  currency=p["currency"], postings=[[p["account"], p["opening"]]], expense=0, income=0,
                  category="其他", note="", tags=[], location=None)
    account["balance"] += p["opening"]
    account["importedBadge"] = BADGE.copy()
    # A generic explicit subtype would override the reviewed badge in the UI.
    if account.get("subtype") in ("其他资产", PHONE):
        account.pop("subtype")
    s.setdefault(COLLECTION, []).append(dict(book=p["book"], account=p["account"], event=opening["id"],
        sourceEvents=p["expectedEventIds"], sourceDigest=fingerprint, discounts=p["discounts"]))
    ledger.save(update_fields=["state"])
    result = dict(status="applied", event=opening["id"], balance=account["balance"])
    ledger.command_set.create(key=key, action=ACTION, payload=envelope, result=result)
    return result


def legacy_note(row, discount):
    """Remove only a known import-generated final line from reviewed events."""
    note = row.get("note", "")
    suffix = None
    if discount_source(row, "transfer") and row.get("missingTransferSide") in ("in", "out"):
        suffix = "转账；缺失对方账户，待核对"
    if suffix and (note == suffix or note.endswith("\n" + suffix)):
        return note.removesuffix("\n" + suffix) if note != suffix else ""
    if discount is None:
        return note
    if discount_source(row, "transfer"):
        prefix = "转账；原优惠："
    elif discount_source(row, "expense") and row.get("category") == "通讯":
        prefix = "原优惠："
    else:
        return note
    units, cents = divmod(discount, 100)
    amount = (f"{units}.{cents:02d}".rstrip("0") if cents else str(units))
    suffix = f"{prefix}{amount}（元数据）"
    if note == suffix:
        return ""
    return note.removesuffix("\n" + suffix)


def checked_view(binding, events):
    opening = events.get(binding["event"])
    if not opening or opening["kind"] != "opening" or opening["book"] != binding["book"]:
        return None
    if len(opening["postings"]) != 1 or opening["postings"][0][0] != binding["account"]:
        return None
    ids = binding["sourceEvents"]
    if any(i not in events for i in ids) or digest([events[i] for i in sorted(ids)]) != binding["sourceDigest"]:
        return None
    return {k: binding[k] for k in ("book", "account", "event", "discounts")}


def projection(state, book=None):
    """Only publish scoped display bindings, never the signed evidence shape."""
    bindings = state.get(COLLECTION, ())
    if not bindings:
        return []
    events = {e["id"]: e for e in state["events"]}
    result = []
    for binding in bindings:
        if book not in (None, binding["book"]) or (item := checked_view(binding, events)) is None:
            continue
        discounts = {d["event"]: d["discount"] for d in item["discounts"]}
        notes = {}
        for ident in binding["sourceEvents"]:
            row = events[ident]
            if (note := legacy_note(row, discounts.get(ident))) != row.get("note", ""):
                notes[str(ident)] = note
        result.append({**item, "notes": notes})
    return result


def applied(ledger, row, p):
    state = ledger.state
    ident, account = row.payload["openingEvent"], p["account"]
    binding = next((b for b in state.get(COLLECTION, ()) if b["event"] == ident), None)
    events = {e["id"]: e for e in state["events"]}
    opening = events.get(ident, {})
    try:
        target = account_target(state, p)
        return (row.result["event"] == ident and binding is not None
                and binding["book"] == p["book"] and binding["account"] == account
                and binding["sourceDigest"] == row.payload["sourceDigest"] and binding["discounts"] == p["discounts"]
                and target.get("importedBadge") == BADGE and checked_view(binding, events) is not None
                and all(opening.get(k) == p[k] for k in ("date", "time", "currency"))
                and opening["postings"] == [[account, p["opening"]]]
                and opening["expense"] == opening["income"] == 0
                and sum(a for e in state["events"] for a in own_legs(e, account)) == target["balance"]
                and not any(e["id"] != ident and e["kind"] == "opening" and own_legs(e, account) for e in state["events"]))
    except ValueError:
        return False


def operate(ledger, entry, *, dry_run):
    key, payload = unpack(entry)
    validate(payload)
    authorize(ledger)
    prior = ledger.command_set.filter(key=key).first()
    if prior is not None:
        require(prior.action == ACTION, "历史期初命令冲突")
        sealed = signed_body(ledger, key, prior.payload)
        require(canonical(sealed["amendment"]) == canonical(payload), "历史期初命令冲突")
        require(applied(ledger, prior, payload), "历史期初现有状态不符，请读回核对")
        return {**prior.result, "status": "unchanged"}
    account, fingerprint = basis(ledger, payload)
    if dry_run:
        return {"status": "validated", "balance": account["balance"] + payload["opening"]}
    body = dict(amendment=payload, sourceDigest=fingerprint, openingEvent=ledger.state["seq"] + 1)
    return post(ledger, key, {**body, "signature": sign(ledger, key, body)}, fingerprint, account)


@transaction.atomic
def preview(ledger, entry):
    return operate(Ledger.objects.select_for_update().get(pk=ledger.pk), entry, dry_run=True)


@transaction.atomic
def record(ledger, entry):
    return operate(Ledger.objects.select_for_update().get(pk=ledger.pk), entry, dry_run=False)


@transaction.atomic
def replay(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    key, envelope = unpack(entry)
    authorize(locked)
    require(not locked.command_set.filter(key=key).exists(), "历史期初命令重复回放")
    p = signed_body(locked, key, envelope)["amendment"]
    account, fingerprint = basis(locked, p)
    return post(locked, key, envelope, fingerprint, account)


@transaction.atomic
def read(ledger):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    prior = list(locked.command_set.filter(action=ACTION).order_by("pk"))
    if not prior:
        return {"status": "missing"}
    authorize(locked)
    rows = []
    for row in prior:
        key, envelope = unpack(dict(action=row.action, key=row.key, payload=row.payload))
        p = signed_body(locked, key, envelope)["amendment"]
        rows.append(dict(book=p["book"], account=p["account"], event=row.result["event"],
                         status="valid" if applied(locked, row, p) else "stale"))
    return {"status": "valid" if all(r["status"] == "valid" for r in rows) else "stale", "entries": rows}
