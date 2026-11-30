import time
from django.core.management.base import BaseCommand
from ledger.models import Ledger
from ledger.service import apply
from ledger.plans import due_now
from ledger.recurrence import next_date


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")

    def handle(self, *args, **opts):
        while True:
            for ledger in Ledger.objects.select_related("owner").iterator():
                for group in ("rules", "installments"):
                    for item in ledger.state.get(group, []):
                        due = item["next"]
                        while (
                            due
                            and not item.get("paused")
                            and due_now(item["params"], due)
                        ):
                            key = f"schedule/{group}/{item['id']}/{due}"
                            action = "tick"
                            payload = dict(group=group, id=item["id"], due=due)
                            if group == "installments" and item.get("generation"):
                                payload["generation"] = item["generation"]
                                key += f"/{item['generation']}"
                            try:
                                if (group == "rules" and item["params"]["period"] == "month"
                                        and next_date(item["params"], due) != due):
                                    action = "alignRuleDate"
                                    payload["version"] = item["version"]
                                    key = f"schedule/align/{item['id']}/{item['version']}/{due}"
                                apply(
                                    ledger.owner,
                                    action,
                                    payload,
                                    key,
                                )
                            except ValueError:
                                break
                            ledger.refresh_from_db()
                            item = next(
                                x for x in ledger.state[group] if x["id"] == item["id"]
                            )
                            due = item["next"]
            if opts["once"]:
                return
            time.sleep(30)
