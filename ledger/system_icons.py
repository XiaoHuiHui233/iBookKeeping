import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlencode

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods
from PIL import Image

from .models import SystemIconOverride, SystemIconStyle
from .profile import canonical_avatar, check_owner

NAMES = {item["name"] for group in json.loads(Path(__file__).with_name("systemIcons.json").read_text())
         for item in group["items"]}


STYLES = {"线性", "Emoji", "彩色"} | {
    f"{family}:{background}" for family in ("Emoji", "彩色") for background in ("透明", "系统")
}


def appearance(owner):
    icons = {}
    for name, color, digest in SystemIconOverride.objects.filter(owner=owner).values_list("name", "color", "digest"):
        icons[name] = {"color": color}
        if digest:
            query = urlencode({"owner": owner.pk, "name": name, "v": digest})
            icons[name]["image"] = reverse("system-icons") + "?" + query
    style = SystemIconStyle.objects.filter(owner=owner).values_list("style", flat=True).first()
    return {"style": style if style in STYLES else "线性", "icons": icons}


@never_cache
@require_http_methods(["GET", "POST"])
def system_icons(request):
    failure = check_owner(request)
    if failure is not None:
        return failure
    owner = request.user
    overrides = SystemIconOverride.objects.filter(owner=owner)
    if request.method == "GET":
        if "name" in request.GET:
            content = overrides.filter(name=request.GET["name"], digest=request.GET.get("v")).values_list("content", flat=True).first()
            return HttpResponse(bytes(content), content_type="image/png") if content else HttpResponse(status=404)
        return JsonResponse(appearance(owner))
    if request.GET.get("owner") != str(owner.pk):
        return JsonResponse({"error": "请刷新账号信息"}, status=409)
    fields = request.POST
    action, name = fields.get("action"), fields.get("name")
    with transaction.atomic():
        get_user_model().objects.select_for_update().get(pk=owner.pk)
        if action == "reset":
            overrides.delete()
            SystemIconStyle.objects.filter(owner=owner).delete()
        elif action == "style" and fields.get("style") in STYLES:
            SystemIconStyle.objects.update_or_create(owner=owner, defaults={"style": fields["style"]})
        elif action == "color" and name in NAMES and re.fullmatch(r"#[a-fA-F0-9]{6}", fields.get("color", "")):
            overrides.update_or_create(owner=owner, name=name, defaults={"color": fields["color"]})
        elif action == "image" and name in NAMES:
            try:
                content = canonical_avatar(request.FILES.get("image"))
            except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
                return JsonResponse({"error": "请选择 2 MB 以内、最长边 4096 像素且不超过 800 万像素的静态 JPEG 或 PNG"}, status=400)
            overrides.update_or_create(owner=owner, name=name, defaults={
                "content": content, "digest": hashlib.sha256(content).hexdigest()})
        else:
            return JsonResponse({"error": "无效的图标设置"}, status=400)
        return JsonResponse(appearance(owner))
