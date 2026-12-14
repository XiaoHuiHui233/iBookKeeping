"""Signed internal exclusion of one verified imported automatic income."""
import re
from hashlib import sha256

from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac

from .models import Ledger
from .service import require
from .transfer_endpoints import baseline_required, canonical, id_, source_id

ACTION = "legacy-recurring-stats-v1"
KEY_PREFIX = ACTION + ":"


def exact(value, fields):
    require(type(value) is dict and value.keys() == set(fields.split()), "历史周期标记字段无效")


def unpack(entry):
    exact(entry, "action key payload")
    require(entry["action"] == ACTION and type(entry["key"]) is str, "历史周期标记命令无效")
    return entry["key"], entry["payload"]


def validate(key, p):
    exact(p, "version book account event sourceIds rule expectedExcludeStats")
    require(type(p["version"]) is int and p["version"] == 1
            and all(id_(p[k]) and p[k] < 2**53 for k in ("book", "account", "event", "rule"))
            and key == f"{KEY_PREFIX}{p['event']}", "历史周期标记编号无效")
    ids = p["sourceIds"]
    require(type(ids) is list and bool(ids) and all(source_id(i) for i in ids)
            and len({str(i) for i in ids}) == len(ids), "历史周期标记来源编号无效")
    require(p["expectedExcludeStats"] is False or p["expectedExcludeStats"] is None,
            "原不计收支标记须为 false 或缺省")


def authorize(ledger):
    from .historical import OWNER
    require(ledger.owner.get_username() == OWNER, "历史周期标记授权不符")
    baseline_required(ledger)


def unique(rows, ident, error):
    matches = [row for row in rows if row["id"] == ident]
    require(len(matches) == 1 and type(matches[0]["id"]) is int, error)
    return matches[0]


def sources(row):
    return row.get("historical", {}).get("source_ids", [])


def basis(state, p, *, check_schedule):
    book, account, event, rule = (p[k] for k in ("book", "account", "event", "rule"))
    unique(state["books"], book, "历史周期标记账本不符")
    a = unique(state["accounts"], account, "历史周期标记账户不符")
    e = unique(state["events"], event, "历史周期标记流水不符")
    asset_book = a.get("assetBook")
    require(type(e["book"]) is int and e["book"] == book
            and (asset_book is None or type(asset_book) is int and asset_book == book)
            and e["currency"] == a["currency"], "历史周期标记账本或账户不符")
    require(e["kind"] == "income" and id_(e["income"]) and type(e["expense"]) is int and e["expense"] == 0
            and canonical(e["postings"]) == canonical([[account, e["income"]]]) and
            not any(k in e for k in ("plan", "mortgage", "original", "revisions", "occurrenceId", "executedAt")),
            "历史周期标记仅适用于已导入的单账户收入")
    require(canonical(sources(e)) == canonical(p["sourceIds"]), "历史周期标记来源不符")
    ids = {str(i) for i in p["sourceIds"]}
    require(not any(row["id"] != event and ids.intersection(map(str, sources(row))) for row in state["events"]),
            "历史周期标记来源归属冲突")
    r = unique(state["rules"], rule, "历史周期标记规则不符")
    params = r["params"]
    if check_schedule:
        require(type(params.get("book")) is int and type(params.get("account")) is int
                and (params["book"], params["account"], params.get("operation")) == (book, account, "income")
                and params.get("currency", a["currency"]) == a["currency"]
                and params.get("excludeStats") is True and not r.get("removed"), "历史周期标记规则范围或未来标记不符")
    owners = [(candidate["id"], type(member)) for candidate in state["rules"]
              for member in candidate.get("history", []) if member == event]
    require(owners in ([], [(rule, int)]) and ("rule" not in e or type(e["rule"]) is int and e["rule"] == rule),
            "历史周期标记规则归属冲突")
    relation = {"inHistory": bool(owners), "eventRule": "rule" in e}
    fields = ("id", "book", "kind", "date", "time", "timezone", "currency", "income", "postings")
    evidence = {k: e[k] for k in fields if k in e}
    evidence.update(sourceIds=sources(e), accountSource=a.get("source_id"), rule=rule)
    return e, r, relation, sha256(canonical(evidence).encode()).hexdigest()


def original_flag(e, p):
    expected = p["expectedExcludeStats"]
    require(("excludeStats" not in e if expected is None else e.get("excludeStats") is False),
            "历史周期标记原值已变化")


def sign(ledger, key, body):
    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), key, body]), algorithm="sha256").hexdigest()


def verify(ledger, key, envelope):
    exact(envelope, "amendment sourceDigest relation signature")
    body = {k: envelope[k] for k in ("amendment", "sourceDigest", "relation")}
    signature = envelope["signature"]
    require(type(signature) is str and re.fullmatch(r"[0-9a-f]{64}", signature)
            and constant_time_compare(signature, sign(ledger, key, body)), "历史周期标记日志签名无效")
    validate(key, body["amendment"])
    exact(body["relation"], "inHistory eventRule")
    require(all(type(v) is bool for v in body["relation"].values()) and any(body["relation"].values()),
            "历史周期标记缺少原规则关联")
    return body


def save(ledger, key, envelope):
    result = {"status": "applied", "event": envelope["amendment"]["event"]}
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=ACTION, key=key, payload=envelope, result=result)
    return result


def prior_body(ledger, key, p, prior):
    require(prior.action == ACTION, "历史周期标记命令冲突")
    body = verify(ledger, key, prior.payload)
    require(canonical(body["amendment"]) == canonical(p), "历史周期标记命令冲突")
    return body


def intact(ledger, p, body):
    try:
        e, _, relation, fingerprint = basis(ledger.state, p, check_schedule=False)
        return e.get("excludeStats") is True and relation == body["relation"] and fingerprint == body["sourceDigest"]
    except (KeyError, TypeError, ValueError):
        return False


def operate(ledger, entry, *, dry_run):
    key, p = unpack(entry)
    validate(key, p)
    authorize(ledger)
    prior = ledger.command_set.filter(key=key).first()
    if prior is not None:
        body = prior_body(ledger, key, p, prior)
        require(intact(ledger, p, body), "历史周期标记状态已变化，请读回核对")
        return {"status": "unchanged", "event": p["event"]}
    e, _, relation, fingerprint = basis(ledger.state, p, check_schedule=True)
    require(any(relation.values()), "未证实原流水关联该周期规则")
    original_flag(e, p)
    if dry_run:
        return {"status": "validated", "event": p["event"]}
    body = dict(amendment=p, sourceDigest=fingerprint, relation=relation)
    e["excludeStats"] = True
    return save(ledger, key, {**body, "signature": sign(ledger, key, body)})


@transaction.atomic
def preview(ledger, entry):
    return operate(Ledger.objects.select_for_update().get(pk=ledger.pk), entry, dry_run=True)


@transaction.atomic
def record(ledger, entry):
    return operate(Ledger.objects.select_for_update().get(pk=ledger.pk), entry, dry_run=False)


def restore_membership(state, rule, event):
    events = {e["id"]: e for e in state["events"]}
    history = rule.setdefault("history", [])

    def order(row):
        return row["date"], row.get("time", "00:00"), row["id"]

    # A restore can lack imported members even though it has later native
    # ticks. Insert just this member without reordering surviving history.
    position = next((i for i, ident in enumerate(history)
                     if order(events[ident]) > order(event)), len(history))
    history.insert(position, event["id"])


@transaction.atomic
def replay(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    key, envelope = unpack(entry)
    authorize(locked)
    require(not locked.command_set.filter(key=key).exists(), "历史周期标记命令重复回放")
    body = verify(locked, key, envelope)
    p, approved = body["amendment"], body["relation"]
    e, r, relation, fingerprint = basis(locked.state, p, check_schedule=True)
    require(fingerprint == body["sourceDigest"], "历史周期标记原流水已变化")
    original_flag(e, p)
    require(all(not present or approved[k] for k, present in relation.items()), "历史周期标记回放关联冲突")
    if approved["inHistory"] and not relation["inHistory"]:
        restore_membership(locked.state, r, e)
    if approved["eventRule"] and not relation["eventRule"]:
        e["rule"] = p["rule"]
    e["excludeStats"] = True
    return save(locked, key, envelope)


@transaction.atomic
def read(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    key, p = unpack(entry)
    validate(key, p)
    authorize(locked)
    prior = locked.command_set.filter(key=key).first()
    if prior is None:
        return {"status": "missing", "event": p["event"]}
    body = prior_body(locked, key, p, prior)
    return {"status": "valid" if intact(locked, p, body) else "stale", "event": p["event"]}
