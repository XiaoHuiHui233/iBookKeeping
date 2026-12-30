from datetime import date, time, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from decimal import Decimal, InvalidOperation
from contextvars import ContextVar
from copy import deepcopy
from uuid import uuid4

from django.db import transaction
from django.utils import timezone
from .account_presentation import LOGO_KEY_PREFIX
from .models import Ledger, Command
from .transfers import without_category


# Raw legacy ledger state is compared during restore; only materialize refund
# defaults on output, and journal explicit changes through the settings action.
REFUND_DEFAULTS = {"refundEnabled": True, "showRefundReceipts": True}
TEMPLATE_DEFAULTS = {"templatesEnabled": True, "templateReturnHome": True}
FEATURE_DEFAULTS = {"multiBookEnabled": False, "savingsEnabled": True}
BILL_IMAGE_DEFAULTS = {"billImagesEnabled": True, "showBillImages": False}
OWNER_SETTING_FLAGS = ("claims", "allClaims", "showReceipts", *REFUND_DEFAULTS,
                       *TEMPLATE_DEFAULTS, *FEATURE_DEFAULTS, *BILL_IMAGE_DEFAULTS)
SETTING_FLAGS = ("recurring", *OWNER_SETTING_FLAGS)


def validate_time_preferences(data, user=None):
    if user is not None:
        require(type(data.get("owner")) is int and data["owner"] == user.pk, "登录账户已切换")
    prefs = data["timePreferences"]
    require(data.keys() <= {"owner", "timePreferences"} and type(prefs) is dict and prefs
            and prefs.keys() <= {"billTime", "hour24", "weekStart", "monthStart"}, "时间设置无效")
    for key, value in prefs.items():
        if key in ("billTime", "hour24"):
            require(type(value) is bool, "账单时间开关无效")
        elif key == "weekStart":
            require(type(value) is int and value in (0, 1), "周开始日无效")
        else:
            require(type(value) is int and 1 <= value <= 31, "月开始日无效")


def validate_location_settings(data, user=None):
    if user is not None:
        require(type(data.get("owner")) is int and data["owner"] == user.pk, "登录账户已切换")
    prefs = data.get("location")
    require(data.keys() <= {"owner", "location"} and type(prefs) is dict and prefs
            and prefs.keys() <= {"enabled", "auto", "display"}
            and all(type(value) is bool for value in prefs.values()), "记账位置设置无效")


def initial():
    return dict(
        seq=0,
        books=[],
        accounts=[],
        events=[],
        rules=[],
        installments=[],
        claims=[],
        savings=[],
        mortgages=[],
        settings=dict(
            recurring=True,
            claims=True,
            showReceipts=True,
            allClaims=True,
            budgets={},
            categories=["餐饮", "交通", "工资", "其他"],
            tags=[],
        ),
    )


def require(condition, message):
    if not condition:
        raise ValueError(message)


def supported_currency(code):
    from .currency_catalog import CODES, QUOTE_ONLY
    require(code in CODES and code not in QUOTE_ONLY, "不支持的币种")
    return code


# Replay retains the precision accepted by the original command.
replaying = ContextVar("replaying", default=False)


def currency_quantum(code):
    from .currency_catalog import WHOLE
    return 100 if code in WHOLE else 1


def check_precision(n, code):
    if not replaying.get():
        require(n % currency_quantum(code) == 0, f"{code} 金额须为整数")
    return n


def money(value, signed=False, *, currency=None):
    from re import fullmatch

    require(
        fullmatch(r"[+-]?(?:[0-9]{1,12}(?:\.[0-9]{0,2})?|\.[0-9]{1,2})", str(value)),
        "金额格式无效，最多两位小数",
    )
    try:
        n = Decimal(str(value)) * 100
        require(
            n.is_finite()
            and abs(n) < 10**14
            and n == n.to_integral_value()
            and (signed or n > 0),
            "金额须为有效金额，最多两位小数",
        )
        return check_precision(int(n), currency)
    except InvalidOperation as exc:
        raise ValueError("金额无效") from exc


def lookup(items, ident):
    for item in items:
        if item["id"] == ident:
            return item
    raise ValueError("记录不存在")


def add(s, group, **fields):
    s["seq"] += 1
    obj = dict(id=s["seq"], **fields)
    s[group].append(obj)
    return obj


def event(s, p, kind, postings, expense=0, income=0, *, preserve_postings=False, **extra):
    book = lookup(s["books"], p["book"])
    # This is the common write boundary, including rules, refunds and plans.
    # apply() locks the ledger before reading its current archive preferences.
    if postings and not replaying.get() and not preserve_postings:
        from .asset_preferences import archived_account_ids
        archived = archived_account_ids(s, book["id"])
        require(not any(ident in archived for ident, _ in postings), "账户已归档，不可新增记账")
    day = date.fromisoformat(p["date"]).isoformat()
    localtime = time.fromisoformat(p.get("time", "00:00")).isoformat(timespec="minutes")
    zone = p.get("timezone", "Asia/Shanghai")
    try:
        ZoneInfo(zone)
    except ZoneInfoNotFoundError as exc:
        raise ValueError("未知时区") from exc
    category_free = kind in ("transfer", "repayment") or (kind == "principal" and len(postings) == 2)
    tags = p.get("tags", [])
    require(
        isinstance(tags, list) and all(isinstance(t, str) for t in tags), "标签无效"
    )
    require(
        (category_free or isinstance(p.get("category", ""), str)) and isinstance(p.get("note", ""), str),
        "分类或备注无效",
    )
    location = p.get("location")
    if location is not None:
        require(
            -90 <= location["lat"] <= 90
            and -180 <= location["lng"] <= 180
            and location["system"] in ("WGS84", "GCJ02", "BD09", "GCJ-02", "BD-09")
            and isinstance(location.get("label", ""), str),
            "位置无效",
        )
    flags = {k: p[k] for k in ("excludeBudget", "excludeStats") if k in p}
    require(all(type(v) is bool for v in flags.values()), "标记无效")
    changes = p.get("tagChanges", {})
    require(isinstance(changes, dict) and all(isinstance(t, str) and t.strip() and type(v) is bool
            for t, v in changes.items()), "标签无效")
    for tag, selected in changes.items():
        catalog = s["settings"].setdefault("tags", [])
        if selected and tag not in catalog:
            catalog.append(tag)
        elif not selected and tag in catalog:
            catalog.remove(tag)
    for ident, delta in postings:
        account = lookup(s["accounts"], ident)
        require(account.get("assetBook") in (None, book["id"]), "账户不属于当前账本")
        account["balance"] += delta
    return add(
        s,
        "events",
        book=book["id"],
        date=day,
        time=localtime,
        timezone=zone,
        kind=kind,
        postings=postings,
        expense=expense,
        income=income,
        currency=lookup(s["accounts"], postings[0][0])["currency"] if postings else supported_currency(p["currency"]),
        **({} if category_free else {"category": p.get("category") or "其他"}),
        note=p.get("note", ""),
        tags=p.get("tags", []),
        location=location,
        **flags,
        **extra,
    )


def optional_amount(p, field, currency):
    value = p.get(field, "")
    if value == "":
        return 0
    require(isinstance(value, str), "金额须为十进制字符串")
    amount = money(value, True, currency=currency)
    require(amount >= 0, "优惠或手续费不能为负")
    return amount


def validate_statement_payment(state, payload, target, received):
    from re import fullmatch
    from .asset_preferences import book_state, settings_for
    from .credit import asset_display, at_date
    from .credit_accounts import credit_profile

    selection = payload["assetBillRepayment"]
    book = payload["book"]
    prefs = settings_for(state, book)
    today = timezone.now().astimezone(ZoneInfo("Asia/Shanghai")).date().isoformat()
    require(type(selection) is dict and selection.keys() == {"month", "current"}
            and isinstance(selection["month"], str) and fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", selection["month"])
            and type(selection["current"]) is bool and payload["date"] == today
            and prefs["enabled"] and prefs["repayment"] and credit_profile(target, state.get("mortgages", ())) == "revolving",
            "账单或还款权限已改变，请重新打开账单")
    # This is part of the normal locked write, not a separate client-side
    # preview. Recompute what is still due before accepting the actual credit leg.
    view = asset_display(at_date(book_state(state, book), today), target["id"], book, today)
    current = view.get("currentBill")
    if selection["current"]:
        require(current and current["month"] == selection["month"], "当前账单已改变，请重新打开账单")
        maximum = current["remaining"]
    else:
        maximum = next((row["remaining"] for issue, row in view["statements"].items()
                        if issue <= today and issue[:7] == selection["month"]), None)
    require(type(maximum) is int and 0 < received <= min(maximum, view["debt"]), "还款不能超过该账单剩余应还")


def ordinary(s, action, p, *, retained_category=False, previous=None):
    if action in ("transfer", "repayment"):
        from .transfers import account_ids, unassigned_transfer

        source, target = account_ids(p, optional=action == "transfer")
        if source is None or target is None:
            return unassigned_transfer(s, p, source, target, previous)
        if previous and previous.get("missingTransferSide"):
            # Replacing an optional transfer with a two-leg transfer is a new
            # accounting shape, not a retained reversal or FX pair.
            previous = None
    if action in ("expense", "income") and not retained_category:
        from .categories import validate_new_path
        validate_new_path(s, p["book"], action, p.get("category") or "其他")
    unassigned = action in ("expense", "income") and "account" in p and p["account"] is None
    a = None if unassigned else lookup(s["accounts"], p["account"])
    currency = a["currency"] if a else supported_currency(p["currency"])
    legs = previous["postings"] if previous else []
    # Preserve the direction of an existing reversed posting in the editor.
    signed = bool(legs) and (previous["income"] < 0 if action == "income" else legs[0][1] > 0)
    n = money(p["amount"], currency=currency, signed=signed or (previous is not None and (not legs or not legs[0][1])))
    discount = optional_amount(p, "discount", currency)
    require(action == "expense" or not discount, "仅支出支持优惠")
    # Expense fees predate the string-only transfer fee API.
    fee = money(p.get("fee") or "0", True, currency=currency) if action == "expense" else optional_amount(p, "fee", currency)
    require(fee >= 0, "手续费不能为负")
    require(action in ("expense", "transfer") or not fee, "该类型不支持手续费")
    from .currency_catalog import posting_evidence
    evidence = posting_evidence(s, action, p, previous, currency, n)
    if previous:
        # Imported postings can be asymmetric or signed. Metadata-only changes
        # must retain the original legs and accounting totals exactly.
        original_amount = previous.get(
            "gross", previous["income"] if action == "income" else previous["expense"] if not legs else -legs[0][1]
        )
        same_source = ((a["id"] if a else None) == (legs[0][0] if legs else None) and n == original_amount
                       and discount == previous.get("discount", 0)
                       and fee == previous.get("fee", 0))
        same_destination = True
        if action in ("transfer", "repayment"):
            same_destination = p["to"] == legs[1][0] and (
                lookup(s["accounts"], p["to"])["currency"] == a["currency"]
                or money(p["received"], signed=True, currency=lookup(s["accounts"], p["to"])["currency"]) == legs[1][1]
            )
        if same_source and same_destination:
            details = {k: previous[k] for k in ("gross", "discount", "fee") if k in previous}
            return event(s, p, action, legs, previous["expense"], previous["income"],
                         preserve_postings=True, **details, **evidence)
    require(n != 0 and (n > 0 or signed), "金额须为有效金额")
    if action in ("transfer", "repayment"):
        b = lookup(s["accounts"], p["to"])
        require(a != b, "两个账户须不同")
        dest = n if a["currency"] == b["currency"] else money(
            p["received"], currency=b["currency"], signed=len(legs) == 2 and legs[1][1] <= 0
        )
        if (len(legs) == 2 and a["currency"] == b["currency"]
                and [a["id"], b["id"]] == [leg[0] for leg in legs]
                and n == previous.get("gross", -legs[0][1])):
            dest = legs[1][1]
        if "assetBillRepayment" in p and not replaying.get():
            validate_statement_payment(s, p, b, dest)
        details = {"gross": n, "fee": fee} if fee else {}
        postings = [[a["id"], -(n + fee)], [b["id"], dest]]
        return event(s, p, action, postings, expense=fee, **details, **evidence)
    if action == "expense":
        from .entries import expense_details

        return expense_details(s, p, a, n, discount, fee, **evidence)
    require(action == "income", "未知收支类型")
    return event(s, p, action, [[a["id"], n]] if a else [], income=n, **evidence)


def apply_account_limit(account, value):
    require(value is None or type(value) is str, "额度格式无效")
    if value is None:
        account.pop("limit", None)
        return
    amount = money(value, True, currency=account["currency"])
    require(amount >= 0, "额度不能为负")
    account["limit"] = amount


def validate_loan_stage_terms(value, currency):
    from .credit_accounts import iso_date, month_day
    from .historical_loan_plan import DIGEST, rate
    keys = {"stageKey", "loanPrincipal", "loanRate", "repaymentMethod", "loanTotalPeriods", "firstRepaymentDate"}
    require(type(value) is dict and value.keys() <= keys and isinstance(value.get("stageKey"), str)
            and DIGEST.fullmatch(value["stageKey"]), "贷款阶段设置无效")
    if "loanPrincipal" in value:
        require(type(value["loanPrincipal"]) is str and money(value["loanPrincipal"], currency=currency) > 0, "贷款本金无效")
    if "loanRate" in value:
        rate(value["loanRate"])
    if "repaymentMethod" in value:
        require(value["repaymentMethod"] in ("等额本息", "等额本金"), "贷款还款方式无效")
    count = value.get("loanTotalPeriods")
    if "loanTotalPeriods" in value:
        require(type(count) is int and 1 <= count <= 600, "总期数须在 1 至 600 之间")
    if "firstRepaymentDate" in value:
        first = iso_date(value["firstRepaymentDate"])
        if count is not None:
            month_day(first, count - 1, first.day)


def apply_account_display(account, p, mortgages=()):
    if "accountDisplay" not in p:
        return
    value = p["accountDisplay"]
    require(type(value) is dict and type(value.get("version")) is int and value["version"] == 1,
            "账户展示参数版本无效")
    from .credit_accounts import credit_profile, iso_date, month_day

    profile = credit_profile(account, mortgages)
    allowed = {"version"}
    if account["kind"] in ("借入", "借出"):
        allowed.add("icon")
    if account.get("subtype") in ("信用卡", "储蓄卡", "贷记卡"):
        allowed.add("bank")
    if (account["kind"] == "银行" and account.get("subtype") == "储蓄卡") or profile in ("revolving", "loan"):
        allowed.add("selectable")
    if account["kind"] == "信贷":  # keep old command journals replayable
        allowed.update(("statementDay", "repaymentDay", "reminderTime"))
    if account.get("subtype") == "贷款" or profile == "loan":
        allowed.update(("loanRate", "repaymentMethod", "loanTerm"))
    if profile in ("revolving", "loan"):
        allowed.update(("repaymentReminder", "repaymentReminderMode", "reminderTime"))
    if profile == "revolving":
        allowed.update(("statementMode", "statementDay", "repaymentMode", "repaymentDay",
                        "repaymentOffsetDays", "statementIncludesDay"))
    if profile == "loan":
        allowed.update(("loanPrincipal", "loanTotalPeriods", "loanPaidPeriods", "firstRepaymentDate", "loanStageTerms"))
    require(value.keys() <= allowed, "账户展示参数无效")
    statement_mode = value.get("statementMode", "fixed")
    repayment_mode = value.get("repaymentMode", "fixed")
    require(statement_mode in ("fixed", "monthEnd") and repayment_mode in ("fixed", "afterStatement"), "账单或还款模式无效")
    require(statement_mode != "monthEnd" or "statementDay" not in value, "月末账单不能同时设置固定日")
    if repayment_mode == "afterStatement":
        require("repaymentDay" not in value and "repaymentOffsetDays" in value and
                (statement_mode == "monthEnd" or "statementDay" in value), "按账单日还款须明确账单日及间隔")
    else:
        require("repaymentOffsetDays" not in value, "固定还款日不能同时设置间隔")
    first = None
    for key, item in value.items():
        if key in ("statementDay", "repaymentDay"):
            require(type(item) is int and 1 <= item <= 31, "日期无效")
        elif key in ("statementMode", "repaymentMode"):
            continue  # checked together above
        elif key in ("statementIncludesDay", "repaymentReminder"):
            require(type(item) is bool, "开关值无效")
        elif key == "repaymentReminderMode":
            require(item in ("off", "threeAndDue", "sevenAndDue"), "还款提醒模式无效")
        elif key == "repaymentOffsetDays":
            require(type(item) is int and 0 <= item <= 366, "账单后间隔须在 0 至 366 天之间")
        elif key == "loanPrincipal":
            require(type(item) is str, "贷款本金格式无效")
            money(item, currency=account["currency"])
        elif key == "loanStageTerms":
            validate_loan_stage_terms(item, account["currency"])
        elif key == "loanTotalPeriods":
            require(type(item) is int and 1 <= item <= 600, "总期数须在 1 至 600 之间")
        elif key == "loanPaidPeriods":
            require(type(item) is int and 0 <= item <= 600, "已还期数无效")
        elif key == "firstRepaymentDate":
            first = iso_date(item)
        elif key == "selectable":
            require(item is False, "记账选择参数无效")
        elif key == "icon":
            require(item in ("transfer", "cash", "wallet", "receipt"), "账户图标无效")
        elif key == "reminderTime":
            require(isinstance(item, str) and len(item) == 5 and item[2] == ":"
                    and item[:2].isascii() and item[:2].isdigit() and int(item[:2]) < 24
                    and item[3:].isascii() and item[3:].isdigit() and int(item[3:]) < 60, "提醒时间无效")
        elif key != "version":
            require(isinstance(item, str) and item.strip() and len(item) <= 120, "账户资料无效")
    count = value.get("loanTotalPeriods")
    paid = value.get("loanPaidPeriods")
    if paid is not None:
        require(type(count) is int and type(paid) is int and paid <= count, "已还期数不能超过总期数")
    if first and type(count) is int:
        month_day(first, count - 1, first.day)  # validate the final supported calendar date
    account["accountDisplay"] = dict(value)


def validate_account_edit(p):
    """A form edit can update metadata and an absolute balance in one receipt."""
    required = {"editVersion", "owner", "book", "id", "name", "note", "included"}
    require(required <= p.keys() <= required | {"assetBook", "accountDisplay", "balanceAdjustment", "visible", "limit"}
            and all(type(p[k]) is int for k in ("editVersion", "owner", "book", "id"))
            and p["editVersion"] == 1 and type(p["included"]) is bool
            and isinstance(p["name"], str) and 0 < len(p["name"].strip()) <= 120
            and isinstance(p["note"], str)
            and ("visible" not in p or type(p["visible"]) is bool), "账户资料格式无效")
    if "balanceAdjustment" not in p:
        return None
    fields = p["balanceAdjustment"]
    require(type(fields) is dict and fields.keys() == {"currency", "amount", "expectedBalance", "date", "time", "throughToday"},
            "余额调整格式无效")
    native = dict(fields, adjustVersion=1, assetScope=True, owner=p["owner"], book=p["book"], account=p["id"], asEntry=False)
    from .balance_adjustments import validate_payload
    validate_payload(native)
    return native


def mutate(s, action, p, *, protected=(), native_opening=None, stamp=None, manual_claim=False, strict_currency=False, bill_flag_category_path=None):
    if action == "assetPreferences":
        from .asset_preferences import update
        return update(s, p, native_opening=native_opening, protected=protected)
    from .transaction_templates import ACTIONS, change as template_change
    if action in ACTIONS:
        return template_change(s, action, p)
    from .tags import SELECTION_ACTIONS, color_version, has_selection, validate_selection as validate_tags
    if action in SELECTION_ACTIONS or (action == "installment" and color_version.get() and has_selection(p)):
        book = p.get("book")
        if action == "editRule" and book is None:
            book = lookup(s["rules"], p["id"])["params"]["book"]
        if "tagVersion" in p or str(book) in s.get("tagBooks", {}) or color_version.get() and has_selection(p):
            validate_tags(s, action, p, book)
    if action == "tag":
        from .tags import change
        return change(s, p)
    if action == "categoryMerge":
        from .category_files import merge
        return merge(s, p, confirm=True)
    if action == "category":
        from .categories import change
        return change(s, p)
    if not replaying.get():
        from .currency_catalog import validate_selection as validate_currency
        validate_currency(s, action, p, strict_currency)
    if action in ("account", "book"):
        name = p["name"].strip()
        require(0 < len(name) <= 120, "请填写名称")
        if action == "book":
            return add(s, "books", name=name)
        c = supported_currency(p.get("currency", "CNY"))
        a = add(
            s,
            "accounts",
            name=name,
            currency=c,
            balance=0,
            kind=p.get("kind", "钱包"),
            included=p.get("included", True),
            visible=p.get("visible", True),
            note=p.get("note", ""),
        )
        if "subtype" in p:
            require(isinstance(p["subtype"], str) and 0 < len(p["subtype"]) <= 120, "账户类型无效")
            a["subtype"] = p["subtype"]
        apply_account_display(a, p)
        if p.get("assetBook") is not None:
            from .asset_preferences import settings_for
            prefs = settings_for(s, p["book"])
            require(prefs["enabled"] and prefs["assignBook"] and type(p["assetBook"]) is int, "账户归属账本无效")
            a["assetBook"] = lookup(s["books"], p["assetBook"])["id"]
            p = {**p, "book": a["assetBook"]}
        if a["kind"] == "信贷" and p.get("limit") not in (None, ""):
            a["limit"] = money(p["limit"], True, currency=c)
            require(a["limit"] >= 0, "额度不能为负")
        event(s, p, "opening", [[a["id"], money(p.get("amount", "0"), True, currency=c)]])
        return a
    if action in ("expense", "income", "transfer", "repayment", "correct", "advance") and not replaying.get():
        from .asset_preferences import validate_selection
        validate_selection(s, action, p)
        if "assetGroupEntry" in p:
            from .credit_groups import validate_group_entry
            validate_group_entry(s, action, p)
        if "assetBillRepayment" in p:
            require(action == "transfer" and "assetGroupEntry" not in p
                    and type(p.get("account")) is int and type(p.get("to")) is int, "仅单币信用账户支持本期还款")
    if action in ("income", "expense", "transfer", "repayment"):
        entry = ordinary(s, action, p)
        if manual_claim:
            from .plans import pending_claim
            pending_claim(s, entry)
        return entry
    if action == "linkHistoricalClaims":
        from .reimbursement_history import link
        return link(s, p)
    if action == "settleBatch":
        from .reimbursements import settle_batch
        return settle_batch(s, p)
    if action in ("deleteEntry", "refund") and "book" in p and not replaying.get():
        ident = p["event"] if action == "refund" else p["id"]
        require(lookup(s["events"], ident)["book"] == p["book"], "流水不属于当前账本")
    if action == "repayCreditGroup":
        from .card_cny import repay
        return repay(s, p)
    if action == "setTransferBenefit":
        from .transfer_benefits import change
        return change(s, p)
    if action == "setBillFlag":
        from .entries import set_bill_flag
        return set_bill_flag(s, p, category_path=bill_flag_category_path)
    if action == "deleteEntry":
        from .entries import delete_entry
        return delete_entry(s, p, protected)
    if action in ("correct", "refund"):
        from .entries import correct, refund

        return (correct if action == "correct" else refund)(s, p)
    if action == "editCreditGroup":
        from .credit_groups import edit_configuration
        return edit_configuration(s, p)
    if action == "editAccount":
        a = lookup(s["accounts"], p["id"])
        from .asset_preferences import archived_account_ids, edit_assignment
        if "editVersion" in p:
            adjustment = validate_account_edit(p)
            lookup(s["books"], p["book"])
            require(not a.get("placeholder"), "账户不可用")
            if a.get("presentationLogo") and "accountDisplay" in p:
                require(isinstance(p["accountDisplay"], dict) and
                        p["accountDisplay"].get("bank") == a.get("accountDisplay", {}).get("bank"), "历史机构已锁定")
            edit_assignment(s, a, p)
            mortgages = s.get("mortgages", ())
            if "limit" in p:
                from .credit_accounts import credit_profile
                require(credit_profile(a, mortgages) == "revolving", "仅循环信用账户可修改总额度")
                apply_account_limit(a, p["limit"])
            apply_account_display(a, p, mortgages)
            archived = a["id"] in archived_account_ids(s, p["book"])
            if adjustment is not None:
                require(not archived, "已归档账户不能调整余额")
                from .balance_adjustments import adjust
                adjust(s, adjustment)
            if "visible" in p:
                require(not archived, "已归档账户不能切换显示状态")
                a["visible"] = p["visible"]
            a.update(name=p["name"].strip(), note=p["note"], included=p["included"])
            return a
        edit_assignment(s, a, p)
        if "accountDisplay" in p:
            require(type(p.get("book")) is int, "账本无效")
            lookup(s["books"], p["book"])
        apply_account_display(a, p, s.get("mortgages", ()))
        require(p["name"].strip(), "请填写名称")
        a.update(
            name=p["name"],
            note=p.get("note", ""),
            visible=p["visible"],
            included=p["included"],
        )
        return a
    if action == "currencyPrefs":
        from .currency_catalog import configure
        return configure(s, p)
    if action == "marketRates":
        from .currency_catalog import store_market
        return store_market(s, p)
    if action == "exchangeRate":
        from .valuation import set_rate

        return set_rate(s, p)
    if action == "adjust":
        if "adjustVersion" in p:
            from .balance_adjustments import adjust
            return adjust(s, p)
        if p.get("assetScope") is True:
            from .asset_preferences import book_state
            account = lookup(book_state(s, p["book"])["accounts"], p["account"])
            delta = money(p["amount"], True, currency=account["currency"]) - account["balance"]
            return event(s, p, "adjust", [[account["id"], delta]])
        a = lookup(s["accounts"], p["account"])
        return event(
            s, p, "adjust", [[a["id"], money(p["amount"], True, currency=a["currency"]) - a["balance"]]]
        )
    from .plans import workflow

    return workflow(s, action, p, stamp)


def snapshot(user):
    row = Ledger.objects.filter(owner=user).first()
    return row.state if row and row.state else initial()


DEFAULT_BOOK = "默认账本"


def locked_ledger(user):
    ledger, _ = Ledger.objects.get_or_create(owner=user)
    return Ledger.objects.select_for_update().get(pk=ledger.pk)


def has_ledger_files(ledger):
    return ledger.receipt_set.exists() or hasattr(ledger, "historyarchive")


@transaction.atomic
def load_books(user):
    # Existing owners take a read-only path. Recheck empty state under the
    # same row lock used by writes and restore.
    state = snapshot(user)
    if state != initial():
        return state
    ledger = locked_ledger(user)
    state = ledger.state or initial()
    if state == initial() and not ledger.command_set.exists() and not has_ledger_files(ledger):
        key = str(uuid4())
        result = apply(user, "book", {"name": DEFAULT_BOOK}, key)
        ledger.command_set.filter(key=key).update(result={**result, "automaticDefault": True})
        ledger.refresh_from_db()
        state = ledger.state
    return state


def amendment_handlers():
    from . import (account_presentation, credit_display, historical_internal_tags, historical_loan_plan, historical_opening, historical_recurring_stats,
                   import_note_amendment, manual_root_amendment, root_amendment, transfer_endpoints)
    return {account_presentation.CREDIT_ACTION: account_presentation.record,
            account_presentation.LOGO_ACTION: account_presentation.record,
            transfer_endpoints.ACTION: transfer_endpoints.replay,
            historical_internal_tags.ACTION: historical_internal_tags.replay,
            historical_opening.ACTION: historical_opening.replay,
            historical_recurring_stats.ACTION: historical_recurring_stats.replay,
            **{module.ACTION: module.record for module in
               (account_presentation, credit_display, historical_loan_plan, import_note_amendment, manual_root_amendment, root_amendment)}}


@transaction.atomic
def apply(user, action, p, key, *, executed_at=None, replay=False, calendar_version=None, manual_claim=False, history_proof=None, strict_currency=False, internal_archived_savings=False, tag_color_version=None, portable_tags=False, bill_flag_category_path=None, card_locks=None):
    from .installments import ACTIONS as installment_actions
    from .historical_installments import RESUME
    from .tags import COLOR_VERSION, color_version, uses_color_version
    require(tag_color_version is None or (replay and type(tag_color_version) is int
            and tag_color_version == COLOR_VERSION and uses_color_version(action, p)), "标签配色日志版本无效")
    require(bill_flag_category_path is None or (replay and action == "setBillFlag" and type(bill_flag_category_path) is str),
            "流水标记分类证据无效")
    from .card_cny import validate_repayment, before_write, freeze
    require(card_locks is None or (replay and type(card_locks) is dict), "整卡金额只读")
    require(not {"cardCny", "cardRepayment", "cardLocks"}.intersection(p), "整卡金额只读")
    if action == "repayCreditGroup":
        validate_repayment(p, user.pk, replay)
    if action == "setTransferBenefit":
        from .transfer_benefits import validate_request
        validate_request(p, user.pk, replay)
    require(not {"transferBenefit", "benefitOf", "canSetTransferBenefit"}.intersection(p), "优惠关联字段只读")
    if portable_tags:
        p = {k: v for k, v in p.items() if k != "tagVersion"}
    require("missingTransferSide" not in p, "缺失转账端点仅限历史修正")
    if action == "adjust" and "adjustVersion" in p:
        from .balance_adjustments import validate_payload
        validate_payload(p)
        require(replay or p["owner"] == user.pk, "登录账户已切换")
    if action == "editAccount" and "editVersion" in p:
        validate_account_edit(p)
        require(replay or p["owner"] == user.pk, "登录账户已切换")
    if action == "editCreditGroup":
        require(type(p.get("owner")) is int and (replay or p["owner"] == user.pk), "登录账户已切换")
    if action == "importArchivedSavings":
        require(internal_archived_savings is True or replay is True, "历史存钱计划仅限内部导入")
    if action in ("account", "editAccount") and "accountDisplay" in p and not replay:
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
    if action == RESUME:
        from .historical import OWNER
        require(user.get_username() == OWNER, "历史分期授权不符")
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
    if action in installment_actions and not replay:
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
    from .historical_installments import ACTION as historical_installments_action
    require(action != historical_installments_action and key != historical_installments_action,
            "历史分期仅限内部导入")
    reserved = amendment_handlers()
    from .credit_display import KEY_PREFIX as credit_display_prefix
    from .historical_internal_tags import KEY_PREFIX as internal_tags_prefix
    from .historical_loan_plan import KEY_PREFIX as loan_plan_prefix
    from .historical_opening import KEY_PREFIX as opening_prefix
    from .historical_recurring_stats import KEY_PREFIX as recurring_stats_prefix
    require(action not in reserved and key not in reserved and
            not (isinstance(key, str) and key.startswith((LOGO_KEY_PREFIX, credit_display_prefix, internal_tags_prefix, loan_plan_prefix, opening_prefix, recurring_stats_prefix))),
            "Reserved amendment command")
    require(isinstance(key, str) and 0 < len(key) <= 128, "缺少请求编号")
    ledger = locked_ledger(user)
    s = ledger.state or initial()
    if action in ("deleteEntry", "deleteRule") and not replay:
        require(p.get("owner") == user.pk, "登录账户已切换")
    if not replay and (action == "setBillFlag" or action == "claim" and "version" in p):
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
        require(type(p.get("book")) is int and type(p.get("version")) is int, "账本或流水版本无效")
    if action == "setBillFlag":
        # Validate boolean and integer types before idempotency comparison.
        require(type(p.get("id")) is int and type(p.get("value")) is bool, "流水标记无效")
    if action in ("category", "rule", "editRule", "pause", "resume") and "owner" in p and not replay:
        require(p["owner"] == user.pk, "登录账户已切换")
    # Python compares 0/1 equal to False/True during idempotency checks.
    if action in ("rule", "editRule") and not replay and "reimbursable" in p:
        require(type(p["reimbursable"]) is bool, "是否报销须为开关值")
    if action in ("tag", "categoryMerge", "manageBudget", "assetPreferences", "currencyPrefs", "marketRates", "editArchivedSaving") and not replay:
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
    if action in ("claim", "settle", "settings", "expense", "rule", "editRule") and not replay and "owner" in p:
        require(type(p["owner"]) is int and p["owner"] == user.pk, "登录账户已切换")
    if action in ("claim", "settle") and not replay:
        for field in (("event",) if action == "claim" else ("id", "account")):
            require(type(p.get(field)) is int, "编号无效")
        require("book" not in p or type(p["book"]) is int, "账本编号无效")
        require("close" not in p or type(p["close"]) is bool, "开关值无效")
    if action in ("income", "transfer", "repayment", "correct") and not replay and "reimbursable" in p:
        require(p["reimbursable"] is False, "仅新支出可标记报销")
    if action == "expense" and not replay and "reimbursable" in p:
        require(type(p["reimbursable"]) is bool, "是否报销须为开关值")
        manual_claim = p["reimbursable"]
    if manual_claim:
        require(action == "expense" and p.get("reimbursable") is True, "无效报销支出")
        require(type(p["book"]) is int and (p["account"] is None or type(p["account"]) is int), "编号无效")
        if not replay:
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
        if p.get("account") is not None and "currency" in p:
            require(lookup(s["accounts"], p["account"])["currency"] == p["currency"], "币种不符")
    if action == "settings" and "timePreferences" in p:
        validate_time_preferences(p, None if replay else user)
    if action == "settings" and "location" in p:
        validate_location_settings(p, None if replay else user)
    if action == "settings" and not replay:
        if "statistics" in p:
            from .statistics import validate
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            validate(p["statistics"])
        for flag in SETTING_FLAGS:
            require(flag not in p or type(p[flag]) is bool, "开关值无效")
    if action == "settleBatch":
        from .reimbursements import validate_batch
        validate_batch(p)
        require(replay or p["owner"] == user.pk, "登录账户已切换")
    from .transaction_templates import ACTIONS
    if not replay and (action in ACTIONS or action == "settings" and TEMPLATE_DEFAULTS.keys() & p.keys()):
        require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
    prior = Command.objects.filter(ledger=ledger, key=key).first()
    if action == "editInstallment" and not replay and (not prior or prior.action != action):
        action = "renameInstallment"
    if action == "linkHistoricalClaims":
        from .historical import digest
        from .reimbursement_history import approved_replay, proof
        from django.utils.crypto import constant_time_compare
        if prior:
            require(not replay and prior.action == action and digest(prior.payload) == digest(p), "重复历史命令")
            return prior.result
        expected = proof(user, s, key, p)
        if replay and not (isinstance(history_proof, str) and constant_time_compare(expected, history_proof)):
            require(approved_replay(ledger, s, key, p), "历史报销签名或批准批次不符")
    if prior and (action in ("assetPreferences", "editArchivedSaving", "importArchivedSavings", "editCreditGroup", RESUME) or action in installment_actions):
        import json
        require(prior.action == action and json.dumps(prior.payload, sort_keys=True) == json.dumps(p, sort_keys=True),
                "请求编号已用于不同操作")
    if prior and action in ACTIONS:
        from .historical import digest
        require(prior.action == action and digest(prior.payload) == digest(p), "请求编号已用于不同操作")
        return prior.result
    if prior and action == "repayCreditGroup":
        # Owner is a live request guard, not the destination identity of an
        # imported journal. Only the current user's own ledger was locked.
        require(prior.action == action and {**prior.payload, "owner": p["owner"]} == p, "请求编号已用于不同操作")
        return prior.result
    if prior and (prior.action, prior.payload) == (action, p):
        if "cardLocks" in prior.result:
            return {k: v for k, v in prior.result.items() if k != "cardLocks"}
        if action == "setBillFlag":
            require(not replay or prior.result.get("billFlagCategoryPath") == bill_flag_category_path, "流水标记分类证据冲突")
            return {"id": prior.result["id"]}
        return prior.result
    # Older edit commands omit the operation.
    transfer = action in ("transfer", "repayment")
    if action == "rule":
        transfer = p.get("operation") in ("transfer", "repayment")
    elif action == "correct":
        transfer = lookup(s["events"], p["id"])["kind"] in ("transfer", "repayment")
    elif action == "editRule":
        old_op = lookup(s["rules"], p["id"])["params"]["operation"]
        op = old_op if replay and not executed_at else p.get("operation", old_op)
        transfer = op in ("transfer", "repayment")
    data = without_category(p) if transfer else p
    if action == "category" and not replay:
        # Relative moves in older journals used a list that included system rows.
        data = {**p, "catalogVersion": 2}
    if prior:
        stored = without_category(prior.payload) if transfer else prior.payload
        if portable_tags:
            stored = {k: v for k, v in stored.items() if k != "tagVersion"}
        if action == prior.action == "expense" and not prior.result.get("manualClaim") and "reimbursable" not in p:
            stored = {k: v for k, v in stored.items() if k != "reimbursable"}
        require((prior.action, stored) == (action, data), "请求编号已用于不同操作")
        return prior.result
    if action == "setBillFlag" and not replay:
        from .categories import event_path
        row = lookup(s["events"], p["id"])
        if row.get("historical"):
            bill_flag_category_path = event_path(s, row)
    from .entries import protected_events
    protected = protected_events(user) if action == "deleteEntry" else ()
    native_opening = None
    changes = data.get("changes") if action == "assetPreferences" else None
    organize = changes.get("organize") if type(changes) is dict else None
    if type(organize) is dict and organize.get("operation") in ("delete", "deleteVisible") and type(organize.get("account")) is int:
        ident = organize["account"]
        # An opening is only eligible if that id was created by our native
        # journal. The owner ledger is locked before checking its attachments.
        if Command.objects.filter(ledger=ledger, action="account", result__id=ident).exists():
            from .extras.models import HistoryItem
            native_opening = ident + 1
            protected = protected_events(user)
            if HistoryItem.objects.filter(archive__ledger=ledger, event=native_opening).exists():
                protected.add(native_opening)
    stamp = datetime.fromisoformat(executed_at) if executed_at else None
    timestamp_schedule = action in ("editRule", "resume") or (action == "rule" and p.get("backfill") is False)
    if (timestamp_schedule or action == RESUME) and not replay:
        stamp = timezone.now()
    from .recurrence import legacy_month_days
    calendar_action = action in ("rule", "editRule", "resume", "alignRuleDate") or (
        action == "tick" and p.get("group") == "rules")
    require(calendar_version is None or calendar_version == 2 and calendar_action, "周期日历版本无效")
    legacy = replay and calendar_version is None
    seq, prior_basis = s["seq"], before_write(s, action, data)
    calendar_token = legacy_month_days.set(legacy)
    token = replaying.set(replay)
    tag_token = color_version.set((tag_color_version or 0) if replay else COLOR_VERSION)
    try:
        if action == "importArchivedSavings":
            from .plans import import_archived_savings
            ids = import_archived_savings(s, data)
            obj = {"id": ids[0]}
        elif action == "rebuildInstallment":
            from .installment_rebuild import process
            obj = process(ledger, data, replay=replay)
        elif action == RESUME:
            from .historical_installments import resume, authorization
            obj = resume(s, data, stamp)
            proof = authorization(obj, key, data, stamp, replay, history_proof)
        else:
            obj = mutate(s, action, deepcopy(data), protected=protected, native_opening=native_opening, stamp=stamp,
                         manual_claim=manual_claim, strict_currency=strict_currency, bill_flag_category_path=bill_flag_category_path)
    finally:
        color_version.reset(tag_token)
        replaying.reset(token)
        legacy_month_days.reset(calendar_token)
    result = {"id": obj.get("id", 0)}
    if action in ("editAccount", "assetPreferences") and s.get("accountPresentationGroups"):
        from .card_cny import validate_payment_targets
        validate_payment_targets(s)
    frozen = freeze(s, seq, prior_basis, replay, card_locks)
    if action == "editCreditGroup":
        result["revision"] = obj["revision"]
    if tag_color_version is not None or not replay and uses_color_version(action, data):
        result["tagColorVersion"] = COLOR_VERSION
    if action == "importArchivedSavings":
        result["ids"] = ids
    if calendar_action and not legacy:
        result["calendarVersion"] = 2
    if action == "rebuildInstallment":
        from .installment_rebuild import digest
        if not replay:
            result["journalEvidence"] = obj["journalEvidence"]
        result.update(generation=lookup(s["installments"], obj["id"])["generation"],
                      generated=[[e["id"], digest(e)] for e in obj["added"]])
    if action == "linkHistoricalClaims":
        result["historyProof"] = expected
    if action == RESUME:
        result.update(historyProof=proof, executedAt=stamp.isoformat())
    if manual_claim:
        result["manualClaim"] = True
    if action == "tag":
        from .tags import catalog
        result["version"] = catalog(s, data["book"])["version"]
    if action == "categoryMerge" and not obj["added"]:
        return result
    if stamp and timestamp_schedule:
        result["executedAt"] = stamp.isoformat()
    if action == "tick":
        stamp = datetime.fromisoformat(executed_at) if executed_at else timezone.now()
        require(timezone.is_aware(stamp), "实际执行时刻须包含时区")
        result["executedAt"] = stamp.isoformat()
        s["events"][-1]["executedAt"] = result["executedAt"]
        if p["group"] == "installments" and p.get("generation"):
            from .installment_rebuild import digest
            result["eventDigest"] = digest(s["events"][-1])
    ledger.state = s
    ledger.save(update_fields=["state"])
    journal_result = result if bill_flag_category_path is None else {**result, "billFlagCategoryPath": bill_flag_category_path}
    if frozen:
        journal_result = {**journal_result, "cardLocks": frozen}
    Command.objects.create(
        ledger=ledger, key=key, action=action, payload=p if replay else data, result=journal_result
    )
    return result
