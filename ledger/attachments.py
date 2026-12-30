import base64
import hashlib
import json
import re
import unicodedata
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from django.db import transaction
from django.db.models import Sum
from django.db.models.functions import Length
from django.http import HttpResponse, JsonResponse

from .models import Command, Ledger, Receipt
from .service import DEFAULT_BOOK, apply, has_ledger_files, initial, locked_ledger, mutate, require

FILE_LIMIT = 512 * 1024
OWNER_LIMIT = 1024 * 1024
COUNT_LIMIT = 32
IMAGE_EXTENSIONS = r"\.(png|jpe?g|webp|gif|avif|heic|heif|bmp|tiff?|svg|ico)$"
PREVIEW_FORMATS = ("PNG", "JPEG", "WEBP", "GIF", "AVIF", "BMP", "TIFF", "ICO")


def image_candidates(owner):
    if owner is None:
        return {}
    result = {}
    for event, digest in Receipt.objects.filter(
        ledger__owner=owner, name__iregex=IMAGE_EXTENSIONS,
    ).order_by("event", "pk").values_list("event", "digest"):
        result.setdefault(event, digest)
    return result


def image_content(data):
    try:
        with Image.open(BytesIO(data)):
            return True
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        return True
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError):
        return False


def thumbnail(data):
    try:
        with Image.open(BytesIO(data), formats=PREVIEW_FORMATS) as image:
            if image.width * image.height > 16_000_000:
                return None
            image.thumbnail((192, 192))
            output = BytesIO()
            ImageOps.exif_transpose(image).convert("RGBA").save(output, format="PNG")
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        return None


def insert(ledger, event, name, encoded, expected=None):
    require(not any(e["id"] == event and "benefitOf" in e for e in ledger.state.get("events", [])),
            "请在原账单添加附件")
    require(
        isinstance(name, str)
        and 0 < len(name) <= 120
        and name.strip()
        and not any(
            c in "/\\" or unicodedata.category(c).startswith("C") for c in name
        ),
        "附件名称无效",
    )
    require(
        isinstance(encoded, str) and len(encoded) <= 4 * ((FILE_LIMIT + 2) // 3),
        "附件过大",
    )
    data = base64.b64decode(encoded, validate=True)
    require(0 < len(data) <= FILE_LIMIT, "附件为空或过大")
    if expected is None and ledger.state.get("settings", {}).get("billImagesEnabled") is False:
        require(not (re.search(IMAGE_EXTENSIONS, name, re.IGNORECASE) or image_content(data)), "账单图片已关闭")
    digest = hashlib.sha256(data).hexdigest()
    require(expected is None or expected == digest, "附件校验失败")
    rows = Receipt.objects.filter(ledger=ledger)
    existing = rows.filter(event=event, digest=digest).first()
    if existing:
        require(expected is None, "备份附件重复")
        return existing
    total = rows.aggregate(total=Sum(Length("content")))["total"] or 0
    require(
        rows.count() < COUNT_LIMIT and total + len(data) <= OWNER_LIMIT, "附件容量已满"
    )
    return Receipt.objects.create(
        ledger=ledger, event=event, name=name, digest=digest, content=data
    )


def metadata(row):
    return dict(event=row.event, name=row.name, sha256=row.digest)


def check_event(ledger, event):
    require(
        type(event) is int
        and ledger
        and any(e["id"] == event for e in ledger.state.get("events", [])),
        "流水不存在",
    )


@transaction.atomic
def receipts(request, event, digest=None):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "请先登录"}, status=401)
    if "owner" in request.GET and request.GET["owner"] != str(request.user.pk):
        return JsonResponse({"error": "登录账户已切换"}, status=403)
    ledger = Ledger.objects.filter(owner=request.user)
    if request.method == "POST":
        ledger = ledger.select_for_update()
    try:
        ledger = ledger.first()
        check_event(ledger, event)
    except ValueError:
        return JsonResponse({"error": "流水不存在"}, status=404)
    rows = Receipt.objects.filter(ledger=ledger, event=event)
    if request.method == "GET" and digest is None:
        return JsonResponse(
            {"items": [metadata(r) for r in rows.defer("content").order_by("digest")]}
        )
    if request.method == "GET":
        row = rows.filter(digest=digest).first()
        if not row:
            return JsonResponse({"error": "附件不存在"}, status=404)
        data = bytes(row.content)
        if request.GET.get("thumbnail") == "1":
            preview = thumbnail(data)
            if preview is None:
                return JsonResponse({"error": "此附件无法预览"}, status=404)
            response = HttpResponse(preview, content_type="image/png")
        else:
            response = HttpResponse(data, content_type="application/octet-stream")
            response["Content-Disposition"] = 'attachment; filename="receipt.bin"'
        response["Content-Security-Policy"] = "default-src 'none'; sandbox"
        response["X-Content-Type-Options"] = "nosniff"
        return response
    if request.method != "POST":
        return JsonResponse({"error": "不支持的请求"}, status=405)
    if digest:
        deleted, _ = rows.filter(digest=digest).delete()
        return JsonResponse({}, status=200 if deleted else 404)
    try:
        payload = json.loads(request.body)
        require(isinstance(payload, dict), "附件格式无效")
        require(payload.get("owner", request.user.pk) == request.user.pk, "登录账户已切换")
        row = insert(ledger, event, payload["name"], payload["data"])
        return JsonResponse(metadata(row))
    except (ValueError, TypeError, KeyError) as error:
        message = str(error) if str(error) == "账单图片已关闭" else "附件无效或超过容量限制"
        return JsonResponse({"error": message}, status=400)


@transaction.atomic
def backup(user):
    ledger = locked_ledger(user)
    entries = []
    for cmd in Command.objects.filter(ledger=ledger).order_by("pk"):
        item = dict(action=cmd.action, key=cmd.key, payload=cmd.payload)
        if "cardLocks" in cmd.result:
            item["cardLocks"] = cmd.result["cardLocks"]
        if "calendarVersion" in cmd.result:
            item["calendarVersion"] = cmd.result["calendarVersion"]
        if "tagColorVersion" in cmd.result:
            item["tagColorVersion"] = cmd.result["tagColorVersion"]
        if "billFlagCategoryPath" in cmd.result:
            item["billFlagCategoryPath"] = cmd.result["billFlagCategoryPath"]
        if cmd.action == "rebuildInstallment" and "journalEvidence" in cmd.result:
            item["payload"] = {k: v for k, v in cmd.payload.items() if k != "confirmation"}
            item["payload"]["journalEvidence"] = cmd.result["journalEvidence"]
        if "executedAt" in cmd.result:
            item["executedAt"] = cmd.result["executedAt"]
        if cmd.action in ("linkHistoricalClaims", "resumeHistoricalInstallment"):
            item["historyProof"] = cmd.result["historyProof"]
        if cmd.result.get("manualClaim"):
            item["manualClaim"] = True
        entries.append(item)
    result = dict(format="ibook-1", entries=entries)
    from .historical import ACTION, OWNER
    if (user.get_username() == OWNER and any(entry["action"] == ACTION for entry in entries)
            and {"id": 1, "name": "默认账本"} in ledger.state.get("books", [])):
        result["historicalBookName"] = "默认账本"
    items = []
    for row in Receipt.objects.filter(ledger=ledger).order_by("event", "digest"):
        data = bytes(row.content)
        require(hashlib.sha256(data).hexdigest() == row.digest, "附件校验失败")
        items.append(dict(**metadata(row), data=base64.b64encode(data).decode("ascii")))
    if items:
        result.update(format="ibook-2", attachments=items)
    from ledger.extras.archive import export
    supplemental = export(ledger)
    if supplemental:
        result.update(format="ibook-3", supplemental=supplemental, attachments=items)
    return result


@transaction.atomic
def restore(user, payload):
    version = payload["format"]
    require(
        version in ("ibook-1", "ibook-2", "ibook-3") and isinstance(payload["entries"], list),
        "备份格式无效",
    )
    items = payload["attachments"] if version != "ibook-1" else []
    require(("supplemental" in payload) == (version == "ibook-3"), "历史档案版本无效")
    require(version != "ibook-1" or "attachments" not in payload, "备份版本无效")
    require(isinstance(items, list) and len(items) <= COUNT_LIMIT, "备份附件无效")
    ledger = locked_ledger(user)
    require(not has_ledger_files(ledger), "恢复需使用空用户")
    commands = ledger.command_set.all()
    if commands.exists():
        expected = initial()
        mutate(expected, "book", {"name": DEFAULT_BOOK})
        require(
            ledger.state == expected and commands.count() == 1
            and commands.filter(action="book", payload={"name": DEFAULT_BOOK},
                                result={"id": 1, "automaticDefault": True}).exists(),
            "恢复需使用空用户",
        )
        commands.delete()
        ledger.state = {}
        ledger.save(update_fields=["state"])
    else:
        require(ledger.state in ({}, initial()), "恢复需使用空用户")
    from .historical import ACTION, replay
    from . import historical_installments, service
    amendments = service.amendment_handlers()
    restored_archive = False
    restored_history = False
    for entry in payload["entries"]:
        require("billFlagCategoryPath" not in entry or (entry["action"] == "setBillFlag"
                and type(entry["billFlagCategoryPath"]) is str), "流水标记分类证据无效")
        if entry["action"] == historical_installments.ACTION:
            require(restored_history, "缺少历史分期基线")
            ledger.refresh_from_db()
            historical_installments.record(ledger, entry)
            continue
        if entry["action"] in amendments:
            ledger.refresh_from_db()
            amendments[entry["action"]](ledger, entry)
            continue
        if entry["action"] == ACTION:
            replay(ledger, entry)
            restored_history = True
            if version == "ibook-3":
                from ledger.extras.archive import attach
                attach(ledger, payload["supplemental"])
                restored_archive = True
            continue
        apply(
            user,
            entry["action"],
            entry["payload"],
            entry["key"],
            executed_at=entry.get("executedAt"),
            replay=True,
            calendar_version=entry.get("calendarVersion"),
            card_locks=entry.get("cardLocks"),
            tag_color_version=entry.get("tagColorVersion"),
            bill_flag_category_path=entry.get("billFlagCategoryPath"),
            history_proof=entry.get("historyProof"),
            manual_claim=entry.get("manualClaim") is True,
        )
    ledger.refresh_from_db()
    if "historicalBookName" in payload:
        require(restored_history and payload["historicalBookName"] == "默认账本",
                "历史账本名称无效")
        book = ledger.state["books"][0]
        require(book == {"id": 1, "name": "历史账本"}, "历史账本不匹配")
        book["name"] = payload["historicalBookName"]
        ledger.save(update_fields=["state"])
    for item in items:
        check_event(ledger, item["event"])
        digest = item["sha256"]
        require(
            isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest),
            "附件摘要无效",
        )
        insert(ledger, item["event"], item["name"], item["data"], digest)
    if version == "ibook-3":
        require(restored_archive, "缺少历史档案基线")
    return dict(count=len(payload["entries"]))
