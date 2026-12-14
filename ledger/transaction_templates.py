"""Journal-backed, book-scoped transaction drafts."""
from copy import deepcopy
from datetime import date

from .asset_preferences import validate_selection
from .categories import catalogs
from .currency_catalog import preferences
from .service import add, lookup, mutate, require
from .tags import catalog, color_version, validate_selection as validate_tags
from .transfers import account_ids

ACTIONS = {"saveTemplate", "deleteTemplate", "postTemplate"}
FIELDS = set("operation amount account currency category note tags location excludeBudget excludeStats "
             "fee discount reimbursable to received confirmedRate rateTarget tagVersion".split())


def entry(state, book, fields, timing):
    require(isinstance(fields, dict) and fields.keys() <= FIELDS, "未知模板字段")
    fields = fields.copy()
    op = fields["operation"]
    require(op in ("expense", "income", "transfer"), "模板类型无效")
    for name in ("amount", "currency", "fee", "discount", "received", "confirmedRate", "rateTarget"):
        require(name not in fields or isinstance(fields[name], str), "金额和币种须为字符串")
    for name in ("account", "to"):
        ident = fields.get(name)
        if ident is not None:
            require(type(ident) is int, "账户编号无效")
            account = lookup(state["accounts"], ident)
            require(not account.get("placeholder"), "账户不可用")
            if name == "account":
                require(account["currency"] == fields["currency"], "账户币种已变更")
    validate_selection(state, op, {**fields, "book": book})
    require(("confirmedRate" in fields) == ("rateTarget" in fields), "请提供完整的确认汇率")
    require(op == "expense" or "discount" not in fields, "仅支出支持优惠")
    require(op != "income" or "fee" not in fields, "收入不支持手续费")
    if color_version.get() and fields.get("tags"):
        validate_tags(state, "template", fields, book)
    elif fields.get("tags"):
        tags = catalog(state, book)
        active = {tag["name"] for tag in tags["tags"] if not tag.get("archived")}
        require(tags["enabled"] and all(name in active for name in fields["tags"]), "标签已失效，请重新选择")
    if fields["account"] is None and op != "transfer":
        require(fields["currency"] in preferences(state)["enabled"], "请先启用该货币")
    if op != "transfer":
        row = catalogs(state)[str(book)][op].get(fields["category"])
        require(row and not row["hidden"], "分类不可用，请重新选择")
        require("to" not in fields and "received" not in fields, "收支字段无效")
    else:
        source, target = account_ids(fields, optional=True)
        require("category" not in fields, "转账字段无效")
        cross = source is not None and target is not None and (
            lookup(state["accounts"], source)["currency"] != lookup(state["accounts"], target)["currency"])
        require(cross == ("received" in fields), "请核对转入币种和实收金额")
    claim = fields.get("reimbursable", False)
    require(type(claim) is bool and (not claim or op == "expense" and state["settings"].get("claims", True)), "报销不可用")
    return mutate(state, op, {**fields, **timing, "book": book}, manual_claim=claim)


def change(state, action, data):
    book = data["book"]
    require(type(book) is int, "账本编号无效")
    lookup(state["books"], book)
    rows = state.setdefault("transactionTemplates", [])
    row = None
    # Validate reusable fields through the ordinary posting rules on a disposable copy.
    validation_time = {"date": date.today().isoformat()}
    allowed = {"owner", "book", "id", "version"}
    if action != "deleteTemplate":
        allowed.add("fields")
    if action == "saveTemplate":
        allowed.add("name")
    if action == "postTemplate":
        allowed.update(("date", "time", "timezone"))
    require(data.keys() <= allowed, "未知模板参数")
    if action != "saveTemplate" or "id" in data or "version" in data:
        require(type(data.get("id")) is int and type(data.get("version")) is int, "模板编号或版本无效")
        row = lookup(rows, data["id"])
        require(row["book"] == book and row["version"] == data["version"], "模板已更新，请重新打开")
    if action == "deleteTemplate":
        rows.remove(row)
        return row
    if action == "postTemplate":
        require(state["settings"].get("templatesEnabled", True), "模板功能已关闭")
        entry(deepcopy(state), book, row["fields"], validation_time)
        timing = {k: data[k] for k in ("date", "time", "timezone") if k in data}
        event = entry(state, book, data["fields"], timing)
        event.update(templateId=row["id"], templateVersion=row["version"])
        return event
    fields = data["fields"]
    entry(deepcopy(state), book, fields, validation_time)
    if color_version.get() and fields.get("tags"):
        validate_tags(state, "template", fields.copy(), book)
    fields.pop("tagVersion", None)  # An editor lock, not a recurring journal field.
    name = data["name"]
    require(isinstance(name, str) and 0 < len(name.strip()) <= 120, "请填写模板名称")
    if row:
        row.update(name=name.strip(), fields=fields, version=row["version"] + 1)
        return row
    return add(state, "transactionTemplates", book=book, name=name.strip(), fields=fields, version=1)
