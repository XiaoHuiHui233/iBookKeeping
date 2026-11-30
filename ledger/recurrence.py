"""Civil-date recurrence, anchored to the inclusive start (Sunday-based weeks)."""

from calendar import monthrange
from math import gcd
from contextvars import ContextVar
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .service import require


# A journal entry without a calendar version predates exact monthly dates.
legacy_month_days = ContextVar("legacy_month_days", default=False)


def next_date(p, floor):
    start = date.fromisoformat(p["date"])
    day = max(start, date.fromisoformat(floor))
    interval = p.get("interval", 1)
    require(type(interval) is int and 1 <= interval <= 999, "重复间隔无效")
    cutoff = end_cutoff(p)
    if cutoff:
        clock = time.fromisoformat(p.get("time", "00:00"))
        require(datetime.combine(start, clock) <= cutoff, "结束时间早于开始时间")
    period = p["period"]
    if period == "day":
        day += timedelta(days=(-(day - start).days) % interval)
    elif period == "week":
        anchor = start - timedelta(days=(start.weekday() + 1) % 7)
        days = selected(p, "weekdays", [(start.weekday() + 1) % 7], range(7))
        week, _ = divmod((day - anchor).days, 7)
        week += -week % interval
        candidates = [anchor + timedelta(weeks=week, days=n) for n in days]
        day = next(
            (d for d in candidates if d >= day),
            candidates[0] + timedelta(weeks=interval),
        )
    else:
        require(period == "month", "未知周期")
        days = selected(p, "monthDays", [start.day], [-1, *range(1, 32)])
        anchor = start.year * 12 + start.month - 1
        month = day.year * 12 + day.month - 1
        month += (anchor - month) % interval
        # Gregorian month lengths repeat every 4800 months. Include one
        # repeated phase because floor may exclude dates in the first month.
        for _ in range(4800 // gcd(4800, interval) + 1):
            year, m = divmod(month, 12)
            if year > date.max.year:
                return None
            last = monthrange(year, m + 1)[1]
            dates = sorted(
                {date(year, m + 1, last if n == -1 else min(n, last))
                 for n in days if n <= last or legacy_month_days.get()}
            )
            candidate = next((d for d in dates if d >= day), None)
            if candidate:
                day = candidate
                break
            month += interval
        else:
            return None
    if cutoff and datetime.combine(day, clock) > cutoff:
        return None
    return day.isoformat()


def end_cutoff(p):
    """Inclusive civil cutoff in the rule's zone. Legacy dates cover the full day."""
    if not p.get("endDate"):
        return None
    clock = time.fromisoformat(p["endTime"]) if p.get("endTime") else time.max
    require(clock.tzinfo is None, "结束时刻请使用规则时区")
    return datetime.combine(date.fromisoformat(p["endDate"]), clock)


def selected(p, key, default, allowed):
    values = p.get(key, default)
    require(
        isinstance(values, list)
        and values
        and all(type(n) is int and n in allowed for n in values),
        "重复日期无效",
    )
    return sorted(set(values))


def future_date(p, stamp, posted):
    zone = ZoneInfo(p.get("timezone", "Asia/Shanghai"))
    day = stamp.astimezone(zone).date()
    clock = time.fromisoformat(p.get("time", "00:00"))
    if datetime.combine(day, clock, zone).timestamp() <= stamp.timestamp():
        day += timedelta(days=1)
    if posted:
        day = max(day, date.fromisoformat(posted) + timedelta(days=1))
    return next_date(p, day.isoformat())
