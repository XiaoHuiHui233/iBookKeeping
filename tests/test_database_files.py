"""Standalone, synthetic SQLite API test. Private history hooks are inert."""
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def run():
    from django.conf import settings
    settings.configure(SECRET_KEY="synthetic", INSTALLED_APPS=[
        "django.contrib.auth", "django.contrib.contenttypes", "ledger"],
        DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
        MIDDLEWARE=[], ROOT_URLCONF=__name__, ALLOWED_HOSTS=["testserver"])
    import django
    django.setup()
    from django.core.management import call_command
    from django.contrib.auth import get_user_model
    from django.test import RequestFactory
    from ledger.views import api
    from ledger.models import Ledger
    from ledger.service import apply, load_books
    from ledger.attachments import receipts
    import json

    call_command("migrate", run_syncdb=True, verbosity=0)
    source, target = [get_user_model().objects.create(username=n) for n in ("source", "target")]
    factory = RequestFactory()

    def request(owner, path, data=None):
        req = (factory.get(path) if data is None else
               factory.post(path, data, content_type="application/json"))
        req.user = owner
        return req

    def call(owner, endpoint, data=None, expected=None, status=200):
        req = request(owner, "/api/v1/" + endpoint + ("?owner=" + str(expected) if expected else ""), data)
        response = api(req, endpoint)
        assert response.status_code == status, response.content
        return json.loads(response.content)

    hooks = {}
    for name, attrs in {
        "ledger.historical": dict(ACTION="history", OWNER="fixture", replay=None),
        "ledger.historical_installments": dict(ACTION="history-installment", RESUME="resume-fixture"),
        "ledger.extras.archive": dict(export=lambda ledger: None),
    }.items():
        hooks[name] = ModuleType(name)
        vars(hooks[name]).update(attrs)
    with patch.dict(sys.modules, hooks), patch("ledger.service.amendment_handlers", return_value={}):
        load_books(target)
        apply(source, "book", {"name": "first"}, "one")
        apply(source, "book", {"name": "second"}, "two")
        apply(source, "account", {"book": 2, "name": "wallet", "date": "2026-01-01"}, "three")
        card = {"book": 2, "name": "fixture credit", "date": "2001-03-04", "kind": "信贷",
                "subtype": "信用卡", "currency": "CAD", "amount": "-1", "owner": source.pk,
                "accountDisplay": {"version": 1, "statementDay": 6, "repaymentDay": 15}}
        apply(source, "assetPreferences", {"book": 2, "owner": source.pk,
                                          "changes": {"assignBook": True}}, "assign")
        card["assetBook"] = 2
        apply(source, "currencyPrefs", {"owner":source.pk, "enabled":["CNY","CAD"]}, "currency")
        created = apply(source, "account", card, "card")
        assert apply(source, "account", card, "card") == created
        edit = {"id": created["id"], "name": "fixture edit", "book": 2, "owner": source.pk,
                "visible": True, "included": True, "note": "fixture note",
                "accountDisplay": {"version": 1, "repaymentDay": 21}}
        for invalid in ({"book": 1}, {"owner": target.pk}):
            call(source, "write", {"action": "editAccount", "data": edit | invalid, "key": "reject"}, status=400)
        before_events = Ledger.objects.get(owner=source).state["events"]
        apply(source, "editAccount", edit, "card-edit")
        state = Ledger.objects.get(owner=source).state
        assert state["events"] == before_events and len(before_events) == 2
        assert state["accounts"][-1]["accountDisplay"] == edit["accountDisplay"]
        event = Ledger.objects.get(owner=source).state["events"][0]["id"]
        response = receipts(request(source, "/", {"name": "fixture.bin", "data": "YWJj"}), event)
        assert response.status_code == 200, response.content
        file = call(source, "backup", expected=source.pk)
        assert file["format"] == "ibook-2" and len(file["entries"]) == 7
        call(target, "backup", expected=source.pk, status=400)
        call(target, "restore", file, expected=source.pk, status=400)
        before = call(target, "backup")
        call(target, "restore", file | {"attachments": [*file["attachments"],
             file["attachments"][0] | {"sha256": "0"*64}]}, status=400)
        assert call(target, "backup") == before
        assert call(target, "restore", file, expected=target.pk)["count"] == 7
        call(target, "restore", file, status=400)
        assert call(target, "backup") == file
        assert Ledger.objects.get(owner=target).state == state


if __name__ == "__main__":
    run()
