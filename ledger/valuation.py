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


def value_accounts(s, target, day, ids=None, balances=None):
    supported_currency(target)
    date.fromisoformat(day)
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
    missing = set()
    assets = debt = 0
    for ident, a in accounts.items():
        n = balances.get(ident, 0)
        if not n:
            continue
        if a["currency"] != target:
            quote = resolve(s, a["currency"], target, day)
            if not quote:
                missing.add(a["currency"])
                continue
            n = converted_minor(n, quote["rate"], target)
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
