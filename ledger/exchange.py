from django.db import transaction
from .models import Command, Ledger
from .service import apply, require, snapshot, lookup

ORDINARY = ("expense", "income", "transfer", "repayment")


def transaction_payload(row):
    require(isinstance(row["payload"], dict), "流水格式无效")
    # tagVersion belongs to the source editor, not to the receiving book.
    data = {k: v for k, v in row["payload"].items() if k != "tagVersion"}
    if "manualClaim" in row:
        require(row["manualClaim"] is True and row["action"] == "expense"
                and data.get("reimbursable") is True, "报销标识无效")
    elif row["action"] == "expense" and "reimbursable" in data:
        require(type(data["reimbursable"]) is bool, "是否报销须为开关值")
        if data["reimbursable"]:
            return {k: v for k, v in data.items() if k != "reimbursable"}
    return data


def references(state, rows):
    accounts = set()
    books = set()
    for row in rows:
        p = row["payload"]
        require(type(p["book"]) is int and type(p["account"]) in (int, type(None)), "账本或账户编号无效")
        books.add(p["book"])
        if p["account"] is not None:
            accounts.add(p["account"])
        if row["action"] in ("transfer", "repayment"):
            from .transfers import account_ids

            account_ids(p, optional=row["action"] == "transfer")
        if row["action"] in ("transfer", "repayment", "correct") and p.get("to") is not None:
            require(type(p["to"]) is int and p["to"] > 0, "转入账户编号无效")
            accounts.add(p["to"])
    return dict(
        books=[
            dict(id=b, name=lookup(state["books"], b)["name"]) for b in sorted(books)
        ],
        accounts=[
            {k: lookup(state["accounts"], a)[k] for k in ("id", "name", "currency")}
            for a in sorted(accounts)
        ],
    )


@transaction.atomic
def export_entries(user, events=None):
    ledger = Ledger.objects.select_for_update().filter(owner=user).first()
    state = snapshot(user)
    active = {e["id"] for e in (state["events"] if events is None else events)}
    rows = []
    keys = {}
    for cmd in Command.objects.filter(
        ledger=ledger, action__in=(*ORDINARY, "correct")
    ).order_by("pk"):
        if cmd.result["id"] not in active:
            continue
        row = dict(action=cmd.action, key=cmd.key, payload=cmd.payload)
        if cmd.result.get("manualClaim"):
            row["manualClaim"] = True
        if cmd.action == "correct":
            # Transaction exchange only carries rows with an ordinary creation command.
            # Historical baselines and their corrections travel in the full backup.
            if cmd.payload["id"] not in keys:
                continue
            row["originalKey"] = keys[cmd.payload["id"]]
        else:
            keys[cmd.result["id"]] = cmd.key
        rows.append(row)
    return dict(
        format="ibook-transactions-2",
        entries=rows,
        refs=references(state, rows),
    )


@transaction.atomic
def import_entries(user, p):
    require(
        p["format"] in ("ibook-transactions-1", "ibook-transactions-2"),
        "流水文件格式无效",
    )
    ledger, _ = Ledger.objects.get_or_create(owner=user)
    Ledger.objects.select_for_update().get(pk=ledger.pk)
    entries = p["entries"]
    require(isinstance(entries, list), "流水列表无效")
    if p["format"] == "ibook-transactions-2":
        require(
            references(snapshot(user), entries) == p["refs"],
            "账本或账户资料不匹配，请核对名称、编号与币种",
        )
    for row in entries:
        action = row["action"]
        data = transaction_payload(row)
        if action == "correct" and p["format"] == "ibook-transactions-2":
            source = Command.objects.filter(
                ledger=ledger, key=row["originalKey"], action__in=ORDINARY
            ).first()
            require(source is not None, "缺少原流水")
            data = {**data, "id": source.result["id"]}
        else:
            require(action in ORDINARY, "仅可导入普通流水")
        if action == "transfer" and (data.get("account") is None or data.get("to") is None):
            require(p["format"].endswith("-2"), "未指定转账端点须使用原生流水 JSON v2")
        apply(user, action, data, row["key"], portable_tags=True)
    return dict(count=len(entries))
