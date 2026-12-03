"""Versioned absolute-balance confirmation from an asset account detail."""
from datetime import date, time

from django.utils import timezone

from .asset_preferences import book_balances, settings_for, validate_selection
from .service import event, lookup, money, ordinary, replaying, require


class BalanceAdjustmentConflict(ValueError):
    def __init__(self, balance, day, through_today):
        super().__init__("账户余额或统计截止已变化，请核对当前余额后再次确认")
        self.current = dict(balance=balance, date=day, throughToday=through_today)


def validate_payload(p):
    # Before duplicate detection: True and 1 compare equal in Python but are
    # different JSON instructions. No fields from an ordinary draft are inherited.
    fields = {"adjustVersion", "assetScope", "owner", "book", "account", "currency", "date", "time",
              "amount", "expectedBalance", "throughToday", "asEntry"}
    require(fields <= p.keys() <= fields | {"category"}, "余额调整格式无效")
    require(type(p["adjustVersion"]) is int and p["adjustVersion"] == 1 and p["assetScope"] is True
            and all(type(p[key]) is int for key in ("account", "book", "owner", "expectedBalance"))
            and abs(p["expectedBalance"]) < 2**53
            and type(p["throughToday"]) is bool and type(p["asEntry"]) is bool
            and all(type(p[key]) is str for key in ("date", "time", "currency", "amount"))
            and ("category" not in p or p["asEntry"] and type(p["category"]) is str), "余额调整格式无效")
    require(date.fromisoformat(p["date"]).isoformat() == p["date"]
            and time.fromisoformat(p["time"]).isoformat(timespec="minutes") == p["time"], "余额调整时间无效")


def adjust(s, p):
    book = p["book"]
    lookup(s["books"], book)
    account = lookup(s["accounts"], p["account"])
    require(account.get("assetBook") in (None, book) and not account.get("placeholder"), "账户不属于当前账本或不可用")
    require(account["currency"] == p["currency"], "账户币种已变化，请重新打开")
    target = money(p["amount"], signed=True, currency=account["currency"])
    replay = replaying.get()
    prefs = settings_for(s, book)
    # The journal date and cutoff are part of the confirmation. Never use the
    # restore machine's wall clock to recompute a recorded monetary delta.
    day = p["date"] if replay else timezone.localdate().isoformat()
    through_today = p["throughToday"] if replay else bool(prefs["enabled"] and prefs["throughToday"])
    balance = book_balances(s, book, [account], day if through_today else None)[account["id"]]
    if (balance, day, through_today) != (p["expectedBalance"], p["date"], p["throughToday"]):
        require(not replay, "备份中的余额调整基准不一致")
        raise BalanceAdjustmentConflict(balance, day, through_today)
    delta = target - balance
    if p["asEntry"] and not replay:
        validate_selection(s, "income" if delta > 0 else "expense", p)
    if not delta:
        return {}  # Persist the idempotency receipt, not a zero-value posting.
    fields = {key: p[key] for key in ("book", "account", "date", "time")}
    if not p["asEntry"]:
        return event(s, fields, "adjust", [[account["id"], delta]])
    from .categories import catalogs

    operation = "income" if delta > 0 else "expense"
    category = p.get("category")
    require(category, "请选择收支分类")
    if not replay:
        row = catalogs(s)[str(book)][operation].get(category)
        require(row is not None and not row["hidden"], "请选择当前账本的可用收支分类")
    whole, fraction = divmod(abs(delta), 100)
    # Write a single native income/expense. Its posting adjusts the balance;
    # there must never be a second adjustment posting for the same delta.
    return ordinary(s, operation, {**fields, "category": category, "amount": f"{whole}.{fraction:02d}",
                                  "note": "余额调整"}, retained_category=replay)
