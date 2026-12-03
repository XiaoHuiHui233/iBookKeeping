"""Journaled presentation changes to explicitly identified imported accounts."""
import json
import re
from collections import Counter
from functools import cache
from pathlib import Path

ACTION = "legacy-account-view-v1"
CREDIT_ACTION = "legacy-credit-class-v1"
LOGO_ACTION = "legacy-account-logo-v1"
LOGO_KEY_PREFIX = LOGO_ACTION + ":"
GENERATED_NOTE = "iCost历史流水迁移；期初余额未提供，显示余额不代表实际余额。"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def amend(state, payload):
    check(isinstance(payload, dict) and payload.keys() == {"version", "changes", "groups"}
          and type(payload["version"]) is int and payload["version"] == 1
          and isinstance(payload["changes"], list) and isinstance(payload["groups"], list),
          "账户展示批次无效")
    accounts = {a["id"]: a for a in state["accounts"]}
    updated = {}
    for change in payload["changes"]:
        check(isinstance(change, dict) and change.keys() == {"id", "before", "after"},
              "账户展示变更无效")
        ident, before, after = change["id"], change["before"], change["after"]
        check(type(ident) is int and ident in accounts and ident not in updated, "账户编号无效")
        row = accounts[ident]
        check(row.get("source_id") not in (None, "") and "importedBadge" not in row,
              "历史账户标记不符")
        check(isinstance(before, dict) and before.keys() == {"name", "note"}
              and all(isinstance(v, str) and row.get(k) == v for k, v in before.items()),
              "历史账户原值不符")
        check(isinstance(after, dict) and after.keys() in (before.keys(), before.keys() | {"badge"})
              and isinstance(after["name"], str) and after["name"].strip()
              and after["name"] in (before["name"], before["name"].removesuffix(f" [{row['currency']}]"))
              and len(after["name"]) <= 120 and isinstance(after["note"], str)
              and (after["note"] == before["note"] or
                   before["note"] == GENERATED_NOTE and after["note"] == ""), "账户名称或备注无效")
        replacement = dict(row, name=after["name"], note=after["note"])
        if "badge" in after:
            badge = after["badge"]
            check(isinstance(badge, dict) and badge.keys() == {"type", "label"}
                  and badge["type"] in ("bank", "preset") and isinstance(badge["label"], str)
                  and badge["label"].strip() == badge["label"] and 0 < len(badge["label"]) <= 120,
                  "历史账户图标无效")
            replacement["importedBadge"] = badge.copy()
        updated[ident] = replacement

    used = set()
    groups = payload["groups"]
    for group in groups:
        check(isinstance(group, list) and len(group) >= 2, "账户展示分组无效")
        currencies = set()
        for ident in group:
            check(type(ident) is int and ident in updated and ident not in used, "账户分组成员无效")
            row = updated[ident]
            first = updated[group[0]]
            check(all(row.get(k) == first.get(k) for k in ("name", "kind", "assetBook"))
                  and row["currency"] not in currencies, "账户分组不匹配")
            used.add(ident)
            currencies.add(row["currency"])
    result = dict(state)
    if groups:
        check("accountPresentationGroups" not in state, "已有历史账户分组")
        result["accountPresentationGroups"] = [group.copy() for group in groups]
    if updated:
        result["accounts"] = [updated.get(row["id"], row) for row in state["accounts"]]
    return result


def amend_credit(state, payload):
    # This is an explicit correction by import identity, not a rule for
    # interpreting untyped accounts, nor a change to their accounting kind.
    check(type(payload) is dict and payload.keys() == {"version", "book", "accounts"}
          and type(payload["version"]) is int and payload["version"] == 1
          and type(payload["book"]) is int and type(payload["accounts"]) is list and payload["accounts"],
          "历史信用分类批次无效")
    book = payload["book"]
    check(any(row["id"] == book for row in state["books"]), "账本无效")
    accounts = {row["id"]: row for row in state["accounts"]}
    mortgages = {row["liability"] for row in state.get("mortgages", [])}
    corrected = set()
    for item in payload["accounts"]:
        check(type(item) is dict and item.keys() == {"id", "sourceId", "kind"}
              and type(item["id"]) is int and item["id"] not in corrected
              and type(item["sourceId"]) is str and item["sourceId"].strip()
              and item["kind"] in ("借入", "借出"), "历史信用账户标识无效")
        ident = item["id"]
        row = accounts.get(ident)
        check(row is not None and row.get("source_id") == item["sourceId"]
              and sum(a.get("source_id") == item["sourceId"] for a in accounts.values()) == 1
              and row.get("kind") == item["kind"] and row.get("assetBook") in (None, book)
              and row.get("subtype") in (None, "") and "legacyCredit" not in row
              and not row.get("placeholder") and ident not in mortgages, "历史信用账户原值不符")
        corrected.add(ident)
    return {**state, "accounts": [dict(a, legacyCredit=True) if a["id"] in corrected else a
                                  for a in state["accounts"]]}


@cache
def catalog_logo_ids():
    ui = Path(__file__).resolve().parents[1] / "ui"
    banks, presets, crops = (json.loads((ui / f).read_text(encoding="utf-8")) for f in
                             ("accountLogoSources.json", "presetLogoSources.json", "accountLogoCrops.json"))
    return frozenset(logo["id"] for logo in [*banks, *presets, *crops["bank"].values(), *crops["preset"].values()])


def amend_logo(state, payload):
    if type(payload) is not dict or payload.keys() != {"version", "book", "changes"}:
        raise ValueError("历史账户图标批次无效")
    book, version, changes = payload["book"], payload["version"], payload["changes"]
    if type(book) is not int or type(version) is not int or version != 1 or type(changes) is not list or not changes:
        raise ValueError("历史账户图标批次无效")
    check(any(b["id"] == book for b in state["books"]), "账本无效")
    rows = state["accounts"]
    by_id = {row["id"]: row for row in rows}
    source_counts = Counter(row.get("source_id") for row in rows)
    updated = {}
    allowed = catalog_logo_ids()
    for item in changes:
        check(type(item) is dict and item.keys() == {"id", "sourceId", "currency", "before", "after"}
              and type(item["id"]) is int and item["id"] not in updated
              and type(item["sourceId"]) is str and item["sourceId"].strip()
              and type(item["currency"]) is str, "历史账户图标标识无效")
        before, after = item["before"], item["after"]
        check((before is None or type(before) is str)
              and (after is None or type(after) is str and after in allowed)
              and before != after, "历史账户图标无效")
        row = by_id.get(item["id"])
        if row is None:
            raise ValueError("历史账户图标原值不符")
        check(row.get("source_id") == item["sourceId"]
              and source_counts[item["sourceId"]] == 1
              and row["currency"] == item["currency"] and row.get("assetBook") in (None, book)
              and not row.get("placeholder") and row.get("presentationLogo") == before,
              "历史账户图标原值不符")
        new = row.copy()
        if after is None:
            new.pop("presentationLogo", None)
        else:
            new["presentationLogo"] = after
        updated[item["id"]] = new
    return {**state, "accounts": [updated.get(row["id"], row) for row in rows]}


def record(ledger, entry):
    from django.db import transaction
    from .historical import ACTION as baseline
    from .models import Ledger
    from .service import require

    action, key = entry["action"], entry["key"]
    require(isinstance(key, str) and (
        action in (ACTION, CREDIT_ACTION) and action == key
        or action == LOGO_ACTION and re.fullmatch(LOGO_KEY_PREFIX + r"[0-9a-f]{32}", key)
    ), "历史账户命令无效")
    payload = entry["payload"]
    with transaction.atomic():
        locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
        commands = locked.command_set
        require(commands.filter(key=baseline, action=baseline).exists(), "缺少历史账户基线")
        prior = commands.filter(key=key).first()
        if prior:
            require(prior.action == action and json.dumps(prior.payload, sort_keys=True)
                    == json.dumps(payload, sort_keys=True), "历史账户批次冲突")
            return prior.result
        project, entries = {
            ACTION: (amend, "changes"), CREDIT_ACTION: (amend_credit, "accounts"),
            LOGO_ACTION: (amend_logo, "changes"),
        }[action]
        state = project(locked.state, payload)
        if state != locked.state:
            locked.state = state
            locked.save(update_fields=["state"])
        result = {"count": len(payload[entries])}
        commands.create(key=key, action=action, payload=payload, result=result)
        return result
