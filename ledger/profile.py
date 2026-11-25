from io import BytesIO

from django.contrib.auth import get_user_model, update_session_auth_hash
from django.contrib.auth.forms import PasswordChangeForm
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_post_parameters
from django.views.decorators.http import require_http_methods, require_POST
from PIL import Image, ImageOps

from .models import PersonalAvatar


def account_info(user):
    from .system_icons import appearance
    return {
        "user": user.get_username(),
        "profileId": user.pk,
        "systemAppearance": appearance(user) if user.is_authenticated else None,
        "hasAvatar": user.is_authenticated and PersonalAvatar.objects.filter(owner=user).exists(),
    }


def check_owner(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "请先登录"}, status=401)
    # A page left open during an account switch must refresh before editing.
    expected = request.GET.get("owner")
    if expected is not None and expected != str(request.user.pk):
        return JsonResponse({"error": "登录账号已切换，请刷新页面"}, status=409)


@never_cache
@sensitive_post_parameters()
@require_POST
@transaction.atomic
def password(request):
    failure = check_owner(request)
    if failure is not None:
        return failure
    owner = get_user_model().objects.select_for_update().get(pk=request.user.pk)
    form = PasswordChangeForm(owner, request.POST)
    if not form.is_valid():
        return JsonResponse({"error": " ".join(message for errors in form.errors.values()
                                               for message in errors)}, status=400)
    if form.cleaned_data["old_password"] == form.cleaned_data["new_password1"]:
        return JsonResponse({"error": "新密码不能与当前密码相同"}, status=400)
    form.save()
    update_session_auth_hash(request, owner)
    return JsonResponse({})


def canonical_avatar(upload):
    if not upload or upload.size > 2 * 1024**2:
        raise ValueError
    with Image.open(upload, formats=("PNG", "JPEG")) as source:
        if max(source.size) > 4096 or source.width * source.height > 8_000_000 or getattr(source, "is_animated", False):
            raise ValueError
        source.verify()
    upload.seek(0)
    with Image.open(upload, formats=("PNG", "JPEG")) as source:
        source.load()
        pixels = ImageOps.exif_transpose(source).convert("RGBA")
        pixels.thumbnail((256, 256), Image.Resampling.LANCZOS)
        pixels.info.clear()
        output = BytesIO()
        pixels.save(output, "PNG")
        return output.getvalue()


@never_cache
@require_http_methods(["GET", "POST", "DELETE"])
def avatar(request):
    failure = check_owner(request)
    if failure is not None:
        return failure
    rows = PersonalAvatar.objects.filter(owner=request.user)
    if request.method == "GET":
        content = rows.values_list("content", flat=True).first()
        if content is None:
            return HttpResponse(status=404)
        return HttpResponse(bytes(content), content_type="image/png")
    if request.method == "DELETE":
        rows.delete()
    else:
        try:
            content = canonical_avatar(request.FILES.get("avatar"))
        except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
            return JsonResponse({"error": "请选择符合大小和尺寸限制的 JPEG 或 PNG 静态图片"}, status=400)
        PersonalAvatar.objects.update_or_create(owner=request.user, defaults={"content": content})
    return JsonResponse({})
