from .service import event, lookup, money, replaying, require


def expense_details(s, p, a, gross, discount, fee, **evidence):
    require(discount <= gross, "优惠不能超过原价")
    net = gross - discount + fee
    return event(
        s,
        p,
        "expense",
        [[a["id"], -net]] if a else [],
        expense=net,
        **evidence,
        gross=gross,
        discount=discount,
        fee=fee,
    )


def refund(s, p):
    require(replaying.get() or s["settings"].get("refundEnabled", True), "请先启用退款功能")
    original = lookup(s["events"], p["event"])
    require(
        original["kind"] == "expense" and p["date"] >= original["date"],
        "请选择已发生的支出",
    )
    require(
        not any(c["event"] == original["id"] for c in s["claims"]), "该支出正在报销"
    )
    received = money(p["amount"], currency=original["currency"])
    account = lookup(s["accounts"], p["account"])
    require(account["currency"] == original["currency"], "退款币种不一致")
    remaining = original["expense"] - sum(
        e.get("refunded", 0) for e in s["events"] if e.get("original") == original["id"]
    )
    require(remaining > 0, "原支出已全额退回")
    covered = min(received, remaining)
    return event(
        s,
        {
            **p,
            "book": original["book"],
            "category": original["category"],
            "tags": original["tags"],
        },
        "refund",
        [[account["id"], received]],
        expense=-covered,
        income=received - covered,
        refunded=covered,
        original=original["id"],
    )


def linked_events(s):
    from .reimbursements import linked_receipts
    reasons = {c["event"]: "流水关联报销" for c in s["claims"]}
    reasons.update((ident, "流水关联报销") for ident in linked_receipts(s))
    reasons.update(
        (e["original"], "流水关联退款") for e in s["events"] if e.get("original")
    )
    for plan in s["installments"]:
        reasons[plan.get("params", {}).get("event")] = "流水关联分期"
        reasons.update((term.get("posted"), "流水关联分期") for term in plan["rows"])
    for card in s.get("historicalInstallments", {}).get("cards", []):
        reasons.update((link["event"], "流水关联历史分期") for link in card["links"])
    for plan in s["savings"]:
        reasons.update((c.get("event"), "流水关联存钱计划") for c in plan["checks"])
    for rule in s["rules"]:
        reasons.update((i, "流水关联周期规则") for i in rule.get("history", []))
    for plan in s.get("mortgages", []):
        reasons.update((i.get("event"), "流水关联房贷") for i in plan["history"])
    return reasons


def edit_block_reason(row, linked):
    if "benefitOf" in row:
        return "优惠收入仅可通过原账单的优惠修改或撤销"
    for field, reason in (
        ("rule", "流水关联周期规则"),
        ("plan", "流水关联分期"),
        ("mortgage", "流水关联房贷"),
    ):
        if field in row:
            return reason
    if row["id"] in linked:
        return linked[row["id"]]
    if row["kind"] not in ("expense", "income", "transfer", "repayment"):
        return "该流水类型不支持更正或删除"
    return ""


def protected_events(owner):
    from .models import Receipt

    return set(
        Receipt.objects.filter(ledger__owner=owner).values_list("event", flat=True)
    )


def latest_adjustments(s):
    # An adjustment records an absolute balance against all earlier postings.
    adjusted = {}
    for row in s["events"]:
        if row["kind"] == "adjust":
            for account, _ in row["postings"]:
                adjusted[account] = max(adjusted.get(account, 0), row["id"])
    return adjusted


def after_adjustments(row, adjusted):
    return all(row["id"] > adjusted.get(account, 0) for account, _ in row["postings"])


def delete_block_reason(row, edit_reason, protected, adjusted):
    if edit_reason:
        return edit_reason
    if row["id"] in protected:
        return "流水关联附件"
    if not after_adjustments(row, adjusted):
        return "后续已有余额调整，请保留原流水"
    return ""


def reversible_batches(s, linked, protected, adjusted):
    """Only new native batches carry the exact amount to reopen on every claim."""
    groups = {}
    claims = {c["id"]: c for c in s["claims"]}
    for row in s["events"]:
        if row["kind"] == "receipt" and "settlementBatch" in row:
            groups.setdefault(row["settlementBatch"], []).append(row)
    safe = {}
    for batch, rows in groups.items():
        for row in rows:
            claim = claims.get(row.get("claim"))
            if (not claim or row["id"] not in claim.get("settlements", [])
                    or row["id"] in linked or row["id"] in protected
                    or not after_adjustments(row, adjusted)):
                break
        else:
            safe[batch] = rows
    return safe


def delete_entry(s, p, protected=()):
    row = lookup(s["events"], p["id"])
    require(row.get("version", 1) == p["version"], "流水已更改，请重新打开")
    if "settlementBatch" in row:
        batches = reversible_batches(s, linked_events(s), protected, latest_adjustments(s))
        batch = batches.get(row["settlementBatch"])
        require(batch, "批次有关联或后续余额调整，无法撤销")
        for receipt in batch:
            claim = lookup(s["claims"], receipt["claim"])
            claim["remaining"] += receipt["settledMinor"]
            claim["settlements"].remove(receipt["id"])
            if "status" in claim:
                claim["status"] = "pending"
            for ident, delta in receipt["postings"]:
                lookup(s["accounts"], ident)["balance"] -= delta
            s["events"].remove(receipt)
        return row
    reason = delete_block_reason(
        row, edit_block_reason(row, linked_events(s)), protected, latest_adjustments(s)
    )
    require(not reason, reason)
    if "cardRepayment" in row:
        check_bill_version(s, row, p)
        from .asset_preferences import archived_account_ids
        require(not set(row["cardRepayment"]["members"]).intersection(archived_account_ids(s, row["book"])), "归档整卡只读")
    if "transferBenefit" in row:
        from .transfer_benefits import linked_income, revoke
        check_bill_version(s, row, p)
        revoke(s, row, linked_income(s, row))
    for ident, delta in row["postings"]:
        lookup(s["accounts"], ident)["balance"] -= delta
    s["events"].remove(row)
    return row


def check_bill_version(s, row, p):
    require(type(p.get("book")) is int and p["book"] == row["book"], "流水不属于当前账本")
    require(type(p.get("version")) is int and p["version"] == row.get("version", 1), "流水已更改，请重新打开")
    from .asset_preferences import archived_account_ids
    archived = archived_account_ids(s, row["book"])
    require(not any(ident in archived for ident, _ in row["postings"]), "账户已归档，流水只读")


def has_accounting_revisions(row):
    """Old/untyped revisions are still treated as edits by source projections."""
    return any(previous.get("billFlagRevision") is not True for previous in row.get("revisions", ()))


def set_bill_flag(s, p, *, category_path=None):
    from .categories import event_path, preserve_category_path

    require(p.keys() == {"book", "id", "owner", "version", "flag", "value"}
            and type(p.get("id")) is int and p.get("flag") in ("excludeStats", "excludeBudget")
            and type(p.get("value")) is bool, "流水标记无效")
    row = lookup(s["events"], p["id"])
    check_bill_version(s, row, p)
    reason = edit_block_reason(row, linked_events(s))
    require(not reason, reason)
    flag, value = p["flag"], p["value"]
    require(row.get(flag, False) is not value, "流水标记未变更")
    previous = {k: v for k, v in row.items() if k != "revisions"}
    if category_path is not None:
        require(row.get("historical") and category_path == event_path(s, row), "流水标记原分类路径已变化")
        previous["billFlagRevision"] = True
        row.update(preserve_category_path(row, category_path))
    row.update({flag: value, "version": p["version"] + 1, "revisions": row.get("revisions", []) + [previous]})
    if "transferBenefit" in row:
        from .transfer_benefits import sync_metadata
        sync_metadata(s, row)
    return row


def correct(s, p):
    from datetime import time
    from .categories import event_path
    from .service import ordinary

    old = lookup(s["events"], p["id"])
    require(old.get("version", 1) == p["version"], "流水已更改，请重新打开")
    reason = edit_block_reason(old, linked_events(s))
    require(not reason, reason)
    if old["kind"] == "transfer":
        require(type(p["book"]) is int and p["book"] == old["book"], "不能移动原流水")
    require("cardRepayment" not in old, "整卡还款请撤销后重新入账")
    base = old
    if "transferBenefit" in old:
        check_bill_version(s, old, p)
        if old["transferBenefit"]["mode"] == "instant":
            # Never preserve a previously netted debit and then apply the rebate twice.
            base = {**old, "postings": [[old["postings"][0][0], -old["gross"] - old.get("fee", 0)], old["postings"][1]]}
    for ident, delta in old["postings"]:
        lookup(s["accounts"], ident)["balance"] -= delta
    replacement = ordinary(
        s,
        old["kind"],
        p,
        previous=base,
        retained_category=(p["book"], p.get("category"))
        == (old["book"], event_path(s, old)),
    )
    if "time" in p:
        replacement["time"] = time.fromisoformat(p["time"]).isoformat(
            timespec="seconds" if len(p["time"]) > 5 else "minutes"
        )
    s["events"].pop()
    previous = {k: v for k, v in old.items() if k != "revisions"}
    old.pop("preservedCategoryPath", None)
    if old["kind"] in ("transfer", "repayment") and not (old.get("missingTransferSide") and old.get("historical")):
        old.pop("category", None)
        old.pop("categoryPath", None)
    if old["kind"] == "transfer":
        for field in ("gross", "fee", "missingTransferSide"):
            old.pop(field, None)
    old.pop("rateTarget", None)
    old.pop("confirmedRate", None)
    old.update(
        replacement,
        id=previous["id"],
        version=p["version"] + 1,
        revisions=old.get("revisions", []) + [previous],
    )
    if "transferBenefit" in old:
        from .transfer_benefits import correct_transfer
        correct_transfer(s, old)
    return old
