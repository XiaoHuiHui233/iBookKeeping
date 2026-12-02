"""Savings debit command and browser fixture, backed by an in-memory SQLite database."""
import json
import sys
from types import ModuleType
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
    for overrides in (dict(kind="信贷", subtype="信用卡"), dict(kind="钱包"), dict(subtype="其他"),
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
