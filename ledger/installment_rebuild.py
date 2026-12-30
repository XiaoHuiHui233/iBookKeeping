"""Version one of the confirmed installment replacement command."""
from bisect import bisect_left
from hashlib import sha256
import json

from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac

from .asset_preferences import book_state, visible_events
from .credit import monthly_summaries
from .entries import linked_events, latest_adjustments
from .extras.models import HistoryItem
from .installments import FIELDS, build
from .models import Ledger, Receipt
from .plans import post_term
from .service import event, lookup, money, require


def digest(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    return sha256(encoded).hexdigest()


def owned_events(ledger, state, plan):
    """Resolve creation/confirmation and scheduler evidence within this ledger."""
    ident = plan["id"]
    journal = ledger.command_set
    origin = journal.filter(action__in=("createInstallment", "installment"), result__id=ident).first()
    require(origin or plan.get("continuationVersion"), "缺少本地分期创建凭据")
    batch = state.get("historicalInstallments", {})
    cards = [card for card in batch.get("cards", [])
             if card.get("key") == plan.get("sourceKey") and batch.get("book") == plan["params"]["book"]]
    if plan.get("continuationVersion"):
        from .historical_installments import RESUME
        require(len(cards) == 1 and journal.filter(action=RESUME, result__id=ident).exists(),
                "缺少历史续期来源凭据")
    else:
        cards = []
    history = {link["event"]: link for card in cards for link in card["links"]}
    require(len(history) == sum(len(card["links"]) for card in cards), "历史流水关联重复")
    events = {e["id"]: e for e in state["events"]}
    owned = set()
    if plan.get("generation"):
        previous = journal.filter(action="rebuildInstallment", result__id=ident,
                                  result__generation=plan["generation"]).first()
        require(previous is not None, "缺少已确认的重建命令")
        evidence = previous.result["generated"]
        for eid, fingerprint in evidence:
            require(eid in events and digest(events[eid]) == fingerprint, f"流水 #{eid} 已有补充或更改")
            owned.add(eid)
    retained = {}
    editors = journal.filter(result__id=ident, action__in=("createInstallment", "installment",
        "editInstallment", "renameInstallment", "rebuildInstallment")).order_by("pk")
    edit_keys, configurations = [], []
    config = {}
    for command in editors:
        config = {**config, **{k: v for k, v in command.payload.items() if k in FIELDS}}
        configurations.append(config)
        edit_keys.append(command.pk)
    ticks = {cmd.key: cmd for cmd in journal.filter(action="tick", payload__group="installments", payload__id=ident)}
    for index, row in enumerate(plan["rows"]):
        eid = row["posted"]
        legs = [link for link in history.values() if link.get("role") != "header"
                and link.get("ordinal") == index + 1]
        if legs:
            require(len(legs) == 1 and (not eid or eid == legs[0]["event"]), f"第 {index+1} 期历史腿无法逐笔对应")
            eid = legs[0]["event"]
        if not eid:
            continue
        entry = events.get(eid)
        require(entry is not None, f"第 {index+1} 期缺少来源流水")
        if plan.get("continuationVersion") and eid in history:
            params = plan["params"]
            require(entry["book"] == params["book"] and entry["currency"] == params["currency"], "历史流水账本或币种不符")
            require(history[eid].get("ordinal") == index+1, "历史关联期次不符")
            amount = row["principal"] + row["interest"]
            require(entry["date"] == row["date"] and entry["postings"] == [[params["account"], -amount]],
                    f"第 {index+1} 期真实历史流水日期、账户或金额不符")
            retained[index] = {**row, "posted":eid}
            continue
        key = f"schedule/installments/{ident}/{row['date']}"
        if plan.get("generation"):
            key += f"/{plan['generation']}"
        cmd = ticks.get(key)
        require(entry.get("plan") == ident and entry["kind"] == "installment"
                and entry["date"] == row["date"] and (eid in owned or cmd and
                cmd.result.get("executedAt") and entry.get("executedAt") == cmd.result["executedAt"]),
                f"第 {index+1} 期缺少可核验的排期流水凭据")
        if eid not in owned:
            require(entry.get("location") is None, "分期流水已补充位置")
            if cmd.result.get("eventDigest"):
                require(digest(entry) == cmd.result["eventDigest"], "分期账单已被补充")
            else:
                # Legacy schedulers recorded the actual execution time but no digest.
                # Recover the note effective at posting, including intervening metadata edits.
                previous_index = bisect_left(edit_keys, cmd.pk) - 1
                at_posting = configurations[previous_index] if previous_index >= 0 else plan["params"]
                for field, default in (("note", ""), ("tags", []), ("excludeBudget", False), ("excludeStats", False)):
                    require(entry.get(field, default) == at_posting.get(field, default), "旧流水备注、标签或标记含补充内容")
                require(entry.get("category") == (at_posting.get("category") or "其他"), "旧流水分类已修改")
        p = plan["params"]
        principal = row["principal"] if p["mode"] == "purchase" else 0
        debit = row["interest"] + (0 if p.get("upfront") else principal)
        require(entry["currency"] == p["currency"] and entry["postings"] == [[p["account"], -debit]]
                and entry["expense"] == principal + row["interest"] and entry["income"] == 0,
                f"第 {index+1} 期自动流水账户、币种或金额不符")
        owned.add(eid)
    if plan.get("continuationVersion"):
        mapped = {row["posted"] for row in retained.values()}
        require(all(link.get("role") == "header" or eid in mapped for eid, link in history.items()),
                "历史分拆流水缺少可逐笔核实的对应期次")
    if origin and not plan.get("generation") and plan["params"].get("upfront") and plan["params"]["mode"] == "purchase":
        principals = [e for e in events.values() if e.get("plan") == ident and e["kind"] == "principal"]
        command = next((c for c in editors if c.action in ("createInstallment", "installment", "editInstallment")
                        and c.payload.get("mode") == "purchase" and c.payload.get("upfront")), None)
        require(command and len(principals) == 1, "缺少一次性本金创建或编辑凭据")
        source = command.payload
        entry = principals[0]
        expected = -sum(row["principal"] for row in plan["rows"] if not row.get("skipped"))
        require(source.get("book") == plan["params"]["book"] == entry["book"]
                and source.get("account") == plan["params"]["account"]
                and sum(r["principal"] for r in plan["rows"]) == money(source["amount"], currency=entry["currency"])
                and entry["currency"] == plan["params"]["currency"]
                and entry["date"] == source["date"] and entry["postings"] == [[source["account"], expected]]
                and entry["expense"] == entry["income"] == 0 and entry["note"] == source.get("note", "")
                and entry.get("tags", []) == source.get("tags", []) and not entry.get("location")
                and entry.get("category") == (source.get("category") or "其他")
                and all(entry.get(k, False) == source.get(k, False) for k in ("excludeBudget", "excludeStats")),
                "一次性本金流水与创建或编辑记录不符")
        owned.add(entry["id"])
    actual = {e["id"] for e in events.values() if e.get("plan") == ident} - {r["posted"] for r in retained.values()}
    require(owned == actual and all(events[i]["kind"] in ("installment", "principal")
                                    and events[i]["book"] == plan["params"]["book"] for i in owned),
            "存在无法核实来源的计划流水")
    automatic_fields = set("id book date time timezone kind postings expense income currency category note tags location excludeStats excludeBudget plan executedAt revision cardCny".split())
    require(all(events[i].keys() <= automatic_fields for i in owned), "流水含迁入资料或手工补充字段，须保留")
    return owned, retained


def calculate(ledger, data):
    s = ledger.state
    require(all(type(data.get(k)) is int for k in ("id", "version", "book", "paidCount")), "编号或已入账期数无效")
    plan = lookup(s["installments"], data["id"])
    old = plan["params"]
    require(not plan["archived"], "分期已归档")
    require(plan.get("version", 1) == data["version"], "计划已变更，请重新预览")
    require(all(data.get(k) == old.get(k) for k in ("book", "account", "mode", "currency", "event")), "原消费、类型、账户及账本须保留")
    p = {k: v for k, v in old.items() if k in FIELDS or k in ("time", "timezone")}
    p.update({k: data[k] for k in FIELDS if k in data}, startOrdinal=1)
    paid, generate = data["paidCount"], data["generatePaid"]
    require(type(generate) is bool and type(p["count"]) is int and 0 <= paid <= p["count"], "请核对已入账期数")
    rows = build(s, p, plan["id"], data.get("tagVersion"), partial=True)
    owned, retained = owned_events(ledger, s, plan)
    others = [x for x in s["installments"] if x is not plan]
    linked = linked_events({**s, "installments": others})
    require(not Receipt.objects.filter(ledger=ledger, event__in=owned).exists(), "待替换流水有关联附件")
    require(not HistoryItem.objects.filter(archive__ledger=ledger, event__in=owned).exists(), "待替换流水关联补充档案")
    require(latest_adjustments(s).get(p["account"], 0) < plan["id"], "此账户在计划创建后有绝对余额调整，无法安全冲回原分录")
    for eid in owned:
        require(eid not in linked, f"流水 #{eid} {linked.get(eid, '')}")
    if plan.get("continuationVersion"):
        require(not (p["mode"] == "purchase" and (p["upfront"] or old.get("upfront"))),
                "历史一次性计欠缺少可拆分本金凭据")
    for i, row in retained.items():
        require(i < paid and all(row[k] == rows[i][k] for k in ("date", "principal", "interest")),
                f"第 {i+1} 期关联真实历史流水，须保留其日期、本金与利息")
        rows[i]["posted"] = row["posted"]
    for i, row in enumerate(rows[:paid]):
        row["skipped"] = not generate and i not in retained
    was_finished = not plan["next"]
    old_rows = plan["rows"]
    months = sorted({r["date"][:7] for r in rows + old_rows})
    if p["mode"] == "bill":
        months = sorted(set(months) | {lookup(s["events"], p["event"])["date"][:7]})
    def balances():
        scoped = book_state(s, p["book"])
        return monthly_summaries(scoped, p["account"], months)
    def expenses():
        totals = dict.fromkeys(months, 0)
        for e in visible_events(s):
            month = e["date"][:7]
            if month in totals and e["book"] == p["book"] and e["currency"] == p["currency"] and not e.get("excludeStats"):
                totals[month] += e["expense"]
        return totals
    before_expense = expenses()
    before = balances()
    removed = [e for e in s["events"] if e["id"] in owned]
    for e in removed:
        for account, delta in e["postings"]:
            lookup(s["accounts"], account)["balance"] -= delta
    s["events"] = [e for e in s["events"] if e["id"] not in owned]
    begin = len(s["events"])
    active = [r for r in rows if not r["skipped"] and not r["posted"]]
    plan.update(format=2, params=p, rows=rows, next=active[0]["date"] if active else None,
                version=plan.get("version", 1)+1, generation=plan.get("generation", 0)+1)
    if p["mode"] == "purchase" and p["upfront"] and active:
        event(s, p, "principal", [[p["account"], -sum(r["principal"] for r in active)]], plan=plan["id"])
    for row in rows[:paid]:
        if not row["skipped"] and not row["posted"]:
            post_term(s, plan, {**p, "date": row["date"]})
    added = s["events"][begin:]
    after_expense = expenses()
    return dict(reactivated=bool(was_finished and plan["next"]), id=plan["id"], oldRows=old_rows, rows=rows, removed=removed, added=added,
                next=plan["next"], before=before, after=balances(),
                retainedIds=[r["posted"] for r in retained.values()],
                expenseBefore=before_expense, expenseAfter=after_expense,
                expenseDelta=sum(after_expense.values()) - sum(before_expense.values()))


def process(ledger, data, *, preview=False, replay=False):
    args = dict(data)
    confirmation = args.pop("confirmation", None)
    state = ledger.state
    evidence = args.pop("journalEvidence", None)
    fingerprint = None if replay else digest([state, args])
    result = calculate(ledger, args)
    proof = {"version": 1, "digest": digest([args, result["oldRows"], result["removed"],
             result["rows"], result["added"], result["retainedIds"]])}
    if replay:
        require(evidence == proof, "分期重建日志版本或账务凭据不符")
        return result
    require(evidence is None, "交互确认参数无效")
    affected = {e["id"] for e in result["removed"]} | set(result["retainedIds"])
    if args.get("event"):
        affected.add(args["event"])
    receipts = list(Receipt.objects.filter(ledger=ledger, event__in=affected)
                    .order_by("pk").values_list("pk", "event", "digest", "name"))
    supplemental = list(HistoryItem.objects.filter(archive__ledger=ledger, event__in=affected)
                        .order_by("pk").values_list("pk", "event", "kind", "reference"))
    signature = salted_hmac("installment-rebuild-v1", digest([fingerprint, receipts, supplemental])).hexdigest()
    result["journalEvidence"] = proof
    if preview:
        return {**result, "confirmation": {"state": fingerprint, "signature": signature}}
    require(isinstance(confirmation, dict) and confirmation.get("state") == fingerprint and
            (replay or constant_time_compare(signature, confirmation.get("signature", ""))),
            "账务状态或配置已改变，请重新预览")
    return result


@transaction.atomic
def preview(user, data):
    require(type(data.get("owner")) is int and data["owner"] == user.pk, "登录账户已切换")
    ledger = Ledger.objects.select_for_update().filter(owner=user).first()
    require(ledger is not None, "账本不存在")
    return process(ledger, data, preview=True)
