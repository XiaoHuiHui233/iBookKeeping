"""Savings debit command and browser fixture, backed by an in-memory SQLite database."""
import json
import sys
from types import ModuleType
from typing import Any
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def run():
    from django.conf import settings
    settings.configure(SECRET_KEY="fixture", INSTALLED_APPS=[
        "django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
        DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
        USE_TZ=True)
    import django
    django.setup()
    from django.core.management import call_command
    from django.contrib.auth import get_user_model
    from django.test import RequestFactory
    from ledger.service import apply
    from ledger.views import api
    call_command("migrate", run_syncdb=True, verbosity=0)
    hooks = {}
    for name, attrs in {
        "ledger.historical": dict(ACTION="history", OWNER="fixture", replay=None),
        "ledger.historical_installments": dict(ACTION="history-installment", RESUME="resume-fixture"),
        "ledger.extras.archive": dict(export=lambda ledger: None),
    }.items():
        hooks[name] = ModuleType(name)
        vars(hooks[name]).update(attrs)
    with patch.dict(sys.modules, hooks), patch("ledger.service.amendment_handlers", return_value={}):
        exercise(get_user_model(), apply, RequestFactory(), api)
        if "--browser" not in sys.argv:
            exercise_hidden_operations(get_user_model(), apply, RequestFactory(), api)
            exercise_unused_account_delete(get_user_model(), apply)
            exercise_credit_configuration(get_user_model(), apply, RequestFactory(), api)


def exercise_credit_configuration(users, apply, factory, api):
    from ledger.attachments import backup, restore
    from ledger.models import Command
    from ledger.service import snapshot

    user = users.objects.create(username="credit-configuration-fixture")
    target = users.objects.create(username="credit-restore-fixture")
    book = apply(user, "book", {"name": "Fixture"}, "book")["id"]
    settings = dict(version=1, statementMode="monthEnd", repaymentMode="afterStatement",
                    repaymentOffsetDays=3, statementIncludesDay=True, repaymentReminder=False, reminderTime="03:45")

    def call(path, payload=None, login=user):
        endpoint = "/api/v1/" + path
        req = (factory.get(endpoint, {"book": book}) if payload is None else
               factory.post(endpoint, payload, content_type="application/json"))
        req.user = login
        reply = api(req, path)
        return reply.status_code, json.loads(reply.content)

    create = dict(owner=user.pk, name="Fixture credit", book=book, date="2024-02-20", kind="信贷",
                  subtype="信用卡", visible=False, included=False, accountDisplay=settings,
                  currency="CNY", amount="-12.35", limit="76.65")
    status, result = call("write", dict(action="account", key="create-credit", data=create))
    assert status == 200, result
    ident = result["id"]
    before: dict[str, Any] = snapshot(user)
    edit = dict(owner=user.pk, book=book, id=ident, editVersion=1, name=create["name"], note="",
                included=False, limit="88", accountDisplay={**settings, "statementIncludesDay": False})
    command = dict(action="editAccount", key="edit-credit", data=edit)
    assert call("write", command, target)[0] == 400
    command_count = Command.objects.filter(ledger__owner=user).count()
    bad = {**command, "data": {**edit, "accountDisplay": {**settings, "repaymentOffsetDays": -1}}}
    assert call("write", bad)[0] == 400
    assert snapshot(user) == before and Command.objects.filter(ledger__owner=user).count() == command_count
    status, result = call("write", command)
    assert status == 200, result
    assert call("write", command) == (status, result)
    status, projected = call("state")
    assert status == 200, projected
    current = projected["accounts"][0]
    assert current["visible"] is False and current["included"] is False and current["balance"] == -1235
    assert current["accountDisplay"] == edit["accountDisplay"] and current["limit"] == 8800
    status, credit = call("credit", dict(owner=user.pk, book=book, month="2024-02", asOf="2024-02-28"))
    assert status == 200, credit
    assert credit[str(ident)]["billingCycle"] == dict(start="2024-01-31", end="2024-02-28",
                total=0, statementDate="2024-02-29", repaymentDate="2024-03-03")
    assert credit[str(ident)]["available"] == 7565
    assert snapshot(user)["events"] == before["events"]
    archive = json.loads(json.dumps(backup(user)))
    restore(target, archive)
    assert snapshot(target) == snapshot(user)
    assert call("write", {**command, "key": "clear-credit-limit", "data": {**edit, "limit": None}})[0] == 200
    cleared: dict[str, Any] = snapshot(user)
    assert "limit" not in cleared["accounts"][0] and cleared["events"] == before["events"]
    print("Credit configuration: native create/edit/reload, scoped ownership, invalid command rollback, cycle and logical replay passed.")


def exercise_hidden_operations(users, apply, factory, api):
    from ledger.models import Command, Ledger
    from ledger.service import snapshot

    owner = users.objects.create(username="hidden-asset-fixture")
    other_owner = users.objects.create(username="other-asset-fixture")
    book = apply(owner, "book", {"name": "First"}, "first")["id"]
    other = apply(owner, "book", {"name": "Other"}, "other")["id"]
    cash = apply(owner, "account", dict(name="Native", book=book, date="2025-01-01",
                 currency="USD", visible=False, included=False, note="Keep this", amount="5"), "wallet")["id"]
    unreferenced = 100
    before: dict[str, Any] = snapshot(owner)
    before["seq"] = unreferenced
    before["accounts"].append(dict(id=unreferenced, assetBook=book, name="No postings",
                                    kind="钱包", currency="CNY", balance=0, visible=False, included=True))
    Ledger.objects.filter(owner=owner).update(state=before)

    def request(operation, ident, key, selected=book, login=owner):
        req = factory.post("/api/v1/write", dict(action="assetPreferences", key=key,
            data=dict(owner=owner.pk, book=selected, changes=dict(organize=dict(operation=operation, account=ident)))),
            content_type="application/json")
        req.user = login
        reply = api(req, "write")
        return reply.status_code, json.loads(reply.content)

    commands = Command.objects.filter(ledger__owner=owner)
    count = commands.count()
    status, body = request("delete", cash, "used")
    assert status == 400 and "流水" in body["error"], (status, body)
    assert request("delete", unreferenced, "other-book", other)[0] == 400
    assert request("delete", unreferenced, "other-owner", login=other_owner)[0] == 400
    assert snapshot(owner) == before and commands.count() == count

    # An account without postings may still be needed by a different book's template.
    linked = {**before, "transactionTemplates":[dict(id=110, book=other, fields={"account": unreferenced})]}
    Ledger.objects.filter(owner=owner).update(state=linked)
    assert request("delete", unreferenced, "in-template")[0] == 400
    assert snapshot(owner) == linked and commands.count() == count
    Ledger.objects.filter(owner=owner).update(state=before)
    assert request("unhide", cash, "unhide")[0] == 200
    state: dict[str, Any] = snapshot(owner)
    assert next(a for a in state["accounts"] if a["id"] == cash) == {
        **next(a for a in before["accounts"] if a["id"] == cash), "visible": True
    }
    assert state["events"] == before["events"]
    assert request("archive", cash, "archive")[0] == 200
    archived: dict[str, Any] = snapshot(owner)
    assert archived["settings"]["assetBooks"][str(book)]["archivedAccounts"] == [cash]
    assert request("delete", unreferenced, "delete")[0] == 200
    assert request("delete", unreferenced, "delete")[0] == 200  # idempotent retry after readback failure
    state = snapshot(owner)
    assert [a["id"] for a in state["accounts"]] == [cash]
    assert state["events"] == before["events"] and state["seq"] == unreferenced
    assert commands.count() == count + 3


def exercise_unused_account_delete(users, apply):
    from ledger.attachments import backup, restore
    from ledger.models import Ledger, Receipt
    from ledger.service import snapshot

    owner = users.objects.create(username="native-unused-fixture")
    book = apply(owner, "book", {"name":"Fixture"}, "book")["id"]
    fields = dict(book=book, date="2025-01-01", visible=False)
    empty = apply(owner, "account", dict(fields, name="Unused"), "empty")["id"]
    attached = apply(owner, "account", dict(fields, name="Has attachment"), "attached")["id"]
    zero = attached + 1
    receipt = Receipt.objects.create(ledger=Ledger.objects.get(owner=owner), event=zero, name="fixture.txt",
                                     content=b"fixture", digest="0" * 64)
    def delete(ident):
        return apply(owner, "assetPreferences", dict(owner=owner.pk, book=book,
            changes={"organize":{"operation":"delete", "account":ident}}), f"delete-{ident}")
    before = snapshot(owner)
    try:
        delete(attached)
    except ValueError as exc:
        assert "附件" in str(exc), str(exc)
    else:
        raise AssertionError("must not remove an opening with an attachment")
    assert snapshot(owner) == before
    assert Receipt.objects.filter(pk=receipt.pk).exists()
    make_command = lambda op: dict(owner=owner.pk, book=book, changes={"organize":{"operation":op, "account":attached}})
    apply(owner, "assetPreferences", make_command("archive"), "archive-protected")
    archived = snapshot(owner)
    try:
        apply(owner, "assetPreferences", make_command("deleteArchived"), "delete-protected-archive")
    except ValueError as exc:
        assert "已有流水" in str(exc), str(exc)
    else:
        raise AssertionError("archived deletion must retain even a native zero opening")
    assert snapshot(owner) == archived
    assert Receipt.objects.filter(pk=receipt.pk).exists()
    apply(owner, "assetPreferences", make_command("restore"), "restore-protected")
    receipt.delete()
    assert delete(empty)["id"] == empty
    after: dict[str, Any] = snapshot(owner)
    assert [a["id"] for a in after["accounts"]] == [attached]
    assert [e["id"] for e in after["events"]] == [zero]
    restored = users.objects.create(username="native-unused-replay-fixture")
    restore(restored, backup(owner))
    assert snapshot(restored) == after


def exercise(users, apply, factory, api):
    from django.utils import timezone
    today = timezone.localdate().isoformat()
    user = users.objects.create(username="fixture")
    book = apply(user, "book", {"name": "Fixture"}, "book")["id"]

    def request(path, body=None, owner=user):
        req = factory.get(path) if body is None else factory.post(path, body, content_type="application/json")
        req.user = owner
        segments = req.path.strip("/").split("/")
        endpoint = segments[-1]
        if segments[-2] == "receipts":
            from ledger.attachments import receipts
            response = receipts(req, int(endpoint))
        elif endpoint == "reimbursements":
            from ledger.reimbursements import reimbursement_view
            response = reimbursement_view(req, int(segments[-2]))
        elif endpoint == "month":
            from ledger.month import month_view
            response = month_view(req, int(segments[-2]))
        else:
            response = api(req, endpoint)
        return dict(status=response.status_code, body=json.loads(response.content))

    if "--browser" in sys.argv:
        from ledger.currency_catalog import CODES
        first = ["JPY", "USD", "EUR", "CNY"]
        apply(user, "currencyPrefs", dict(owner=user.pk, base="EUR", precision=9,
              enabled=first, order=first + [code for code in CODES if code not in first]), "fixture-prefs")
        apply(user, "exchangeRate", dict(owner=user.pk, currency="USD", target="EUR",
              rate="3.1415926535", date=today), "fixture-rate")
        apply(user, "exchangeRate", dict(owner=user.pk, currency="USD", target="CNY",
              rate="7.126", date=today), "fixture-cny-rate")
        for name, visible in (("Legacy hidden", False), ("Legacy wallet", True)):
            apply(user, "account", dict(name=name, book=book, date=today, visible=visible), name)
        for line in sys.stdin:
            packet = json.loads(line)
            print(json.dumps(request(packet["path"], packet.get("body"))), flush=True)
        return
    data = dict(name="Fixture card", owner=user.pk, book=book, date=today,
                kind="银行", subtype="储蓄卡", accountDisplay=dict(version=1, selectable=False),
                included=True, amount="-1.23", note="fixture")
    account = apply(user, "account", data, "account")
    ident = account["id"]
    account = next(a for a in request("/api/v1/state")["body"]["accounts"] if a["id"] == ident)
    assert account["visible"] and account["included"]
    assert account["accountDisplay"]["selectable"] is False
    from ledger.models import Command
    from ledger.service import snapshot as ledger_snapshot

    before = (ledger_snapshot(user), Command.objects.filter(ledger__owner=user).count())
    totals = request("/api/v1/assetSummary", dict(book=book, currency="CNY", owner=user.pk))["body"]
    assert totals["net"] == -123
    assert totals["balancesCny"] == {str(ident): "-123"}
    assert request("/api/v1/assetSummary", dict(book=book, currency="CNY", owner=user.pk+1))["status"] == 400
    assert before == (ledger_snapshot(user), Command.objects.filter(ledger__owner=user).count())
    # A duplicate name creates another id. Omitting amount uses the ledger default.
    duplicate = apply(user, "account", {k: v for k, v in data.items() if k != "amount"}, "duplicate")
    assert duplicate["id"] != account["id"]
    state = request("/api/v1/state")["body"]
    assert state["events"][-1]["postings"] == [[duplicate["id"], 0]]
    edit = dict(owner=user.pk, book=book, id=account["id"], name="renamed",
                included=False, visible=True)
    apply(user, "editAccount", edit, "edit")
    assert request("/api/v1/assetSummary", dict(book=book, currency="CNY"))["body"]["net"] == 0
    assert request("/api/v1/state")["body"]["events"] == state["events"]
    for overrides in (dict(kind="借入", subtype="借入"), dict(kind="钱包"), dict(subtype="其他"),
                      dict(accountDisplay=dict(version=1, selectable=True)),
                      dict(accountDisplay=dict(version=1, selectable=0))):
        response = request("/api/v1/write", dict(action="account", data=data | overrides, key="invalid"))
        assert response["status"] == 400
    snapshot = request("/api/v1/backup")["body"]
    target = users.objects.create(username="replay")
    assert request("/api/v1/restore", snapshot, target)["status"] == 200
    assert request("/api/v1/backup", owner=target)["body"] == snapshot
    assert request("/api/v1/state", owner=target)["body"]["accounts"] == request("/api/v1/state")["body"]["accounts"]


if __name__ == "__main__":
    run()
    if "--browser" not in sys.argv:
        print("Debit metadata, totals, duplicate, rename and logical replay passed.")
