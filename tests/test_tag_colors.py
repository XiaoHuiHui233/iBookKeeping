"""Book-local tag colors through native commands and isolated SQLite replay."""
import json
import sys
import unittest
from collections import Counter
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from django.conf import settings

settings.configure(SECRET_KEY="tag-fixture", INSTALLED_APPS=["django.contrib.auth",
    "django.contrib.contenttypes", "ledger", "ledger.extras"], DATABASES={"default": {
        "ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}, USE_TZ=True)
import django

django.setup()
from django.contrib.auth import get_user_model
from django.core.management import call_command
from ledger.attachments import backup, restore
from ledger.bill_files import confirm, preview
from ledger.exchange import export_entries, import_entries
from ledger.models import Ledger
from ledger.service import apply, snapshot
from ledger.tags import catalog

PALETTE = {"#ff982d", "#ffcc42", "#56aff1", "#0086ff", "#6558d3", "#ed497c", "#bd72cb", "#aa967b", "#99999d", "#68bc96"}
EMPTY = "c79d2f403f9c79f1bd9ebff0941807fb2fa5cc08bf873e3504d4c2d7c19f8c8c"
LEGACY = "bcc828a1e651d3968514e1b0600c585a50ec46e46ebce1439cce368df19d3063"
IMPLICIT = "359c4f4b9e7631091609570b48a2c0ffcc092931600820c71d6ae832e6516fed"
FIRST_EDIT = "fd2e5f86c043c343d672f8b84c0022144e7540183a2e1623bf756f71f0d01bff"
COLORS_BOUND = "da901c6cffdad60699dbab98d8aef231482953b7f25cebafab2040e9beb4241e"


class TagColors(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        call_command("migrate", verbosity=0)

    def setUp(self):
        # Private historical adapter files are deliberately absent from the source distribution.
        hooks = {f"ledger.{name}": ModuleType(name) for name in
                 ("historical", "historical_installments", "import_note_amendment", "manual_root_amendment", "root_amendment", "extras.archive")}
        for mod in hooks.values():
            mod.ACTION, mod.record = mod.__name__, None
        hooks["ledger.historical"].OWNER = "not-fixture"
        hooks["ledger.historical"].replay = None
        hooks["ledger.historical_installments"].RESUME = "fixture-resume"
        hooks["ledger.extras.archive"].export = lambda ledger: None
        scope = patch.dict(sys.modules, hooks)
        scope.start()
        self.addCleanup(scope.stop)
        self.user = self.new_user("")
        self.counter = 0

    def new_user(self, suffix):
        return get_user_model().objects.create(username=self._testMethodName + suffix)

    def create_book(self, user=None):
        user = user or self.user
        book = apply(user, "book", {"name": "Synthetic"}, "book")["id"]
        account = apply(user, "account", {"name": "Cash", "book": book, "date": "2025-03-01"}, "account")["id"]
        return book, account

    def entry(self, book, account, **fields):
        return {"book": book, "account": account, "amount": "12.34", "currency": "CNY",
                "date": "2025-03-03", "category": "其他", "timezone": "UTC", **fields}

    def write(self, action, **fields):
        self.counter += 1
        return apply(self.user, action, fields, str(self.counter))

    def tag(self, book, op, **fields):
        return self.write("tag", book=book, op=op, owner=self.user.pk,
                          version=catalog(snapshot(self.user), book)["version"], **fields)

    def get_tags(self, book, user=None):
        return {t["name"]: t for t in catalog(snapshot(user or self.user), book)["tags"]}

    def test_management_assigns_every_palette_color_before_reuse_then_balances(self):
        book, _ = self.create_book()
        names = [f"Tag {i}" for i in range(31)]
        for name in names:
            self.tag(book, "addTag", name=name)
        raw = snapshot(self.user)["tagBooks"][str(book)]["tags"]
        colors = [t["color"] for t in raw]
        self.assertEqual([t["name"] for t in raw], names)
        self.assertEqual(set(colors[:len(PALETTE)]), PALETTE)
        self.assertEqual(set(t["colorSource"] for t in raw), {"system"})
        self.assertTrue(all(a != b for a, b in zip(colors, colors[1:])))
        self.assertEqual(sorted(Counter(colors).values()), [3] * 9 + [4])

    def test_edit_rename_move_archive_restore_and_explicit_color(self):
        book, account = self.create_book()
        self.tag(book, "addTag", name="Automatic")
        # Even explicit use of a palette color is custom.
        self.tag(book, "addTag", name="Manual", color="#FFCC42")
        self.write("expense", **self.entry(book, account, tags=["Manual", "Automatic"]))
        before = snapshot(self.user)["events"][-1]
        tags = self.get_tags(book)
        group = self.tag(book, "addGroup", name="Group")["id"]
        self.tag(book, "editTag", target="Automatic", name="Renamed", group=group, color=None)
        self.tag(book, "archive", target="Renamed")
        self.tag(book, "restore", target="Renamed")
        self.tag(book, "editTag", target="Manual", name="Manual", group=group)
        new = self.get_tags(book)
        self.assertEqual(new["Renamed"], {**tags["Automatic"], "name": "Renamed", "group": group})
        self.assertEqual(new["Manual"], {**tags["Manual"], "group": group})
        self.assertNotIn("colorSource", new["Manual"])
        self.tag(book, "editTag", target="Renamed", name="Renamed", group=group, color="#123AbC")
        self.assertEqual(self.get_tags(book)["Renamed"]["color"], "#123AbC")
        self.assertNotIn("colorSource", self.get_tags(book)["Renamed"])
        after = snapshot(self.user)["events"][-1]
        self.assertEqual(after["tags"], ["Manual", "Renamed"])
        for key in ("id", "postings", "expense", "category"):
            self.assertEqual(after[key], before[key])
        other = self.write("book", name="Other")["id"]
        self.tag(other, "addTag", name="Manual", color="#B1A2B3")
        self.assertEqual(self.get_tags(other)["Manual"]["color"], "#B1A2B3")
        self.assertEqual(self.get_tags(book)["Manual"]["color"], "#FFCC42")
        # Starting color is seeded rather than always picking the palette's first slot.
        starts = []
        for i in range(len(PALETTE)):
            independent = self.write("book", name=f"Book {i}")["id"]
            self.tag(independent, "addTag", name="First")
            starts.append(self.get_tags(independent)["First"]["color"])
        self.assertGreater(len(set(starts)), 1)

    def test_entry_correct_and_recurring_share_persistent_assignment(self):
        book, account = self.create_book()
        base = self.entry(book, account)
        entry = self.write("expense", **base, tags=["Entry", "Two"])["id"]
        self.write("correct", **base, tags=["Entry", "Two", "Edit"], id=entry, version=1,
                   tagVersion=catalog(snapshot(self.user), book)["version"])
        rule = self.write("rule", **base, operation="expense", name="Rule", period="month",
                          tags=["Rule"], newTags=["Rule"])["id"]
        self.write("editRule", **base, tags=["Rule", "Edited rule"], id=rule, version=1)
        raw = self.get_tags(book)
        self.assertEqual(list(raw), ["Entry", "Two", "Edit", "Rule", "Edited rule"])
        self.assertEqual(len({t["color"] for t in raw.values()}), len(raw))
        dest = self.new_user("-clone")
        restore(dest, backup(self.user))
        self.assertEqual(snapshot(dest), snapshot(self.user))

    def test_template_save_and_post_persist_new_tags_without_creating_extra_entries(self):
        book, account = self.create_book()
        version = catalog(snapshot(self.user), book)["version"]
        fields = {k: v for k, v in self.entry(book, account).items() if k not in ("book", "date", "timezone")}
        fields.update(operation="expense", category="餐饮/外卖", tags=["Template"], tagVersion=version)
        template = self.write("saveTemplate", owner=self.user.pk, book=book, fields=fields, name="Synthetic")["id"]
        self.assertEqual(len(snapshot(self.user)["events"]), 1)
        version = catalog(snapshot(self.user), book)["version"]
        self.write("postTemplate", owner=self.user.pk, book=book, id=template, version=1,
                   date="2025-03-03", fields={**fields, "tags": ["Template", "From template"], "tagVersion": version})
        tags = self.get_tags(book)
        self.assertEqual(set(tags), {"Template", "From template"})
        self.assertNotEqual(tags["Template"]["color"], tags["From template"]["color"])
        self.assertEqual(snapshot(self.user)["transactionTemplates"][0]["fields"]["tags"], ["Template"])
        self.tag(book, "editTag", target="Template", name="Renamed template tag")
        saved = snapshot(self.user)["transactionTemplates"][0]
        self.assertEqual((saved["fields"]["tags"], saved["version"]), (["Renamed template tag"], 2))
        self.assertEqual(self.get_tags(book)["Renamed template tag"]["color"], tags["Template"]["color"])
        dest = self.new_user("-clone")
        restore(dest, backup(self.user))
        self.assertEqual(snapshot(dest), snapshot(self.user))

    def test_installment_preview_then_creation_and_actual_due_entry(self):
        book, account = self.create_book()
        fields = dict(owner=self.user.pk, book=book, account=account, name="Synthetic",
                      mode="purchase", currency="CNY", count=2, digits=2, startOrdinal=1,
                      amount="20", date="2025-03-03", upfront=False, interestFirst=False,
                      roundFirst=False, rounding="half", tags=["Installment"], tagVersion=EMPTY)
        from ledger.service import mutate
        before = snapshot(self.user)
        mutate(deepcopy(before), "createInstallment", fields)
        self.assertEqual(snapshot(self.user), before)
        plan = self.write("createInstallment", **fields)["id"]
        color = self.get_tags(book)["Installment"]["color"]
        self.assertIn(color, PALETTE)
        self.write("tick", group="installments", id=plan, due="2025-03-03")
        self.assertEqual(snapshot(self.user)["events"][-1]["tags"], ["Installment"])
        dest = self.new_user("-clone")
        restore(dest, backup(self.user))
        self.assertEqual(snapshot(dest), snapshot(self.user))

    def test_import_allows_new_tags_and_does_not_reuse_origin_catalog_lock(self):
        book, account = self.create_book()
        self.tag(book, "addTag", name="Source filler")
        v = catalog(snapshot(self.user), book)["version"]
        self.write("expense", **self.entry(book, account, tags=["Imported"], tagVersion=v))
        doc = export_entries(self.user)
        dest = self.new_user("-target")
        self.create_book(dest)
        params = dict(owner=dest.pk, source="json", text=json.dumps(doc))
        before = snapshot(dest)
        out = preview(dest, params)
        self.assertEqual(out["issues"], [])
        self.assertEqual(snapshot(dest), before)
        confirm(dest, {**params, "token": out["token"]})
        initial = self.get_tags(book, dest)
        self.assertIn(initial["Imported"]["color"], PALETTE)
        self.assertEqual(preview(dest, params)["replayed"], 1)
        import_entries(dest, doc)
        self.assertEqual(self.get_tags(book, dest), initial)
        self.assertEqual(snapshot(dest)["events"][-1]["tags"], ["Imported"])

    def test_unversioned_restore_preserves_null_hashes_and_original_commands(self):
        initial_ops = [
            ("book", "book", {"name": "Synthetic"}),
            ("account", "account", {"name": "Cash", "book": 1, "date": "2025-03-01"}),
            ("tag", "old-tag", dict(book=1, op="addTag", name="Legacy", color=None, version=EMPTY)),
            ("expense", "old-entry", self.entry(1, 2, tags=["Implicit"], tagVersion=LEGACY)),
            ("expense", "old-locked", self.entry(1, 2, tags=["Legacy"], tagVersion=IMPLICIT)),
        ]
        old_doc = dict(format="ibook-1", entries=[dict(action=a, key=k, payload=p) for a,k,p in initial_ops])
        restore(self.user, old_doc)
        old = snapshot(self.user)
        self.assertEqual(catalog(old, 1)["version"], IMPLICIT)
        self.assertEqual([tag["color"] for tag in self.get_tags(1).values()], [None, None])
        self.assertEqual(backup(self.user), old_doc)
        # An editor opened against the legacy raw version can still create a new color.
        self.write("expense", **self.entry(1, 2, tags=["Fresh"], tagVersion=IMPLICIT))
        self.assertIn(self.get_tags(1)["Fresh"]["color"], PALETTE)
        with self.assertRaisesRegex(ValueError, "标签已更新"):
            self.write("expense", **self.entry(1, 2, tags=["Rejected"], tagVersion=IMPLICIT))
        doc = backup(self.user)
        self.assertEqual(doc["entries"][:len(initial_ops)], old_doc["entries"])
        self.assertEqual(doc["entries"][-1]["tagColorVersion"], 1)
        dest = self.new_user("-clone")
        restore(dest, doc)
        self.assertEqual(snapshot(dest), snapshot(self.user))
        self.assertEqual(backup(dest), doc)
        self.assertFalse(Ledger.objects.get(owner=self.user).command_set.filter(key="2").exists())

    def test_batch_legacy_edit_tags_replay_before_current_version_without_recoloring(self):
        old_ops = [
            ("book", "book", {"name": "Synthetic"}),
            ("account", "account", {"name": "Cash", "book": 1, "date": "2025-03-01"}),
            ("tag", "original", dict(book=1, op="addTag", name="Legacy", color=None, version=EMPTY)),
            ("expense", "locked", self.entry(1, 2, tags=["Implicit", "Legacy"], tagVersion=LEGACY)),
            ("tag", "bind-first", dict(book=1, op="editTag", target="Legacy", name="Legacy", color="#A1b2C3", group=None, version=IMPLICIT)),
            ("tag", "bind-second", dict(book=1, op="editTag", target="Implicit", name="Implicit", color="#56aff1", group=None, version=FIRST_EDIT)),
            ("expense", "after-binding", self.entry(1, 2, tags=["Legacy"], tagVersion=COLORS_BOUND)),
        ]
        previous = [dict(action=a, key=k, payload=p) for a, k, p in old_ops]
        restore(self.user, {"format": "ibook-1", "entries": previous})
        before = self.get_tags(1)
        self.assertEqual([x["color"] for x in before.values()], ["#A1b2C3", "#56aff1"])
        self.assertEqual(catalog(snapshot(self.user), 1)["version"], COLORS_BOUND)
        self.write("expense", **self.entry(1, 2, tags=["Legacy", "New"], tagVersion=COLORS_BOUND))
        current = backup(self.user)
        self.assertEqual(current["entries"][:-1], previous)
        dest = self.new_user("-clone")
        bad = deepcopy(current)
        bad["entries"][-1]["tagColorVersion"] = 2
        with self.assertRaisesRegex(ValueError, "标签配色日志版本无效"):
            restore(dest, bad)
        restore(dest, current)
        self.assertEqual(backup(dest), current)
        self.assertEqual(snapshot(dest), snapshot(self.user))
        self.assertEqual({name: self.get_tags(1, dest)[name] for name in before}, before)


if __name__ == "__main__":
    unittest.main()
