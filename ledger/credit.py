"""信用账户的欠款、当期应还、可用额度分别计算。"""

from collections import defaultdict

from .credit_accounts import billing_cycle, credit_profile
from .service import lookup


def totals(state, ident):
    account = lookup(state["accounts"], ident)
    deferred = 0
    unrecognized_bill_principal = 0
    statements = defaultdict(int)
    partial = {}
    originals = set()
    for plan in state["installments"]:
        p = plan["params"]
        if p["account"] != ident:
            continue
        if p["mode"] == "bill":
            originals.add(p["event"])
            if plan.get("generation"):
                partial[p["event"]] = sum(r["principal"] for r in plan["rows"])
        if plan.get("format") == 2:
            from .installments import quota_adjustment
            if plan.get("continuationVersion"):
                originals.update(r["posted"] for r in plan["rows"] if r["posted"])
            if not plan.get("continuationVersion") or plan.get("generation"):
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
        for row in plan["rows"]:
            if row["posted"]:
                statements[row["date"]] += row["principal"] + row["interest"]
    for e in state["events"]:
        if e["id"] in partial:
            statements[e["date"]] += e["expense"] - partial[e["id"]]
        elif e["id"] not in originals and e["kind"] not in ("installment", "principal", "opening"):
            statements[e["date"]] -= sum(n for aid, n in e["postings"] if aid == ident)
    limit = account.get("limit")
    return dict(
        debt=max(0, -account["balance"] - unrecognized_bill_principal),
        reserved=deferred,
        available=None if limit is None else limit + account["balance"] - deferred,
    ), statements


def summary(state, ident, month, *, as_of=None):
    balance, days = totals(state, ident)
    result = {**balance, "statement": max(0, sum(n for day, n in days.items() if day.startswith(month)))}
    account = lookup(state["accounts"], ident)
    if as_of is not None and credit_profile(account, state.get("mortgages", ())) == "revolving":
        cycle = billing_cycle(account.get("accountDisplay", {}), as_of)
        if cycle:
            # Retain the old calendar summary and the original ledger history.
            start = cycle["start"]
            assert start is not None
            total = max(0, sum(n for day, n in days.items() if start <= day <= as_of))
            result["billingCycle"] = {**cycle, "total": total}
    return result


def monthly_summaries(state, ident, months):
    balance, days = totals(state, ident)
    statements = defaultdict(int)
    for day, amount in days.items():
        statements[day[:7]] += amount
    return {month: {**balance, "statement": max(0, statements[month])} for month in months}
