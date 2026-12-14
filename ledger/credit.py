"""信用账户的欠款、当期应还、可用额度分别计算。"""

from collections import defaultdict

from .credit_accounts import billing_cycle, credit_profile
from .service import lookup


def _activity(state, ident, *, cycle_details=False):
    account = lookup(state["accounts"], ident)
    deferred = 0
    unrecognized_bill_principal = 0
    statements = defaultdict(int)
    transfers = defaultdict(int)
    posting_dates = set()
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
        legs = [n for aid, n in e["postings"] if aid == ident]
        delta = sum(legs)
        if cycle_details and legs:
            posting_dates.add(e["date"])
            if delta > 0 and e["kind"] in ("transfer", "repayment"):
                transfers[e["date"]] += delta
        if e["id"] in partial:
            statements[e["date"]] += e["expense"] - partial[e["id"]]
        elif delta and e["id"] not in originals and e["kind"] not in ("installment", "principal", "opening"):
            statements[e["date"]] -= delta
    limit = account.get("limit")
    return dict(
        debt=max(0, -account["balance"] - unrecognized_bill_principal),
        reserved=deferred,
        available=None if limit is None else limit + account["balance"] - deferred,
    ), statements, transfers, posting_dates


def totals(state, ident):
    balance, days, _, _ = _activity(state, ident)
    return balance, days


def summary(state, ident, month, *, as_of=None):
    account = lookup(state["accounts"], ident)
    fields = account.get("accountDisplay", {})
    cycle = None
    if as_of is not None and credit_profile(account, state.get("mortgages", ())) == "revolving":
        cycle = billing_cycle(fields, as_of)
    balance, days, transfers, posting_dates = _activity(state, ident, cycle_details=cycle is not None)
    result = {**balance, "statement": max(0, sum(n for day, n in days.items() if day.startswith(month)))}
    if cycle:
        from .revolving_statements import statements

        # Keep the original calendar and active-cycle summary contracts.
        start = cycle["start"]
        total = max(0, sum(n for day, n in days.items() if start <= day <= as_of))
        result["billingCycle"] = {**cycle, "total": total}
        result["statementAsOf"] = as_of
        result["statements"] = statements(fields, cycle, days, transfers, posting_dates, as_of)
    return result


def monthly_summaries(state, ident, months):
    balance, days = totals(state, ident)
    statements = defaultdict(int)
    for day, amount in days.items():
        statements[day[:7]] += amount
    return {month: {**balance, "statement": max(0, statements[month])} for month in months}
