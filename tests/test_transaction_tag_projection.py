"""Transaction tag projection through real state, month and category endpoints."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import django
from django.conf import settings

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
if not settings.configured:
    settings.configure(
        INSTALLED_APPS=["django.contrib.auth", "django.contrib.contenttypes", "ledger", "ledger.extras"],
        DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
        SECRET_KEY="synthetic", USE_TZ=True,
    )
    django.setup()

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import RequestFactory
from ledger.month import month_view
from ledger.service import event, initial
from ledger.views import api


class TagProjection(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        assert settings.DATABASES["default"]["NAME"] == ":memory:"
        call_command("migrate", verbosity=0)
        cls.user = get_user_model().objects.create(username="fixture")

    def test_tags_survive_projections_without_changing_visibility_or_postings(self):
        state = initial()
        state["books"] = [dict(id=8, name="合成甲"), dict(id=9, name="合成乙")]
        state["accounts"] = [dict(id=i, name=str(i), kind="钱包", balance=0, currency="CNY",
                                  assetBook=9 if i == 3 else 8, visible=(i != 2)) for i in range(1, 4)]
        child = "餐饮/合成子类"
        old = dict(book=8, date="2025-03-03", category=child, tags=["已归档", "未分组"], timezone="UTC")
        historical = event(state, old, "expense", [[1, -1234]], expense=1234, historical={"manual_root_only": True})
        hidden = event(state, {**old, "tags": ["隐藏示例"]}, "expense", [[2, -500]], expense=500)
        fresh = event(state, {**old, "tags": ["未分组"]}, "expense", [[1, -420]], expense=420, rule=41)
        movement = event(state, {**old, "tags": ["转账示例"]}, "transfer", [[1, -930], [2, 930]])
        refund = event(state, old, "refund", [[1, 200]], expense=-200, original=historical["id"], refunded=200)
        others = event(state, {**old, "book": 9, "tags": ["已归档"]}, "expense", [[3, -124]], expense=124)
        state["tagBooks"] = {
            "8": {"enabled": False, "tags": [dict(name="已归档", color="#AABBCC", group=None, archived=True)]},
            "9": {"tags": [dict(name="已归档", color="#112233", group=None, archived=False)]},
        }
        before = deepcopy(state)
        factory = RequestFactory()

        def read(view, path, *, data=None, method="get"):
            request = getattr(factory, method)("/fixture", **({"data": json.dumps(data), "content_type": "application/json"} if method == "post" else {"data": data or {}}))
            request.user = self.user
            response = view(request, path)
            self.assertEqual(response.status_code, 200, response.content.decode() if response.status_code != 200 else "")
            return json.loads(response.content)

        def rows_match(rows, expected):
            self.assertCountEqual([row["id"] for row in rows], [row["id"] for row in expected])
            by_id = {row["id"]: row for row in rows}
            for raw in expected:
                for key in ("tags", "book", "postings", "income", "expense", "currency"):
                    self.assertEqual(by_id[raw["id"]][key], raw[key], (raw["id"], key))
            return by_id

        with (patch("ledger.views.load_books", return_value=state),
              patch("ledger.views.snapshot", return_value=state),
              patch("ledger.month.snapshot", return_value=state)):
            all_books = read(api, "state")
            rows_match(all_books["events"], state["events"])
            catalogs = all_books["tagCatalogs"]
            self.assertFalse(catalogs["8"]["enabled"])
            first = {tag["name"]: tag for tag in catalogs["8"]["tags"]}
            self.assertTrue(first["已归档"]["archived"])
            self.assertIsNone(first["未分组"]["color"])
            self.assertEqual(first["已归档"]["color"], "#AABBCC")
            self.assertEqual(catalogs["9"]["tags"][0]["color"], "#112233")

            scoped = read(api, "state", data={"book": 8})
            self.assertEqual(set(scoped["tagCatalogs"]), {"8"})
            rows_match(scoped["events"], [historical, hidden, fresh, movement, refund])
            rows_match(read(api, "state", data={"book": 9})["events"], [others])

            for query in ({"month": "2025-03"}, {"month": "2025-03", "day": "2025-03-03"}):
                monthly = rows_match(read(month_view, 8, data=query)["rows"], [historical, fresh, refund])
                self.assertEqual(monthly[fresh["id"]]["postingLabels"], ["自动"])
                self.assertNotIn("postingLabels", monthly[historical["id"]])
            category_data = {"owner": self.user.pk, "book": 8, "operation": "expense", "task": "bills"}
            primary = read(api, "category-preview", method="post", data={
                **category_data, "path": "餐饮", "scope": "root", "workflow": "family",
            })
            rows_match(primary["bills"], [historical, hidden, fresh, refund])
            secondary = read(api, "category-preview", method="post", data={**category_data, "path": child})
            by_id = {row["id"]: row for row in secondary["bills"]}
            self.assertEqual(set(by_id), {e["id"] for e in (historical, hidden, fresh, refund)})
            for raw in (historical, hidden, fresh, refund):
                for key in ("book", "tags", "note", "income", "expense", "currency"):
                    self.assertEqual(by_id[raw["id"]].get(key), raw[key], (raw["id"], key))
        self.assertEqual(state, before)


if __name__ == "__main__":
    unittest.main()
