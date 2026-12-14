"""Owner-scoped ordinary transaction exchange. Preview simulates commands in memory."""

import csv
import hashlib
import io
import json
from collections import Counter
from copy import deepcopy
from datetime import date

from django.core import signing
from django.db import transaction
from django.utils.crypto import constant_time_compare

from .categories import catalogs, event_path
from .exchange import ORDINARY, export_entries, references, transaction_payload
from .models import Command, Ledger
from .service import apply, lookup, money, mutate, require, snapshot
from .tags import has_selection
from .transfers import account_ids, endpoints, transfer_principal

HEADER = ["日期", "类型", "金额", "币种", "备注"]
LABEL = {"expense": "支出", "income": "收入", "transfer": "转账", "repayment": "还款"}
FIELDS = {
    "book",
    "account",
    "currency",
    "amount",
    "owner",
    "date",
    "time",
    "timezone",
    "note",
    "tags",
    "category",
    "location",
    "excludeBudget",
    "excludeStats",
    "tagChanges",
    "fee",
    "discount",
    "confirmedRate",
    "rateTarget",
}
LIMIT = 500


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def rows_for(p, state):
    require(isinstance(p.get("text"), str), "请选择文本文件")
    require(len(p["text"].encode()) <= 1024 * 1024, "文件超过 1 MiB")
    text = p["text"].removeprefix("\ufeff")
    if p["source"] == "csv":
        lookup(state["books"], p["book"])
        account = lookup(state["accounts"], p["account"])
        reader = csv.reader(io.StringIO(text, newline=""), strict=True)
        try:
            require(next(reader, None) == HEADER, "表头不匹配，请使用 CSV 模板")
        except csv.Error as exc:
            raise ValueError("第 1 行 CSV 表头无效") from exc
        file_id = digest([p["book"], p["account"], text.replace("\r\n", "\n")])
        rows = []
        try:
            for cells in reader:
                require(len(rows) < LIMIT, "每次最多 500 行")
                issue = ""
                data = {}
                kind = ""
                if len(cells) != len(HEADER):
                    issue = "列数与模板不符"
                else:
                    day, label, amount, currency, note = cells
                    kind = {"支出": "expense", "收入": "income"}.get(label, "")
                    if not kind:
                        issue = "CSV 类型须为支出或收入"
                    elif currency != account["currency"]:
                        issue = "币种与目标账户不符"
                    data = {
                        "book": p["book"],
                        "account": p["account"],
                        "amount": amount,
                        "date": day,
                        "note": note,
                        "currency": currency,
                    }
                ordinal = len(rows) + 1
                rows.append(
                    (
                        reader.line_num,
                        {
                            "action": kind,
                            "payload": data,
                            "key": f"csv/{file_id}/{ordinal}",
                        },
                        issue,
                    )
                )
        except csv.Error as exc:
            raise ValueError(f"第 {reader.line_num} 行 CSV 无效") from exc
        return rows, None
    require(p["source"] == "json", "来源格式无效")
    try:
        doc = json.loads(text)
    except RecursionError as exc:
        raise ValueError("JSON 嵌套过深") from exc
    require(
        isinstance(doc, dict)
        and doc.get("format") in ("ibook-transactions-1", "ibook-transactions-2"),
        "请选择原生流水 JSON",
    )
    require(
        not set(doc).difference({"format", "entries", "refs"}),
        "文件含未支持的附加资料，请使用完整备份",
    )
    if doc["format"].endswith("-2"):
        refs = doc.get("refs")
        require(
            isinstance(refs, dict)
            and all(isinstance(refs.get(k), list) for k in ("books", "accounts")),
            "缺少原生文件目标资料",
        )
    rows = doc["entries"]
    require(isinstance(rows, list) and len(rows) <= LIMIT, "每次最多 500 条流水操作")
    return [(i, row, "") for i, row in enumerate(rows, 1)], doc


def simulate(user, p):
    commands = Command.objects.filter(ledger__owner=user)
    version = commands.order_by("-pk").values_list("pk", flat=True).first()
    state = snapshot(user)
    rows, doc = rows_for(p, state)
    require(rows, "文件中没有流水")
    keys = {
        row[field]
        for _, row, _ in rows
        if isinstance(row, dict)
        for field in ("key", "originalKey")
        if isinstance(row.get(field), str)
        and len(row[field]) <= 128
        and "\x00" not in row[field]
        and not any(0xD800 <= ord(c) <= 0xDFFF for c in row[field])
    }
    seen = {
        key: (action, payload, result)
        for key, action, payload, result in commands.filter(key__in=keys).values_list(
            "key", "action", "payload", "result"
        )
    }
    events, issues, batch = {}, [], []
    replayed = 0
    mappings = set()
    for number, row, issue in rows:
        try:
            require(not issue, issue)
            require(isinstance(row, dict), "流水格式无效")
            require(
                not set(row).difference({"action", "key", "payload", "originalKey", "manualClaim"}),
                "含未支持的流水字段",
            )
            serialized = json.dumps(row, ensure_ascii=False, allow_nan=False)
            serialized.encode("utf-8")
            require("\\u0000" not in serialized, "流水含无效空字符")
            action, key, data = row["action"], row["key"], row["payload"]
            require(
                isinstance(key, str)
                and 0 < len(key) <= 128
                and not key.startswith("schedule/"),
                "请求编号无效",
            )
            require(
                isinstance(data, dict) and data.get("owner", user.pk) == user.pk,
                "所属用户不匹配",
            )
            data = transaction_payload(row)
            fields = FIELDS.copy()
            kind = action
            if action == "expense" and "reimbursable" in data:
                fields.add("reimbursable")
                require(type(data["reimbursable"]) is bool, "是否报销须为开关值")
                if data["reimbursable"]:
                    require(type(data.get("owner")) is int and data["owner"] == user.pk, "所属用户不匹配")
            if action == "correct":
                require(doc and doc["format"].endswith("-2"), "更正缺少原流水")
                origin = seen.get(row["originalKey"])
                require(origin and origin[0] in ORDINARY, "缺少原流水")
                kind = origin[0]
                fields.update(("id", "version"))
                data = {**data, "id": origin[2]["id"]}
            require(kind in ORDINARY, "仅支持普通流水")
            if kind in ("transfer", "repayment"):
                fields.update(("to", "received"))
            require(
                type(data["book"]) is int
                and (data["account"] is None or type(data["account"]) is int),
                "账本或账户编号无效",
            )
            if kind in ("transfer", "repayment"):
                source, target = account_ids(data, optional=kind == "transfer")
                if source is None or target is None:
                    require(doc and doc["format"].endswith("-2"), "未指定转账端点须使用原生流水 JSON v2")
            require(not set(data).difference(fields), "含未支持的字段或拆分明细")
            refs = references(state, [row])
            if doc and doc["format"].endswith("-2"):
                require(
                    all(
                        ref in doc["refs"][group]
                        for group, values in refs.items()
                        for ref in values
                    ),
                    "账本或账户资料不匹配",
                )
            for ref in refs["accounts"]:
                require(
                    not lookup(state["accounts"], ref["id"]).get("placeholder"),
                    "目标账户为占位引用",
                )
            for group, values in refs.items():
                for ref in values:
                    mappings.add(
                        ("账本" if group == "books" else "账户")
                        + f" #{ref['id']} {ref['name']} "
                        + ref.get("currency", "")
                    )
            if data["account"] is None:
                mappings.add("未指定账户 · " + data["currency"])
            else:
                currency = lookup(state["accounts"], data["account"])["currency"]
                require(data.get("currency", currency) == currency, "币种与账户不符")
                if (
                    "received" in data
                    and data.get("to") is not None
                    and lookup(state["accounts"], data["to"])["currency"] == currency
                ):
                    require(
                        money(data["received"], True) == money(data["amount"], True),
                        "同币种到账金额不匹配",
                    )
            try:
                day = date.fromisoformat(data["date"])
            except (TypeError, ValueError) as exc:
                raise ValueError("日期无效，请使用 YYYY-MM-DD") from exc
            if p["source"] == "csv":
                require(day.isoformat() == data["date"], "日期请使用 YYYY-MM-DD")
            prior = seen.get(key)
            if prior:
                stored = transaction_payload({"action": prior[0], "payload": prior[1], **({"manualClaim": True} if prior[2].get("manualClaim") else {})})
                require((action, data) == (prior[0], stored), "请求编号已用于不同操作")
                event = lookup(state["events"], prior[2]["id"])
                replayed += 1
            else:
                # A rejected row can have reversed postings or allocated tag colors.
                trial = deepcopy(state) if action == "correct" or data.get("reimbursable") or has_selection(data) else state
                event = mutate(trial, action, deepcopy(data), manual_claim=action == "expense" and data.get("reimbursable") is True)
                state = trial
            seen[key] = (action, data, {"id": event["id"], "manualClaim": data.get("reimbursable") is True})
            events[event["id"]] = event
            batch.append((action, data, key))
        except (
            KeyError,
            TypeError,
            ValueError,
            IndexError,
            AttributeError,
            OverflowError,
        ) as exc:
            issues.append({"row": number, "message": str(exc) or "流水无效"})
    if doc and doc["format"].endswith("-2") and not issues:
        require(
            references(state, doc["entries"]) == doc["refs"],
            "文件含多余、重复或无效的账本账户引用",
        )
    totals = {}
    for event in events.values():
        total = totals.setdefault(
            event["currency"], {"count": 0, "expense": 0, "income": 0}
        )
        total["count"] += 1
        for field in ("expense", "income"):
            total[field] += event[field]
    flows = {}
    for event in events.values():
        for account_id, delta in event["postings"]:
            currency = lookup(state["accounts"], account_id)["currency"]
            flow = flows.setdefault(currency, {"credit": 0, "debit": 0})
            flow["credit" if delta > 0 else "debit"] += abs(delta)
    result = {
        "replayed": replayed,
        "flows": flows,
        "count": len(events),
        "types": Counter(e["kind"] for e in events.values()),
        "currencies": totals,
        "issues": issues,
        "mappings": sorted(mappings),
    }
    if not issues:
        result["token"] = signing.Signer(salt="bill-preview").sign(
            digest(
                [user.pk, version, result, {k: v for k, v in p.items() if k != "token"}]
            )
        )
    return result, batch


def preview(user, p):
    return simulate(user, p)[0]


@transaction.atomic
def confirm(user, p):
    require(
        Ledger.objects.select_for_update().filter(owner=user).first(), "缺少目标账本"
    )
    result, batch = simulate(user, p)
    require(
        result.get("token")
        and constant_time_compare(result["token"], p.get("token", "")),
        "预览已失效，请重新解析",
    )
    for action, data, key in batch:
        apply(user, action, data, key, portable_tags=True)
    return {"count": result["count"]}


def cell(value):
    text = str(value)
    return (
        "'" + text
        if text.startswith(("\t", "\r", "\n"))
        or text.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠"))
        else text
    )


@transaction.atomic
def filtered_export(user, p):
    Ledger.objects.select_for_update().filter(owner=user).first()
    state = snapshot(user)
    start, end = (date.fromisoformat(p[k]).isoformat() for k in ("start", "end"))
    require(start <= end, "结束日期须晚于或等于开始日期")
    for field, group in (("book", "books"), ("account", "accounts")):
        if p.get(field):
            lookup(state[group], p[field])
    require(not p.get("kind") or p["kind"] in ORDINARY, "流水类型无效")
    output = p.get("output", "csv")
    require(output in ("csv", "json"), "导出格式无效")
    events = [
        e
        for e in state["events"]
        if start <= e["date"] <= end
        and (e["kind"] in ORDINARY or output == "csv" and e.get("missingTransferSide") and e["kind"] == "metadata")
        and (not p.get("book") or e["book"] == p["book"])
        and (not p.get("kind") or ("transfer" if e["kind"] == "metadata" else e["kind"]) == p["kind"])
        and (not p.get("account") or any(a == p["account"] for a, _ in e["postings"]))
    ]
    ids = set(
        Command.objects.filter(ledger__owner=user, action__in=ORDINARY).values_list(
            "result__id", flat=True
        )
    )
    events = [e for e in events if e["id"] in ids or output == "csv" and e.get("missingTransferSide")]
    result = {"count": len(events)}
    if p.get("countOnly") is True:
        return result
    if p.get("output") == "json":
        result["file"] = export_entries(user, events)
    if p.get("output") == "csv":
        scopes = catalogs(state)
        stream = io.StringIO(newline="")
        writer = csv.writer(stream)
        writer.writerow(
            [
                "日期",
                "时间",
                "类型",
                "账本",
                "分类",
                "币种",
                "支出",
                "收入",
                "账户变动（按账户币种）",
                "备注",
                "转出账户",
                "转入账户",
                "转账本金",
            ]
        )
        for e in events:
            label = ""
            if e["kind"] in ("expense", "income"):
                rows = scopes[str(e["book"])][e["kind"]]
                path = event_path(state, e)
                row = rows.get(path)
                label = row["name"] if row else path
                if row and row["parent"]:
                    label = rows[row["parent"]]["name"] + "/" + label
            legs = []
            for ident, delta in e["postings"]:
                a = lookup(state["accounts"], ident)
                legs.append(f"{a['name']} #{ident} {delta / 100:.2f} {a['currency']}")
            source, target = endpoints(e)
            principal = transfer_principal(e)
            writer.writerow(
                [
                    e["date"],
                    e["time"],
                    LABEL.get(e["kind"], "历史记录"),
                    cell(lookup(state["books"], e["book"])["name"]),
                    cell(label),
                    e["currency"],
                    f"{e['expense'] / 100:.2f}",
                    f"{e['income'] / 100:.2f}",
                    cell(" / ".join(legs)),
                    cell(e["note"]),
                    cell(lookup(state["accounts"], source[0])["name"]) if source else "",
                    cell(lookup(state["accounts"], target[0])["name"]) if target else "",
                    f"{principal / 100:.2f}" if principal is not None else "",
                ]
            )
        result["csv"] = "\ufeff" + stream.getvalue()
    return result
