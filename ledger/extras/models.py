from django.db import models


class HistoryArchive(models.Model):
    ledger = models.OneToOneField("ledger.Ledger", on_delete=models.CASCADE)
    manifest = models.JSONField()


class HistoryItem(models.Model):
    archive = models.ForeignKey(HistoryArchive, on_delete=models.CASCADE)
    kind = models.CharField(max_length=24)
    reference = models.CharField(max_length=64)
    data = models.JSONField()
    event = models.PositiveBigIntegerField(null=True)

    class Meta:
        unique_together = [("archive", "kind", "reference")]
