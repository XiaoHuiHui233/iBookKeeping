from datetime import date
from decimal import Decimal, InvalidOperation

from .currency_catalog import CODES, configure, converted_minor, resolve
from .service import require, supported_currency


def valid_rate(value):
    try:
        rate = Decimal(str(value))
        require(
            rate.is_finite()
            and 0 < rate <= 10000000000
            and rate.as_tuple().exponent >= -10,
            "汇率不在有效范围",
        )
    except InvalidOperation as exc:
        raise ValueError("汇率无效") from exc
    return rate


def set_rate(s, p):
    source, target = p["currency"], p["target"]
    require(source in CODES and target in CODES, "币种无效")
    require(source != target, "请选择不同币种")
    rate = valid_rate(p["rate"])
    if "precision" in p:
        configure(s, {"precision": p["precision"]})
    day = date.fromisoformat(p["date"]).isoformat()
    s["settings"].setdefault("rates", {}).setdefault(source + "/" + target, {})[day] = (
        str(rate)
    )
    if "CNY" in (source, target):
        code = target if source == "CNY" else source
        observation = s["settings"].get("referenceRates", {}).get(code, {}).get(day)
        if observation:
            observation["overridePair"] = source + "/" + target
    return {}


def converted_balances(s, accounts, balances, target, day, *, fixed=None):
    """Value each account at the same recorded quote and cutoff as asset totals."""
    supported_currency(target)
    date.fromisoformat(day)
    quotes = {}
    result = {}
    for account in accounts:
        ident, source = account["id"], account["currency"]
        if fixed is not None and ident in fixed:
            result[ident] = fixed[ident]
            continue
        amount = balances.get(ident, 0)
        if amount and source != target:
            if source not in quotes:
                quotes[source] = resolve(s, source, target, day)
            quote = quotes[source]
            amount = converted_minor(amount, quote["rate"], target) if quote else None
        result[ident] = amount
    return result


def value_accounts(s, target, day, ids=None, balances=None):
    from .historical_loan_plan import balance_projection

    accounts = {
        a["id"]: a
        for a in s["accounts"]
        if a["included"] and (not ids or a["id"] in ids)
    }
    if balances is None:
        balances = {i: 0 for i in accounts}
        for e in s["events"]:
            if e["date"] <= day:
                for ident, delta in e["postings"]:
                    if ident in accounts:
                        balances[ident] += delta
    values = {**balances, **balance_projection(s)(balances, day)}
    from .card_cny import stock_projection
    cards = stock_projection(s, [b["id"] for b in s.get("books", ())]) if target == "CNY" else None
    return summarize_balances(s, accounts.values(), values, target, day, cards=cards)


def summarize_balances(s, accounts, balances, target, day, *, convert=True, cards=None):
    if not convert:
        accounts = [account for account in accounts if account["currency"] == target]
        return valuation_totals(accounts, {a["id"]: balances.get(a["id"], 0) for a in accounts}, target, day)
    fixed = cards(day, {a["id"]: a for a in accounts}) if cards and target == "CNY" else None
    amounts = converted_balances(s, accounts, balances, target, day, fixed=fixed)
    return valuation_totals(accounts, amounts, target, day)


def valuation_totals(accounts, converted, target, day):
    """Summarize the included account set chosen by the caller."""
    missing = set()
    assets = debt = 0
    for a in accounts:
        n = converted[a["id"]]
        if n is None:
            missing.add(a["currency"])
            continue
        assets += max(0, n)
        debt -= min(0, n)
    return {
        "date": day,
        "currency": target,
        "missing": sorted(missing),
        "assets": None if missing else assets,
        "debt": None if missing else debt,
        "net": None if missing else assets - debt,
    }
