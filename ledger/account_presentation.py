"""Journaled presentation changes to explicitly identified imported accounts."""
import json

ACTION = "legacy-account-view-v1"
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


def record(ledger, entry):
    from django.db import transaction
    from .historical import ACTION as baseline
    from .models import Ledger
    from .service import require

    require(entry["action"] == entry["key"] == ACTION, "历史账户命令无效")
    payload = entry["payload"]
    with transaction.atomic():
        locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
        commands = locked.command_set
        require(commands.filter(key=baseline, action=baseline).exists(), "缺少历史账户基线")
        prior = commands.filter(key=ACTION).first()
        if prior:
            require(prior.action == ACTION and json.dumps(prior.payload, sort_keys=True)
                    == json.dumps(payload, sort_keys=True), "历史账户批次冲突")
            return prior.result
        state = amend(locked.state, payload)
        if state != locked.state:
            locked.state = state
            locked.save(update_fields=["state"])
        result = {"count": len(payload["changes"])}
        commands.create(key=ACTION, action=ACTION, payload=payload, result=result)
        return result
