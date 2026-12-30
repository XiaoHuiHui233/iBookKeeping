"""Read-only report facts. Archive metadata is evidence, not another ledger."""
from collections import defaultdict
from dataclasses import dataclass, field, replace
from datetime import datetime
from decimal import Decimal
from re import fullmatch

from .asset_preferences import settings_for, visible_events
from .categories import event_path
from .currency_catalog import converted_minor
from .entries import has_accounting_revisions
from .service import require
from .transfers import TRANSFER_TITLES
from .valuation import valid_rate

SPENDING = {"expense": "支出", "income": "收入"}
FLOW = ("还款", "收款", "转账", "充值", "借入", "借出")
METRICS = (*SPENDING.values(), "退款", "退款入账", "退款冲抵", "退款收入", "优惠", "手续费", "待报销", "已报销",
           "报销入账", "报销收入", "转账优惠", "还款优惠", "转账手续费", *FLOW)
ARCHIVED_INCOME = {"报销收入", "退款收入"}
ARCHIVED_COMPONENTS = {"转账优惠": "优惠", "还款优惠": "优惠", "转账手续费": "手续费"}
RECEIPTS = {"报销入账", "退款入账"}
ARCHIVED_CLAIMS = {"待报销", "已报销"}
FLOW_KINDS = {"transfer", "repayment", "principal"}
# Stored preset types in ui/accountTemplates.ts, never display/account names.
TOP_UP_TYPES = frozenset(("公交卡", "饭卡", "话费", "会员卡", "加油卡", "押金", "Apple ID", "八达通", "澳门通",
                          "Suica", "ICOCA", "PASMO", "WOWPASS", "Tmoney", "天猫超市卡", "京东超市卡", "京东E卡", "其他充值卡"))


def report_scope(state, query):
    for key, item_type in (("books", int), ("accounts", int), ("tags", str)):
        values = query.get(key, [])
        require(type(values) is list and all(type(value) is item_type for value in values), "统计筛选无效")
    require(type(query.get("convert", False)) is bool, "折算选项无效")
    book_ids = [book["id"] for book in state["books"]]
    if state["settings"].get("multiBookEnabled") is not True:
        book_ids = book_ids[:1]
    books, accounts, tags = (set(query.get(key, [])) for key in ("books", "accounts", "tags"))
    return (books.intersection(book_ids) if books else set(book_ids)), accounts, tags


def source_ids(data):
    ids = data.get("source_ids")
    if (type(ids) is not list or any(type(key) not in (str, int) or not str(key) for key in ids)
            or len(set(map(str, ids))) != len(ids)):
        return None
    return tuple(map(str, ids))


def decimal_minor(raw):
    # Do not silently round sub-cent evidence or accept an unknown currency as CNY.
    if type(raw) is not str or not fullmatch(r"[+-]?(?:[0-9]{1,13}(?:\.[0-9]{1,12})?|\.[0-9]{1,12})", raw):
        return None
    cents = Decimal(raw) * 100
    return int(cents) if cents == cents.to_integral_value() else None


@dataclass(frozen=True)
class ArchivedRow:
    book: int | None
    date: str
    currency: str
    status: str
    amount: int | None
    events: tuple
    data: dict
    payment: tuple | None = None
    payment_rejected: bool = False


def checked_payment(data, ids, legs, day, amount):
    principal, interest = data.get("principal_ids"), data.get("interest_id")
    if (type(principal) is not list or len(principal) != 2 or any(type(i) is not str for i in principal)
            or interest is not None and type(interest) is not str):
        return None
    expected = tuple(principal + ([interest] if interest is not None else []))
    if expected != ids or source_ids(data) != ids or data.get("date") != day:
        return None
    if any(legs[i][1].get("origin") != ("loan_interest_split" if i == interest else "import")
           or type(legs[i][1].get("part")) is not int or legs[i][1]["part"] != 1 for i in ids):
        return None
    paid, charge = data.get("principal_minor"), data.get("interest_minor")
    if (type(paid) is not int or type(charge) is not int or paid <= 0 or charge < 0 or bool(charge) != bool(interest)
            or amount is None or paid + charge != abs(amount)):
        return None
    return paid, charge, legs[interest][0]["id"] if interest is not None else None


def archived_rows(state, owner):
    """Link (row, leg, current event) all ways, within the authenticated ledger."""
    if owner is None:
        return ()
    from .extras.models import HistoryArchive, HistoryItem

    archive = HistoryArchive.objects.filter(ledger__owner=owner).values("id", "manifest").first()
    if not archive:
        return ()
    events = {e["id"]: e for e in state["events"]}
    books = {b["id"] for b in state["books"]}
    items = HistoryItem.objects.filter(archive_id=archive["id"])
    payments = defaultdict(list)
    for data in items.filter(kind="payment").values_list("data", flat=True).iterator():
        if type(data) is dict and (ids := source_ids(data)):
            payments[frozenset(ids)].append(data)
    legs = defaultdict(dict)
    for ref, ident, data in items.filter(kind="leg").values_list("reference", "event", "data").iterator():
        event = events.get(ident)
        if (event and type(data) is dict and data.get("status") == "native" and type(data.get("row")) in (str, int)
                and ref in (source_ids(event.get("historical", {})) or ())):
            legs[str(data["row"])][ref] = event, data
    manifest = archive["manifest"]
    archive_book = manifest.get("book") if type(manifest) is dict else None
    rows = []
    for ref, data in items.filter(kind="row").values_list("reference", "data").iterator():
        if type(data) is not dict:
            continue
        ids = source_ids(data)
        status, currency, disposition = (data.get(k) for k in ("source_status", "currency", "disposition"))
        if ids is None or type(status) is not str or type(currency) is not str:
            continue
        try:
            stamp = datetime.strptime(data["date"], "%Y/%m/%d %H:%M:%S").date().isoformat()
        except (KeyError, ValueError, TypeError):
            continue
        matches = legs.get(ref, {})
        payment = None
        payment_rejected = False
        amount = decimal_minor(data.get("source_amount"))
        if disposition == "posted":
            if not ids or set(ids) != matches.keys():
                continue  # stale, deleted, missing or contradictory link
            linked = {event["id"]: event for event, _ in matches.values()}
            linked_books = {event["book"] for event in linked.values()}
            if len(linked_books) != 1 or any(event["date"] != stamp or has_accounting_revisions(event) for event in linked.values()):
                continue
            book, = linked_books
            if "book" in data and data["book"] != book:
                continue
            if status.strip() == "还款" and (proofs := payments.get(frozenset(ids))):
                payment = checked_payment(proofs[0], ids, matches, stamp, amount) if len(proofs) == 1 else None
                payment_rejected = payment is None
        elif disposition == "history_only" and not ids and not matches:
            linked = {}
            book = data.get("book", archive_book)
        else:
            continue
        if (book is None and disposition == "history_only") or (type(book) is int and book in books):
            rows.append(ArchivedRow(book, stamp, currency, status.strip(), amount, tuple(linked), data,
                                    payment, payment_rejected))
    # The verified legacy archive format imports exactly one worksheet book.
    # For rows without source IDs, infer that book only from live, fully matched
    # source rows, and refuse a second native/proven book even if filtered out.
    if type(manifest) is dict and {"version", "hashes", "records_sha256"} <= manifest.keys():
        linked_books = {row.book for row in rows if row.events}
        historical_books = {event["book"] for event in events.values() if source_ids(event.get("historical", {}))}
        if len(linked_books) == 1 and linked_books == historical_books:
            book, = linked_books
            rows = [replace(row, book=book) if row.book is None else row for row in rows]
    return tuple(row for row in rows if row.book is not None)


@dataclass
class Contribution:
    book: int
    date: str
    event: dict | None = None
    categories: dict = field(default_factory=dict)
    metrics: dict = field(default_factory=dict)
    missing_currency: str | None = None

    def category(self, metric, operation, path, amount):
        if amount:
            key = (metric, operation, path)
            self.categories[key] = self.categories.get(key, 0) + amount
            self.metric(SPENDING[metric], amount)

    def metric(self, label, amount):
        if amount is None:
            self.metrics[label] = None
        elif amount and (label not in self.metrics or self.metrics[label] is not None):
            self.metrics[label] = self.metrics.get(label, 0) + amount


    def converted(self, target):
        result = Contribution(self.book, self.date, self.event)
        if not self.metrics:
            return result
        try:
            rate = valid_rate(self.event.get("confirmedRate")) if self.event.get("rateTarget") == target else None
        except ValueError:
            rate = None
        if target == "CNY" and self.event.get("cardCny"):
            lock = next((v for v in self.event["cardCny"].values() if v["currency"] == self.event["currency"]), None)
            if lock:
                rate = lock["rate"]
        if rate is None:
            result.missing_currency = self.event["currency"]
            result.metrics = dict.fromkeys(self.metrics)
            return result
        for (direction, operation, path), amount in self.categories.items():
            result.category(direction, operation, path, converted_minor(amount, rate, target))
        for label, amount in self.metrics.items():
            if label not in SPENDING.values():
                result.metric(label, None if amount is None else converted_minor(amount, rate, target))
        return result


def legacy_purchase_amount(event, row):
    expense = event["expense"]
    if (row is None or row.status != "支出" or row.currency != event["currency"] or
            event["kind"] != "expense" or row.data.get("refund") in (None, "", 0, "0")):
        return expense, 0
    gross, refunded = row.amount, decimal_minor(row.data["refund"])
    if len(row.events) != 1 or gross is None or refunded is None or refunded < 0:
        return expense, None
    original = abs(gross)
    reduction = min(original, refunded)
    if expense in (original, original - reduction):
        return original - reduction, reduction
    return expense, None  # Not enough evidence to choose a before/after basis.


def record_refund_cash(fact, amount):
    fact.metric("退款", amount)
    fact.metric("退款入账", amount)


def native_contribution(state, event, archive_row=None, *, archive_status=None, outside_expenses=False):
    fact = Contribution(event["book"], event["date"], event)
    if event.get("excludeStats"):
        return fact
    kind = event["kind"]
    operation = "income" if kind == "income" else "expense"
    path = event_path(state, event)
    # The independently archived surplus is the income source for migrated
    # reimbursement cash; the same surplus must not also come from its cash leg.
    if not (kind == "refund" and archive_status == "报销入账" and archive_row is not None):
        fact.category("income", operation, path, event["income"])
    if kind in FLOW_KINDS:
        for label, key in (("手续费", "fee"), ("房贷利息", "interest")):
            fact.category("expense", "", label, event.get(key, 0))
    elif kind != "metadata" and not outside_expenses:
        amount, covered = legacy_purchase_amount(event, archive_row)
        fact.category("expense", operation, path, amount)
        fact.metric("退款冲抵", covered)
    # Cash benefits belong to the income leg (and its currency) only. Instant
    # savings have no income leg and belong to the net-debited transfer.
    benefit = event.get("transferBenefit") or {}
    if "benefitOf" in event or benefit.get("mode") == "instant":
        amount = event["income"] if "benefitOf" in event else benefit["amount"]
        fact.metric("优惠", amount)
        fact.metric("转账优惠", amount)
    else:
        fact.metric("优惠", event.get("discount", 0))
    fact.metric("手续费", event.get("fee", 0))
    if kind == "transfer" and archive_status not in ARCHIVED_COMPONENTS:
        fact.metric("转账手续费", event.get("fee", 0))
    if kind == "refund" and archive_status != "报销入账":
        record_refund_cash(fact, sum(amount for _, amount in event["postings"]))
        if archive_status != "退款入账":
            fact.metric("退款冲抵", event.get("refunded", max(0, -event["expense"])))
        fact.metric("退款收入", event["income"])
    if kind == "receipt":
        fact.metric("已报销", event.get("allocated", max(0, -event["expense"])))
        fact.metric("报销入账", sum(amount for _, amount in event["postings"]))
        fact.metric("报销收入", event["income"])
    return fact


def add_archived_metrics(fact, event, status, row, currency, accounts):
    if status in ARCHIVED_INCOME:
        if event["kind"] == "income":
            fact.metric(status, event["income"])
    elif status in ARCHIVED_COMPONENTS:
        general = ARCHIVED_COMPONENTS[status]
        amount = event.get("fee" if general == "手续费" else "discount", 0)
        if not amount and row is not None and row.amount is not None and row.currency == currency:
            # A standalone component must match an actual posting or native
            # accounting contribution. Similar amounts in other rows are not links.
            n = abs(row.amount) if general == "手续费" else row.amount
            delta = -n if general == "手续费" else n
            if ((len(event["postings"]) == 1 and event["postings"][0][1] == delta)
                    or n == (event["expense"] if general == "手续费" else event["income"])):
                amount = n
                fact.metric(general, amount)
                if general == "手续费" and not event["expense"]:
                    fact.category("expense", "", "手续费", amount)
        fact.metric(status, amount or (None if row is not None and row.amount != 0 else 0))
    elif status == "报销入账" and event["kind"] == "refund":
        cash = sum(n for i, n in event["postings"] if accounts.get(i, {}).get("currency") == currency)
        fact.metric("报销入账", cash)
        if row is None:
            fact.metric("报销收入", event["income"])


def top_up_account(account):
    kind, subtype = account.get("kind"), account.get("subtype")
    if account.get("placeholder") or kind in ("借入", "借出", "信贷", "信用账户", "房贷"):
        return False
    if kind == "充值账户" or kind in TOP_UP_TYPES:
        return True
    if subtype:
        return kind in ("其他", "日常账户") and subtype in TOP_UP_TYPES
    badge = account.get("importedBadge") or {}
    return badge.get("type") == "preset" and badge.get("label") in TOP_UP_TYPES


def native_flow(fact, event, currency, account_index, archive_status):
    if event["currency"] != currency or event["kind"] not in FLOW_KINDS or event.get("excludeStats"):
        return
    # Posting directions, not list order or current FX, establish actual legs.
    debits = [(account_index.get(i, {}), -n) for i, n in event["postings"] if n < 0]
    credits = [(account_index.get(i, {}), n) for i, n in event["postings"] if n > 0]
    if len(debits) > 1 or len(credits) > 1:
        return
    (source, debit), (target, credit) = (debits or [({}, None)])[0], (credits or [({}, None)])[0]
    if event["kind"] == "transfer" and archive_status in (None, "转账") and top_up_account(target):
        label = "充值"
    elif archive_status in FLOW:
        label = archive_status
    elif event["kind"] == "repayment":
        label = "还款"
    elif source and target:
        label = TRANSFER_TITLES.get(source.get("kind"), {}).get(target.get("kind"), "转账")
        label = {"收回借款": "收款", "放款": "借入"}.get(label, label)
    elif event["kind"] == "transfer":
        label = "转账"
    else:
        return  # Liability / installment-creation headers are not a flow.
    principal = event.get("principal", event.get("gross"))
    if principal is None:
        if debit is not None:
            principal = debit - event.get("interest", 0) - event.get("fee", 0)
        elif credit is not None and target.get("currency", currency) == currency:
            principal = credit
    if principal is None or principal >= 0:
        fact.metric(label, principal)


def reimbursement_links(state, events):
    claims = {c["event"]: c for c in state["claims"]}
    by_id = {c["id"]: c for c in claims.values()}
    settlements = defaultdict(list)
    sources = {}
    for event in events.values():
        if event["kind"] != "receipt" or (claim := by_id.get(event.get("claim"))) is None:
            continue
        source = events.get(claim["event"])
        if (source and source["book"] == event["book"] and source["currency"] == event["currency"]
                and source["date"] <= event["date"]):
            settlements[source["id"]].append(event)
            sources[event["id"]] = source
    return claims, settlements, sources


def pending_as_of(claim, settlements, as_of, latest):
    if as_of < latest and any(k in claim for k in ("actual", "receiptEvents", "displayMinor")):
        # A historical closing balance is not an event-by-event timeline.
        return None
    return claim["remaining"] + sum(e.get("settledMinor", e.get("allocated", 0))
                                    for e in settlements if e["date"] > as_of)


def archived_reimbursed_amount(row, event, claim):
    # Use the verified original claim, not the independently posted receipt.
    # A multi-event row cannot establish the amount of each individual claim.
    if (claim is None or claim.get("remaining") != 0 or row.currency != event["currency"]
            or row.events != (event["id"],) or row.amount is None):
        return None
    amount = claim.get("expense", event["expense"])
    return amount if type(amount) is int and amount == abs(row.amount) else None


def cutoff_books(state, books):
    return {book for book in books if (prefs := settings_for(state, book))["enabled"] and prefs["throughToday"]}


def split_flow(row, events, accounts, currency):
    """An approved row identity can cover multiple one-sided native events."""
    if row.currency != currency:
        return 0
    if row.payment_rejected or row.payment is not None and row.payment[1]:
        return None  # Explicit payment with a missing/inconsistent interest leg.
    debit = credit = 0
    for e in events:
        if e["kind"] not in FLOW_KINDS:
            return None
        paid_out = False
        for ident, amount in e["postings"]:
            if accounts.get(ident, {}).get("currency") != currency:
                continue
            if amount < 0:
                debit -= amount
                paid_out = True
            else:
                credit += amount
        if paid_out and e["currency"] == currency:
            debit -= e.get("fee", 0) + e.get("interest", 0)
    if not (debit or credit):
        return None
    if row.amount is not None:
        return abs(row.amount) if abs(row.amount) in (debit, credit) else None
    return (debit or credit) if debit == credit or not (debit and credit) else None


def mortgage_parts(row, events, accounts):
    # These exact legs belong to one original repayment. Require the real
    # principal pair and its actual interest leg, not coincident postings.
    if row.status != "还款" or row.payment_rejected or row.amount is None or len(events) < 2:
        return None
    interest = [e for e in events if e["kind"] == "expense"]
    if len(interest) != 1:
        return None
    charge, = interest
    if (charge["currency"] != row.currency or charge["income"] or charge["expense"] <= 0
            or len(charge["postings"]) != 1 or charge["postings"][0][1] != -charge["expense"]):
        return None
    payer = charge["postings"][0][0]
    cash = defaultdict(int)
    for e in events:
        if e is charge:
            continue
        if (e["kind"] not in FLOW_KINDS or e["income"] or e["expense"] or
                any(accounts.get(i, {}).get("currency") != row.currency or (n < 0 and i != payer)
                    for i, n in e["postings"])):
            return None
        for ident, n in e["postings"]:
            cash[ident] += n
    debit = -cash.pop(payer, 0)
    if debit <= 0 or len(cash) != 1 or debit != sum(cash.values()) or abs(row.amount) != debit + charge["expense"]:
        return None
    if row.payment is not None and row.payment != (debit, charge["expense"], charge["id"]):
        return None
    return charge["id"], debit + charge["expense"]


def report_projection(state, query, start, end, currency, history, *, today):
    as_of = min(today, end)
    books, accounts, tags = report_scope(state, query)
    capped = cutoff_books(state, books)
    visible = {e["id"]: e for e in visible_events(state) if e["book"] in books}
    events = {e["id"]: e for e in state["events"]}
    account_index = {a["id"]: a for a in state["accounts"]}
    claims, settlements, receipt_sources = reimbursement_links(state, events)
    receipt_inventory = set(state.get("reimbursementReceiptInventory", ()))
    for ident, claim in claims.items():
        source = events.get(ident)
        if source:
            receipt_inventory.update(i for i in claim.get("receiptEvents", ())
                                     if i in events and events[i]["book"] == source["book"])

    def in_scope(event):
        return ((not accounts or any(i in accounts for i, _ in event["postings"])
                 or accounts.intersection(event.get("cardRepayment", {}).get("members", [])))
                and (not tags or tags.intersection(event["tags"])))

    def in_dates(day, book):
        return start <= day <= (as_of if book in capped else end)

    selected = {ident: event for ident, event in visible.items() if in_dates(event["date"], event["book"]) and in_scope(event)}
    archived = [row for row in history if row.book in books and in_dates(row.date, row.book)]
    legacy_claims = {ident for row in history if row.status in ARCHIVED_CLAIMS for ident in row.events
                     if events[ident]["currency"] == row.currency
                     and events[ident]["kind"] in ("expense", "installment")}
    mappings = defaultdict(list)
    for row in archived:
        for ident in row.events:
            mappings[ident].append(row)
    split_members = {ident for row in archived if row.status in FLOW and len(row.events) > 1 for ident in row.events}

    def is_excluded(event):
        source = receipt_sources.get(event["id"]) if event["kind"] == "receipt" else events.get(event.get("original"))
        return (event.get("excludeStats") or source and source["book"] == event["book"]
                and source["currency"] == event["currency"] and source.get("excludeStats"))

    mortgage_payments = {}
    mortgage_interest = set()
    for row in archived:
        if (row.status == "还款" and len(row.events) > 1 and
                all(i in visible and len(mappings[i]) == 1 and not is_excluded(visible[i]) for i in row.events) and
                (payment := mortgage_parts(row, [visible[i] for i in row.events], account_index)) is not None):
            charge, total = payment
            mortgage_payments[row.events] = total
            mortgage_interest.add(charge)

    for ident, event in selected.items():
        row = mappings[ident][0] if len(mappings[ident]) == 1 else None
        status = row.status if row else None
        if event["kind"] == "refund" and ident in receipt_inventory and status is None:
            status = "报销入账"
        if is_excluded(event):
            if event["currency"] == currency:
                yield Contribution(event["book"], event["date"], event)
            continue
        if event["currency"] == currency or query.get("convert"):
            # iCost puts migrated claim origins and their recoveries outside
            # ordinary expenditure. Native claims still use the booked offset
            # on their receipt date, unless their origin is such a legacy row.
            source = receipt_sources.get(ident)
            outside_expenses = (ident in legacy_claims or ident in mortgage_interest or
                                (status in RECEIPTS and event["kind"] == "refund") or
                                source is not None and source["id"] in legacy_claims)
            fact = native_contribution(state, event, row, archive_status=status, outside_expenses=outside_expenses)
            add_archived_metrics(fact, event, status, row, event["currency"], account_index)
            claim = claims.get(ident)
            if status == "已报销" and event["kind"] in ("expense", "installment"):
                fact.metric("已报销", archived_reimbursed_amount(row, event, claim))
            elif claim is not None and event["date"] <= as_of:
                fact.metric("待报销", pending_as_of(claim, settlements[ident], as_of, today))
            if event["currency"] != currency:
                fact = fact.converted(currency)
        else:
            fact = Contribution(event["book"], event["date"], event)
        if ident not in split_members and status not in ARCHIVED_COMPONENTS:
            native_flow(fact, event, currency, account_index, status)
        if event["currency"] == currency or fact.metrics:
            yield fact
    for row in archived:
        fact = Contribution(row.book, row.date)
        if row.events:
            if (len(row.events) > 1 and row.status in FLOW and
                    all(i in selected and len(mappings[i]) == 1 and not is_excluded(selected[i]) for i in row.events)):
                if row.events in mortgage_payments:
                    if row.currency == currency:
                        fact.metric(row.status, mortgage_payments[row.events])
                else:
                    fact.metric(row.status, split_flow(row, [selected[i] for i in row.events], account_index, currency))
        elif not accounts and not tags and not row.data.get("excludeStats"):
            if row.currency == currency:
                if row.status in ARCHIVED_INCOME:
                    fact.category("income", "", row.status, row.amount)
                    fact.metric(row.status, row.amount)
                    if row.amount is None:
                        fact.metric("收入", None)
                elif row.status in ARCHIVED_COMPONENTS:
                    general = ARCHIVED_COMPONENTS[row.status]
                    amount = abs(row.amount) if row.amount is not None and general == "手续费" else row.amount
                    if general == "手续费":
                        fact.category("expense", "", "手续费", amount)
                    fact.metric(general, amount)
                    fact.metric(row.status, amount)
                elif row.status == "退款入账":
                    record_refund_cash(fact, row.amount)
                elif row.status == "报销入账":
                    fact.metric(row.status, row.amount)
            elif query.get("convert") and row.status in ARCHIVED_INCOME and row.amount != 0:
                # A subtotal without a posted event has no confirmed FX rate.
                fact.missing_currency = row.currency
                fact.metric("收入", None)
                fact.metric(row.status, None)
        if fact.metrics:
            yield fact
