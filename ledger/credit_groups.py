"""One read-only CNY statement projection for an explicitly grouped credit card."""
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from functools import lru_cache

from .asset_preferences import archived_account_ids, book_state, settings_for, visible_events
from .credit import _activity, at_date, credit_display_schedule, installment_display
from .credit_accounts import credit_profile, iso_date
from .credit_display import SCHEDULE_FIELDS, active, group_quota_accounts, repayment_benefits, verified_profile
from .currency_catalog import converted_minor, resolve
from .revolving_statements import current_bill, detail_calendar, period_at, statements
from .service import apply_account_display, lookup, money, require
from .valuation import converted_balances

CONFIGURATIONS = "creditGroupConfigurations"


def configuration_key(book, ids):
    return f"{book}/" + ",".join(map(str, ids))


def edit_configuration(state, payload):
    required = {"editVersion", "owner", "book", "members", "surface", "revision"}
    editable = {"limitCny", "schedule", "repaymentReminderMode", "reminderTime", "name", "note", "included"}
    require(required <= payload.keys() <= required | editable and payload.keys() & editable and
            type(payload["editVersion"]) is int and payload["editVersion"] == 1 and
            type(payload["revision"]) is int and payload["surface"] in ("visible", "hidden"), "整卡配置格式无效")
    book, ids, surface = (payload[k] for k in ("book", "members", "surface"))
    members = members_in_scope(state, book, ids, surface)
    key = configuration_key(book, ids)
    previous = state.get(CONFIGURATIONS, {}).get(key, {})
    require(payload["revision"] == previous.get("revision", 0), "整卡配置已改变，请重新打开账户后再保存")
    changes = {k: payload[k] for k in editable if k in payload}
    if "name" in changes:
        name = changes["name"]
        require(type(name) is str and 0 < len(name.strip()) <= 120, "请填写有效的整卡名称")
        # The title is an alias on the exact group. Renaming it can never move
        # a native account into another partition, even if titles coincide.
        changes["name"] = name.strip()
    if "note" in changes:
        require(type(changes["note"]) is str, "整卡备注无效")
    if "included" in changes:
        require(type(changes["included"]) is bool, "计入总资产开关无效")
    if "limitCny" in changes and changes["limitCny"] is not None:
        raw = changes["limitCny"]
        require(type(raw) is str, "人民币总额度格式无效")
        amount = money(raw, signed=True, currency="CNY")
        require(amount >= 0, "人民币总额度不能为负数")
        changes["limitCny"] = str(amount)
    fields = {"version": 1}
    if "schedule" in changes:
        schedule = changes["schedule"]
        require(type(schedule) is dict and schedule.keys() <= SCHEDULE_FIELDS, "整卡账期格式无效")
        fields.update(schedule)
    for field in ("repaymentReminderMode", "reminderTime"):
        if field in changes and not (field == "reminderTime" and changes[field] is None):
            fields[field] = changes[field]
    # Reuse the native revolving validator on a synthetic profile; no native
    # currency leg is the owner of these fields and none is modified by it.
    apply_account_display(dict(kind="信贷", subtype="其他信用", currency="CNY"), {"accountDisplay": fields})
    if "included" in changes:
        for account in members.values():
            account["included"] = changes["included"]
        del changes["included"]  # the current accounting flags are read from the ledger
    record = {**previous, **changes, "revision": payload["revision"] + 1, "book": book, "members": ids, "currency": "CNY"}
    state.setdefault(CONFIGURATIONS, {})[key] = record
    return record


def same_value(values, fallback=None):
    values = list(values)
    return values[0] if values and all(value == values[0] for value in values) else fallback


def members_in_scope(state, book, ids: list[int], surface):
    require(type(book) is int, "账本编号无效")
    lookup(state["books"], book)
    if type(ids) is not list or len(ids) < 2 or any(type(i) is not int or i <= 0 for i in ids):
        raise ValueError("合并信用成员无效")
    require(ids == sorted(set(ids)), "合并信用成员无效")
    require(surface in ("visible", "hidden", "archive"), "合并信用入口无效")
    archived = set(archived_account_ids(state, book))
    folders = {ident: name for name, rows in settings_for(state, book).get("folders", {}).items() for ident in rows}
    accounts = {a["id"]: a for a in state["accounts"] if a.get("assetBook") in (None, book) and not a.get("placeholder")}
    matches = [group for group in state.get("accountPresentationGroups", ()) if set(ids).intersection(group)]
    require(len(matches) == 1 and ids[0] in accounts, "合并信用成员未获核实")

    def partition(account):
        ident = account["id"]
        return (account["name"], account["kind"], account.get("assetBook"),
                bool(account.get("visible")), ident in archived, folders.get(ident), credit_profile(account, state.get("mortgages", ())))

    anchor = accounts[ids[0]]
    scope = partition(anchor)
    expected = sorted(i for i in matches[0] if i in accounts and partition(accounts[i]) == scope)
    expected_surface = "archive" if scope[4] else "visible" if scope[3] else "hidden"
    require(ids == expected and surface == expected_surface, "合并信用账户身份或入口已改变")
    members = {i: accounts[i] for i in ids}
    require(len({a["currency"] for a in members.values()}) > 1 and
            all(credit_profile(a, state.get("mortgages", ())) == "revolving" for a in members.values()),
            "该账户不是多币种循环信用账户")
    return members


def validate_group_entry(state, action, payload):
    params = payload["assetGroupEntry"]
    require(type(params) is dict and params.keys() == {"members", "surface", "currency", "side"}
            and params["surface"] in ("visible", "hidden"), "整卡记账范围无效")
    book = payload["book"]
    members = members_in_scope(state, book, params["members"], params["surface"])
    matching = [a["id"] for a in members.values() if a["currency"] == params["currency"]]
    require(len(matching) == 1, "整卡金额币种不能唯一确定账户")
    if params["side"] == "to":
        prefs = settings_for(state, book)
        require(action == "transfer" and payload.get("to") == matching[0] and type(payload.get("to")) is int
                and type(payload.get("account")) is int and payload["account"] not in members
                and prefs["enabled"] and prefs["repayment"], "整卡还款的转入端或权限已改变")
    else:
        require(params["side"] == "from" and action in ("expense", "income", "transfer") and
                type(payload.get("account")) is int and payload["account"] == matching[0]
                and (action != "transfer" or type(payload.get("to")) is int), "整卡记账端或金额币种已改变")


def _schedule(state, book, members, as_of):
    config = state.get(CONFIGURATIONS, {}).get(configuration_key(book, members), {})
    if "schedule" in config:
        return config["schedule"], None
    # Only the configured or signed schedule is evidence; per-currency debt or
    # due status must not decide which calendar applies to the whole card.
    facts = []
    since = None
    for account in members.values():
        profile = active(state, book, account, as_of) or {}
        schedule, native = credit_display_schedule(account, profile)
        fields = {key: schedule[key] for key in ("statementMode", "statementDay", "statementIncludesDay",
                  "repaymentMode", "repaymentDay", "repaymentOffsetDays") if key in schedule}
        day = 31 if fields.get("statementMode") == "monthEnd" else fields.get("statementDay")
        rule = (("afterStatement", fields.get("repaymentOffsetDays")) if fields.get("repaymentMode") == "afterStatement"
                else ("fixed", fields.get("repaymentDay")))
        facts.append((fields, (day, fields.get("statementIncludesDay") is not False, rule)))
        if not native and profile.get("schedule"):
            since = max(since or profile["validFrom"], profile["validFrom"])
    if any(fact[1] != facts[0][1] for fact in facts):
        return {}, None
    return facts[0][0], since


def configuration(state, book, members, as_of, schedule):
    config = state.get(CONFIGURATIONS, {}).get(configuration_key(book, members), {})
    accounts = list(members.values())
    displays = [a.get("accountDisplay", {}) for a in accounts]
    limit = config.get("limitCny")
    if "limitCny" not in config:
        # Only signed evidence for these exact members can supply the legacy
        # shared limit. A signed observation is not a configured limit.
        profile = active(state, book, accounts[0], as_of) or {}
        quota = profile.get("groupQuota", {})
        if quota.get("mode") == "shared" and "limitCny" in quota:
            try:
                if set(group_quota_accounts(state, book, accounts[0]["id"], quota)) == set(members):
                    limit = str(quota["limitCny"])
            except ValueError:
                pass
    return dict(book=book, members=list(members), currency="CNY", revision=config.get("revision", 0),
                name=config.get("name", accounts[0]["name"]), note=config.get("note", same_value((a.get("note", "") for a in accounts), "")),
                included=same_value(a.get("included", True) for a in accounts), limitCny=limit,
                schedule=schedule, repaymentReminderMode=config.get("repaymentReminderMode", same_value(
                    d.get("repaymentReminderMode", "threeAndDue" if d.get("repaymentReminder") else "off") for d in displays)),
                reminderTime=config.get("reminderTime", same_value(d.get("reminderTime") for d in displays)))


def _signed_pair(event):
    if not event or event["kind"] not in ("transfer", "repayment") or len(event["postings"]) != 2:
        return None
    out = [(i, n) for i, n in event["postings"] if n < 0]
    inc = [(i, n) for i, n in event["postings"] if n > 0]
    return (out[0], inc[0]) if len(out) == len(inc) == 1 and out[0][0] != inc[0][0] else None


def _valuation(state, members):
    accounts = {a["id"]: a for a in state["accounts"] if not a.get("placeholder")}
    quotes = {}

    def convert(day, ident, amount, event):
        if not amount:
            return 0
        code = members[ident]["currency"]
        offset = 0
        pair = _signed_pair(event)
        if pair:
            (out, debit), (inc, receipt) = pair
            fee = event.get("fee", 0)
            fee = fee if type(fee) is int and 0 <= fee < -debit else 0
            if out in members and inc in members:
                # The two exchanged principals are internal. A real source fee
                # still leaves this card and belongs to its native debit.
                if ident == inc or (ident == out and amount == debit and not fee):
                    return 0
                if ident == out and amount == debit:
                    amount = -fee
            elif code != "CNY":
                if ident == inc and amount == receipt and accounts.get(out, {}).get("currency") == "CNY":
                    # The funding account's transfer fee isn't received by the card.
                    return -debit - fee
                if ident == out and amount == debit and accounts.get(inc, {}).get("currency") == "CNY":
                    if not fee:
                        return -receipt
                    amount, offset = -fee, -receipt
        if code == "CNY":
            return amount
        if event and event.get("currency") == code and event.get("rateTarget") == "CNY" and event.get("confirmedRate"):
            try:
                rate = Decimal(event["confirmedRate"])
                if rate.is_finite() and rate > 0:
                    return offset + converted_minor(amount, rate, "CNY")
            except (InvalidOperation, TypeError, ValueError):
                pass
        key = code, day
        if key not in quotes:
            quotes[key] = resolve(state, code, "CNY", day)
        quote = quotes[key]
        return offset + converted_minor(amount, quote["rate"], "CNY") if quote else None

    return convert


def _running_balances_cny(rows, members, permitted, convert):
    """Value the whole card after each original posting at its own dated quote.

    The conversion of a transfer leg is not a quote for the existing balance.
    Include all journal legs in the balances but emit only permitted row IDs.
    """
    def journal_key(row):
        event, _ = row
        clock = event.get("time") or "00:00"
        return event["date"], clock + ":00" if len(clock) == 5 else clock, event["id"]

    running = dict.fromkeys(members, 0)
    values = {}
    for event, legs in sorted(rows, key=journal_key):
        for ident, amount in legs:
            running[ident] += amount
        if permitted is None or event["id"] in permitted:
            amounts = [convert(event["date"], ident, amount, None) for ident, amount in running.items()]
            values[event["id"]] = None if None in amounts else str(sum(amounts))
    return values


def group_detail(state, request):
    book, ids, surface, as_of = (request.get(k) for k in ("book", "members", "surface", "asOf"))
    require(2 <= iso_date(as_of).year <= 9997, "账单日期无效")
    members = members_in_scope(state, book, ids, surface)
    # Keep other current-book accounts for exact transfer counterpart currency,
    # but only selected members contribute charges or appear as grouped rows.
    scoped = book_state(state, book)
    fields, since = _schedule(scoped, book, members, as_of)
    @lru_cache(maxsize=None)
    def period_for(day):
        return period_at(fields, day, since)

    active_cycle, next_issue, dates = detail_calendar(fields, as_of, since)
    dated = at_date(scoped, as_of)
    def cny_sum(amounts):
        converted = converted_balances(dated, members.values(), amounts, "CNY", as_of)
        return None if None in converted.values() else str(sum(converted.values()))

    net_debt = cny_sum({i: _activity(dated, i, signed_debt=True)[0]["debt"] for i in ids})
    debt = None if net_debt is None else str(max(0, int(net_debt)))
    pending, progress = installment_display(dated, members)
    pending = {key: cny_sum({i: row[key] for i, row in pending.items()}) for key in ("total", "interest")} if pending else None
    benefits = repayment_benefits(dated, (verified_profile(dated, book, a) for a in members.values()), members)
    bonus_ids = {row["bonus"] for row in benefits.values()}
    convert = _valuation(scoped, members)
    flows = {}
    journal_rows = []
    payments = defaultdict(int)
    net = defaultdict(int)
    openings = defaultdict(int)
    unknown_charges = set()
    unknown_payments = set()
    unknown_credit = set()
    unknown_opening_debt = set()
    permitted = {e["id"] for e in visible_events(scoped)} if surface == "visible" else None

    for event in scoped["events"]:
        day = event["date"]
        legs = [(i, n) for i, n in event["postings"] if i in members]
        if not legs:
            continue
        journal_rows.append((event, legs))
        if permitted is None or event["id"] in permitted:
            amounts = [convert(day, i, n, event) for i, n in legs]
            flows[event["id"]] = None if None in amounts else str(sum(amounts))
        if active_cycle and period_for(day):
            dates.add(day)

    def record(ident, day, amount, event, paid):
        if day > as_of or not (period := period_for(day)):
            return
        issue = period["statementDate"]
        opening = event and event["kind"] == "opening"
        if opening and since:
            return  # A signed schedule does not certify the imported opening as billed.
        value = convert(day, ident, -amount, event)
        if opening:
            if value is not None:
                openings[day] -= value
            else:
                (unknown_opening_debt if amount > 0 else unknown_payments).add(issue)
            return
        if value is not None:
            net[day] -= value
            if paid:
                payments[day] += value
        else:
            (unknown_payments if paid else unknown_credit if amount < 0 else unknown_charges).add(issue)

    if active_cycle:
        for ident in ids:
            _activity(dated, ident, statement_fields=fields, bonus_ids=bonus_ids,
                      record_charge=lambda day, amount, event, paid: record(ident, day, amount, event, paid))
    periods, opening_due = (statements(fields, active_cycle, net, payments, dates, as_of, since=since, openings=openings)
                            if active_cycle else ({}, 0))
    known_payment_periods = {period_for(day)["statementDate"] for day in payments.keys() | openings.keys()
                             if payments.get(day, 0) > 0 or openings.get(day, 0) < 0}
    first_unknown_charge = min(unknown_charges, default="9999")
    first_unknown_payment = min(unknown_payments, default="9999")
    # If a payment may have been absorbed by an unknown earlier debit, the
    # uncertainty can carry into a later cycle, not just the day of payment.
    first_unknown_debit = min(first_unknown_charge, min(unknown_opening_debt, default="9999"))
    first_uncertain_carry = min((issue for issue in known_payment_periods if issue >= first_unknown_debit), default="9999")
    first_unknown_credit = min(unknown_credit, default="9999")
    first_uncertain_total = min(first_unknown_payment, first_unknown_credit, first_uncertain_carry)
    last_payment = max(known_payment_periods | unknown_payments, default="")
    for issue, period in periods.items():
        # Earlier uncertain debt can consume a payment that would otherwise
        # lower this cycle. Never present the known-only calculation as exact.
        uncertain_total = issue in unknown_charges or issue >= first_uncertain_total
        uncertain_remaining = (uncertain_total or last_payment > issue >= first_unknown_charge
                               or (bool(unknown_payments) and period["remaining"] > 0))
        period["total"] = None if uncertain_total else str(period["total"])
        period["remaining"] = None if uncertain_remaining else str(period["remaining"])
        if issue in unknown_charges or issue in unknown_credit:
            period["hasCharges"] = None
    bill = None
    if active_cycle:
        if any(issue <= as_of for issue in unknown_opening_debt) or (opening_due and unknown_payments):
            opening_due = None
        bill = current_bill(fields, periods, as_of, opening_due)
        # Historical postings may use different FX rates. Do not cap a nonzero
        # historical sum at a mark-to-market figure, but honor a proven zero.
        if debt == "0":
            bill["remaining"] = "0"
        elif bill["remaining"] is not None:
            bill["remaining"] = str(bill["remaining"])
    return dict(book=book, members=ids, asOf=as_of, currency="CNY", schedule=fields,
                configuration=configuration(scoped, book, members, as_of, fields),
                debt=debt, nextIssue=next_issue, pendingInstallments=pending,
                installmentProgress={i: row for i, row in progress.items() if i in flows},
                repaymentBenefits={i: row for i, row in benefits.items() if i in flows and row["bonus"] in flows},
                billingCycle=active_cycle, statements=periods, flowsCny=flows,
                balancesCny=_running_balances_cny(journal_rows, members, permitted, convert),
                **({"currentBill": bill} if bill is not None else {}))
