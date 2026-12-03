"""Standalone, synthetic SQLite API test. Private history hooks are inert."""
from copy import deepcopy
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import Mock, patch
from unittest import TestCase

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


ACTION = "importArchivedSavings"


def archive_fixture(book):
    check = {"date": "2020-02-02", "amount": 120}
    fixed = dict(name="sample", kind="fixed", start="2020-01-31", end="2020-03-15", time="08:12",
                 endClock="19:30", currency="CNY", initial=0, target=900, saved=300, period="month",
                 count=2, unit=450, sourceRecordTransfer=True, checks=[check, check.copy()],
                 icon="coins", iconColor="#ffa238")
    flexible = fixed | dict(name="second", kind="flexible", initial=300, period=None, count=None,
                            unit=None, sourceRecordTransfer=None, checks=[], icon="linear:7842-1-2")
    return dict(version=1, book=book, plans=[fixed, flexible])


def test_archived_plans():
    # Exercise validation without the optional Django persistence environment.
    db = Mock()
    db.transaction.atomic = lambda fn: fn
    with patch.dict(sys.modules, {"django.db": db, "django.utils": Mock(), "ledger.models": Mock()}):
        from ledger.plans import import_archived_savings
        from ledger.service import initial, add
        state = initial()
        book = add(state, "books", name="fixture")["id"]
        data = archive_fixture(book)
        before = deepcopy(state)
        plan = data["plans"][0]
        invalid = [dict(icon="https://invalid.test/image"), dict(iconColor="url(x)"),
                   dict(icon="linear:999999-1-1"), dict(icon="linear:../linear-masks/7842-1-2"),
                   dict(end=plan["start"], endClock="08:11", checks=[]),
                   dict(time="8:00"), dict(end="2020-02-30"), dict(count=True), dict(unit=0),
                   dict(sourceRecordTransfer=1), dict(initial=-1), dict(saved=239),
                   dict(period="quarter"), dict(recordTransfer=True), dict(kind="flexible"),
                   dict(checks=[{"date": "2019-01-01", "amount": 10}]),
                   dict(checks=[{"date": plan["start"], "amount": 1, "event": 1}])]
        whole = dict(currency="JPY", unit=400, checks=[])
        for field in ("target", "initial", "saved", "unit"):
            invalid.append(whole | {field: (plan | whole)[field] + 1})
        invalid.append(whole | {"checks": [{"date": plan["start"], "amount": 1}]})
        bad_batches = [data | {"plans": [plan, plan | change]} for change in invalid]
        # Distinct name ensures a malformed second row cannot fail on identity alone.
        for batch in bad_batches:
            batch["plans"][1]["name"] = "bad"
        for batch in [*bad_batches, data | {"plans": [plan, plan]}, data | {"book": True},
                      data | {"book": 99}, data | {"version": True}, data | {"extra": 1}]:
            with TestCase().assertRaises(ValueError):
                import_archived_savings(state, batch)
            assert state == before
        ids = import_archived_savings(state, data)
        fixed, flexible = state["savings"]
        assert state == before | {"seq": before["seq"] + 2, "savings": [fixed, flexible]}
        assert ids == [fixed["id"], flexible["id"]]
        assert fixed["archived"] and flexible["archived"]
        assert fixed["checks"] == [dict(**c, event=None) for c in plan["checks"]]
        assert fixed["historicalUndated"] == 60 and flexible["historicalUndated"] == 0
        assert fixed["saved"] == 300 and fixed["target"] == 900 and fixed["end"] == plan["end"]
        params = fixed["parameters"]
        assert (params["amount"], params["count"], params["initial"]) == ("4.50", 2, "0.00")
        assert params["recordTransfer"] is False and params["sourceRecordTransfer"] is True
        assert flexible["parameters"]["icon"] == "linear:7842-1-2"
        assert flexible["parameters"]["sourceRecordTransfer"] is None
        with TestCase().assertRaises(ValueError):
            import_archived_savings(state, data)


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
        payload = archive_fixture(2)
        key = "archived-fixture"
        result = apply(source, ACTION, payload, key, internal_archived_savings=True)
        assert result["id"] == result["ids"][0] and len(result["ids"]) == 2
        assert apply(source, ACTION, payload, key, internal_archived_savings=True) == result
        with TestCase().assertRaises(ValueError):
            apply(source, ACTION, payload | {"version": True}, key, internal_archived_savings=True)
        for endpoint in ("write", "preview"):
            call(source, endpoint, {"action": ACTION, "data": payload, "key": key,
                                    "internal_archived_savings": True}, status=400)
        after = Ledger.objects.get(owner=source).state
        assert after == state | {"savings": after["savings"], "seq": state["seq"] + 2}
        state = after
        event = Ledger.objects.get(owner=source).state["events"][0]["id"]
        response = receipts(request(source, "/", {"name": "fixture.bin", "data": "YWJj"}), event)
        assert response.status_code == 200, response.content
        file = call(source, "backup", expected=source.pk)
        assert file["format"] == "ibook-2" and len(file["entries"]) == 8
        call(target, "backup", expected=source.pk, status=400)
        call(target, "restore", file, expected=source.pk, status=400)
        before = call(target, "backup")
        call(target, "restore", file | {"attachments": [*file["attachments"],
             file["attachments"][0] | {"sha256": "0"*64}]}, status=400)
        assert call(target, "backup") == before
        assert call(target, "restore", file, expected=target.pk)["count"] == 8
        call(target, "restore", file, status=400)
        assert call(target, "backup") == file
        assert Ledger.objects.get(owner=target).state == state


    # Exercise the real amendment dispatcher, substituting only private adapters.
    from ledger import account_presentation as presentation
    from ledger.asset_preferences import scoped_bootstrap
    from ledger.service import amendment_handlers, initial, locked_ledger
    from ledger.valuation import value_accounts
    from django.contrib.auth.models import AnonymousUser

    for name in ("import_note_amendment", "manual_root_amendment", "root_amendment"):
        module = ModuleType("ledger." + name)
        module.ACTION, module.record = name, Mock()
        hooks[module.__name__] = module

    baseline = initial()
    baseline["books"] = [{"id": 1, "name": "历史账本"}]
    baseline["accounts"] = [
        dict(id=i, source_id=str(i), kind="银行", currency=code, included=True, visible=True,
             name="Sample [" + code + "]", note=presentation.GENERATED_NOTE, balance=i*100)
        for i, code in enumerate(("CNY", "USD"), 1)
    ]
    baseline["accounts"] += [dict(id=i, source_id=f"sample-{i}", kind=kind,
                                  currency="CNY", included=True, visible=i != 4,
                                  name=f"Legacy {i}", note="", balance=0)
                             for i, kind in [(3, "借入"), (4, "借出"), (5, "借入")]]
    baseline["events"] = [dict(id=6, book=1, date="2020-01-01", postings=[[1, 100], [2, 200], [3, -900]])]
    baseline["settings"]["rates"] = {"USD/CNY": {"2020-01-01": "7"}}

    def replay_fixture(row, entry):
        row.state = deepcopy(baseline)
        row.save(update_fields=["state"])
        row.command_set.create(**entry, result={})

    hooks["ledger.historical"].replay = replay_fixture
    with patch.dict(sys.modules, hooks):
        owner, recipient = [get_user_model().objects.create(username=n)
                            for n in ("fixture", "recipient")]
        row = locked_ledger(owner)
        command = dict(action=presentation.ACTION, key=presentation.ACTION, payload=dict(
            version=1, groups=[[1, 2]], changes=[
                dict(id=a["id"], before=dict(name=a["name"], note=a["note"]),
                     after=dict(name="Sample", note="")) for a in baseline["accounts"][:2]
            ]))
        with TestCase().assertRaises(ValueError):
            presentation.record(row, command)
        impostor = row.command_set.create(action="history", key="base", payload={}, result={})
        with TestCase().assertRaisesRegex(ValueError, "缺少历史账户基线"):
            presentation.record(row, command)
        impostor.delete()
        replay_fixture(row, dict(action="history", key="history", payload={}))
        row.state["books"][0]["name"] = "默认账本"
        row.save(update_fields=["state"])
        receipt = presentation.record(row, command)
        assert presentation.record(row, command) == receipt and row.command_set.count() == 2
        with TestCase().assertRaises(ValueError):
            presentation.record(row, command | {"payload": command["payload"] | {"groups": []}})
        direct = dict(action=presentation.ACTION, data=command["payload"], key=presentation.ACTION)
        call(AnonymousUser(), "write", direct, status=401)
        call(owner, "write", direct, status=400)
        row.refresh_from_db()
        assert row.state["events"] == baseline["events"]
        assert value_accounts(row.state, "CNY", "2020-01-01") == value_accounts(baseline, "CNY", "2020-01-01")
        legacy_credit = "legacy-credit-class-v1"
        targets = [dict(id=i, kind=kind, sourceId=f"sample-{i}") for i, kind in [(3, "借入"), (4, "借出")]]
        credit_payload = dict(version=1, book=1, accounts=targets)
        correction = dict(action=legacy_credit, key=legacy_credit, payload=credit_payload)
        before = deepcopy(row.state)
        for action, key, data in [(legacy_credit, "ordinary-key", credit_payload),
                                  ("book", legacy_credit, {"name": "不得创建"})]:
            result = call(owner, "write", dict(action=action, key=key, data=data), status=400)
            assert result["error"] == "Reserved amendment command"
        row.refresh_from_db()
        assert row.state == before and row.command_set.count() == 2
        handler = amendment_handlers()[legacy_credit]
        for wrong in ({"book": 999}, {"version": True}, {"accounts": [targets[0], targets[0]]},
                      {"accounts": [targets[0], targets[1] | {"sourceId": "different"}]}):
            with TestCase().assertRaises(ValueError):
                handler(row, correction | {"payload": credit_payload | wrong})
        row.refresh_from_db()
        assert row.state == before and row.command_set.count() == 2
        assert handler(row, correction) == {"count": 2}
        assert handler(row, correction) == {"count": 2} and row.command_set.count() == 3
        with TestCase().assertRaises(ValueError):
            handler(row, correction | {"payload": credit_payload | {"accounts": targets[:1]}})
        row.refresh_from_db()
        expected = deepcopy(before)
        for account in expected["accounts"]:
            if account["id"] in (3, 4):
                account["legacyCredit"] = True
        assert row.state == expected
        assert value_accounts(row.state, "CNY", "2020-01-01") == value_accounts(before, "CNY", "2020-01-01")
        projection = scoped_bootstrap(row.state, 1)
        assert [a["id"] for a in projection["accounts"] if a.get("legacyCredit")] == [3, 4]
        logo_action = "legacy-account-logo-v1"
        logo_key = logo_action + ":" + "a" * 32
        logo_change = dict(id=1, sourceId="1", currency="CNY", before=None, after="bank-icbc")
        logo_payload = dict(version=1, book=1, changes=[logo_change])
        logo_command = dict(action=logo_action, key=logo_key, payload=logo_payload)
        before = deepcopy(row.state)
        for action, key in [(logo_action, "ordinary-key"), ("book", logo_key)]:
            result = call(owner, "write", dict(action=action, key=key, data={"name": "不可写"}), status=400)
            assert result["error"] == "Reserved amendment command"
        set_logo = amendment_handlers()[logo_action]
        for invalid in (dict(book=99), dict(version=True), dict(changes=[logo_change, logo_change]),
                        *(dict(changes=[logo_change | change]) for change in
                          (dict(after="https://unit.invalid/icon"), dict(currency="USD"),
                           dict(sourceId="another"), dict(before="bank-boc"),
                           dict(after="bank-unknown"), dict(kind="信贷")))):
            with TestCase().assertRaises(ValueError):
                set_logo(row, logo_command | {"payload": logo_payload | invalid})
        row.refresh_from_db()
        assert row.state == before and row.command_set.count() == 3
        assert set_logo(row, logo_command) == {"count": 1}
        assert set_logo(row, logo_command) == {"count": 1} and row.command_set.count() == 4
        with TestCase().assertRaises(ValueError):
            set_logo(row, logo_command | {"payload": logo_payload | {"changes": [logo_change | {"after": "bank-boc"}]}})
        row.refresh_from_db()
        before["accounts"][0]["presentationLogo"] = "bank-icbc"
        assert row.state == before
        assert scoped_bootstrap(row.state, 1)["accounts"][0]["presentationLogo"] == "bank-icbc"
        journal = call(owner, "backup")
        assert journal["entries"][-3:] == [command, correction, logo_command]
        empty_target = load_books(recipient)
        conflict = command | {"payload": command["payload"] | {"groups": []}}
        call(recipient, "restore", journal | {"entries": [*journal["entries"], conflict]}, status=400)
        assert Ledger.objects.get(owner=recipient).state == empty_target
        call(recipient, "restore", journal)
        assert Ledger.objects.get(owner=recipient).state == row.state
        call(recipient, "restore", journal, status=400)


if __name__ == "__main__":
    test_archived_plans()
    if "--unit" not in sys.argv:
        run()
