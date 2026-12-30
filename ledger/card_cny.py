"""CNY posting evidence for verified multi-currency revolving cards only."""
from collections import defaultdict
from decimal import Decimal, InvalidOperation

from .asset_preferences import archived_account_ids, settings_for, validate_selection, opted_out
from .credit_accounts import credit_profile, iso_date
from .currency_catalog import converted_minor, resolve
from .service import event, lookup, money, require


def credit_partitions(state, book):
    """The same exact, final ID set controls pricing, reads and payment writes."""
    archive = set(archived_account_ids(state, book))
    folders = {i: name for name, ids in settings_for(state, book).get("folders", {}).items() for i in ids}
    accounts = {a["id"]: a for a in state["accounts"] if not a.get("placeholder") and a.get("assetBook") in (None, book)}
    seen = set()
    for ids in state.get("accountPresentationGroups", ()):
        require(len(set(ids)) == len(ids) and not seen.intersection(ids), "合并信用成员重复")
        seen.update(ids)
        buckets = defaultdict(list)
        for i in ids:
            a = accounts.get(i)
            if a and credit_profile(a, state.get("mortgages", ())) == "revolving":
                surface = "archive" if i in archive else "visible" if a.get("visible") else "hidden"
                buckets[surface, a["name"], a["kind"], a.get("assetBook"), bool(a.get("visible")), folders.get(i)].append(i)
        for key, bucket in buckets.items():
            if len({accounts[i]["currency"] for i in bucket}) > 1:
                yield {i: accounts[i] for i in sorted(bucket)}, key[0]


def partitions(state, book):
    for members, _ in credit_partitions(state, book):
        yield members


def validate_repayment(p, user_id, replay):
    require(p.keys() == {"owner", "book", "members", "surface", "account", "amount", "date", "time", "note"}
            and all(type(p[k]) is int and p[k] > 0 for k in ("owner", "book", "account"))
            and type(p["members"]) is list and all(type(i) is int for i in p["members"])
            and p["surface"] in ("visible", "hidden") and all(type(p[k]) is str for k in ("amount", "date", "time", "note")),
            "整卡还款参数无效")
    require(replay or user_id == p["owner"], "登录账户已切换")


def repay(state, payload):
    from .credit_groups import members_in_scope
    book, ids, payer = (payload[k] for k in ("book", "members", "account"))
    members = members_in_scope(state, book, ids, payload["surface"])
    prefs = settings_for(state, book)
    require(prefs["enabled"] and prefs["repayment"] and any(not opted_out(a) for a in members.values()), "未启用整卡还款")
    validate_selection(state, "expense", payload)
    source = lookup(state["accounts"], payer)
    require(payer not in members and source["currency"] == "CNY" and payer not in archived_account_ids(state, book),
            "请选择整卡以外的人民币付款账户")
    amount = money(payload["amount"], currency="CNY")
    # A genuine CNY card credit, not a guessed purchase of a member currency.
    return event(state, payload, "repayment", [[payer, -amount]], gross=amount,
                 cardRepayment=dict(members=ids, amount=amount))


def repayment_amount(row, members):
    payment = row.get("cardRepayment")
    if payment and payment["members"] == sorted(members):
        return payment["amount"]
    return None


def rate_for(row, code):
    if row.get("currency") == code and row.get("rateTarget") == "CNY" and row.get("confirmedRate"):
        try:
            rate = Decimal(row["confirmedRate"])
            if rate.is_finite() and rate > 0:
                return dict(rate=str(rate), source="confirmed", date=row["date"])
        except (ValueError, TypeError, InvalidOperation):
            pass
    return None


def _signed_pair(event):
    if not event or event["kind"] not in ("transfer", "repayment") or len(event["postings"]) != 2:
        return None
    out = [(i, n) for i, n in event["postings"] if n < 0]
    inc = [(i, n) for i, n in event["postings"] if n > 0]
    return (out[0], inc[0]) if len(out) == len(inc) == 1 and out[0][0] != inc[0][0] else None


def basis(row, ident, n, members, accounts):
    """Return fixed CNY component plus the native portion requiring a quote."""
    pair = _signed_pair(row)
    if pair:
        (out, debit), (inc, receipt) = pair
        fee = row.get("fee", 0)
        fee = fee if type(fee) is int and 0 <= fee < -debit else 0
        if inc in members and out in members:
            return 0, -fee if ident == out else 0
        if ident == inc and accounts.get(out, {}).get("currency") == "CNY":
            return -debit - fee, 0
        if ident == out and accounts.get(inc, {}).get("currency") == "CNY":
            return -receipt, -fee
    return 0, n


def snapshot_basis(row):
    return (row["date"], row["book"], tuple(map(tuple, row["postings"])), row.get("fee"),
            row.get("confirmedRate"), row.get("rateTarget"))


def before_write(state, action, payload):
    # Only correction and benefit editing can change existing monetary legs.
    if not state.get("accountPresentationGroups") or action not in ("correct", "setTransferBenefit"):
        return {}
    return {r["id"]: snapshot_basis(r) for r in state["events"] if r["id"] == payload["id"]
            or r.get("benefitOf") == payload["id"]}


def validate_payment_targets(state):
    """A metadata edit must not orphan a pooled payment or reassign its credit."""
    targets = {(e["book"], tuple(e["cardRepayment"]["members"])) for e in state["events"] if e.get("cardRepayment")}
    for book in {b for b, _ in targets}:
        groups = {tuple(m) for m in partitions(state, book)}
        require(all(ids in groups for b, ids in targets if b == book), "已有人民币整卡还款，不能拆分其关联成员")


def frozen_quote(row, code, evidence, ident):
    from .valuation import valid_rate
    item = evidence.get(str(row["id"]))
    require(type(item) is dict and type(item.get(str(ident))) is dict, "缺少整卡折算凭据")
    data = item[str(ident)]
    require(type(data.get("rate")) is str and type(data.get("source")) is str and data["source"]
            and iso_date(data.get("rateDate")) <= iso_date(row["date"]), "无效整卡汇率凭据")
    valid_rate(data["rate"])
    quote = dict(rate=data["rate"], source=data["source"], date=data["rateDate"])
    confirmed = rate_for(row, code)
    require(not confirmed or confirmed == quote, "整卡确认汇率不符")
    return quote


def freeze(state, seq, prior, replay, evidence):
    """Inside the same row lock as the posting. Old journals stay unpriced."""
    if replay and evidence is None:
        return None
    if not state.get("accountPresentationGroups") or (not prior and state["seq"] == seq):
        require(evidence is None, "无整卡折算对象")
        return None
    locks = {}
    accounts = {a["id"]: a for a in state["accounts"]}
    groups = {}
    for row in state["events"]:
        eid = row["id"]
        if eid <= seq and (eid not in prior or prior[eid] == snapshot_basis(row)):
            continue
        row.pop("cardCny", None)
        book = row["book"]
        if book not in groups:
            groups[book] = {i: members for members in partitions(state, book) for i in members}
        entries = {}
        for ident, delta in row["postings"]:
            members = groups[book].get(ident)
            if not members or not delta or members[ident]["currency"] == "CNY":
                continue
            offset, native = basis(row, ident, delta, members, accounts)
            if not native:
                continue  # exact CNY counterleg or internal movement
            code, day = members[ident]["currency"], row["date"]
            quote = (frozen_quote(row, code, evidence, ident) if replay else
                     rate_for(row, code) or resolve(state, code, "CNY", day))
            require(quote is not None, f"{day} 缺少 {code}/CNY 入账汇率，请先设置")
            entries[str(ident)] = dict(currency=code, date=day, native=native, rate=quote["rate"],
                                       rateDate=quote["date"], source=quote["source"], offset=offset,
                                       cny=str(offset + converted_minor(native, quote["rate"], "CNY")))
        if entries:
            row["cardCny"] = entries
            locks[str(eid)] = entries
    if replay:
        require(locks and locks == evidence, "整卡折算凭据与入账命令不符")
    return locks or None


def converter(state, members):
    accounts = {a["id"]: a for a in state["accounts"] if not a.get("placeholder")}

    def convert(day, ident, amount, row):
        if not amount:
            return 0
        code = members[ident]["currency"]
        offset, native = basis(row, ident, amount, members, accounts)
        if not native or code == "CNY":
            return offset + native
        lock = row.get("cardCny", {}).get(str(ident))
        if lock:
            if lock["currency"] != code or lock["date"] != day:
                return None
            if (native, offset) == (lock["native"], lock["offset"]):
                return int(lock["cny"])
            # Partial installment allocations use the posting's own rate.
            return offset + converted_minor(native, lock["rate"], "CNY")
        confirmed = rate_for(row, code)
        return offset + converted_minor(native, confirmed["rate"], "CNY") if confirmed else None
    return convert


def journal_key(row):
    clock = row.get("time") or "00:00"
    return row["date"], clock + ":00" if len(clock) == 5 else clock, row["id"]


def timeline(state, members, as_of, permitted=None):
    convert = converter(state, members)
    running = closing = 0
    flows, balances, payments, missing = {}, {}, {}, []
    for row in sorted(state["events"], key=journal_key):
        ident, day = row["id"], row["date"]
        legs = [(i, n) for i, n in row["postings"] if i in members]
        payment = repayment_amount(row, members)
        if not legs and payment is None:
            continue
        values = [convert(day, i, n, row) for i, n in legs]
        flow = payment if payment is not None else None if None in values else sum(values)
        if flow is None:
            missing.append(ident)
        running = None if flow is None or running is None else running + flow
        if day <= as_of:
            closing = running
        if permitted is not None and ident not in permitted:
            continue
        flows[ident] = None if flow is None else str(flow)
        balances[ident] = None if running is None else str(running)
        if payment is not None or (flow and flow > 0 and _has_yuan_payer(state, row, members)):
            payments[ident] = str(flow)
    return closing, flows, balances, payments, missing


def _has_yuan_payer(state, row, members):
    pair = _signed_pair(row)
    return pair and pair[0][0] not in members and pair[1][0] in members and any(
        a["id"] == pair[0][0] and a["currency"] == "CNY" for a in state["accounts"])


def audit_missing(state, book):
    """Operator-only, read-only; do not expose missing event IDs to a UI."""
    rows = [e for e in state["events"] if e["book"] == book]
    result = []
    for members in partitions(state, book):
        missing = timeline({**state, "events": rows}, members, "9999-12-31")[-1]
        if missing:
            result.append(dict(members=list(members), events=missing))
    return result


def stock_projection(state, books, *, cutoffs=None):
    """Precompute cumulative booked cents for all days in one pass per card.

    Values are display contributions, never currency postings. Carry the signed
    total on one member per inclusion bucket so a prepaid card is not counted as
    both an asset and a debt. A filtered subset cannot claim a pooled payment.
    """
    from bisect import bisect_right
    series = defaultdict(list)
    if state.get("accountPresentationGroups"):
        for book in books:
            rows = sorted((e for e in state["events"] if e["book"] == book and
                           (not cutoffs or book not in cutoffs or e["date"] <= cutoffs[book])), key=journal_key)
            for members in partitions(state, book):
                convert = converter(state, members)
                subtotal = dict.fromkeys(members, 0)
                repaid = 0
                dates, points = [], []
                for row in rows:
                    payment = repayment_amount(row, members)
                    legs = [(i, n) for i, n in row["postings"] if i in members]
                    if not legs and payment is None:
                        continue
                    repaid += payment or 0
                    for ident, delta in legs:
                        cents = convert(row["date"], ident, delta, row)
                        subtotal[ident] = None if subtotal[ident] is None or cents is None else subtotal[ident] + cents
                    dates.append(row["date"])
                    points.append((subtotal.copy(), repaid))
                series[tuple(members)].append((dates, points))

    def project(day, selected, *, split_inclusion=False):
        result = {}
        for ids, curves in series.items():
            wanted = [i for i in ids if i in selected]
            if not wanted:
                continue
            parts = defaultdict(list)
            for i in wanted:
                parts[split_inclusion and selected[i].get("included", True)].append(i)
            for dates, points in curves:
                index = bisect_right(dates, day)-1
                if index < 0:
                    for i in wanted:
                        result.setdefault(i, 0)
                    continue
                totals, payment = points[index]
                for bucket in parts.values():
                    values = [totals[i] for i in bucket]
                    unknown = None in values or (payment and len(bucket) != len(ids))
                    for i in bucket:
                        previous = result.get(i, 0)
                        if unknown or previous is None:
                            result[i] = None
                        else:
                            result[i] = previous + (sum(values) + payment if i == bucket[0] else 0)
        return result
    return project


def available_cny(state, accounts, native, limit, day):
    """Settled spending is frozen. Unposted holds are still estimates."""
    from .valuation import converted_balances
    reserved = converted_balances(state, accounts.values(), {i: native[i]["reserved"] for i in accounts}, "CNY", day)
    if None in reserved.values():
        return None
    convert = converter(state, accounts)
    used = reserved.copy()
    payments = 0
    for row in state["events"]:
        if row["date"] > day:
            continue
        payments += repayment_amount(row, accounts) or 0
        for i, n in row["postings"]:
            if i in accounts:
                value = convert(row["date"], i, n, row)
                if value is None:
                    return None
                used[i] -= value
    # Independent prepaid currencies do not subsidize each other; a CNY
    # settlement explicitly belongs to the entire card.
    return str(limit - max(0, sum(max(0, v) for v in used.values()) - payments))
