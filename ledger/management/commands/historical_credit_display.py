"""Trusted-side credit display evidence. No posting or public write route."""
import json
import sys

from django.core.management.base import BaseCommand, CommandError

from ledger.credit_display import operate, read
from ledger.models import Ledger


class Command(BaseCommand):
    help = "Read imported credit display evidence; --dry-run/--apply read JSON from stdin."

    def add_arguments(self, parser):
        for field in ("ledger", "book", "account"):
            parser.add_argument("--" + field, required=True, type=int)
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--dry-run", action="store_true")
        mode.add_argument("--apply", action="store_true")
        parser.add_argument("--previous", help="Compare-and-set digest for replacing prior evidence")

    def handle(self, *args, **options):
        try:
            ledger = Ledger.objects.get(pk=options["ledger"])
            book, account, previous = options["book"], options["account"], options["previous"]
            if options["dry_run"] or options["apply"]:
                raw = sys.stdin.read(256001)
                if len(raw) > 256000:
                    raise ValueError("信用展示载荷过大")
                result = operate(ledger, book, account, json.loads(raw), previous, commit=options["apply"])
            else:
                if previous is not None:
                    raise ValueError("--previous 须配合 --dry-run 或 --apply")
                result = read(ledger, book, account)
        except Ledger.DoesNotExist:
            raise CommandError("账本库不存在") from None
        except (ValueError, RecursionError) as exc:
            raise CommandError(str(exc)) from None
        self.stdout.write(json.dumps(result, ensure_ascii=False))
