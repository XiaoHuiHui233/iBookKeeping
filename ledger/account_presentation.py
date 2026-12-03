"""Journaled presentation changes to explicitly identified imported accounts."""
import json

ACTION = "legacy-account-view-v1"
CREDIT_ACTION = "legacy-credit-class-v1"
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


def record(ledger, entry):
    from django.db import transaction
    from .historical import ACTION as baseline
    from .models import Ledger
    from .service import require

    action = entry["action"]
    require(action == entry["key"] and action in (ACTION, CREDIT_ACTION), "历史账户命令无效")
    payload = entry["payload"]
    with transaction.atomic():
        locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
        commands = locked.command_set
        require(commands.filter(key=baseline, action=baseline).exists(), "缺少历史账户基线")
        prior = commands.filter(key=action).first()
        if prior:
            require(prior.action == action and json.dumps(prior.payload, sort_keys=True)
                    == json.dumps(payload, sort_keys=True), "历史账户批次冲突")
            return prior.result
        project, entries = ((amend, "changes") if action == ACTION else (amend_credit, "accounts"))
        state = project(locked.state, payload)
        if state != locked.state:
            locked.state = state
            locked.save(update_fields=["state"])
        result = {"count": len(payload[entries])}
        commands.create(key=action, action=action, payload=payload, result=result)
        return result
