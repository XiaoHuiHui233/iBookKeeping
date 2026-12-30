"""One read-only CNY statement projection for an explicitly grouped credit card."""
from collections import defaultdict
from functools import lru_cache

from .card_cny import converter, credit_partitions, repayment_amount, timeline
from .asset_preferences import book_state, settings_for, visible_events
from .credit import _activity, at_date, credit_display_schedule, installment_display
from .credit_accounts import iso_date
from .credit_display import SCHEDULE_FIELDS, active, group_quota_accounts, repayment_benefits, verified_profile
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
    matches = [group for group in state.get("accountPresentationGroups", ()) if set(ids).intersection(group)]
    require(len(matches) == 1, "合并信用成员未获核实")
    for members, current_surface in credit_partitions(state, book):
        if ids == list(members) and surface == current_surface:
            return members
    raise ValueError("合并信用账户身份或入口已改变")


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

    permitted = {e["id"] for e in visible_events(scoped)} if surface == "visible" else None
    closing, flows, balances, repayments, _ = timeline(scoped, members, as_of, permitted)
    debt = None if closing is None else str(max(0, -closing))
    pending, progress = installment_display(dated, members)
    pending = {key: cny_sum({i: row[key] for i, row in pending.items()}) for key in ("total", "interest")} if pending else None
    benefits = repayment_benefits(dated, (verified_profile(dated, book, a) for a in members.values()), members)
    bonus_ids = {row["bonus"] for row in benefits.values()}
    convert = converter(scoped, members)
    payments = defaultdict(int)
    net = defaultdict(int)
    openings = defaultdict(int)
    unknown_charges = set()
    unknown_payments = set()
    unknown_credit = set()
    unknown_opening_debt = set()
    for event in scoped["events"]:
        day = event["date"]
        payment = repayment_amount(event, members)
        if payment is None and not any(i in members for i, _ in event["postings"]):
            continue
        if active_cycle and period_for(day):
            dates.add(day)
            if payment is not None and day <= as_of:
                payments[day] += payment
                net[day] -= payment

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
        # A missing older debit can absorb any amount of later cash.
        if debt is None:
            bill["remaining"] = None
        elif debt == "0":
            bill["remaining"] = "0"
        elif bill["remaining"] is not None:
            bill["remaining"] = str(bill["remaining"])
    return dict(book=book, members=ids, asOf=as_of, currency="CNY", schedule=fields,
                configuration=configuration(scoped, book, members, as_of, fields),
                debt=debt, nextIssue=next_issue, pendingInstallments=pending,
                installmentProgress={i: row for i, row in progress.items() if i in flows},
                repaymentBenefits={i: row for i, row in benefits.items() if i in flows and row["bonus"] in flows},
                billingCycle=active_cycle, statements=periods, flowsCny=flows,
                balancesCny=balances, repaymentsCny=repayments,
                **({"currentBill": bill} if bill is not None else {}))
