from django.http import JsonResponse
from django.db.models.functions import Length
from django.views.decorators.cache import never_cache
from .models import HistoryItem


@never_cache
def history(request, kind=None, reference=None):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "请先登录"}, status=401)
    if request.method != "GET":
        return JsonResponse({"error": "历史档案只读"}, status=405)
    items = HistoryItem.objects.filter(archive__ledger__owner=request.user, kind=kind)
    if reference is not None:
        row = items.filter(reference=reference).values("reference", "data").first()
        if row:
            data = row["data"]
            ids = data.get("source_ids", [])
            if kind == "leg":
                ids = [reference]
            elif kind == "header":
                ids = [data["canonical"], data["pair"]]
            elif kind == "ordinal":
                ids = [data["id"]]
            links = HistoryItem.objects.filter(
                archive__ledger__owner=request.user, kind="leg", reference__in=ids
            )
            from ledger.service import snapshot

            current = {
                e["id"]: e.get("historical", {}).get("source_ids", [])
                for e in snapshot(request.user)["events"]
            }
            row["links"] = [
                {
                    "source_id": key,
                    "event_id": event if key in current.get(event, []) else None,
                    "firefly_journal": leg["firefly_journal"],
                }
                for key, event, leg in links.order_by("reference").values_list(
                    "reference", "event", "data"
                )
            ]
        return JsonResponse(row or {"error": "记录不存在"}, status=200 if row else 404)
    try:
        page = int(request.GET.get("page", 1))
        if not 1 <= page <= 1000000:
            raise ValueError()
    except ValueError:
        return JsonResponse({"error": "页码无效"}, status=400)
    start = (page - 1) * 40
    return JsonResponse(
        dict(
            count=items.count(),
            page=page,
            references=list(
                items.order_by(Length("reference"), "reference").values_list(
                    "reference", flat=True
                )[start : start + 40]
            ),
        )
    )
