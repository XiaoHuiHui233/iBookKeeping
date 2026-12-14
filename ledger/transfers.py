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
