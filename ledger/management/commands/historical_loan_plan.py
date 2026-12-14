"""Validate, journal or inspect a historical loan binding from the trusted host."""
import json
import sys

from django.core.management.base import BaseCommand, CommandError

from ledger.historical_loan_plan import operate, read
from ledger.models import Ledger


class Command(BaseCommand):
    help = "Read an internal historical loan plan; --dry-run/--apply take one JSON plan on stdin."

    def add_arguments(self, parser):
        for name in ("ledger", "book", "account"):
            parser.add_argument("--" + name, required=True, type=int)
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--dry-run", action="store_true")
        mode.add_argument("--apply", action="store_true")
        parser.add_argument("--previous", help="Required current digest for replacing an existing plan")

    def handle(self, *args, **options):
        try:
            ledger = Ledger.objects.get(pk=options["ledger"])
            book, account = options["book"], options["account"]
            if options["apply"] or options["dry_run"]:
                raw = sys.stdin.read(2_000_001)
                if len(raw) > 2_000_000:
                    raise ValueError("历史贷款载荷过大")
                plan = json.loads(raw)
                result = operate(ledger, book, account, plan, options["previous"], commit=options["apply"])
            else:
                if options["previous"] is not None:
                    raise ValueError("--previous 须配合 --dry-run 或 --apply")
                result = read(ledger, book, account)
        except Ledger.DoesNotExist:
            raise CommandError("账本库不存在") from None
        except (ValueError, RecursionError) as exc:
            raise CommandError(str(exc)) from None
        self.stdout.write(json.dumps(result, ensure_ascii=False))
