"""Transfer presentation uses account types and the direction of the posting."""
LIQUID = ("银行", "钱包")
TRANSFER_TITLES = {
    **{kind: {"信贷": "还款", "借入": "还款", "房贷": "还款", "借出": "借出"} for kind in LIQUID},
    **{kind: dict.fromkeys(LIQUID, label) for kind, label in
       (("借入", "借入"), ("房贷", "放款"), ("借出", "收回借款"))},
}


def without_category(row):
    return {k: v for k, v in row.items() if k not in ("category", "categoryPath")}


def endpoints(event):
    """Return (out, in) posting slots, not null entries in postings."""
    legs = event["postings"]
    if len(legs) == 1:
        if event.get("missingTransferSide") == "out":
            return None, legs[0]
        if event.get("missingTransferSide") == "in":
            return legs[0], None
    if event["kind"] in ("transfer", "repayment") and len(legs) == 2:
        return legs[0], legs[1]
    return None, None


def transfer_principal(event):
    if event["kind"] not in ("transfer", "repayment"):
        return None
    if "gross" in event:
        return event["gross"]
    source, target = endpoints(event)
    if source:
        return -source[1]
    if target:
        return target[1]
    return None


def account_ids(params, *, optional):
    from .service import require

    require({"account", "to"} <= params.keys(), "须明确指定转出和转入账户或选择未指定")
    source, target = params["account"], params["to"]
    require(all((optional and i is None) or (type(i) is int and i > 0) for i in (source, target)), "转账账户编号无效")
    require(source is None or source != target, "两个账户须不同")
    return source, target


def missing_side(source, target):
    if source is None:
        return "both" if target is None else "out"
    return "in" if target is None else None


def unassigned_transfer(state, params, source, target, previous=None):
    from .asset_preferences import archived_account_ids, opted_out
    from .currency_catalog import preferences
    from .service import check_precision, event, lookup, money, optional_amount, replaying, require, supported_currency

    side = missing_side(source, target)
    ident = source if source is not None else target
    book = params["book"]
    require(type(book) is int, "账本编号无效")
    require(not any(params.get(k) not in (None, "") for k in ("received", "confirmedRate", "rateTarget")),
            "未指定账户的转账不支持汇率或实收金额")
    account = lookup(state["accounts"], ident) if ident is not None else None
    currency = account["currency"] if account is not None else supported_currency(params["currency"])
    require(params.get("currency", currency) == currency, "账户币种与记账币种不符")
    if account is None and not replaying.get():
        require(currency in preferences(state)["enabled"] or (previous and previous.get("missingTransferSide") == "both"
                and previous["currency"] == currency), "请先启用该货币")
    principal = money(params["amount"])
    fee = optional_amount(params, "fee", currency)
    require(not optional_amount(params, "discount", currency), "仅支出支持优惠")
    postings = [[ident, -(principal + fee) if source is not None else principal]] if account is not None else []
    retained = bool(previous and previous.get("missingTransferSide") == side and previous["postings"] == postings
                    and previous.get("fee", 0) == fee and previous["currency"] == currency
                    and previous.get("gross", abs(postings[0][1]) if postings else None) == principal)
    if account is not None:
        require(account.get("assetBook") in (None, book) and not account.get("placeholder"), "账户不属于当前账本或不可用")
        if not retained and not replaying.get():
            require(ident not in archived_account_ids(state, book) and not opted_out(account), "账户已归档或不可记账")
    if retained and previous is not None:
        details = {key: previous[key] for key in ("gross", "fee") if key in previous}
    else:
        check_precision(principal, currency)
        details = {"gross": principal, **({"fee": fee} if fee else {})}
    return event(state, {**params, "currency": currency}, "transfer", postings, expense=fee,
                 preserve_postings=retained, missingTransferSide=side, **details)


def direction(state, source, target):
    kinds = {
        a["id"]: a.get("kind") for a in state["accounts"]
        if a["id"] in (source, target) and a.get("placeholder") is not True
    }
    return TRANSFER_TITLES.get(kinds.get(source), {}).get(kinds.get(target), "转账")


def operation_label(state, event):
    kind = event["kind"]
    legs = event.get("postings", [])
    if kind == "metadata" and event.get("historical", {}).get("source_type") == 4:
        return "历史记录"
    if kind == "principal" and len(legs) == 1 and not event.get("historical"):
        return "确认欠款" if event.get("mortgage") else None
    if kind not in ("transfer", "repayment", "principal"):
        return None
    if kind == "repayment" and event.get("cardRepayment"):
        return "还款"
    if kind == "repayment" and event.get("mortgage"):
        for mortgage in state.get("mortgages", []):
            if mortgage["id"] == event["mortgage"] and any(
                row.get("event") == event["id"] for row in mortgage["history"]
            ):
                return "还款"
    if len(legs) == 2:
        debits = [i for i, n in legs if n < 0]
        credits = [i for i, n in legs if n > 0]
        if len(debits) == len(credits) == 1:
            return direction(state, debits[0], credits[0])
    return "转账"


def display_rule(state, rule):
    params = rule.get("params", {})
    if params.get("period") == "month" and rule.get("next"):
        from .recurrence import next_date
        due = rule["next"]
        effective = next_date(params, due)
        rule = {**rule, "effectiveNext": effective}
        if effective is None and next_date({**params, "endDate": None}, due) is None:
            rule["noMatchingDate"] = True
    if params.get("operation") in ("transfer", "repayment"):
        return {**rule, "params": without_category(params),
                "operationLabel": direction(state, params.get("account"), params.get("to"))}
    return rule
