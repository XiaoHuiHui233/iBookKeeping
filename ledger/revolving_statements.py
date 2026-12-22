"""Read-only revolving statements from canonical, account-currency postings."""
from collections import defaultdict, deque
from datetime import timedelta

from .credit_accounts import billing_cycle, iso_date


def settles_balance(event, bonus_ids):
    """Classify a positive receiving leg; not a change to the event's type."""
    return event["kind"] in ("transfer", "repayment", "refund", "adjust") or event["id"] in bonus_ids


def period_at(fields, day, since=None):
    try:
        period = billing_cycle(fields, day)
    except (ValueError, OverflowError):
        # An extreme historical date can lack a representable adjacent month.
        return None
    return period if period and (not since or period["start"] >= since) else None


def detail_calendar(fields, as_of, since=None):
    """Separate the actual issue date from the transaction cutoff window."""
    cycle = billing_cycle(fields, as_of)
    if cycle is None:
        return None, None, set()
    calendar = billing_cycle({**fields, "statementIncludesDay": True}, as_of)
    one_day = timedelta(days=1)
    prior = (iso_date(cycle["start"]) - one_day).isoformat()
    following = (iso_date(cycle["end"]) + one_day).isoformat()
    # Keep latest issued and not-yet-issued statements even without any
    # postings. Include no older cycle outside a confirmed calendar's window.
    seed = prior if cycle["statementDate"] > as_of else following
    return (cycle if not since or cycle["start"] >= since else None,
            calendar["statementDate"], {seed})


def statements(fields, active, charges, transfers, posting_dates, as_of, *, since=None, openings=None):
    periods = {active["statementDate"]: active}
    net = defaultdict(int)
    payments = defaultdict(int)
    opening_debt = defaultdict(int)
    openings = openings or {}
    # List future periods for grouping without applying their entries early.
    for day in posting_dates | charges.keys() | openings.keys():
        if not (period := period_at(fields, day, since)):
            continue
        issue = period["statementDate"]
        periods[issue] = period
        if day <= as_of:
            net[issue] += charges.get(day, 0)
            payments[issue] += transfers.get(day, 0)
            opening_debt[issue] += openings.get(day, 0)

    result = {}
    unpaid = deque()
    credit = 0
    carried_opening = 0
    for issue, period in sorted(periods.items()):
        if period["start"] > as_of:
            result[issue] = {**period, "total": 0, "remaining": 0, "hasCharges": False}
            continue
        opening = opening_debt[issue]
        available = payments[issue] + max(0, -opening)
        # Positive settlement legs (including refunds and balance adjustments)
        # lower card debt without reclassifying the original transactions.
        # Allocate the signed receiving leg once: older statements first, then
        # deduct only the unused portion from this period. No transactions change.
        while unpaid and available:
            prior = unpaid[0]
            paid = min(available, prior["remaining"])
            available -= paid
            prior["remaining"] -= paid
            if not prior["remaining"]:
                unpaid.popleft()
        # A dated opening is evidence of carried balance, not a historical
        # purchase or statement. Settle actual issued rows first, and retain
        # any unallocated opening separately from the original bill amount.
        credit += available
        paid_opening = min(credit, carried_opening)
        credit -= paid_opening
        carried_opening -= paid_opening
        newly_covered = max(0, opening)
        prepaid_opening = min(credit, newly_covered)
        credit -= prepaid_opening
        if issue <= as_of:
            carried_opening += newly_covered - prepaid_opening

        charge = net[issue] + payments[issue]  # restore the inbound legs before allocating them
        outstanding = charge - credit
        total = max(0, outstanding)
        credit = max(0, -outstanding)
        row = {**period, "total": total, "remaining": total, "hasCharges": charge > 0}
        result[issue] = row
        if total:
            unpaid.append(row)
    return result, carried_opening


def current_bill(fields, periods, as_of, opening_due):
    """Use the repayment window for the label and issued balances for the amount."""
    # The cutoff toggle moves transaction membership, never the issue date.
    issued_calendar = {**fields, "statementIncludesDay": True}
    upcoming = billing_cycle(issued_calendar, as_of)
    if upcoming["statementDate"] == as_of:
        window = upcoming
    else:
        day_before = (iso_date(upcoming["start"]) - timedelta(days=1)).isoformat()
        latest = billing_cycle(issued_calendar, day_before)
        due = latest["repaymentDate"]
        window = latest if due and due >= as_of else upcoming
    amounts = [row["remaining"] for issue, row in periods.items() if issue <= as_of]
    remaining = None
    if opening_due is not None and None not in amounts:
        remaining = opening_due + sum(int(amount) for amount in amounts)
    return dict(month=window["statementDate"][:7], remaining=remaining)