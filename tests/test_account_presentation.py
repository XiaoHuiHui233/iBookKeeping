from copy import deepcopy
import sys
import unittest
from contextlib import nullcontext
from unittest.mock import Mock, patch

from ledger.account_presentation import ACTION, amend, record


LEGACY_NOTE = "iCost历史流水迁移；期初余额未提供，显示余额不代表实际余额。"


class PresentationTests(unittest.TestCase):
    def setUp(self):
        self.state = {"accounts": [], "events": [{"postings": [[1, 120], [2, -40]]}]}
        self.payload = {"version": 1, "changes": [], "groups": [[2, 1]]}
        for i, code in enumerate(("USD", "CNY", "HKD"), 1):
            before = dict(name=f"Sample [business] [{code}]", note=LEGACY_NOTE if i == 1 else "自留")
            self.state["accounts"].append(dict(id=i, source_id=str(i), currency=code,
                                               kind="银行", balance=i*17, **before))
            self.payload["changes"].append(dict(id=i, before=before, after=dict(
                name="Sample [business]", note="" if i == 1 else before["note"],
                badge=dict(type="bank", label="中国银行"))))

    def test_projection(self):
        self.state["accounts"][0]["accountDisplay"] = {"icon": "wallet"}
        expected = deepcopy(self.state)
        for row, change in zip(expected["accounts"], self.payload["changes"]):
            row.update(name="Sample [business]", note=change["after"]["note"],
                       importedBadge=change["after"]["badge"])
        expected["accountPresentationGroups"] = [[2, 1]]
        self.assertEqual(amend(self.state, self.payload), expected)

    def test_only_exact_generated_note_can_be_cleared(self):
        for note in ("iCost历史流水迁移", LEGACY_NOTE[:-1], LEGACY_NOTE + "用户备注"):
            with self.subTest(note=note):
                change = self.payload["changes"][0]
                self.state["accounts"][0]["note"] = change["before"]["note"] = note
                with self.assertRaises(ValueError):
                    amend(self.state, self.payload)
                change["after"]["note"] = note
                self.assertEqual(amend(self.state, self.payload)["accounts"][0]["note"], note)
                change["after"]["note"] = ""

    def test_name_requires_matching_spaced_suffix(self):
        row = self.state["accounts"][2]
        change = self.payload["changes"][2]
        for name in ("Sample [business] [USD]", "Sample [business][HKD]", "Other [HKD]"):
            with self.subTest(name=name):
                row["name"] = change["before"]["name"] = name
                change["after"]["name"] = "Sample [business]"
                with self.assertRaises(ValueError):
                    amend(self.state, self.payload)
                change["after"]["name"] = name
                self.assertEqual(amend(self.state, self.payload)["accounts"][2]["name"], name)

    def test_empty(self):
        self.assertEqual(amend(self.state, dict(version=1, changes=[], groups=[])), self.state)
        self.payload["groups"] = []
        self.assertNotIn("accountPresentationGroups", amend(self.state, self.payload))

    def test_book_projection_and_valuation(self):
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        with patch.dict(sys.modules, {"django.db": db, "django.utils": Mock(), "ledger.models": Mock()}):
            from ledger.asset_preferences import scoped_bootstrap
            from ledger.service import initial
            from ledger.valuation import value_accounts
            state = initial() | deepcopy(self.state)
            state["books"] = [dict(id=i, name=str(i)) for i in (1, 2)]
            state["settings"]["rates"] = {"USD/CNY": {"2020-01-01": "7"}}
            state["events"][0].update(id=9, book=1, date="2020-01-01")
            for row in state["accounts"]:
                row.update(assetBook=1, included=True)
            updated = amend(state, self.payload)
            self.assertEqual(scoped_bootstrap(updated, 1)["accountPresentationGroups"], [[2, 1]])
            self.assertEqual(scoped_bootstrap(updated, 2)["accountPresentationGroups"], [])
            for source in (state, updated):
                totals = value_accounts(source, "CNY", "2020-01-01")
                self.assertEqual((totals["assets"], totals["debt"], totals["net"]), (840, 40, 800))

    def test_record_locks_current_state_and_retries_without_writing(self):
        stale, locked = Mock(pk=7), Mock()
        locked.state = deepcopy(self.state)
        db, models = Mock(), Mock()
        db.transaction.atomic.side_effect = nullcontext
        fetch = models.Ledger.objects.select_for_update.return_value.get
        fetch.return_value = locked
        journal = locked.command_set
        journal.filter.return_value.exists.return_value = True
        prior = journal.filter.return_value.first
        prior.return_value = None
        entry = dict(action=ACTION, key=ACTION, payload=self.payload)

        def require(condition, message):
            if not condition:
                raise ValueError(message)

        with patch.dict(sys.modules, {"django.db": db, "ledger.models": models,
                                     "ledger.service": Mock(require=require),
                                     "ledger.historical": Mock(ACTION="fixture-history")}):
            result = record(stale, entry)
            journal.filter.assert_any_call(key="fixture-history", action="fixture-history")
            fetch.assert_called_once_with(pk=7)
            self.assertEqual(locked.state, amend(self.state, self.payload))
            prior.return_value = Mock(action=ACTION, payload=self.payload, result=result)
            self.assertEqual(record(stale, entry), result)
            for conflict in ({"version": True}, {"groups": []}):
                with self.assertRaises(ValueError):
                    record(stale, entry | {"payload": self.payload | conflict})
            locked.save.assert_called_once_with(update_fields=["state"])
            journal.create.assert_called_once_with(**entry, result=result)

    def test_atomic_rejections(self):
        for target, edits in [
            ("payload", {"version": True}), ("payload", {"groups": [[1, 1]]}),
            ("payload", {"groups": [[1, 2], [2, 3]]}), ("change", {"id": 1}),
            ("row", {"currency": "USD"}), ("row", {"assetBook": 2}),
            ("row", {"source_id": None}), ("row", {"note": "用户修改"}),
            ("row", {"importedBadge": {}}), ("after", {"note": ""}),
            ("after", {"badge": {"type": "url", "label": "bad"}}),
        ]:
            with self.subTest(target=target, edits=edits):
                state, payload = deepcopy(self.state), deepcopy(self.payload)
                change = payload["changes"][1]
                dict(payload=payload, row=state["accounts"][1], change=change,
                     after=change["after"])[target].update(edits)
                original = deepcopy(state)
                with self.assertRaises(ValueError):
                    amend(state, payload)
                self.assertEqual(state, original)
