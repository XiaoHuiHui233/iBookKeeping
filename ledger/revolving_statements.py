"""Read-only revolving statements from canonical, account-currency postings."""
from collections import defaultdict, deque
from datetime import timedelta

from .credit_accounts import billing_cycle, iso_date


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


def statements(fields, active, charges, transfers, posting_dates, as_of, *, since=None):
    periods = {active["statementDate"]: active}
    net = defaultdict(int)
    payments = defaultdict(int)
    # Include opening/future posting dates for grouping, without making those
    # rows due or letting future payments settle a statement early.
    for day in posting_dates | charges.keys():
        try:
            period = billing_cycle(fields, day)
        except (ValueError, OverflowError):
            # An extreme historical date can lack a representable adjacent month.
            continue
        if period is None or (since and period["start"] < since):
            continue
        issue = period["statementDate"]
        periods[issue] = period
        if day <= as_of:
            net[issue] += charges.get(day, 0)
            payments[issue] += transfers.get(day, 0)

    result = {}
    unpaid = deque()
    for issue, period in sorted(periods.items()):
        available = payments[issue]
        # Both native repayments and ordinary inbound transfers lower card debt.
        # Allocate the signed receiving leg once: older statements first, then
        # deduct only the unused portion from this period. No transactions change.
        while unpaid and available:
            prior = unpaid[0]
            paid = min(available, prior["remaining"])
            available -= paid
            prior["remaining"] -= paid
            if not prior["remaining"]:
                unpaid.popleft()
        charge = net[issue] + payments[issue]  # restore the inbound legs before allocating them
        total = max(0, charge - available)
        row = {**period, "total": total, "remaining": total, "hasCharges": charge > 0}
        result[issue] = row
        if total:
            unpaid.append(row)
    return result