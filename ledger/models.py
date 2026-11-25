from django.conf import settings
from django.db import models


class Ledger(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    state = models.JSONField(default=dict)


class Command(models.Model):
    ledger = models.ForeignKey(Ledger, on_delete=models.CASCADE)
    key = models.CharField(max_length=128)
    action = models.CharField(max_length=32)
    payload = models.JSONField()
    result = models.JSONField()
    executed = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["ledger", "key"], name="unique_owner_command"
            )
        ]


class Receipt(models.Model):
    ledger = models.ForeignKey(Ledger, on_delete=models.CASCADE)
    event = models.PositiveBigIntegerField()
    digest = models.CharField(max_length=64)
    name = models.CharField(max_length=120)
    content = models.BinaryField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["ledger", "event", "digest"], name="unique_event_receipt"
            )
        ]


class PersonalAvatar(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    content = models.BinaryField()


class SystemIconStyle(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    style = models.CharField(max_length=8)


class SystemIconOverride(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    name = models.CharField(max_length=16)
    color = models.CharField(max_length=7, blank=True)
    content = models.BinaryField(default=bytes)
    digest = models.CharField(max_length=64, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "name"], name="unique_owner_system_icon")]
