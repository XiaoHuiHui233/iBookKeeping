"""Native transfer benefits. Only the original transfer is a command target."""
from copy import deepcopy

from .entries import after_adjustments, check_bill_version, edit_block_reason, latest_adjustments, linked_events
from .service import currency_quantum, event, lookup, money, require
from .transfers import transfer_principal


def validate_request(p, owner, replay):
    require(p.keys() == {"owner", "book", "id", "version", "mode", "account", "amount"}
            and all(type(p[k]) is int and p[k] > 0 for k in ("id", "owner", "book", "version"))
            and p["mode"] in ("instant", "credit") and type(p["amount"]) is str
            and (p["account"] is None or type(p["account"]) is int), "转账优惠参数无效")
    require(replay or owner == p["owner"], "登录账户已切换")


def eligible(state, row, adjusted):
    from .asset_preferences import archived_account_ids
    # Never reinterpret imported, split, reversed or one-sided transfers.
    return (row["kind"] == "transfer" and "historical" not in row and len(row["postings"]) == 2
            and row["postings"][0][1] <= 0 < row["postings"][1][1]
            and transfer_principal(row) > 0 and after_adjustments(row, adjusted)
            and all(i not in archived_account_ids(state, row["book"]) for i, _ in row["postings"]))


def linked_income(state, row):
    benefit = row.get("transferBenefit") or {}
    expected = benefit.get("incomeId")
    matches = [e for e in state["events"] if e.get("benefitOf") == row["id"]]
    if benefit.get("mode") != "credit":
        require(not matches and expected is None, "优惠关联异常")
        return None
    require(len(matches) == 1, "优惠流水缺失或重复")
    child = matches[0]
    require(child["id"] == expected and child["book"] == row["book"] and child["kind"] == "income"
            and child["currency"] == benefit["currency"] and child["income"] == benefit["amount"]
            and child["postings"] == [[benefit["account"], benefit["amount"]]], "优惠流水与原单不一致")
    return child


def validate_endpoints(state, row, mode, recipient, amount):
    from .asset_preferences import validate_selection
    source, target = (leg[0] for leg in row["postings"])
    require(recipient in (source, target), "请先在原单优惠中选择实际受益账户")
    validate_selection(state, "transfer", dict(book=row["book"], account=source, to=target))
    account = lookup(state["accounts"], recipient)
    require(amount > 0 and amount % currency_quantum(account["currency"]) == 0, "优惠金额或精度无效")
    if mode == "instant":
        require(recipient == source and amount <= transfer_principal(row), "立减须在付款账户且不能超过本金")
    return account


def adjust_debit(state, row, delta):
    source, debit = row["postings"][0]
    row["postings"][0] = [source, debit + delta]
    lookup(state["accounts"], source)["balance"] += delta


def revoke(state, row, child):
    benefit = row.pop("transferBenefit", None)
    if child:
        lookup(state["accounts"], benefit["account"])["balance"] -= benefit["amount"]
        state["events"].remove(child)
    elif benefit:
        adjust_debit(state, row, -benefit["amount"])
        if not row.get("fee"):
            row.pop("gross", None)


def change(state, data):
    row = lookup(state["events"], data["id"])
    check_bill_version(state, row, data)
    reason = edit_block_reason(row, linked_events(state))
    require(not reason, reason)
    require(eligible(state, row, latest_adjustments(state)), "该流水不支持转账优惠")
    n = money(data["amount"] or "0", signed=True)
    mode, recipient = data["mode"], data["account"]
    require(n >= 0, "优惠不能为负")
    child = linked_income(state, row)
    previous = deepcopy({k: v for k, v in row.items() if k != "revisions"})
    if n and mode == "credit" and child:
        # Keep the same ID and position, including when the beneficiary changes.
        account = validate_endpoints(state, row, mode, recipient, n)
        old = row["transferBenefit"]
        lookup(state["accounts"], old["account"])["balance"] -= old["amount"]
        account["balance"] += n
        child.update(postings=[[recipient, n]], income=n, currency=account["currency"],
                     version=child.get("version", 1) + 1)
    else:
        revoke(state, row, child)
        child = None
        if n:
            account = validate_endpoints(state, row, mode, recipient, n)
            if mode == "credit":
                fields = {k: row[k] for k in ("date", "time", "timezone", "book", "excludeStats", "excludeBudget") if k in row}
                child = event(state, dict(fields, category="转账优惠"), "income", [[recipient, n]],
                              income=n, benefitOf=row["id"])
                child["time"] = row["time"]
            else:
                row["gross"] = transfer_principal(row)
                adjust_debit(state, row, n)
    if n:
        row["transferBenefit"] = dict(mode=mode, amount=n, account=recipient, currency=account["currency"],
                                      incomeId=child["id"] if child else None)
    row.setdefault("revisions", []).append(previous)
    row["version"] = data["version"] + 1
    return row


def sync_metadata(state, row):
    child = linked_income(state, row)
    if child:
        for key in ("date", "time", "timezone", "excludeStats", "excludeBudget"):
            if key in row:
                child[key] = row[key]
        child["version"] = child.get("version", 1) + 1


def correct_transfer(state, row):
    require(eligible(state, row, latest_adjustments(state)), "请先核对转账账户及余额调整")
    benefit = row["transferBenefit"]
    account = validate_endpoints(state, row, benefit["mode"], benefit["account"], benefit["amount"])
    require(account["currency"] == benefit["currency"], "受益账户币种已变化")
    if benefit["mode"] == "instant":
        # ordinary() has already re-posted the full principal plus any fee.
        row["gross"] = transfer_principal(row)
        adjust_debit(state, row, benefit["amount"])
    sync_metadata(state, row)
