"""Synthetic command journal on temporary SQLite or a dedicated PostgreSQL fixture."""
import os
import json
import sys
from hashlib import sha256
from unittest import TestCase
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from tempfile import TemporaryDirectory
    fixture_directory = TemporaryDirectory(prefix="installment-database-")
    from django.conf import settings
    database = {"ENGINE": "django.db.backends.sqlite3", "NAME": str(Path(fixture_directory.name) / "fixture.sqlite3"),
                "OPTIONS": {"transaction_mode":"IMMEDIATE", "timeout":10}}
    socket = os.environ.get("IBOOK_FIXTURE_PG_SOCKET")
    if socket:
        import atexit
        import uuid
        import psycopg
        from psycopg import sql
        assert Path(socket).is_absolute()
        schema = "fixture_" + uuid.uuid4().hex
        parameters = dict(dbname="installment_fixture", user="fixture", host=socket, password="", port=5432)
        admin = psycopg.connect(**parameters, autocommit=True)
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        def cleanup():
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
            admin.close()
        atexit.register(cleanup)
        database = dict(ENGINE="django.db.backends.postgresql", NAME="installment_fixture", USER="fixture",
                        HOST=socket, PORT=5432, PASSWORD="", OPTIONS={"options": "-c search_path=" + schema})
    settings.configure(SECRET_KEY="fixture", INSTALLED_APPS=["django.contrib.auth",
        "django.contrib.contenttypes", "ledger", "ledger.extras"], DATABASES={"default": database}, USE_TZ=True)
    import django
    django.setup()
    from django.contrib.auth import get_user_model
    from django.core.management import call_command
    from ledger.models import Ledger
    from ledger.service import apply
    from ledger.views import api
    from django.test import RequestFactory
    from ledger.credit import summary
    from ledger.asset_preferences import summary as assets
    from ledger.reports import report


check = TestCase()


def exercise(generate, mode, upfront, first, quota_first=False):
    from ledger.attachments import backup, restore
    user = get_user_model().objects.create(username=f"{generate}-{mode}-{upfront}-{first}-{quota_first}")
    def write(action, data, key):
        return apply(user, action, data, key)
    book = write("book", {"name": "合成"}, "book")["id"]
    account = write("account", dict(book=book, date="2020-01-01", name="卡", kind="信贷", limit="5000"), "account")["id"]
    params = dict(owner=user.pk, book=book, account=account, name="样例", mode=mode,
                  currency="CNY", count=12, digits=2, startOrdinal=1, amount="1200",
                  interest="0", date="2020-01-01", upfront=upfront, interestFirst=first,
                  interestQuotaFirst=quota_first, releaseAmount="100", roundFirst=first, rounding="half")
    if mode == "bill":
        params["event"] = write("expense", dict(book=book, account=account, date="2020-01-01", amount="1200"), "original")["id"]
    wallet = write("account", dict(book=book, date="2020-01-01", name="现金"), "wallet")["id"]
    write("income", dict(book=book, account=wallet, amount="777", date="2020-01-01"), "income")
    write("repayment", dict(book=book, account=wallet, to=account, amount="25", date="2020-01-02"), "repayment")
    ident = write("createInstallment", params, "create")["id"]
    for month in range(1, 4):
        due = f"2020-{month:02}-01"
        write("tick", dict(group="installments", id=ident, due=due), f"schedule/installments/{ident}/{due}")
    if "--browser" in sys.argv:
        factory = RequestFactory()
        for line in sys.stdin:
            packet = json.loads(line)
            if packet.get("tick"):
                write("tick", dict(group="installments", id=ident, due="2020-04-01"), f"schedule/installments/{ident}/2020-04-01")
                print("{}", flush=True)
                continue
            path = packet["path"]
            req = (factory.get(path) if packet["method"] == "GET" else
                   factory.post(path, packet["body"], content_type="application/json"))
            req.user = user
            response = api(req, path.split("?")[0].split("/")[-1])
            print(json.dumps(dict(status=response.status_code, body=json.loads(response.content))), flush=True)
        return
    ledger = Ledger.objects.get(owner=user)
    before = ledger.state
    old = before["installments"][0]
    data = dict(params, id=ident, version=old["version"], count=6, interest="12",
                date="2020-01-15", paidCount=3, generatePaid=generate)
    def preview():
        req = RequestFactory().post("/", {"action":"rebuildInstallment","data":data}, content_type="application/json")
        req.user = user
        response = api(req, "preview")
        assert response.status_code == 200, response.content
        return json.loads(response.content)
    journal = ledger.command_set.count()
    result = preview()
    ledger.refresh_from_db()
    assert ledger.state == before and journal == ledger.command_set.count()
    request = dict(data, confirmation=result["confirmation"])
    with check.assertRaises(ValueError):
        write("rebuildInstallment", {**request, "paidCount": 4}, "forged")
    from ledger.models import Command, Receipt
    target_event = old["rows"][0]["posted"]
    attachment = Receipt.objects.create(ledger=ledger, event=target_event, digest="x", name="fixture", content=b"x")
    with check.assertRaisesRegex(ValueError, "附件"):
        write("rebuildInstallment", request, "attached")
    attachment.delete()
    with patch.object(Command.objects, "create", side_effect=RuntimeError("injected")), check.assertRaises(RuntimeError):
        write("rebuildInstallment", request, "rollback")
    ledger.refresh_from_db()
    assert ledger.state == before and journal == ledger.command_set.count()

    write("rebuildInstallment", request, "confirm")
    write("rebuildInstallment", request, "confirm")
    ledger.refresh_from_db()
    after = ledger.state
    plan = after["installments"][0]
    assert plan["next"] == "2020-04-15"
    assert all(e in after["events"] for e in before["events"] if e.get("plan") != ident)
    assert not {e["id"] for e in before["events"] if e.get("plan") == ident}.intersection(e["id"] for e in after["events"])
    for i, row in enumerate(plan["rows"]):
        assert (row["date"], row["principal"], row["interest"]) == (f"2020-{i+1:02}-15", 20000, (1200 if i==0 else 0) if first else 200)
        assert bool(row["posted"]) == (generate and i < 3)
        assert row["skipped"] == (not generate and i < 3)
    fees = (1200 if first else 600) if generate else 0
    principal = (120000 if generate else 60000) if upfront else (60000 if generate else 0)
    balance = 2500 - (120000 if mode == "bill" else principal) - fees
    assert assets(after, book, "CNY")["balances"][account] == balance
    expected_debt = -balance - (60000 if mode == "bill" and not upfront else 0)
    credit = summary(after, account, "2020-01")
    assert credit["debt"] == max(0, expected_debt)
    assert credit["statement"] == max(0, (20000 + (1200 if first else 200) if generate else 0) - 2500)
    expected_reserved = (60000 if mode == "purchase" and not upfront else 0) - 5000
    if not first and quota_first:
        expected_reserved += 600
    if first and generate and not quota_first:
        expected_reserved -= 600
    assert credit["reserved"] == expected_reserved
    assert credit["available"] == 500000 + balance - expected_reserved
    expected_expense = (120000 if mode == "bill" else (60000 if generate else 0)) + fees
    stats = report(after, dict(period="year", date="2020-01-01", books=[book]), False)
    assert stats["expense"] == expected_expense and stats["income"] == 77700
    with check.assertRaises(ValueError):
        write("rebuildInstallment", {**request, "generatePaid": not generate}, "confirm")
    with check.assertRaisesRegex(ValueError, "期表已重建"):
        write("tick", dict(group="installments", id=ident, due=plan["next"]), "stale-task")
    if not generate:
        write("tick", dict(group="installments", id=ident, due=plan["next"], generation=1),
              f"schedule/installments/{ident}/{plan['next']}/1")
        plan = Ledger.objects.get(owner=user).state["installments"][0]
        assert all(r["skipped"] and not r["posted"] for r in plan["rows"][:3])
    # A same-day new generation must get past the earlier command key.
    next_request = {**data, "version": plan["version"], "paidCount":0, "date":"2020-01-01"}
    from ledger.installment_rebuild import preview as rebuild_preview
    token = rebuild_preview(user, next_request)["confirmation"]
    write("rebuildInstallment", {**next_request, "confirmation":token}, "second")
    call_command("scheduler", once=True)
    ledger.refresh_from_db()
    after = ledger.state
    assert all(r["posted"] for r in after["installments"][0]["rows"])
    assert ledger.command_set.filter(key=f"schedule/installments/{ident}/2020-01-01/2").exists()
    completed = {**data, "version":after["installments"][0]["version"]}
    rebuild_preview(user, completed)
    write("archiveInstallment", completed, "archive")
    with check.assertRaisesRegex(ValueError, "归档"):
        rebuild_preview(user, {**completed, "version":completed["version"]+1})
    ledger.refresh_from_db()
    after = ledger.state
    Receipt.objects.create(ledger=ledger, event=before["events"][0]["id"], name="keep.bin",
                           digest=sha256(b"keep").hexdigest(), content=b"keep")
    target = get_user_model().objects.create(username="copy-"+user.username)
    from django.test import override_settings
    with override_settings(SECRET_KEY="another-fixture-key"):
        restore(target, backup(user))
    assert Ledger.objects.get(owner=target).state == after
    assert backup(target) == backup(user)


def race(user, tick, confirm, first):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from time import monotonic, sleep
    from django.db import connection
    from ledger.service import locked_ledger
    from threading import local
    worker = local()
    if connection.vendor != "postgresql":
        return
    locked, release = Event(), Event()
    pids = {}
    def lock(owner):
        ledger = locked_ledger(owner)
        if worker.action == first:
            locked.set()
            assert release.wait(10)
        return ledger
    def run(action):
        worker.action = action
        try:
            with connection.cursor() as cur:
                cur.execute("select pg_backend_pid()")
                pids[action] = cur.fetchone()[0]
            (tick if action == "tick" else confirm)()
        finally:
            connection.close()
    second = "rebuildInstallment" if first == "tick" else "tick"
    with patch("ledger.service.locked_ledger", side_effect=lock), ThreadPoolExecutor(2) as pool:
        winner = pool.submit(run, first)
        assert locked.wait(5)
        loser = pool.submit(run, second)
        try:
            deadline = monotonic() + 5
            while monotonic() < deadline:
                if second in pids and pids[first] in admin.execute(
                        "select pg_blocking_pids(%s)", (pids[second],)).fetchone()[0]:
                    break
                sleep(.01)
            else:
                raise AssertionError("second connection did not block on first")
        finally:
            release.set()
        winner.result()
        with check.assertRaisesRegex(ValueError, "重新预览|期表已重建"):
            loser.result()


def legacy_replay():
    from ledger.attachments import backup, restore
    from ledger.installment_rebuild import preview
    user = get_user_model().objects.create(username="legacy")
    def write(action, data, key):
        return apply(user, action, data, key)
    book = write("book", {"name":"fixture"}, "book")["id"]
    account = write("account", dict(book=book, date="2020-01-01", name="卡", kind="信贷"), "account")["id"]
    params = dict(book=book, account=account, mode="purchase", name="经典", amount="1200",
                  date="2020-01-01", count=12, upfront=False, interest="0", currency="CNY")
    ident = write("installment", params, "old-create")["id"]
    write("tick", dict(group="installments", id=ident, due=params["date"]), f"schedule/installments/{ident}/2020-01-01")
    revision = dict(id=ident,version=1,postedCount=1,date="2020-01-02",interest="12")
    apply(user,"reviseInstallment",revision,"old-revision",replay=True)
    apply(user,"undoInstallment",dict(revision,version=2),"old-undo",replay=True)
    restored = Ledger.objects.get(owner=user).state
    assert restored["events"][-1]["expense"] == 10000
    assert restored["installments"][0]["params"]["interest"] == "0"
    data = dict(params,owner=user.pk,id=ident,version=3,digits=2,rounding="half",roundFirst=False,
                interestFirst=False,interestQuotaFirst=False,paidCount=1,generatePaid=True,count=6)
    with check.assertRaises(ValueError):
        write("undoInstallment", dict(revision,version=2), "new-undo")
    confirmation = preview(user, data)["confirmation"]
    def tick():
        due = Ledger.objects.get(owner=user).state["installments"][0]["next"]
        write("tick", dict(group="installments", id=ident, due=due), f"schedule/installments/{ident}/{due}")
    if socket:
        race(user, tick, lambda: write("rebuildInstallment", dict(data,confirmation=confirmation), "stale"), "tick")
        data["version"] = Ledger.objects.get(owner=user).state["installments"][0]["version"]
    confirmation = preview(user, data)["confirmation"]
    commit = lambda: write("rebuildInstallment", dict(data,confirmation=confirmation), "confirm")
    if socket:
        race(user, tick, commit, "rebuildInstallment")
    else:
        commit()
    dest = get_user_model().objects.create(username="legacy-copy")
    restore(dest, backup(user))
    assert Ledger.objects.get(owner=user).state == Ledger.objects.get(owner=dest).state


def boundaries():
    from copy import deepcopy
    from ledger.installment_rebuild import preview
    from ledger.models import Command
    from ledger.extras.models import HistoryArchive, HistoryItem
    user = get_user_model().objects.create(username="fixture")
    other = get_user_model().objects.create(username="independent")
    apply(other, "book", {"name":"独立"}, "book")
    independent = Ledger.objects.get(owner=other).state
    def write(action, data, key):
        return apply(user, action, data, key)
    from ledger.attachments import backup, restore
    from ledger.service import locked_ledger
    from django.db import transaction
    with transaction.atomic():
        historical_seed(locked_ledger(user), dict(action="history", key="history", payload={}))
    book = 1
    account = write("account", dict(book=book, date="2020-01-01", name="卡", kind="信贷", limit="5000"), "account")["id"]
    other_book = write("book", {"name":"另一本"}, "another")["id"]
    write("expense", dict(book=other_book, account=account, amount="1", date="2020-01-01"), "elsewhere")
    params = dict(book=book, account=account, owner=user.pk, name="旧计划", currency="CNY",
                  mode="bill", amount="1200", date="2020-01-01", count=12, digits=2, rounding="half",
                  upfront=False, roundFirst=False, interestFirst=False, interestQuotaFirst=False, startOrdinal=1)
    source = write("expense", dict(book=book, account=account, amount="1200", date="2020-01-01"), "source")["id"]
    wallet = write("account",dict(book=book,date="2020-01-01",name="现金"),"wallet")["id"]
    repayment = write("repayment",dict(book=book,account=wallet,to=account,date="2020-02-01",amount="25"),"real-payment")["id"]
    params["event"] = source
    ident = write("createInstallment", params, "plan")["id"]
    write("renameInstallment", dict(book=book, owner=user.pk, id=ident, version=1, name="新名称",note=""), "rename")
    ledger = Ledger.objects.get(owner=user)
    old_payment = deepcopy(next(e for e in ledger.state["events"] if e["id"] == repayment))
    old_source = deepcopy(next(e for e in ledger.state["events"] if e["id"] == source))
    data = dict(params, id=ident, version=2, amount="1000.01", count=3, paidCount=1, generatePaid=True,releaseAmount="100")
    for first in (True, False):
        result = preview(user, dict(data, roundFirst=first))
        expected = [33333,33334,33334] if first else [33334,33334,33333]
        assert [r["principal"] for r in result["rows"]] == expected
        assert result["after"]["2020-01"]["statement"] == 19999 + expected[0]
        assert result["expenseDelta"] == 0
        assert result["after"]["2020-01"]["available"] == 382500 + 10000*(100001-expected[0])//100001
    for invalid in (dict(book=other_book),dict(amount="1200.01"),dict(count=1, paidCount=2)):
        with check.assertRaises(ValueError):
            preview(user, {**data, **invalid})
    with check.assertRaises(ValueError):
        preview(other, data)
    with check.assertRaises(ValueError):
        write("editInstallment", data, "bypass")
    confirmation = preview(user, data)["confirmation"]
    from ledger.models import Receipt
    Receipt.objects.create(ledger=ledger, event=source, digest=sha256(b"x").hexdigest(), name="keep.bin", content=b"x")
    with check.assertRaisesRegex(ValueError, "重新预览"):
        write("rebuildInstallment", {**data, "confirmation":confirmation}, "stale-link")
    confirmation = preview(user, data)["confirmation"]
    write("rebuildInstallment", {**data, "confirmation":confirmation}, "confirmed")
    ledger.refresh_from_db()
    assert next(e for e in ledger.state["events"] if e["id"] == source) == old_source
    assert old_payment in ledger.state["events"]
    # Public shape of an imported row plus one native scheduler occurrence.
    real = write("expense", dict(book=book, account=account, amount="100", date="2020-01-01"), "real")["id"]
    purchase = {k:v for k,v in params.items() if k!="event"} | {"mode":"purchase"}
    continuation = write("resumeHistoricalInstallment", dict(purchase, sourceKey="card", real=real), "resume")["id"]
    write("tick", dict(group="installments", id=continuation,due="2020-02-01"), f"schedule/installments/{continuation}/2020-02-01")
    ledger.refresh_from_db()
    original = deepcopy(ledger.state)
    keep = next(e for e in original["events"] if e["id"] == real)
    auto = original["installments"][-1]["rows"][1]["posted"]
    data = dict(purchase,id=continuation, version=2, paidCount=2, generatePaid=True, count=8, amount="800")
    result = preview(user,data)
    assert [e["id"] for e in result["removed"]] == [auto] and len(result["added"]) == 1
    assert result["rows"][0]["posted"] == real
    with check.assertRaisesRegex(ValueError,"历史流水"):
        preview(user,{**data,"amount":"900"})
    archive = HistoryArchive.objects.create(ledger=ledger,manifest={})
    item = HistoryItem.objects.create(archive=archive,kind="leg",reference="fixture",data={},event=auto)
    with check.assertRaisesRegex(ValueError,"补充档案"):
        write("rebuildInstallment",{**data,"confirmation":result["confirmation"]},"supplement")
    item.delete()
    for field, item in (("claims", {"event":auto,"settlements":[]}), ("events", {**keep,"id":999,"kind":"adjust","postings":[[account,-1]]})):
        ledger.state = deepcopy(original)
        ledger.state[field].append(item)
        ledger.save()
        with check.assertRaises(ValueError):
            preview(user,data)
    ledger.state = original
    ledger.save()
    write("rebuildInstallment",{**data,"confirmation":result["confirmation"]},"rebuild-history")
    ledger.refresh_from_db()
    assert keep in ledger.state["events"] and ledger.state["historicalInstallments"] == original["historicalInstallments"]
    assert ledger.state["installments"][0] == original["installments"][0]
    assert Ledger.objects.get(owner=other).state == independent

    archive.delete()
    ledger.state["books"][0]["name"] = "默认账本"
    ledger.save()
    # Confirm a further command in the final display state.
    data["version"] = ledger.state["installments"][-1]["version"]
    write("rebuildInstallment", dict(data, confirmation=preview(user,data)["confirmation"]), "after-rename")
    ledger.refresh_from_db()
    expected = deepcopy(ledger.state)
    payload = backup(user)
    assert payload["historicalBookName"] == "默认账本"
    assert all("confirmation" not in e["payload"] for e in payload["entries"] if e["action"] == "rebuildInstallment")
    # RESUME is authorized only for its original owner. Restore into its empty fixture ledger.
    ledger.delete()
    restore(user, payload)
    assert Ledger.objects.get(owner=user).state == expected
    assert backup(user) == payload


def historical_seed(ledger, entry):
    from ledger.service import initial, mutate
    ledger.state = initial()
    mutate(ledger.state, "book", {"name": "历史账本"})
    ledger.save()
    ledger.command_set.create(**entry, result={"id":1})


def synthetic_resume(state, data, stamp):
    from ledger.installments import change
    assert stamp is not None
    plan = change(state, "createInstallment", data)
    plan.update(continuationVersion=1, sourceKey=data["sourceKey"], next=plan["rows"][1]["date"])
    plan["rows"][0]["posted"] = data["real"]
    state["historicalInstallments"] = {"book":data["book"], "cards":[{"key":data["sourceKey"],
        "account":data["account"], "currency":data["currency"], "links":[{"role":"principal","ordinal":1,"event":data["real"]}]}]}
    return plan


def authorize_resume(plan, key, data, stamp, replay, proof):
    assert key == "resume" and (not replay or proof == "synthetic-proof")
    return "synthetic-proof"


def old_edit_and_finish():
    from ledger.installment_rebuild import preview
    from ledger.attachments import backup, restore
    user = get_user_model().objects.create(username="old-edit")
    def write(action, data, key):
        return apply(user, action, data, key)
    book = write("book", {"name":"示例"}, "book")["id"]
    account = write("account", dict(book=book, date="2020-01-01", name="卡", kind="信贷"), "account")["id"]
    params = dict(owner=user.pk, book=book, account=account, mode="purchase", name="测试", amount="1200",
                  date="2020-01-01", count=12, upfront=False, interest="0", currency="CNY", digits=2,
                  startOrdinal=1, rounding="half", roundFirst=False, interestFirst=False, interestQuotaFirst=False)
    ident = write("createInstallment", params, "plan")["id"]
    write("expense",dict(book=book,account=account,date=params["date"],amount="1"),"intervening")
    apply(user,"editInstallment",dict(params,id=ident,version=1,upfront=True),"old-edit",replay=True)
    write("tick",dict(group="installments",id=ident,due=params["date"]),f"schedule/installments/{ident}/2020-01-01")
    write("finishInstallment",dict(book=book,owner=user.pk,id=ident,version=3),"stop")
    data = dict(params,id=ident,version=4,date="2020-02-01",paidCount=1,generatePaid=True)
    result = preview(user,data)
    assert result["reactivated"] and result["next"] == "2020-03-01"
    assert result["removed"][0]["kind"] == "principal" and result["removed"][0]["id"] != ident+1
    assert result["expenseDelta"] == 0
    assert result["expenseBefore"]["2020-01"] - result["expenseAfter"]["2020-01"] == 10000
    assert result["expenseAfter"]["2020-02"] - result["expenseBefore"]["2020-02"] == 10000
    write("rebuildInstallment",dict(data,confirmation=result["confirmation"]),"confirmed")
    target = get_user_model().objects.create(username="edit-copy")
    from copy import deepcopy
    payload = backup(user)
    for change in ({"version":2}, {"digest":"invalid"}):
        damaged = deepcopy(payload)
        damaged["entries"][-1]["payload"]["journalEvidence"].update(change)
        with check.assertRaisesRegex(ValueError, "日志版本或账务凭据"):
            restore(target, damaged)
        assert not Ledger.objects.filter(owner=target).exists()
    restore(target,payload)
    assert Ledger.objects.get(owner=target).state == Ledger.objects.get(owner=user).state



if __name__ == "__main__":
    call_command("migrate", run_syncdb=True, verbosity=0)
    call_command("migrate", check_unapplied=True, verbosity=0)
    hooks = {}
    for name, attrs in {
        "ledger.historical": dict(ACTION="history", OWNER="fixture", replay=historical_seed),
        "ledger.historical_installments": dict(ACTION="history-installment", RESUME="resumeHistoricalInstallment", resume=synthetic_resume, authorization=authorize_resume),
        "ledger.extras.archive": dict(export=lambda ledger: None),
    }.items():
        hooks[name] = ModuleType(name)
        vars(hooks[name]).update(attrs)
    with patch.dict(sys.modules, hooks), patch("ledger.service.amendment_handlers", return_value={}):
        if "--browser" in sys.argv:
            exercise(True, "purchase", False, False)
            sys.exit()
        legacy_replay()
        old_edit_and_finish()
        boundaries()
        for mode in ("bill", "purchase"):
            for generate in (True, False):
                for upfront in (True, False):
                    for first in (True, False):
                        for quota_first in (True, False):
                            exercise(generate, mode, upfront, first, quota_first)
