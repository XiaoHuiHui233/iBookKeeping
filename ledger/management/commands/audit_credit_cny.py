"""Read-only operator view of old card postings that lack a CNY basis."""
import json

from django.core.management.base import BaseCommand, CommandError

from ledger.card_cny import audit_missing
from ledger.models import Ledger


class Command(BaseCommand):
    help = "列出缺少人民币入账依据的整卡成员和流水 ID；只读，不推断或补写汇率。"

    def add_arguments(self, parser):
        parser.add_argument("--ledger", required=True, type=int)
        parser.add_argument("--book", required=True, type=int)

    def handle(self, *, ledger, book, **options):
        state = Ledger.objects.filter(pk=ledger).values_list("state", flat=True).first()
        if not state or not any(b["id"] == book for b in state["books"]):
            raise CommandError("账本不存在")
        self.stdout.write(json.dumps(dict(book=book, missing=audit_missing(state, book))))
