"""信用账户的欠款、当期应还、可用额度分别计算。"""

from collections import defaultdict

from .credit_accounts import billing_cycle, credit_profile
from .revolving_statements import period_at, settles_balance
from .service import lookup


def _activity(state, ident, *, statement_fields=None, held=(), record_charge=None, bonus_ids=(), signed_debt=False):
    account = lookup(state["accounts"], ident)
    deferred = 0
    unrecognized_bill_principal = 0
    statements = defaultdict(int)
    transfers = defaultdict(int)
    openings = defaultdict(int)
    posting_dates = set()
    partial = {}
    originals = set()
    by_id = {e["id"]: e for e in state["events"]} if statement_fields else {}

    def charge(day, amount, event, settlement=False):
        statements[day] += amount
        if settlement:
            transfers[day] -= amount
        if record_charge and amount:
            record_charge(day, amount, event, settlement)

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
            elif plan["id"] in held:
                # Confirmed migrated purchase: only unposted principal. Once a
                # term posts, its debit already occupies the same credit line.
                deferred += sum(r["principal"] for r in plan["rows"] if not r["posted"] and not r.get("skipped"))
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
                charge(row["date"], row["principal"] + row["interest"], by_id.get(row["posted"]))
    for e in state["events"]:
        legs = [n for aid, n in e["postings"] if aid == ident]
        delta = sum(legs)
        settlement = False
        if statement_fields and legs:
            posting_dates.add(e["date"])
            settlement = delta > 0 and settles_balance(e, bonus_ids)
            if settlement and e["kind"] == "refund" and (original := by_id.get(e.get("original"))):
                # A known refund of this same cycle's purchase reduces that
                # cycle's charge, not what was due on an older statement.
                if any(i == ident and n < 0 for i, n in original["postings"]):
                    refund_period = period_at(statement_fields, e["date"])
                    if refund_period and refund_period == period_at(statement_fields, original["date"]):
                        settlement = False

        if e["kind"] == "opening" and delta:
            if statement_fields:
                openings[e["date"]] -= delta
            if record_charge:
                record_charge(e["date"], -delta, e, False)
        elif e["id"] in partial:
            charge(e["date"], e["expense"] - partial[e["id"]], e)
        elif delta and e["id"] not in originals and e["kind"] not in ("installment", "principal"):
            charge(e["date"], -delta, e, settlement)
    limit = account.get("limit")
    booked_debt = -account["balance"] - unrecognized_bill_principal
    return dict(
        debt=booked_debt if signed_debt else max(0, booked_debt),
        reserved=deferred,
        available=None if limit is None else limit + account["balance"] - deferred,
    ), statements, transfers, posting_dates, openings


def totals(state, ident):
    balance, days, *_ = _activity(state, ident)
    return balance, days


def at_date(state, as_of):
    """Dated view only; never drop or regenerate original journal rows."""
    events = [e for e in state["events"] if e["date"] <= as_of]
    future = {e["id"] for e in state["events"] if e["date"] > as_of}
    balances = defaultdict(int)
    for e in events:
        for ident, amount in e["postings"]:
            balances[ident] += amount
    return {**state, "events": events,
            "accounts": [{**a, "balance": balances[a["id"]]} for a in state["accounts"]],
            "installments": [{**p, "rows": [{**r, "posted": None} if r["posted"] in future else r for r in p["rows"]]}
                             for p in state["installments"]]}


def credit_display_schedule(account, profile):
    from .credit_display import SCHEDULE_FIELDS
    schedule = {key: value for key, value in account.get("accountDisplay", {}).items() if key in SCHEDULE_FIELDS}
    # Do not stitch together incompatible native and imported cycle modes.
    native_schedule = bool({"statementDay", "repaymentDay", "repaymentMode", "statementMode"} & schedule.keys())
    if not native_schedule:
        schedule = {**profile.get("schedule", {}), **schedule}
    return schedule, native_schedule


def installment_display(state, ids):
    """Scheduled but unposted terms, distinct from current debt and quota holds."""
    pending = {}
    progress = {}
    for plan in state["installments"]:
        params = plan["params"]
        ident = params["account"]
        if ident not in ids:
            continue
        count = params.get("count", len(plan["rows"]))
        for index, term in enumerate(plan["rows"], 1):
            if term.get("posted"):
                progress[term["posted"]] = dict(ordinal=term.get("ordinal", index), count=count)
            elif not term.get("skipped"):
                totals = pending.setdefault(ident, dict(total=0, interest=0))
                interest = term["interest"]
                totals["total"] += (0 if params.get("upfront") else term["principal"]) + interest
                totals["interest"] += interest
    return pending, progress


def asset_display(state, ident, book, as_of):
    from .credit_display import historical_purchase, hold_matches, repayment_benefits, verified_profile
    from .revolving_statements import current_bill, detail_calendar, statements

    account = lookup(state["accounts"], ident)
    verified = verified_profile(state, book, account)
    profile = verified if verified and verified["validFrom"] <= as_of <= verified["validThrough"] else {}
    currency = account["currency"]
    schedule, native_schedule = credit_display_schedule(account, profile)
    since = None if native_schedule else profile.get("validFrom")
    cycle, next_issue, dates = detail_calendar(schedule, as_of, since)
    holds = {h["plan"]: h for h in profile.get("holds", ())}
    held = set()
    unknown = False
    for plan in state["installments"]:
        params = plan["params"]
        if (params["account"] != ident or not historical_purchase(plan) or
                not any(not r["posted"] and not r.get("skipped") and r["principal"] for r in plan["rows"])):
            continue
        hold = holds.get(plan["id"])
        if not hold or not hold_matches(state, plan, hold, ident, book, currency):
            unknown = True
        elif hold["occupies"]:
            held.add(plan["id"])
    benefits = repayment_benefits(state, [verified], {ident})
    pending, progress = installment_display(state, {ident})
    balance, days, transfers, posting_dates, openings = _activity(
        state, ident, statement_fields=schedule if cycle else None, held=held,
        bonus_ids={row["bonus"] for row in benefits.values()})
    limit = account.get("limit", profile.get("limit"))
    row = dict(asOf=as_of, book=book, currency=currency, schedule=schedule, limit=limit, nextIssue=next_issue,
               debt=balance["debt"], billingCycle=cycle, statements={}, repaymentBenefits=benefits,
               pendingInstallments=pending.get(ident), installmentProgress=progress,
               reserved=None if unknown else balance["reserved"],
               available=None if unknown or limit is None else limit + account["balance"] - balance["reserved"])
    observation = profile.get("observation")
    if observation and observation["date"] == as_of and observation["balance"] == account["balance"] and "limit" not in account:
        row.update(available=observation["available"], observed=True)
    if cycle:
        issues, opening_due = statements(schedule, cycle, days, transfers, posting_dates | dates, as_of,
                                        since=since, openings=openings if native_schedule else None)
        row["statements"] = issues
        bill = current_bill(schedule, issues, as_of, opening_due)
        # The dated native balance is a ceiling on today's payable amount,
        # never a replacement for the original amounts or per-period history.
        bill["remaining"] = min(balance["debt"], bill["remaining"])
        row["currentBill"] = bill
        issued = [i for i in issues.values() if i["hasCharges"] and i["statementDate"] <= as_of and i["repaymentDate"]
                  and (native_schedule or i["start"] >= profile.get("validFrom", as_of))]
        due = [i["repaymentDate"] for i in issued if i["remaining"]]
        if due:
            row["due"] = min(due)
        elif any(i["repaymentDate"] >= as_of for i in issued):
            row["settledCycle"] = True
    return row


def add_group_quotas(state, book, as_of, rows):
    """Project signed group evidence on its carrier; leave each native row unchanged."""
    from .credit_display import COLLECTION, group_quota_accounts
    from .asset_preferences import archived_account_ids
    from .credit_groups import CONFIGURATIONS, members_in_scope
    from .valuation import converted_balances

    for profile in state.get(COLLECTION, ()):
        quota, anchor = profile.get("groupQuota"), profile["account"]
        if not quota or profile["book"] != book or not profile["validFrom"] <= as_of <= profile["validThrough"]:
            continue
        try:
            accounts = group_quota_accounts(state, book, anchor, quota)
        except ValueError:
            continue  # A drifted member invalidates only the combined evidence.
        native = {ident: rows.get(str(ident), {}).get("assetDisplay") for ident in accounts}
        if not all(native.values()):
            continue
        display: dict[str, list[int] | str | bool | None] = dict(members=sorted(accounts), availableCny=None)
        native[anchor]["groupQuota"] = display
        observation = quota.get("observation")
        if (observation and observation["date"] == as_of and
                all(observation["balances"][str(ident)] == a["balance"] for ident, a in accounts.items())):
            display.update(availableCny=str(observation["availableCny"]), observed=True)
            continue
        if quota.get("mode") == "shared" and "limitCny" in quota:
            if any(row["reserved"] is None for row in native.values()):
                continue
            # Net the dated balance and quota adjustment in each original
            # currency before valuing it. A posted term moves between the two;
            # excess credit in one currency cannot release another's usage.
            amounts = {ident: max(0, native[ident]["reserved"] - a["balance"]) for ident, a in accounts.items()}
            total, direction = quota["limitCny"], -1
        elif quota.get("mode") == "independent":
            if any(row["available"] is None or row.get("observed") for row in native.values()):
                continue
            amounts = {ident: row["available"] for ident, row in native.items()}
            total, direction = 0, 1
        else:
            continue
        converted = converted_balances(state, accounts.values(), amounts, "CNY", as_of)
        if None in converted.values():
            display["missingRate"] = True
        else:
            display["availableCny"] = str(total + direction * sum(converted.values()))

    archived = set(archived_account_ids(state, book))
    by_id = {a["id"]: a for a in state["accounts"]}
    for config in state.get(CONFIGURATIONS, {}).values():
        if config["book"] != book:
            continue
        ids = config["members"]
        anchor = ids[0]  # projection address only; no leg owns the configuration
        surface = "archive" if anchor in archived else "visible" if by_id.get(anchor, {}).get("visible") else "hidden"
        try:
            accounts = members_in_scope(state, book, ids, surface)
        except ValueError:
            continue
        native = {ident: rows.get(str(ident), {}).get("assetDisplay") for ident in accounts}
        if not all(native.values()):
            continue
        display = native[anchor].setdefault("groupQuota", dict(members=ids, availableCny=None))
        if "name" in config:
            display["name"] = config["name"]
        if "schedule" in config:
            display["schedule"] = config["schedule"]
        if "limitCny" not in config:
            continue  # editing other fields does not discard signed evidence
        display.update(availableCny=None)
        for field in ("observed", "missingRate"):
            display.pop(field, None)
        if config["limitCny"] is None or any(row["reserved"] is None for row in native.values()):
            continue
        amounts = {ident: max(0, native[ident]["reserved"] - a["balance"]) for ident, a in accounts.items()}
        converted = converted_balances(state, accounts.values(), amounts, "CNY", as_of)
        if None in converted.values():
            display["missingRate"] = True
        else:
            display["availableCny"] = str(int(config["limitCny"]) - sum(converted.values()))


def summary(state, ident, month, *, as_of=None):
    account = lookup(state["accounts"], ident)
    fields = account.get("accountDisplay", {})
    cycle = None
    if as_of is not None and credit_profile(account, state.get("mortgages", ())) == "revolving":
        cycle = billing_cycle(fields, as_of)
    balance, days, transfers, posting_dates, _ = _activity(state, ident, statement_fields=fields if cycle else None)
    result = {**balance, "statement": max(0, sum(n for day, n in days.items() if day.startswith(month)))}
    if cycle:
        from .revolving_statements import statements

        # Keep the original calendar and active-cycle summary contracts.
        start = cycle["start"]
        total = max(0, sum(n for day, n in days.items() if start <= day <= as_of))
        result["billingCycle"] = {**cycle, "total": total}
        result["statementAsOf"] = as_of
        result["statements"], _ = statements(fields, cycle, days, transfers, posting_dates, as_of)
    return result


def monthly_summaries(state, ident, months):
    balance, days = totals(state, ident)
    statements = defaultdict(int)
    for day, amount in days.items():
        statements[day[:7]] += amount
    return {month: {**balance, "statement": max(0, statements[month])} for month in months}
