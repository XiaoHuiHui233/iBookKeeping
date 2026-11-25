from .service import require

CHARTS = ("category", "balance", "claims", "flow", "spending", "assets", "summary")


def validate(patch):
    require(isinstance(patch, dict) and patch and patch.keys() <=
            {"order", "visible", "customRange", "showEmpty"}, "统计设置无效")
    for key in ("customRange", "showEmpty"):
        require(key not in patch or type(patch[key]) is bool, "开关值无效")
    if "order" in patch:
        order = patch["order"]
        require(isinstance(order, list) and len(order) == len(CHARTS)
                and all(key in order for key in CHARTS), "图表排序无效")
    if "visible" in patch:
        flags = patch["visible"]
        require(isinstance(flags, dict) and flags and all(key in CHARTS and type(on) is bool
                for key, on in flags.items()), "图表显示设置无效")


def update(settings, patch):
    validate(patch)
    prefs = settings.setdefault("statistics", {})
    prefs.update({key: value for key, value in patch.items() if key != "visible"})
    if "visible" in patch:
        prefs.setdefault("visible", {}).update(patch["visible"])
