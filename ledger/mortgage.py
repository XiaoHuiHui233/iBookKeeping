"""Monthly mortgage forecasts. All persisted monetary values are integer cents."""

from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext

from .plans import advance
from .service import add, check_precision, event, lookup, money, require

DEBT_KINDS = ("借入", "信贷")


def percent(value):
    try:
        rate = Decimal(str(value))
        require(
            rate.is_finite() and 0 <= rate <= 100 and rate.as_tuple().exponent >= -8,
            "年利率须在 0 至 100 之间，最多八位小数",
        )
        return rate
    except InvalidOperation as exc:
        raise ValueError("年利率无效") from exc


def cents(n):
    return int(n.to_integral_value(rounding=ROUND_HALF_UP))


def forecast(plan, count, keep=None):
    balance = plan["remaining"]
    rows = []
    if not balance:
        return rows
    with localcontext() as ctx:
        ctx.prec = 50
        rate = percent(plan["rate"]) / 1200
        if keep is not None:
            target = keep
        elif plan["method"] == "annuity" and rate:
            target = cents(balance * rate / (1 - (1 + rate) ** -count))
        else:
            target = cents(Decimal(balance) / count)
        plan["target"] = target
        for i in range(count):
            number = plan["paidPeriods"] + i + 1
            interest = cents(balance * rate)
            part = target - interest if plan["method"] == "annuity" else target
            if i == count - 1:
                principal = balance
            else:
                # Keep the agreed maturity when rounding would otherwise settle early.
                available = (
                    balance if keep is not None else max(0, balance - (count - i - 1))
                )
                principal = min(available, max(0, part))
            balance -= principal
            rows.append(
                dict(
                    number=number,
                    date=advance(plan["firstDue"], "month", number - 1),
                    principal=check_precision(principal, plan.get("currency")),
                    interest=check_precision(interest, plan.get("currency")),
                    balance=balance,
                    rate=plan["rate"],
                )
            )
            if not balance:
                break
    return rows


def create(s, plans, p):
    debt = lookup(s["accounts"], p["liability"])
    lookup(s["books"], p["book"])
    require(debt["kind"] in DEBT_KINDS, "请选择借入或信贷账户")
    require(
        not any(m["liability"] == debt["id"] and m["remaining"] for m in plans),
        "此账户已关联未结清贷款",
    )
    principal = money(p["amount"], currency=debt["currency"])
    count = int(str(p["count"]))
    require(1 <= count <= 600, "期数须为 1 至 600")
    require(p["method"] in ("annuity", "equalPrincipal"), "还款方式无效")
    start = date.fromisoformat(p["date"]).isoformat()
    first = date.fromisoformat(p["firstDue"]).isoformat()
    require(
        start <= first and 0 < len(p["name"].strip()) <= 120, "请核对名称和首期日期"
    )
    require(
        (p["opening"] == "existing" and debt["balance"] == -principal)
        or (p["opening"] == "new" and debt["balance"] == 0),
        "已有负债须与贷款本金一致，新增负债须使用零余额账户",
    )
    m = add(
        s,
        "mortgages",
        name=p["name"].strip(),
        book=p["book"],
        liability=debt["id"],
        currency=debt["currency"],
        method=p["method"],
        rate=str(percent(p["rate"])),
        original=principal,
        remaining=principal,
        firstDue=first,
        lastDate=start,
        paidPeriods=0,
        version=1,
        history=[],
    )
    m["rows"] = forecast(m, count)
    if p["opening"] == "new":
        event(s, p, "principal", [[debt["id"], -principal]], mortgage=m["id"])
    return m


def workflow(s, action, p):
    plans = s.setdefault("mortgages", [])
    if action == "mortgageCreate":
        return create(s, plans, p)
    m = lookup(plans, p["id"])
    require(
        m["rows"] and p["version"] == m["version"], "期表已更新或贷款已结清，请刷新"
    )
    row = m["rows"][0]
    count = len(m["rows"])
    if action == "mortgageReprice":
        require(p["due"] == row["date"], "请从下一未还期调整利率")
        effective = date.fromisoformat(p.get("date", row["date"])).isoformat()
        require(m["lastDate"] <= effective <= row["date"], "请先处理调息日前到期的期次")
        rate = str(percent(p["rate"]))
        m["lastDate"] = effective
        m["history"].append(
            dict(
                kind="reprice",
                date=effective,
                due=row["date"],
                before=m["rate"],
                rate=rate,
            )
        )
        m["rate"] = rate
        m["rows"] = forecast(m, count)
    else:
        require(action in ("mortgagePay", "mortgagePrepay"), "未知房贷操作")
        account = lookup(s["accounts"], p["account"])
        require(
            account["kind"] not in DEBT_KINDS and account["currency"] == m["currency"],
            "请选择同币种的付款资产账户",
        )
        actual = date.fromisoformat(p["date"]).isoformat()
        require(actual >= m["lastDate"], "还款日期不能早于上一笔实际业务")
        if action == "mortgagePay":
            require(p["due"] == row["date"], "期次已改变")
            principal, interest = row["principal"], row["interest"]
            detail = dict(
                kind="payment", due=row["date"], number=row["number"], rate=row["rate"]
            )
        else:
            require(actual <= row["date"], "请先登记提前还款日前到期的期次")
            principal, interest = money(p["amount"], currency=m["currency"]), 0
            require(
                principal <= m["remaining"] and p["strategy"] in ("shorten", "lower"),
                "提前还款金额或方式无效",
            )
            detail = dict(kind="prepay", strategy=p["strategy"])
        debt = lookup(s["accounts"], m["liability"])
        require(
            debt["balance"] == -m["remaining"],
            "贷款专户余额与计划不符，请先核对账户流水",
        )
        entry = event(
            s,
            dict(book=m["book"], date=actual, category="房贷利息", note=m["name"]),
            "repayment",
            [[account["id"], -principal - interest], [debt["id"], principal]],
            expense=interest,
            mortgage=m["id"],
            principal=principal,
            interest=interest,
        )
        m["remaining"] -= principal
        m["lastDate"] = actual
        m["history"].append(
            dict(
                **detail,
                date=actual,
                principal=principal,
                interest=interest,
                balance=m["remaining"],
                event=entry["id"],
            )
        )
        if action == "mortgagePay":
            m["paidPeriods"] += 1
            m["rows"].pop(0)
        else:
            m["rows"] = forecast(
                m, count, m["target"] if p["strategy"] == "shorten" else None
            )
    m["version"] += 1
    return m
