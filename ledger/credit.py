"""信用账户的欠款、当期应还、可用额度分别计算。"""

from .service import lookup


def summary(state, ident, month):
    account = lookup(state["accounts"], ident)
    deferred = 0
    unrecognized_bill_principal = 0
    statement = 0
    originals = set()
    for plan in state["installments"]:
        p = plan["params"]
        if p["account"] != ident:
            continue
        if p["mode"] == "bill":
            originals.add(p["event"])
        if plan.get("format") == 2:
            from .installments import quota_adjustment
            if plan.get("continuationVersion"):
                originals.update(r["posted"] for r in plan["rows"] if r["posted"])
            else:
                deferred += quota_adjustment(plan)
            if p["mode"] == "bill" and not p["upfront"]:
                unrecognized_bill_principal += sum(
                    r["principal"] for r in plan["rows"] if not r["posted"] and not r["skipped"]
                )
        elif (
            p["mode"] == "purchase"
            and not p.get("upfront")
            and not p.get("release", True)
        ):
            deferred += sum(r["principal"] for r in plan["rows"] if not r["posted"])
        statement += sum(
            r["principal"] + r["interest"]
            for r in plan["rows"]
            if r["posted"] and r["date"].startswith(month)
        )
    for e in state["events"]:
        if (
            e["date"].startswith(month)
            and e["id"] not in originals
            and e["kind"] not in ("installment", "principal", "opening")
        ):
            statement -= sum(n for aid, n in e["postings"] if aid == ident)
    limit = account.get("limit")
    return dict(
        debt=max(0, -account["balance"] - unrecognized_bill_principal),
        statement=max(0, statement),
        reserved=deferred,
        available=None if limit is None else limit + account["balance"] - deferred,
    )
