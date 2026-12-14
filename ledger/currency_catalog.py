"""Owner-local FX preferences, dated reference quotes and public ECB transport."""

import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, localcontext
from http.client import HTTPException, HTTPSConnection
from xml.etree import ElementTree

from .service import require

DEFAULT = ["CNY", "USD", "HKD", "EUR", "GBP", "JPY", "KRW", "TWD", "MOP"]
CODES = DEFAULT + sorted(
    {
        "AED",
        "AFN",
        "ALL",
        "AMD",
        "ANG",
        "AOA",
        "ARS",
        "AUD",
        "AWG",
        "AZN",
        "BAM",
        "BBD",
        "BDT",
        "BGN",
        "BHD",
        "BIF",
        "BMD",
        "BND",
        "BOB",
        "BRL",
        "BSD",
        "BTN",
        "BWP",
        "BYN",
        "BZD",
        "CAD",
        "CDF",
        "CHF",
        "CLP",
        "COP",
        "CRC",
        "CUP",
        "CVE",
        "CZK",
        "DJF",
        "DKK",
        "DOP",
        "DZD",
        "EGP",
        "ERN",
        "ETB",
        "FJD",
        "FKP",
        "GEL",
        "GHS",
        "GIP",
        "GMD",
        "GNF",
        "GTQ",
        "GYD",
        "HNL",
        "HTG",
        "HUF",
        "IDR",
        "ILS",
        "INR",
        "IQD",
        "IRR",
        "ISK",
        "JMD",
        "JOD",
        "KES",
        "KGS",
        "KHR",
        "KMF",
        "KPW",
        "KWD",
        "KYD",
        "KZT",
        "LAK",
        "LBP",
        "LKR",
        "LRD",
        "LSL",
        "LYD",
        "MAD",
        "MDL",
        "MGA",
        "MKD",
        "MMK",
        "MNT",
        "MRU",
        "MUR",
        "MVR",
        "MWK",
        "MXN",
        "MYR",
        "MZN",
        "NAD",
        "NGN",
        "NIO",
        "NOK",
        "NPR",
        "NZD",
        "OMR",
        "PAB",
        "PEN",
        "PGK",
        "PHP",
        "PKR",
        "PLN",
        "PYG",
        "QAR",
        "RON",
        "RSD",
        "RUB",
        "RWF",
        "SAR",
        "SBD",
        "SCR",
        "SDG",
        "SEK",
        "SGD",
        "SHP",
        "SLE",
        "SOS",
        "SRD",
        "SSP",
        "STN",
        "SYP",
        "SZL",
        "THB",
        "TJS",
        "TMT",
        "TND",
        "TOP",
        "TRY",
        "TTD",
        "TZS",
        "UAH",
        "UGX",
        "UYU",
        "UZS",
        "VES",
        "VND",
        "VUV",
        "WST",
        "XAF",
        "XCD",
        "XCG",
        "XOF",
        "XPF",
        "YER",
        "ZAR",
        "ZMW",
        "ZWG",
    }
)
QUOTE_ONLY = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]
WHOLE = [
    "BIF",
    "CLP",
    "DJF",
    "GNF",
    "ISK",
    "JPY",
    "KMF",
    "KRW",
    "PYG",
    "RWF",
    "UGX",
    "VND",
    "VUV",
    "XAF",
    "XOF",
    "XPF",
]
MODES = ["优先账户货币", "跟随账本货币", "跟随本位币", "设置默认货币"]


def preferences(s):
    return {
        "base": "CNY",
        "mode": MODES[0],
        "default": "CNY",
        "precision": 8,
        "enabled": DEFAULT,
        "order": CODES,
    } | s["settings"].get("currencyPrefs", {})


def import_reference(s, p):
    from .valuation import valid_rate

    require(set(p) == {"owner", "referenceSnapshot"} and type(p["owner"]) is int,
            "参考快照参数无效")
    snapshot = p["referenceSnapshot"]
    require(isinstance(snapshot, dict) and set(snapshot) == {"date", "rows"},
            "参考快照无效")
    day, rows = snapshot["date"], snapshot["rows"]
    require(isinstance(day, str) and date.fromisoformat(day).isoformat() == day,
            "参考日期无效")
    require(isinstance(rows, list) and 0 < len(rows) < len(CODES), "参考列表无效")
    labels = {}
    for row in rows:
        require(isinstance(row, dict) and set(row) == {"code", "rate", "custom", "name", "symbol"},
                "参考行无效")
        code, rate = row["code"], row["rate"]
        require(code in CODES and code != "CNY" and code not in labels, "参考币种无效")
        require(isinstance(rate, str) and re.fullmatch(r"[0-9]{1,11}\.[0-9]{8}", rate)
                and type(row["custom"]) is bool, "参考汇率无效")
        valid_rate(rate)
        for field, limit in (("name", 64), ("symbol", 16)):
            value = row[field]
            require(isinstance(value, str) and 0 < len(value) <= limit
                    and value == value.strip() and value.isprintable()
                    and not any(c in value for c in "<>"), "货币标签无效")
        labels[code] = {"name": row["name"], "symbol": row["symbol"]}

    prefs = preferences(s)
    histories = s["settings"].setdefault("referenceRates", {})
    for row in rows:
        histories.setdefault(row["code"], {})[day] = {
            "rate": row["rate"], "source": "custom" if row["custom"] else "reference",
        }
    s["settings"].setdefault("currencyPrefs", {}).update(
        base="CNY", mode=MODES[0], precision=8,
        order=[*labels, *(c for c in prefs["order"] if c not in labels)],
        enabled=list(dict.fromkeys([*prefs["enabled"], "CNY", *labels])),
        labels=prefs.get("labels", {}) | labels,
    )
    return {}


def configure(s, p):
    if "referenceSnapshot" in p:
        return import_reference(s, p)
    if "bookCurrency" in p:
        from .service import lookup, supported_currency

        book = lookup(s["books"], p["book"])
        code = supported_currency(p["bookCurrency"])
        require(code in preferences(s)["enabled"], "请先启用账本货币")
        s["settings"].setdefault("bookCurrencies", {})[str(book["id"])] = code
    fields = {k: v for k, v in p.items() if k in ("base", "mode", "default", "precision", "enabled", "order")}
    for key, value in fields.items():
        if key in ("base", "default"):
            require(value in CODES, "币种无效")
        elif key == "mode":
            require(value in MODES, "选择模式无效")
        elif key == "precision":
            require(type(value) is int and 6 <= value <= 10, "精度无效")
        else:
            require(
                isinstance(value, list)
                and all(c in CODES for c in value)
                and len(set(value)) == len(value),
                "货币列表无效",
            )
            if key == "order":
                require(set(value) == set(CODES), "货币顺序无效")
    s["settings"].setdefault("currencyPrefs", {}).update(fields)
    return {}


def validate_selection(s, action, p, strict_account):
    from .service import lookup

    prefs = s["settings"].get("currencyPrefs", {})
    code = p.get("currency", "CNY")
    account = p.get("account")
    enabled = prefs.get("enabled", DEFAULT)
    if action in ("account", "saving") or (
        (action in ("expense", "income") or action == "rule" and p.get("operation") != "transfer") and account is None
    ):
        require(code in enabled, "请先启用该货币")
    if action == "correct" and account is None and code not in enabled:
        require(lookup(s["events"], p["id"])["currency"] == code, "请先启用该货币")
    # Legacy internal producers used the display currency as an advisory field.
    if (
        action in ("expense", "income", "transfer", "repayment", "correct")
        and account
        and "currency" in p
        and (strict_account or "enabled" in prefs or "confirmedRate" in p)
    ):
        require(
            lookup(s["accounts"], account)["currency"] == code, "账户币种与记账币种不符"
        )


def latest(history, day):
    return max((key for key in history if key <= day), default=None)


def ratio(numerator, denominator):
    with localcontext() as context:
        context.prec = 50
        value = Decimal(numerator) / Decimal(denominator)
        return value.quantize(Decimal("1e-10"), rounding=ROUND_HALF_UP)


def converted_minor(amount, rate, target):
    from .service import currency_quantum

    quantum = currency_quantum(target)
    with localcontext() as context:
        context.prec = 50
        units = Decimal(amount) * Decimal(rate) / quantum
        return int(units.to_integral_value(rounding=ROUND_HALF_UP)) * quantum


def custom_quotes(rates, source, target, day):
    for left, right in ((source, target), (target, source)):
        pair = left + "/" + right
        history = rates.get(pair, {})
        at = latest(history, day)
        if at:
            value = Decimal(history[at]) if left == source else ratio(1, history[at])
            yield pair, {"rate": format(value, "f"), "date": at, "source": "custom"}


def newest(candidates):
    # The first candidate wins ties on date.
    return max((q for q in candidates if q), key=lambda q: q["date"], default=None)


def cross_quote(left, right):
    if left and right:
        value = ratio(left["rate"], right["rate"])
        if value:
            return {"rate": format(value, "f"), "date": min(left["date"], right["date"]),
                    "source": "derived"}


def resolve(s, source, target, day, *, cross=True):
    if source == target:
        return {"rate": "1", "source": "self", "date": None}
    settings = s["settings"]
    rates = settings.get("rates", {})
    markets = settings.get("ecbRates", {})
    references = settings.get("referenceRates", {})
    customs = dict(custom_quotes(rates, source, target, day))
    has_reference = any(latest(references.get(c, {}), day) for c in (source, target))
    if has_reference:
        market_day = max((at for at, table in markets.items() if at <= day
                          and source in table and target in table), default=None)
        market = market_quote(markets[market_day], source, target, market_day) if market_day else None
        if "CNY" in (source, target):
            code = target if source == "CNY" else source
            history = references[code]
            at = latest(history, day)
            observation = history[at]
            value = observation["rate"] if source == code else format(ratio(1, observation["rate"]), "f")
            direct = {"rate": value, "source": observation["source"], "date": at}
            override = customs.get(observation.get("overridePair"))
            selected = newest([override, *customs.values(), direct])
            if selected["source"] == "custom":
                return selected
            return newest([selected, market])
        if cross:
            left = resolve(s, source, "CNY", day, cross=False)
            right = resolve(s, target, "CNY", day, cross=False)
            derived = cross_quote(left, right)
            if market and left and right and left["source"] == right["source"] == "ECB":
                derived = None
            if customs:
                return next(iter(customs.values()))
            if derived and "custom" in (left["source"], right["source"]):
                return derived
            preferred = newest([derived, market])
            if preferred:
                return preferred
    if customs:
        return next(iter(customs.values()))
    if cross:
        # Stable pivot order also works when the owner later changes their base.
        pivots = sorted(
            {c for pair in rates for c in pair.split("/")},
            key=lambda c: (c != "CNY", c),
        )
        for pivot in pivots:
            if pivot in (source, target):
                continue
            left = resolve(s, source, pivot, day, cross=False)
            right = resolve(s, target, pivot, day, cross=False)
            if left and right and "custom" in (left["source"], right["source"]):
                derived = cross_quote(left, right)
                if derived:
                    return derived
    market_day = latest(markets, day)
    if market_day:
        return market_quote(markets[market_day], source, target, market_day)
    return None


def market_quote(table, source, target, at):
    if source in table and target in table:
        value = ratio(table[target], table[source])
        if value:
            return {"rate": format(value, "f"), "date": at, "source": "ECB"}
    return None


def quotes(s, target, day):
    require(target in CODES, "目标货币无效")
    date.fromisoformat(day)
    return {c: q for c in CODES if (q := resolve(s, c, target, day))}


def posting_evidence(s, action, p, previous, source, amount):
    """Confirm the supplied pair. This path never looks up catalogue quotes."""
    from .service import lookup, money
    from .valuation import valid_rate

    previous = previous or {}
    rate = p.get("confirmedRate", previous.get("confirmedRate"))
    if rate is None:
        return {}
    transfer = action in ("transfer", "repayment")
    target = (
        lookup(s["accounts"], p["to"])["currency"]
        if transfer
        else p.get("rateTarget", previous.get("rateTarget"))
    )
    if "confirmedRate" not in p and (source, target) != (
        previous["currency"],
        previous["rateTarget"],
    ):
        return {}
    require(
        target in CODES and target != source and p.get("rateTarget", target) == target,
        "确认汇率的货币与流水不符",
    )
    rate = valid_rate(rate)
    if transfer:
        expected = converted_minor(amount, rate, target)
        require(
            expected == money(p["received"], signed=True, currency=target),
            "实收金额与确认汇率不一致",
        )
    return {"confirmedRate": format(rate, "f"), "rateTarget": target}


def store_market(s, data):
    at = date.fromisoformat(data["date"]).isoformat()
    rates = data["rates"]
    require(
        isinstance(rates, dict) and rates.get("EUR") == "1" and "USD" in rates,
        "来源未提供有效汇率",
    )
    from .valuation import valid_rate

    for code, rate in rates.items():
        require(
            code in CODES and isinstance(rate, str) and len(rate) <= 20, "来源汇率无效"
        )
        valid_rate(rate)
    s["settings"].setdefault("ecbRates", {})[at] = rates
    return {}


def fetch_market():
    conn = HTTPSConnection("www.ecb.europa.eu", timeout=6)
    try:
        conn.request("GET", "/stats/eurofxref/eurofxref-daily.xml")
        response = conn.getresponse()
        require(response.status == 200, "欧洲央行汇率服务不可用")
        body = response.read(65537)
        require(len(body) <= 65536, "汇率响应过大")
        root = ElementTree.fromstring(body)
        node = root.find(".//{*}Cube[@time]")
        require(node is not None, "汇率响应缺少日期")
        day = date.fromisoformat(node.attrib["time"])
        require(day <= date.today(), "汇率日期无效")
        rows = {"EUR": "1"}
        for child in node:
            code = child.get("currency")
            if code in CODES:
                rate = child.attrib["rate"]
                require(
                    len(rate) <= 20
                    and Decimal(rate).is_finite()
                    and 0 < Decimal(rate) < 1000000,
                    "来源汇率无效",
                )
                rows[code] = rate
        require("USD" in rows, "来源未提供有效汇率")
        return {"date": day.isoformat(), "rates": rows}
    except (OSError, HTTPException, ElementTree.ParseError, ArithmeticError) as exc:
        raise ValueError("欧洲央行汇率获取失败") from exc
    finally:
        conn.close()
