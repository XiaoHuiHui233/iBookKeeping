"""Synthetic source adapters; real isolated SQLite, signatures, backup and replay."""
import json
import sys
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

from test_historical_opening import BASE, OWNER, attach_archive, export_archive
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.attachments import backup, restore
from ledger.models import Ledger
from ledger.service import apply, initial
from ledger.tags import catalog
from ledger.views import api

ACTION = "legacy-internal-tags-v1"
PAY = "iCost·还款"
BONUS = "iCost·还款优惠"
ZERO = "iCost·报销入账"
KEEP = "iCost·自定义"


def tag(name, color=None, group=None, archived=False):
    return dict(name=name, color=color, group=group, archived=archived)


def imported(ident, kind, sources, tag_ids, tags, postings, **fields):
    return dict(id=ident, book=1, kind=kind, date="2024-02-07", time="12:34:56", timezone="Asia/Shanghai",
                currency="CNY", postings=postings, category="其他", note="Fixture", income=0, expense=0,
                tags=tags, historical=dict(source_ids=sources, tag_ids=tag_ids), **fields)


def baseline(ledger, _entry):
    state = initial()
    state.update(seq=80, books=[dict(id=1, name="Fixture"), dict(id=2, name="Other")],
                 accounts=[dict(id=10, kind="银行", name="Fixture Cash", currency="CNY", balance=8000,
                                included=True, visible=True),
                           dict(id=11, kind="信贷", subtype="信用卡", name="Fixture Credit", currency="CNY",
                                balance=-1800, source_id="synthetic-credit", included=True, visible=True),
                           dict(id=12, kind="信贷", subtype="贷款", name="Fixture Loan", currency="CNY",
                                balance=-8000, source_id="synthetic-loan", included=True, visible=True)])
    state["events"] = [
        imported(21, "repayment", ["left", "right"], [["tag-pay", "tag-user"], ["tag-pay"]], ["常用", PAY, KEEP],
                 [[10, -1000], [11, 1000]], excludeStats=True),
        imported(22, "income", ["benefit"], [["tag-bonus", "tag-normal-bonus-row"]], [BONUS, "常用"], [[11, 200]]),
        imported(23, "repayment", ["mortgage"], [["tag-pay"]], [PAY], [[10, -1000], [12, 1000]]),
        imported(24, "metadata", ["cash-zero"], [["tag-zero"]], [ZERO], [[10, 0]]),
        imported(25, "expense", ["interest"], [["interest-tag"]], ["常用"], [[10, -200]]),
        dict(id=20, book=1, kind="opening", date="2024-01-02", time="00:00", currency="CNY",
             income=0, expense=0, tags=[], postings=[[12, -9000]]),
    ]
    state["events"][1].update(income=200)
    state["events"][4].update(expense=200)
    state["tagBooks"] = {"1": dict(enabled=True, revision=3, groups=[dict(id=74, name="Group"), dict(id=72, name="Other")],
                                 tags=[tag(PAY, "#888888", 74), tag("常用", "#123456", 72),
                                       tag(BONUS, archived=True), tag(KEEP, "#999999", 74), tag(ZERO)]),
                         "2": dict(enabled=True, revision=1, groups=[], tags=[tag("另一账本", "#777777")])}
    state["settings"]["tags"] = ["常用", PAY, KEEP, BONUS, ZERO]
    state["settings"]["historicalTags"] = {"tag-pay": PAY, "tag-bonus": BONUS, "tag-zero": ZERO,
                                           "tag-user": KEEP, "tag-normal-bonus-row": "常用", "interest-tag": "常用"}
    ledger.state = state
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=BASE, key=BASE, payload={}, result={})


def source_fixture(ledger):
    items = []
    for source, ident, row, status in [("left", 21, "r1", "native"), ("right", 21, "r1", "native"),
                                       ("benefit", 22, "r2", "native"), ("mortgage", 23, "r3", "native"),
                                       ("interest", 25, "r3", "native"), ("cash-zero", 24, "r4", "zero")]:
        data = dict(row=row, status=status, origin="loan_interest_split" if source == "interest" else "import")
        items.append(dict(kind="leg", reference=source, event=ident, data=data))
    for row, status, ids, amount, disposition in [
        ("r1", "还款", ["left", "right"], "-10.00", "posted"), ("r2", "还款优惠", ["benefit"], "2.00", "posted"),
        ("r3", "还款", ["mortgage", "interest"], "-12.00", "posted"), ("r4", "报销入账", ["cash-zero"], "0.00", "history_only"),
    ]:
        items.append(dict(kind="row", reference=row, event=None, data=dict(source_ids=ids, source_status=status,
                         source_amount=amount, disposition=disposition)))
    attach_archive(ledger, {"manifest": {"format": "synthetic"}, "items": items})


def link(source, row, tag_id, name):
    return dict(sourceId=source, row=row, tagId=tag_id, name=name)


class HistoricalInternalTags(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        hooks = {
            "ledger.historical": SimpleNamespace(ACTION=BASE, OWNER=OWNER, replay=baseline),
            "ledger.historical_installments": SimpleNamespace(ACTION="fixture-installments", RESUME="fixture-resume"),
            "ledger.extras.archive": SimpleNamespace(export=export_archive, attach=attach_archive),
            **{f"ledger.{name}": SimpleNamespace(ACTION=name, record=None) for name in
               ("import_note_amendment", "manual_root_amendment", "root_amendment")},
        }
        self.enterContext(patch.dict(sys.modules, hooks))
        self.user = get_user_model().objects.create(username=OWNER)
        self.addCleanup(lambda: get_user_model().objects.all().delete())
        self.ledger = Ledger.objects.create(owner=self.user)
        baseline(self.ledger, None)
        source_fixture(self.ledger)

    def state(self):
        self.ledger.refresh_from_db()
        return self.ledger.state

    def command(self):
        state = self.state()
        links = {21: [link("left", "r1", "tag-pay", PAY), link("right", "r1", "tag-pay", PAY)],
                 22: [link("benefit", "r2", "tag-bonus", BONUS)], 23: [link("mortgage", "r3", "tag-pay", PAY)],
                 24: [link("cash-zero", "r4", "tag-zero", ZERO)]}
        events = [dict(id=e["id"], sourceIds=e["historical"]["source_ids"], beforeTags=e["tags"],
                       beforeVersion=e.get("version", 1), links=links[e["id"]])
                  for e in state["events"] if e["id"] in links]
        return dict(action=ACTION, key=ACTION + ":1", payload=dict(version=1, book=1,
                    beforeCatalogVersion=catalog(state, 1)["version"], beforeSettingsTags=state["settings"].get("tags"),
                    events=events))

    def test_atomic_cleanup_only_removes_verified_materialized_references(self):
        from ledger import service
        self.assertIn(ACTION, service.amendment_handlers(), "reserved cleanup handler not registered")
        from ledger.historical_internal_tags import preview, record, read
        command = self.command()
        before = deepcopy(self.state())
        old = backup(self.user)
        self.assertEqual(read(self.ledger, command)["status"], "missing")
        self.assertEqual(preview(self.ledger, command), dict(status="validated", events=4, tags=3, links=5))
        self.assertEqual(self.state(), before)
        self.assertEqual(backup(self.user), old)
        self.assertEqual(record(self.ledger, command), dict(status="applied", events=4, tags=3, links=5))
        want = deepcopy(before)
        for event in want["events"][:4]:
            event.update(tags=[t for t in event["tags"] if t not in (PAY, BONUS, ZERO)], version=2)
        want["tagBooks"]["1"]["tags"] = [t for t in want["tagBooks"]["1"]["tags"] if t["name"] not in (PAY, BONUS, ZERO)]
        want["settings"]["tags"] = ["常用", KEEP]
        self.assertEqual(self.state(), want)
        self.assertNotEqual(catalog(want, 1)["version"], catalog(before, 1)["version"])
        self.assertEqual(catalog(want, 2), catalog(before, 2))
        after = backup(self.user)
        self.assertEqual(after["entries"][:-1], old["entries"])
        self.assertEqual(after["supplemental"], old["supplemental"])
        self.assertEqual(read(self.ledger, command)["status"], "valid")
        self.assertEqual(record(self.ledger, command)["status"], "unchanged")
        self.assertEqual(backup(self.user), after)

    def test_bad_payloads_do_not_append_or_change_state(self):
        from ledger.historical_internal_tags import preview, record
        for name, change in (
            ("duplicate source", lambda p: p["events"][0]["sourceIds"].append("left")),
            ("duplicate edge", lambda p: p["events"][0]["links"].append(p["events"][0]["links"][0])),
            ("missing native tag edge", lambda p: p["events"][0]["links"].pop()),
            ("wrong source event", lambda p: p["events"][0]["links"][0].update(sourceId="benefit")),
            ("wrong source row", lambda p: p["events"][0]["links"][0].update(row="r2")),
            ("wrong original tag", lambda p: p["events"][0]["links"][0].update(tagId="tag-user")),
            ("ordinary tag on same valid source leg", lambda p: p["events"][1]["links"][0].update(tagId="tag-normal-bonus-row")),
            ("wrong name", lambda p: p["events"][0]["links"][0].update(name=KEEP)),
            ("same name different IDs", lambda p: p["events"][2]["links"][0].update(tagId=999)),
            ("same ID different names", lambda p: p["events"][1]["links"][0].update(tagId="tag-pay")),
            ("unknown field", lambda p: p["events"][0].update(tags=[])),
            ("omitted target event", lambda p: p["events"].pop()),
            ("edited version", lambda p: p["events"][0].update(beforeVersion=2)),
            ("reordered before", lambda p: p["events"][0]["beforeTags"].reverse()),
        ):
            with self.subTest(name=name):
                command = self.command()
                change(command["payload"])
                before, original = deepcopy(self.state()), backup(self.user)
                for op in (preview, record):
                    with self.assertRaises(ValueError):
                        op(self.ledger, command)
                self.assertEqual(self.state(), before)
                self.assertEqual(backup(self.user), original)

    def test_non_target_and_concurrent_state_blocks_whole_batch(self):
        from ledger.historical_internal_tags import preview, record
        original = deepcopy(self.state())
        for name, fresh, change in (
            ("native bill", True, lambda s: s["events"].append(dict(id=40, book=1, tags=[PAY]))),
            ("other book", True, lambda s: s["tagBooks"]["2"]["tags"].append(tag(PAY))),
            ("rule", True, lambda s: s["rules"].append(dict(id=41, params=dict(book=1, tags=[BONUS])))),
            ("plan undo", True, lambda s: s["installments"].append(dict(id=42, revisions=[dict(before=dict(tags=[PAY]))]))),
            ("template", True, lambda s: s.setdefault("transactionTemplates", []).append(dict(book=1, fields=dict(tags=[PAY])))),
            ("catalog only", True, lambda s: s["tagBooks"]["1"]["tags"].append(tag("iCost·已报销"))),
            ("rename away", True, lambda s: s["events"][2].update(tags=["改名"])),
            ("historical name evidence changed", True, lambda s: s["settings"]["historicalTags"].update({"tag-pay": "改名"})),
            ("source reuse", True, lambda s: s["events"][4]["historical"].update(source_ids=["left"])),
            ("nonzero metadata", True, lambda s: s["events"][3].update(postings=[[10, 1]])),
            ("non-metadata zero", True, lambda s: s["events"][3].update(kind="expense")),
            ("event version", False, lambda s: s["events"][0].update(version=7)),
            ("catalog concurrency", False, lambda s: s["tagBooks"]["1"]["tags"][1].update(color="#123abc")),
            ("favorites concurrency", False, lambda s: s["settings"]["tags"].append("新增收藏")),
        ):
            with self.subTest(name=name):
                self.ledger.state = deepcopy(original)
                self.ledger.save(update_fields=["state"])
                entry = deepcopy(self.command())
                change(self.ledger.state)
                self.ledger.save(update_fields=["state"])
                if fresh:
                    entry = self.command()
                want = deepcopy(self.state())
                journal = backup(self.user)
                for op in (preview, record):
                    with self.assertRaises(ValueError):
                        op(self.ledger, entry)
                self.assertEqual(self.state(), want)
                self.assertEqual(backup(self.user), journal)

    def place_tag_edit(self, key, version, **data):
        return apply(self.user, "tag", dict(book=1, owner=self.user.pk, version=version, **data), key)

    def test_legacy_and_new_catalog_edits_replay_at_their_own_versions(self):
        from ledger.historical_internal_tags import record, read
        # Old color interpreter first, then cleanup and a current catalog edit.
        previous = self.command()["payload"]["beforeCatalogVersion"]
        apply(self.user, "tag", dict(book=1, version=previous, op="editTag", target="常用", name="常用", group=72, color="#aabbcc"),
              "before", replay=True)
        old_backup = backup(self.user)
        old_state = deepcopy(self.state())
        cmd = self.command()
        record(self.ledger, cmd)
        with self.assertRaisesRegex(ValueError, "标签已更新"):
            self.place_tag_edit("stale", cmd["payload"]["beforeCatalogVersion"], op="addTag", name="新标签")
        with self.assertRaisesRegex(ValueError, "流水已更改"):
            apply(self.user, "deleteEntry", dict(owner=self.user.pk, id=21, book=1, version=1), "stale-bill")
        self.place_tag_edit("after", catalog(self.state(), 1)["version"], op="editTag",
                            target="常用", name="常用新版", group=74, color="#ab12ef")
        self.place_tag_edit("created", catalog(self.state(), 1)["version"], op="addTag", name="新标签")
        new_backup = backup(self.user)
        new_state = deepcopy(self.state())
        self.assertEqual(new_backup["entries"][:len(old_backup["entries"])], old_backup["entries"])
        self.assertNotIn("tagColorVersion", old_backup["entries"][-1])
        self.assertEqual(new_backup["entries"][-1]["tagColorVersion"], 1)
        for data, want, status in [(old_backup, old_state, "missing"), (new_backup, new_state, "valid")]:
            Ledger.objects.filter(pk=self.ledger.pk).delete()
            restore(self.user, json.loads(json.dumps(data)))
            self.ledger = Ledger.objects.get(owner=self.user)
            self.assertEqual(self.state(), want)
            self.assertEqual(backup(self.user), data)
            self.assertEqual(read(self.ledger, cmd)["status"], status)

    def test_ordinary_api_cannot_create_or_approve_a_cleanup_command(self):
        cmd = self.command()
        original = backup(self.user)
        for endpoint, payload in (
            ("preview", dict(action=ACTION, key=cmd["key"], data=cmd["payload"])),
            ("write", dict(action=ACTION, key=cmd["key"], data=cmd["payload"])),
            ("write", dict(action="book", key=cmd["key"], data={"name": "Not written"})),
            ("write", dict(action="book", key=ACTION, data={"name": "Not written"})),
        ):
            req = RequestFactory().post("/api/v1/" + endpoint, payload, content_type="application/json")
            req.user = self.user
            self.assertEqual(api(req, endpoint).status_code, 400)
        self.assertEqual(backup(self.user), original)

    def test_tampered_and_duplicate_backup_is_rolled_back(self):
        from ledger.historical_internal_tags import record
        cmd = self.command()
        plain = backup(self.user)
        record(self.ledger, cmd)
        signed = backup(self.user)
        for name, change in (
            ("unsigned", lambda b: b["entries"].__setitem__(-1, cmd)),
            ("tampered", lambda b: b["entries"][-1]["payload"]["amendment"]["events"][0]["links"][0].update(row="elsewhere")),
            ("duplicate", lambda b: b["entries"].append(b["entries"][-1])),
            ("missing archive", lambda b: (b.update(format="ibook-1"), b.pop("attachments"), b.pop("supplemental"))),
            ("changed leg", lambda b: next(i for i in b["supplemental"]["items"] if i["reference"] == "left").update(event=22)),
            ("wrong source status", lambda b: next(i for i in b["supplemental"]["items"] if i["reference"] == "r1")["data"].update(source_status="还款优惠")),
            ("missing source row membership", lambda b: next(i for i in b["supplemental"]["items"] if i["reference"] == "r1")["data"]["source_ids"].pop()),
            ("nonzero source amount", lambda b: next(i for i in b["supplemental"]["items"] if i["reference"] == "r4")["data"].update(source_amount="0.01")),
            ("wrong metadata source disposition", lambda b: next(i for i in b["supplemental"]["items"] if i["reference"] == "r4")["data"].update(disposition="posted")),
        ):
            with self.subTest(name=name):
                bad = deepcopy(signed)
                change(bad)
                Ledger.objects.filter(owner=self.user).delete()
                with self.assertRaises(ValueError):
                    restore(self.user, bad)
                self.assertFalse(Ledger.objects.filter(owner=self.user).exists())
        restore(self.user, plain)
        self.assertEqual(backup(self.user), plain)

    def test_mortgage_and_signed_repayment_benefit_survive_cleanup_and_replay(self):
        from ledger.credit_display import current, operate, repayment_benefits
        from ledger.historical_internal_tags import record
        from ledger.historical_loan_plan import operate as loan_operate, projection

        loan = dict(version=1, book=1, account=12, sourceId="synthetic-loan", currency="CNY", principal=9000,
                    totalPeriods=2, paidPeriods=1, settledOn=None, installments=[], adjustments=[],
                    payments=[dict(date="2024-02-07", principal=1000, interest=200, principalEvent=23, interestEvent=25)])
        loan_operate(self.ledger, 1, 12, loan, commit=True)
        benefit = dict(version=1, book=1, account=11, sourceId="synthetic-credit", currency="CNY",
                       validFrom="2024-01-01", validThrough="2024-02-29", repaymentBenefits=[dict(amount=200,
                           payment=dict(event=21, sourceIds=["left", "right"]), bonus=dict(event=22, sourceIds=["benefit"]))])
        operate(self.ledger, 1, 11, benefit, commit=True)

        def evidence(s):
            return projection(s, 1), repayment_benefits(s, [current(s, 1, 11)], {11})

        before = evidence(self.state())
        self.assertEqual(len(before[0]), 1)
        self.assertEqual(before[1], {21: {"bonus": 22, "amount": 200, "currency": "CNY"}})
        record(self.ledger, self.command())
        self.assertEqual(evidence(self.state()), before)
        data = backup(self.user)
        Ledger.objects.filter(owner=self.user).delete()
        restore(self.user, data)
        self.ledger = Ledger.objects.get(owner=self.user)
        self.assertEqual(evidence(self.state()), before)


if __name__ == "__main__":
    unittest.main()
