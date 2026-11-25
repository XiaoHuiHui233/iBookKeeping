from django.db import migrations, models
import django.db.models.deletion as deletion


class Migration(migrations.Migration):
    initial = True
    dependencies = [("ledger", "0002_receipt")]
    operations = [
        migrations.CreateModel(
            name="HistoryArchive",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        primary_key=True,
                        serialize=False,
                        auto_created=True,
                        verbose_name="ID",
                    ),
                ),
                ("manifest", models.JSONField()),
                (
                    "ledger",
                    models.OneToOneField(
                        on_delete=deletion.CASCADE, to="ledger.ledger"
                    ),
                ),
            ],
        ),
        migrations.CreateModel(
            name="HistoryItem",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        primary_key=True,
                        serialize=False,
                        auto_created=True,
                        verbose_name="ID",
                    ),
                ),
                ("kind", models.CharField(max_length=24)),
                ("reference", models.CharField(max_length=64)),
                ("data", models.JSONField()),
                ("event", models.PositiveBigIntegerField(null=True)),
                (
                    "archive",
                    models.ForeignKey(
                        on_delete=deletion.CASCADE, to="extras.historyarchive"
                    ),
                ),
            ],
            options={"unique_together": {("archive", "kind", "reference")}},
        ),
    ]
