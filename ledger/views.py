import json
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.http import FileResponse, JsonResponse, HttpResponseNotFound
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.cache import never_cache
from .attachments import backup, restore
from .balance_adjustments import BalanceAdjustmentConflict
from .service import BILL_IMAGE_DEFAULTS, FEATURE_DEFAULTS, TEMPLATE_DEFAULTS, OWNER_SETTING_FLAGS, REFUND_DEFAULTS, apply, snapshot, load_books, mutate, require
from .reports import report
from .profile import account_info


def index(request):
    path = settings.WHITENOISE_ROOT / "index.html"
    return (
        FileResponse(path.open("rb"), content_type="text/html")
        if path.exists()
        else HttpResponseNotFound("请先运行 npm run build")
    )


@never_cache
@ensure_csrf_cookie
def api(request, path):
    try:
        if request.method == "GET" and path == "session":
            return JsonResponse(dict(**account_info(request.user), csrfCookieName=settings.CSRF_COOKIE_NAME))
        if request.method == "POST":
            p = json.loads(request.body or b"{}")
            require(isinstance(p, dict), "请求格式无效")
            if path == "login":
                user = authenticate(
                    request, username=p["username"], password=p["password"]
                )
                require(user is not None, "用户名或密码错误")
                load_books(user)
                login(request, user)
                return JsonResponse(account_info(user))
        if not request.user.is_authenticated:
            return JsonResponse(dict(error="请先登录"), status=401)
        user = request.user
        if path in ("state", "state-version", "backup", "restore") and "owner" in request.GET:
            require(request.GET["owner"] == str(user.pk), "登录账户已切换")
        if request.method == "GET" and path == "state-version":
            from .models import Command
            version = Command.objects.filter(ledger__owner=user).order_by("-pk").values_list("pk", flat=True).first()
            return JsonResponse(dict(version=str(version or 0)))
        if request.method == "GET" and path == "state":
            from .tags import catalog as tag_catalog
            from .categories import catalogs
            from .month import posting_rows
            from .transfers import display_rule, TRANSFER_TITLES
            from .currency_catalog import preferences, QUOTE_ONLY, WHOLE
            from .historical_loan_plan import projection as historical_loan_plans
            from .historical_opening import projection as historical_openings
            state = load_books(user)
            full = state
            category_catalogs = catalogs(full)
            catalog_books = state["books"]
            selected = None
            if "book" in request.GET and state["books"]:
                from .asset_preferences import scoped_bootstrap
                selected = int(request.GET["book"]) or state["books"][0]["id"]
                if request.GET.get("fallback") == "first" and all(b["id"] != selected for b in state["books"]):
                    selected = state["books"][0]["id"]
                state = scoped_bootstrap(state, selected)
                catalog_books = [{"id": selected}]
                category_catalogs = {str(selected): category_catalogs[str(selected)]}
            return JsonResponse({
                **{k: v for k, v in state.items() if k != "creditDisplayEvidence"},
                "transactionTemplates": state.get("transactionTemplates", []),
                "historicalLoanPlans": historical_loan_plans(full, selected),
                "historicalAccountOpenings": historical_openings(full, selected),
                "settings": {"claims": True, "allClaims": True, "showReceipts": True, **FEATURE_DEFAULTS, **REFUND_DEFAULTS, **TEMPLATE_DEFAULTS, **BILL_IMAGE_DEFAULTS, **state["settings"]},
                "transferTitles": TRANSFER_TITLES,
                "currencyPrefs": preferences(state),
                "currencyUnits": {"quoteOnly": QUOTE_ONLY, "whole": WHOLE},
                "rules": [display_rule(state, r) for r in state["rules"] if not r.get("removed")],
                "catalogs": category_catalogs,
                "tagCatalogs": {str(b["id"]): tag_catalog(state, b["id"]) for b in catalog_books},
                "events": posting_rows(full, state["events"], user),
            })
        if request.method == "GET" and path == "backup":
            return JsonResponse(backup(user))
        if request.method != "POST":
            return JsonResponse(dict(error="不支持的请求"), status=405)
        if path in ("fx-quotes", "fx-refresh"):
            from .currency_catalog import fetch_market, quotes
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            if path == "fx-quotes":
                return JsonResponse(quotes(snapshot(user), p["target"], p["date"]))
            market = fetch_market()
            apply(user, "marketRates", {**market, "owner": user.pk}, p["key"])
            return JsonResponse({"date": market["date"]})
        if path == "budgetView":
            from .budgets import overview
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            return JsonResponse(overview(snapshot(user), p))
        if path == "logout":
            logout(request)
            return JsonResponse({})
        if path in ("assetSummary", "credit") and "owner" in p:
            require(type(p["owner"]) is int and p["owner"] == user.pk, "登录账户已切换")
        if path == "assetSummary":
            from .asset_preferences import summary
            return JsonResponse(summary(snapshot(user), p["book"], p["currency"]))
        if path == "valuation":
            from .valuation import value_accounts

            return JsonResponse(
                value_accounts(snapshot(user), p["currency"], p["date"])
            )
        if path == "creditGroup":
            from .credit_groups import group_detail

            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            return JsonResponse(group_detail(snapshot(user), p))
        if path == "credit":
            from .credit import add_group_quotas, asset_display, at_date, summary
            from .credit_accounts import credit_profile, iso_date

            as_of = p.get("asOf")
            if as_of is not None:
                # Reject malformed dates even on an empty ledger. Exclude the
                # endpoints that have no preceding/following billing month.
                require(2 <= iso_date(as_of).year <= 9997, "账单日期无效")
            state = snapshot(user)
            if "book" in p:
                from .asset_preferences import book_state
                state = book_state(state, p["book"])
            dated = at_date(state, as_of) if "book" in p and as_of else None
            result = {}
            for account in state["accounts"]:
                profile = credit_profile(account, state.get("mortgages", ()))
                if account["kind"] != "信贷" and profile != "revolving":
                    continue
                ident = account["id"]
                row = summary(state, ident, p["month"], as_of=as_of)
                if dated is not None and profile == "revolving":
                    row["assetDisplay"] = asset_display(dated, ident, p["book"], as_of)
                result[str(ident)] = row
            if dated is not None:
                add_group_quotas(dated, p["book"], as_of, result)
            return JsonResponse(result)
        if path == "report":
            if "owner" in p:
                require(type(p["owner"]) is int and p["owner"] == user.pk, "登录账户已切换")
            return JsonResponse(report(snapshot(user), p, owner=user))
        if path == "report-category":
            from .month import posting_rows
            from .reports import category_report
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            state = snapshot(user)
            result, rows = category_report(state, p, owner=user)
            projected = posting_rows(state, [event for event, _ in rows], user) if rows else []
            return JsonResponse({**result, "rows": [dict(event=event, amount=row[1])
                for event, row in zip(projected, rows, strict=True)]})
        if path in ("category-file-export", "category-file-preview"):
            from .category_files import export, merge
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            handler = export if path.endswith("export") else merge
            return JsonResponse(handler(snapshot(user), p))
        if path == "category-preview":
            from .categories import child_preview
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换")
            state = snapshot(user)
            result = child_preview(state, p)
            if "ids" in result:
                from .month import posting_rows
                ids = set(result.pop("ids"))
                result["bills"] = posting_rows(state, [e for e in state["events"] if e["id"] in ids], user)
            return JsonResponse(result)
        if path == "preview" and p.get("action") == "rebuildInstallment":
            from .installment_rebuild import preview
            require(isinstance(p.get("data"), dict), "无效期表")
            return JsonResponse(preview(user, p["data"]))
        if path == "preview":
            require(
                p["action"]
                in ("createInstallment", "editInstallment", "renameInstallment", "installment", "saving", "reviseInstallment", "undoInstallment"),
                "无效预览",
            )
            if p["action"] in ("createInstallment", "editInstallment", "renameInstallment"):
                require(isinstance(p.get("data"), dict), "分期预览格式无效")
                require(type(p["data"].get("owner")) is int and p["data"]["owner"] == user.pk, "登录账户已切换")
            return JsonResponse(mutate(snapshot(user), p["action"], p["data"]))
        if path == "write":
            require(
                isinstance(p["data"], dict) and isinstance(p["action"], str),
                "写入格式无效",
            )
            require(not str(p["key"]).startswith("schedule/"), "无效的请求编号")
            require(p["action"] not in ("tick", "alignRuleDate", "marketRates", "resumeHistoricalInstallment"), "仅服务器执行排期")
            if p["action"] == "settings":
                require("categories" not in p["data"], "请在当前账本的分类管理中修改分类")
            scoped = p["action"] in ("category", "claim", "settleBatch", "setBillFlag") or (
                p["action"] == "settings" and any(k in p["data"] for k in (*OWNER_SETTING_FLAGS, "timePreferences"))
            )
            if scoped or "owner" in p["data"]:
                require(type(p["data"].get("owner")) is int and p["data"]["owner"] == user.pk, "登录账户已切换")
            return JsonResponse(apply(user, p["action"], p["data"], p["key"], strict_currency=True))
        if path in ("bill-preview", "bill-confirm", "bill-export"):
            from .bill_files import preview, confirm, filtered_export
            require(type(p.get("owner")) is int and p["owner"] == user.pk, "登录账户已切换，请刷新页面")
            operation = {"bill-preview": preview, "bill-confirm": confirm, "bill-export": filtered_export}[path]
            return JsonResponse(operation(user, p))
        if path == "restore":
            return JsonResponse(restore(user, p))
        if path == "import":
            from .exchange import import_entries

            return JsonResponse(import_entries(user, p))
        if path == "export":
            from .exchange import export_entries

            return JsonResponse(export_entries(user))
        return JsonResponse(dict(error="路径不存在"), status=404)
    except BalanceAdjustmentConflict as exc:
        return JsonResponse(dict(error=str(exc), adjustment=exc.current), status=409)
    except (ValueError, KeyError, TypeError, OverflowError, IndexError) as exc:
        return JsonResponse(dict(error=str(exc) or "输入无效"), status=400)
