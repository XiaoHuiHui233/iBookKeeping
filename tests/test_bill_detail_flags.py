"""Native bill-detail writes against an isolated SQLite journal, never a live ledger."""
from copy import deepcopy
import json
import sys
from types import ModuleType
import unittest
from unittest.mock import patch

from test_historical_opening import Ledger, RequestFactory, api, call_command, get_user_model, initial
from ledger.service import event


class BillDetailFlags(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        # Unrelated operator-only adapters are deliberately not mounted.
        adapters = {"ledger.historical_installments": dict(ACTION="fixture-installments", RESUME="fixture-resume"),
                    **{f"ledger.{name}": dict(ACTION=name, record=None) for name in
                       ("import_note_amendment", "manual_root_amendment", "root_amendment")}}
        modules = {name: ModuleType(name) for name in adapters}
        for name, fields in adapters.items():
            vars(modules[name]).update(fields)
        scope = patch.dict(sys.modules, modules)
        scope.start()
        self.addCleanup(scope.stop)
        self.owner = get_user_model().objects.create(username=self._testMethodName)
        self.addCleanup(self.owner.delete)
        state = initial()
        state["books"] = [dict(id=8, name="合成账本"), dict(id=9, name="另一本")]
        state["accounts"] = [dict(id=13, name="合成账户", currency="CNY", balance=0, visible=True, kind="银行")]
        common = dict(book=8, date="2026-03-08", time="07:12", note="合成备注", tags=["用户标签"], currency="CNY")
        self.row = event(state, common, "expense", [[13, -600]], expense=600, gross=700, discount=100)
        self.auto = event(state, common, "expense", [[13, -200]], expense=200, rule=44)
        self.ledger = Ledger.objects.create(owner=self.owner, state=state)

    def request(self, action="setBillFlag", key="fixture-a", **fields):
        data = dict(owner=self.owner.pk, book=8)
        if action == "setBillFlag":
            data.update(id=self.row["id"], version=1, flag="excludeStats", value=True)
        if action == "claim":
            data.update(event=self.row["id"], version=1, currency="CNY", date="2026-03-08")
        req = RequestFactory().post("/api/v1/write", json.dumps(dict(action=action, data=data | fields, key=key)), content_type="application/json")
        req.user = self.owner
        return api(req, "write")

    def test_changes_only_one_flag_and_version_then_records_a_revision(self):
        before = deepcopy(self.ledger.state)
        response = self.request()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.request().status_code, 200)
        self.assertEqual(self.request(key="old-version", flag="excludeBudget").status_code, 400)
        self.assertEqual(self.request(key="budget", version=2, flag="excludeBudget").status_code, 200)
        self.assertEqual(self.request(key="stats-off", version=3, value=False).status_code, 200)
        self.ledger.refresh_from_db()
        expected = {**self.row, "excludeStats": False, "excludeBudget": True, "version": 4}
        self.assertEqual(self.ledger.state["events"][0], {**expected, "revisions": [
            self.row, {**self.row, "version": 2, "excludeStats": True},
            {**self.row, "version": 3, "excludeStats": True, "excludeBudget": True},
        ]})
        self.assertEqual(self.ledger.state["accounts"], before["accounts"])
        self.assertEqual(self.ledger.state["events"][1:], before["events"][1:])
        self.assertEqual(self.ledger.command_set.count(), 3)

    def test_rejects_protected_or_out_of_scope_writes(self):
        for fields in ({"owner": 999}, {"book": 9}, {"flag": "note"}, {"value": 1}, {"version": True},
                       {"id": self.auto["id"]}, {"postings": [[13, 100]]}, {"billFlagCategoryPath": "伪造分类"}):
            self.assertEqual(self.request(**fields).status_code, 400, fields)
        self.ledger.state["settings"]["assetBooks"] = {"8": {"archivedAccounts": [13]}}
        self.ledger.save(update_fields=["state"])
        self.assertEqual(self.request().status_code, 400)
        self.assertEqual(self.request(action="claim").status_code, 400)
        self.assertEqual(self.ledger.command_set.count(), 0)

    def test_automatic_row_can_seed_template_and_refund_without_mutating_original(self):
        before = deepcopy(self.ledger.state)
        response = self.request(action="saveTemplate", key="template", name="合成模板", fields=dict(
            operation="expense", amount="2.00", currency="CNY", account=13, category="通讯", tags=[], note="合成备注"))
        self.assertEqual(response.status_code, 200, response.content)
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state["events"], before["events"])
        self.assertEqual(self.ledger.state["accounts"], before["accounts"])
        template, = self.ledger.state["transactionTemplates"]
        self.assertEqual(template["fields"]["amount"], "2.00")
        response = self.request(action="refund", key="refund", event=self.auto["id"], account=13,
                                currency="CNY", amount="1.50", date="2026-03-09")
        self.assertEqual(response.status_code, 200, response.content)
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.state["events"][:2], before["events"])
        refund = self.ledger.state["events"][-1]
        self.assertEqual((refund["original"], refund["refunded"], refund["postings"]), (self.auto["id"], 150, [[13, 150]]))

    def test_claim_checks_current_version_and_does_not_cancel_existing_claim(self):
        result = self.request()
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(self.request(action="claim", key="claim-old").status_code, 400)
        self.assertEqual(self.request(action="claim", key="claim", version=2).status_code, 200)
        self.assertEqual(self.request(action="claim", key="claim-new", version=2).status_code, 400)
        self.assertEqual(self.request(key="protected", version=2, flag="excludeBudget").status_code, 400)
        self.ledger.refresh_from_db()
        self.assertEqual([(c["event"], c["remaining"]) for c in self.ledger.state["claims"]], [(self.row["id"], 600)])


if __name__ == "__main__":
    unittest.main()
