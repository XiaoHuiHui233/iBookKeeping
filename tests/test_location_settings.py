"""Run the real command and replay paths against a synthetic journal."""
from copy import deepcopy
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


class LocationSettingsTest(TestCase):
    def test_owner_validation_and_replay(self):
        # Only replace the persistence boundary and unavailable private imports.
        db = Mock()
        db.transaction.atomic = lambda fn: fn
        private = SimpleNamespace(RESUME="private-resume", ACTION="private-import")
        imports = {"django.db": db, "django.utils": Mock(), "ledger.models": Mock(),
                   "ledger.historical_installments": private}
        with patch.dict(sys.modules, imports):
            from ledger import service
            alice, bob = SimpleNamespace(pk=3), SimpleNamespace(pk=4)
            ledgers = {owner.pk: Mock(state=service.initial()) for owner in (alice, bob)}
            state = ledgers[3].state
            state["events"] = [{"location": {"lat": 1, "lng": 2, "system": "GCJ02"}}]
            original = deepcopy(state)
            journal = {}

            def record(ledger, key, **command):
                journal[ledger, key] = SimpleNamespace(**deepcopy(command))

            def lookup(ledger, key):
                return Mock(first=lambda: journal.get((ledger, key)))

            with (patch.object(service, "locked_ledger", lambda user: ledgers[user.pk]),
                  patch.object(service, "amendment_handlers", return_value={}),
                  patch.object(service, "Command") as commands):
                commands.objects.create.side_effect = record
                commands.objects.filter.side_effect = lookup
                for key, prefs in [("auto", {"auto": True}), ("master", {"enabled": False}),
                                   ("display", {"display": True})]:
                    data = {"owner": 3, "location": prefs}
                    service.apply(alice, "settings", data, key)
                    service.apply(alice, "settings", data, key)
                self.assertEqual(len(journal), 3)
                self.assertEqual(state, original | {"settings": original["settings"] | {
                    "location": dict(auto=True, enabled=False, display=True)}})
                saved = deepcopy(state)
                for bad in [{}, {"auto": 1}, {"auto": True, "other": False}, None]:
                    with self.assertRaises(ValueError):
                        service.apply(alice, "settings", {"owner": 3, "location": bad}, "auto")
                with self.assertRaises(ValueError):
                    service.apply(alice, "settings", {"owner": 3, "location": {"auto": 1}}, "auto", replay=True)
                with self.assertRaises(ValueError):
                    service.apply(alice, "settings", {"owner": 3, "location": {"auto": True}, "unknown": 1}, "extra")
                for owner in [None, True, 4]:
                    with self.assertRaises(ValueError):
                        service.apply(alice, "settings", {"owner": owner, "location": {"auto": True}}, "auto")
                with self.assertRaises(ValueError):
                    service.apply(bob, "settings", {"owner": 3, "location": {"auto": True}}, "auto")
                self.assertEqual(ledgers[4].state, service.initial())
                self.assertEqual(state, saved)
                self.assertEqual(len(journal), 3)
                history = list(journal.items())
                journal.clear()
                ledgers[3].state = deepcopy(original)
                for (_, key), command in history:
                    service.apply(alice, command.action, command.payload, key, replay=True)
                self.assertEqual(ledgers[3].state, saved)


if __name__ == "__main__":
    main()
