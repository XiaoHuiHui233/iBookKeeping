"""Credit presentation and calendar metadata; never creates postings."""
from calendar import monthrange
from datetime import date, timedelta
import json
from pathlib import Path
import re

_catalog = json.loads((Path(__file__).resolve().parents[1] / "ui" / "creditAccountCatalog.json").read_text())
_presets = {row[0] for row in _catalog["presets"]}
_aliases = dict(_catalog["aliases"])


def credit_profile(account, mortgages=()):
    """Credit branch of accountClassification, using the same preset catalog.

    Names and bank logos are not classification evidence. A native mortgage
    already owns its schedule; do not layer a separate account plan over it.
    """
    kind = account.get("kind")
    if any(row["liability"] == account.get("id") for row in mortgages):
        return "mortgage"
    if kind == "房贷":
        return "loan"
    if not isinstance(kind, str):
        return None
    subtype = account.get("subtype")
    subtype = subtype if isinstance(subtype, str) else None
    badge = account.get("importedBadge")
    imported = badge.get("label") if not subtype and isinstance(badge, dict) and badge.get("type") == "preset" else None
    imported = imported if isinstance(imported, str) else None
    imported_type = _aliases.get(imported, imported)
    raw = _aliases.get(kind, kind)
    chosen = _aliases.get(subtype, subtype) or (imported_type if imported_type in _presets else raw)
    if kind in ("借入", "借出"):
        if chosen not in _presets and (subtype or account.get("legacyCredit") is not True):
            return None
    elif kind not in ("信贷", "信用账户") and raw not in _presets:
        if chosen not in _presets or not (imported or kind in ("其他", "日常账户")):
            return None
    return "loan" if chosen == "贷款" else "revolving"


def iso_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("日期无效")
    return date.fromisoformat(value)


def month_day(anchor, offset, day):
    year, month = divmod(anchor.year * 12 + anchor.month - 1 + offset, 12)
    month += 1
    return date(year, month, min(day, monthrange(year, month)[1]))


def billing_cycle(fields, as_of):
    day = 31 if fields.get("statementMode") == "monthEnd" else fields.get("statementDay")
    if type(day) is not int or not 1 <= day <= 31:
        return None
    today = iso_date(as_of)
    # Date-only convention: when disabled, the charge cutoff is one day
    # earlier, but the statement is still issued on the configured date.
    excluded = fields.get("statementIncludesDay") is False
    cutoff = timedelta(days=int(excluded))
    offset = int(month_day(today, 0, day) - cutoff < today)
    issue = month_day(today, offset, day)
    previous = month_day(today, offset - 1, day)
    due = None
    if fields.get("repaymentMode") == "afterStatement":
        due = issue + timedelta(days=fields["repaymentOffsetDays"])
    elif fixed := fields.get("repaymentDay"):
        due = month_day(issue, 0, fixed)
        if due < issue:
            due = month_day(issue, 1, fixed)
    return dict(start=(previous + timedelta(days=1) - cutoff).isoformat(),
                end=(issue - cutoff).isoformat(), statementDate=issue.isoformat(),
                repaymentDate=due.isoformat() if due else None)
