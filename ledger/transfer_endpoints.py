"""One-time, operator-approved removal of imported substitute transfer legs.

`record` is an internal Python entry point, not a normal write command. The
operator supplies the exact mapping checked against the source; backup restore
can only replay the sealed journal entry, never approve a new mapping.
"""
import json
import re
from collections import Counter
from copy import deepcopy

from django.db import transaction

from .models import Ledger
from .service import require

ACTION = "legacy-transfer-endpoints-v1"
COUNTS = ("accounts", "events")


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def shape(value, fields):
    require(type(value) is dict and value.keys() == set(fields.split()), "历史转账字段无效")


def id_(value):
    return type(value) is int and value > 0


def source_id(value):
    return id_(value) or type(value) is str and bool(value.strip()) and value == value.strip()


def unpack(entry):
    shape(entry, "action key payload")
    require(entry["action"] == entry["key"] == ACTION, "历史转账命令无效")
    return entry["payload"]


def seal(ledger, payload):
    from django.utils.crypto import salted_hmac

    # A backup may restore to a new DB primary key, but not to another owner.
    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), payload]), algorithm="sha256").hexdigest()


def verify(ledger, envelope):
    from django.utils.crypto import constant_time_compare

    shape(envelope, "amendment signature")
    payload, signature = envelope["amendment"], envelope["signature"]
    require(type(signature) is str and re.fullmatch(r"[0-9a-f]{64}", signature)
            and constant_time_compare(signature, seal(ledger, payload)), "历史转账日志签名无效")
    return payload


def validate_payload(payload):
    shape(payload, "version book accounts events")
    require(type(payload["version"]) is int and payload["version"] == 1 and id_(payload["book"])
            and all(type(payload[k]) is list and payload[k] for k in COUNTS), "历史转账批次无效")
    for row in payload["accounts"]:
        shape(row, "id sourceId currency")
        require(id_(row["id"]) and source_id(row["sourceId"]) and type(row["currency"]) is str,
                "历史转账替代账户标识无效")
    require(len({a["id"] for a in payload["accounts"]}) == len(payload["accounts"])
            and len({str(a["sourceId"]) for a in payload["accounts"]}) == len(payload["accounts"]),
            "历史转账替代账户重复")
    seen = set()
    for row in payload["events"]:
        shape(row, "id sourceIds missing postings")
        require(id_(row["id"]) and row["missing"] in ("in", "out") and type(row["sourceIds"]) is list
                and row["sourceIds"] and all(source_id(i) for i in row["sourceIds"]), "历史转账来源或方向无效")
        sources = [str(i) for i in row["sourceIds"]]
        require(len(sources) == len(set(sources)) and not seen.intersection(sources), "历史流水来源编号重复")
        seen.update(sources)
        require(type(row["postings"]) is list and len(row["postings"]) == 2 and all(
            type(p) is list and len(p) == 2 and id_(p[0]) and type(p[1]) is int for p in row["postings"]
        ) and row["postings"][0][0] != row["postings"][1][0], "历史转账原分录无效")
    require(len({e["id"] for e in payload["events"]}) == len(payload["events"]), "历史转账流水重复")


def legacy_legs(item):
    left, right = item["postings"]
    # Zero-only headers have no sign; the original import orders them out / in.
    if left[1] > 0 and right[1] < 0:
        left, right = right, left
    return (left, right) if item["missing"] == "out" else (right, left)


def reject_references(state, targets):
    """Reject remaining structured native references, including revision legs."""
    from .service import initial

    target_keys = {str(i) for i in targets}

    def contains(value):
        if isinstance(value, dict):
            return bool(target_keys.intersection(value)) or any(contains(v) for v in value.values())
        if isinstance(value, list):
            return any(contains(v) for v in value)
        return isinstance(value, (str, int)) and str(value) in target_keys

    def scan(value, root=False):
        if isinstance(value, list):
            for child in value:
                scan(child)
        if isinstance(value, dict):
            for key, child in value.items():
                field = re.sub(r"[^a-z]", "", key.lower())
                if field == "postings":
                    require(not any(leg[0] in targets for leg in child), "替代账户仍有流水或修订引用")
                elif ("account" in field or field in {"from", "to", "liability", "debit", "credit", "wallet", "destination"}) and not (
                    root and field in {"accounts", "accountpresentationgroups"} or field == "accountdisplay"
                ):
                    require(not contains(child), "替代账户仍有计划、默认账户或未知引用")
                scan(child)

    asset = state["settings"].get("assetBooks", {})
    require(not any(contains(prefs.get(key)) for prefs in asset.values() for key in ("expense", "income")),
            "替代账户仍为默认记账账户")
    collections = initial().keys() | {"accountPresentationGroups", "creditDisplayEvidence", "historicalInstallments", "historicalLoanPlans",
                                      "reimbursementReceiptInventory", "tagBooks", "transactionTemplates"}
    require(not any(contains(state[key]) for key in state.keys() - collections), "替代账户仍有未知集合引用")
    scan(state, root=True)


def clean_preferences(state, targets):
    settings = deepcopy(state["settings"])

    def retained(ids):
        return [ident for ident in ids if ident not in targets]

    for prefs in settings.get("assetBooks", {}).values():
        for key in ("accountOrder", "archivedAccounts"):
            if key in prefs:
                prefs[key] = retained(prefs[key])
        for groups in (prefs.get("folders", {}), *prefs.get("rowOrder", {}).values()):
            for name, order in groups.items():
                groups[name] = retained(order)
    result = {"settings": settings}
    if "accountPresentationGroups" in state:
        result["accountPresentationGroups"] = [
            clean for members in state["accountPresentationGroups"]
            if len(clean := retained(members)) >= 2
        ]
    return result


def has_native_creation(ledger, accounts, events):
    return (ledger.command_set.filter(action="account", result__id__in=accounts).exists()
            or ledger.command_set.filter(action__in=("transfer", "correct"), result__id__in=events).exists())


def baseline_required(ledger):
    from .historical import ACTION as baseline

    require(ledger.command_set.filter(key=baseline, action=baseline).exists(), "缺少历史导入基线")


def amend(ledger, payload):
    state, book = ledger.state, payload["book"]
    require(any(b["id"] == book for b in state["books"]), "历史转账账本无效")
    existing = {a["id"]: a for a in state["accounts"]}
    source_counts = Counter(str(a.get("source_id")) for a in state["accounts"] if a.get("source_id") is not None)
    targets = {}
    for item in payload["accounts"]:
        row = existing.get(item["id"], {})
        require(canonical(row.get("source_id")) == canonical(item["sourceId"])
                and source_counts[str(item["sourceId"])] == 1
                and row.get("currency") == item["currency"] and row.get("included") is False
                and row.get("assetBook") in (None, book) and row.get("kind") == "钱包"
                and not row.get("placeholder") and bool(row.get("importedBadge")), "历史替代账户原值不符")
        targets[item["id"]] = row
    mapped = {e["id"]: e for e in payload["events"]}
    require(not has_native_creation(ledger, list(targets), list(mapped)), "不能改写原生或已更正的流水")
    events = []
    matched = set()
    totals = Counter()
    source_counts = Counter(str(i) for e in state["events"] for i in e.get("historical", {}).get("source_ids", ()))
    for row in state["events"]:
        item = mapped.get(row["id"])
        if item is None:
            events.append(row)
            continue
        require(row["id"] not in matched and row["book"] == book and row["kind"] in ("transfer", "metadata")
                and "missingTransferSide" not in row and not any(k in row for k in ("rule", "plan", "mortgage", "revisions"))
                and row["expense"] == row["income"] == 0 and not any(row.get(k) for k in ("fee", "discount")),
                "历史转账类型或状态不符")
        historical = row.get("historical", {})
        require(type(historical.get("source_type")) is int and historical["source_type"] == 4
                and canonical(historical.get("source_ids")) == canonical(item["sourceIds"])
                and all(source_counts[str(i)] == 1 for i in item["sourceIds"])
                and canonical(row["postings"]) == canonical(item["postings"]), "历史转账来源或原分录不符")
        removed, retained = legacy_legs(item)
        gone, drop_delta = removed
        real, real_delta = retained
        require(gone in targets and real not in targets and real in existing
                and not existing[real].get("placeholder") and existing[real].get("assetBook") in (None, book)
                and existing[real]["currency"] == targets[gone]["currency"] == row["currency"],
                "历史转账端点、方向或币种不符")
        if row["kind"] == "metadata":
            require(real_delta == drop_delta == 0, "仅支持零记账历史分期创建头")
        else:
            require(drop_delta == -real_delta and (real_delta > 0 if item["missing"] == "out" else real_delta < 0),
                    "历史转账原额或方向不符")
        totals[gone] += drop_delta
        matched.add(row["id"])
        events.append({**row, "postings": [retained.copy()], "missingTransferSide": item["missing"]})
    require(matched == mapped.keys() and totals.keys() == targets.keys()
            and all(row["balance"] == totals[i] for i, row in targets.items()), "历史转账引用集合或替代账户余额不符")
    result = {**state, **clean_preferences(state, targets), "events": events,
              "accounts": [row for row in state["accounts"] if row["id"] not in targets]}
    reject_references(result, targets)
    return result


def counts(payload):
    return {key: len(payload[key]) for key in COUNTS}


def checked_prior(ledger, prior):
    require(prior.action == ACTION, "历史转账命令冲突")
    payload = verify(ledger, prior.payload)
    validate_payload(payload)
    return payload


def matches_current(state, payload):
    accounts = {a["id"] for a in state["accounts"]}
    if accounts.intersection(a["id"] for a in payload["accounts"]):
        return False
    rows = {e["id"]: e for e in state["events"]}
    for item in payload["events"]:
        _, posting = legacy_legs(item)
        row = rows.get(item["id"], {})
        if (row.get("book") != payload["book"] or row.get("missingTransferSide") != item["missing"]
                or row.get("postings") != [posting] or posting[0] not in accounts
                or row.get("historical", {}).get("source_ids") != item["sourceIds"]):
            return False
    try:
        reject_references(state, {a["id"] for a in payload["accounts"]})
    except ValueError:
        return False
    return True


def append(ledger, payload, envelope, *, dry_run=False):
    validate_payload(payload)
    baseline_required(ledger)
    prior = ledger.command_set.filter(key=ACTION).first()
    if prior:
        require(canonical(checked_prior(ledger, prior)) == canonical(payload), "历史转账批次冲突")
        require(matches_current(ledger.state, payload), "已修正的历史转账状态不符，请先读回核对")
        return {"status": "unchanged", **counts(payload)} if dry_run else prior.result
    state = amend(ledger, payload)
    if dry_run:
        return {"status": "validated", **counts(payload)}
    ledger.state = state
    ledger.save(update_fields=["state"])
    result = counts(payload)
    ledger.command_set.create(key=ACTION, action=ACTION, payload=envelope, result=result)
    return result


@transaction.atomic
def preview(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    return append(locked, unpack(entry), None, dry_run=True)


@transaction.atomic
def record(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    payload = unpack(entry)
    validate_payload(payload)
    return append(locked, payload, {"amendment": payload, "signature": seal(locked, payload)})


@transaction.atomic
def replay(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    envelope = unpack(entry)
    require(not locked.command_set.filter(key=ACTION).exists(), "历史转账命令重复回放")
    return append(locked, verify(locked, envelope), envelope)


def read(ledger):
    prior = ledger.command_set.filter(key=ACTION).select_related("ledger__owner").first()
    if prior is None:
        return {"status": "missing"}
    payload = checked_prior(prior.ledger, prior)
    status = "valid" if matches_current(prior.ledger.state, payload) else "stale"
    return {"status": status, **counts(payload)}
