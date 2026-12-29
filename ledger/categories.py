"""Project legacy category strings plus book-local overrides without rewriting events."""

import hashlib
import json
from pathlib import Path
import re
from .transfers import operation_label, without_category
from .service import lookup, replaying, require

EXPENSE = json.loads(Path(__file__).with_name("expense_categories.json").read_text())
ROOTS = {
    "expense": list(EXPENSE),
    "income": "工资 奖金 福利 公积金 红包 退税 投资 意外收入 其他 社保 打牌 利息 出售 直播".split(),
}
INCOME_CHILDREN = {"投资": ["股票", "基金"]}
# Read only during journal replay, when a command itself proves use of an old
# default. Unused retired suggestions do not appear in a new book.
RETIRED_EXPENSE_PATHS = {
    "餐饮/早餐", "餐饮/午餐", "餐饮/晚餐", "餐饮/饮品", "交通/出租车",
    "住房/水电", "住房/物业", "投资/股票", "投资/基金",
}


COLORS = {"expense": "#f16554", "income": "#47b891"}


# Preserve the ledger's original icon aliases for older free-text category paths.
ALIASES = [
    (re.compile(pattern), icon)
    for pattern, icon in (
        ("餐|食|饭|饮|菜|咖啡|水果", "food"),
        ("交通|出行|打车|油费|公交", "transit"),
        ("旅行|旅游|机票", "travel"),
        ("购物|服饰|日用|衣", "shopping"),
        ("房|居家|水电", "home"),
        ("医疗|健康|药", "health"),
        ("娱乐|游戏|电影", "entertainment"),
        ("礼|红包|人情", "gift"),
        ("工资|薪|工作", "briefcase"),
        ("理财|投资", "trend"),
        ("学习|教育|书", "book"),
        ("通讯|话费", "mobile"),
        ("转账", "transfer"),
    )
]


def default_icon(operation, path, root, leaf):
    if operation == "expense" and root in EXPENSE:
        return "mask:" + (path if leaf in EXPENSE[root] else root)
    if root in ROOTS["expense"] or root in ROOTS["income"]:
        return root
    return "legacy:" + next(
        (icon for pattern, icon in ALIASES if pattern.search(path)), "tag"
    )


def normalized_path(path):
    return "/".join(part.strip() for part in path.split("/"))


def system_path(path):
    return any(part in {"转账", "还款"} for part in normalized_path(path).split("/"))


def event_path(state, event):
    """Resolve the imported source hierarchy even when its display string is flattened."""
    if "preservedCategoryPath" in event:
        return event["preservedCategoryPath"]
    path = event.get("category", "")
    if event.get("version", 1) > 1:
        return normalized_path(path)
    source = state["settings"].get("historicalCategories", {})
    item = source.get(event.get("historical", {}).get("category_id"), {})
    parent = source.get(item.get("parent_source_id"), {})
    if "name" in item and path != item["name"]:
        return normalized_path(path)
    if (
        (event.get("historical", {}).get("original_root_only") is True
         or event.get("historical", {}).get("manual_root_only") is True)
        and not event.get("revisions")
        and item.get("source_name")
        and parent.get("source_name") == item["source_name"]
    ):
        return item["source_name"]
    if parent.get("source_name") and item.get("source_name"):
        return normalized_path(parent["source_name"] + "/" + item["source_name"])
    return normalized_path(path)


def preserve_category_path(event, path):
    """Only store a snapshot if a version bump would change the effective path."""
    return {"preservedCategoryPath": path} if path != normalized_path(event.get("category", "")) else {}


def display_event(state, event):
    label = operation_label(state, event)
    path = None if label else event_path(state, event)
    if "preservedCategoryPath" in event or "billFlagRevision" in event:
        event = {k: v for k, v in event.items() if k not in ("preservedCategoryPath", "billFlagRevision")}
    if event.get("revisions"):
        event = {**event, "revisions": [display_event(state, r) for r in event["revisions"]]}
    if label:
        return {**without_category(event), "operationLabel": label}
    return (
        {**event, "categoryPath": path} if path != event.get("category", "") else event
    )


def catalog(state, book, operation, history, *, legacy=False):
    rows = {}
    overrides = (
        state["settings"]
        .get("categoryCatalog", {})
        .get(str(book), {})
        .get(operation, {})
    )

    def include(path):
        if not path or path in rows or overrides.get(path, {}).get("deleted"):
            return
        if not legacy and (system_path(path) or system_path(overrides.get(path, {}).get("name", ""))):
            return
        root, sep, leaf = path.partition("/")
        parent = overrides.get(path, {}).get("parent", root if sep and root and leaf else "")
        if parent:
            include(parent)
            if parent not in rows:
                return
        rows[path] = dict(
            name=leaf.strip() if parent else path.strip(),
            parent=parent,
            icon=default_icon(operation, path, root, leaf),
            color=COLORS[operation],
            hidden=False,
        )
        rows[path].update(overrides.get(path, {}))
        if parent and rows[parent]["hidden"]:
            rows[path]["hidden"] = True

    for root in ROOTS[operation]:
        include(root)
        for child in (EXPENSE if operation == "expense" else INCOME_CHILDREN).get(root, []):
            include(f"{root}/{child}")
    for path in [*history, *overrides]:
        include(normalized_path(path))
    saved = state["settings"].get("categoryOrder", {}).get(str(book), {}).get(operation, {})
    groups = {}
    for key, row in rows.items():
        groups.setdefault(row["parent"], []).append(key)

    def siblings(parent):
        keys = groups.get(parent, [])
        priority = {key: i for i, key in enumerate(saved.get(parent, []))}
        return sorted(keys, key=lambda key: priority.get(key, len(priority)))

    ordered = {}
    for root in siblings(""):
        for key in [root, *siblings(root)]:
            ordered[key] = {**rows[key], "order": len(ordered)}
    return ordered


def catalogs(state, *, legacy=False):
    histories = {(b["id"], op): set() for b in state["books"] for op in ROOTS}
    observed = set()

    def observe(e):
        op = {"refund": "expense", "installment": "expense", "receipt": "expense"}.get(
            e["kind"], e["kind"]
        )
        if (e["book"], op) in histories and e.get("category"):
            histories[e["book"], op].add(event_path(state, e))
        if e.get("category"):
            observed.update((normalized_path(e["category"]), event_path(state, e)))

    for event in state["events"]:
        observe(event)
        for earlier in event.get("revisions", []):
            observe(earlier)
    def observe_params(params):
        path = params.get("category")
        if not path:
            return
        path = normalized_path(path)
        observed.add(path)
        scope = (params.get("book"), params.get("operation", "expense"))
        if scope in histories:
            histories[scope].add(path)

    for rule in [*state.get("rules", []), *state.get("installments", [])]:
        observe_params(rule.get("params", {}))
        for revision in rule.get("revisions", []):
            observe_params(revision.get("before", {}))
    for scopes in (() if legacy else state["settings"].get("categoryCatalog", {}).values()):
        for definitions in scopes.values():
            observed.update(normalized_path(key) for key in definitions)
    source = state["settings"].get("historicalCategories", {})
    for item in (() if legacy else source.values()):
        parent = source.get(item.get("parent_source_id"), {})
        if system_path(item.get("source_name", "")) or system_path(parent.get("source_name", "")):
            observed.add(normalized_path(item.get("name", "")))
    # Older preferences have no scope. Retain unused custom suggestions in the
    # original book. Event evidence takes precedence for names with known scope.
    if state["books"]:
        first = state["books"][0]["id"]
        histories[first, "expense"].update(
            {normalized_path(p) for p in state["settings"].get("categories", [])}
            - observed
            - set(ROOTS["income"])
            - set(ROOTS["expense"])
        )
    return {
        str(b["id"]): {
            op: catalog(state, b["id"], op, sorted(histories[b["id"], op]), legacy=legacy)
            for op in ROOTS
        }
        for b in state["books"]
    }


def validate_new_path(state, book, operation, path):
    """Older clients may send free text, but may never recreate a reserved name."""
    require(isinstance(path, str), "分类名称无效")
    overrides = (
        state["settings"]
        .get("categoryCatalog", {})
        .get(str(book), {})
        .get(operation, {})
    )
    path = normalized_path(path)
    require(replaying.get() or not system_path(path), "请选择收支分类")
    if path in overrides:
        row = overrides[path]
        parent = overrides.get(row["parent"], {})
        require(not any(r.get("hidden") or r.get("deleted") for r in (row, parent)), "分类已移除")
        require(replaying.get() or not system_path(row["name"]), "请选择收支分类")
        return
    parent, sep, leaf = path.partition("/")
    if sep and not replaying.get():
        require(not overrides.get(parent, {}).get("parent"), "分类最多支持两级")
    for key, row in overrides.items():
        if key in (path, parent):
            require(replaying.get() or not system_path(row["name"]), "请选择收支分类")
            require(not row["hidden"], "分类已移除")
        elif not row["parent"]:
            require(
                parent not in (row["name"], *row.get("previous", [])), "请重新选择分类"
            )
        elif sep and row["parent"] == parent:
            require(
                leaf not in (row["name"], *row.get("previous", [])), "请重新选择分类"
            )


def change(state, data):
    require(type(data.get("book")) is int, "账本无效")
    book = lookup(state["books"], data["book"])["id"]
    op = data["operation"]
    require(op in ROOTS, "分类收支类型无效")
    path = data.get("path")
    if "siblingOrder" in data:
        parent = data.get("parent")
        rows = catalogs(state)[str(book)][op]
        require(parent == "" or (parent in rows and not rows[parent]["parent"] and not rows[parent]["hidden"]), "请选择一级分类")
        family = [key for key, row in rows.items() if row["parent"] == parent]
        active = [key for key in family if not rows[key]["hidden"]]
        require(active == data.get("expectedOrder"), "分类顺序已变化，请重新排序")
        order = data["siblingOrder"]
        require(isinstance(order, list) and all(isinstance(key, str) for key in order)
                and len(order) == len(active) and set(order) == set(active), "排序无效")
        # Keep archived siblings in their original slots when they are restored.
        ordered = iter(order)
        scopes = state["settings"].setdefault("categoryOrder", {}).setdefault(str(book), {}).setdefault(op, {})
        scopes[parent] = [key if rows[key]["hidden"] else next(ordered) for key in family]
        return {}
    overrides = (
        state["settings"]
        .setdefault("categoryCatalog", {})
        .setdefault(str(book), {})
        .setdefault(op, {})
    )
    legacy = replaying.get() and data.get("catalogVersion", 1) == 1
    rows = catalogs(state, legacy=legacy)[str(book)][op]
    if replaying.get() and op == "expense":
        if path in RETIRED_EXPENSE_PATHS and path not in rows:
            rows[path] = catalog(state, book, op, [path])[path]
        elif path is None and isinstance(data.get("name"), str):
            candidate = "/".join(filter(None, [data.get("parent"), data["name"].strip()]))
            if candidate in rows and candidate not in overrides:
                path = candidate
    if legacy and path and system_path(path) and path not in rows:
        rows.update(catalog(state, book, op, [path], legacy=True))
    if "task" in data:
        return child_change(state, data, rows, overrides)
    current = rows.get(path)
    if data.get("scope") == "root":
        require(current and not current["parent"] and current == data.get("expectedRow"), "一级分类已变化，请重新打开")
    if data.get("restore"):
        require(current and current["hidden"], "请选择已归档分类")
        require(not current["parent"] or not rows[current["parent"]]["hidden"], "请先恢复一级分类")
        overrides[path] = {**current, "hidden": False}
        return {}
    if path is not None:
        require(current and not current["hidden"], "分类已移除")
    if "move" in data:
        step = data["move"]
        require(current and type(step) is int and step in (-1, 1), "排序无效")
        parent = current["parent"]
        keys = [k for k, row in rows.items() if row["parent"] == parent and not row["hidden"]]
        i = keys.index(path)
        require(0 <= i + step < len(keys), "分类已在边界")
        keys[i], keys[i + step] = keys[i + step], keys[i]
        state["settings"].setdefault("categoryOrder", {}).setdefault(str(book), {}).setdefault(op, {})[parent] = keys
        return {}
    if data.get("remove"):
        require(current, "请选择分类")
        # Freeze the inherited appearance of every descendant before archiving.
        for key, row in rows.items():
            if key == path or row["parent"] == path:
                overrides[key] = {**row, "hidden": key == path or row["hidden"]}
        return {}
    parent = current["parent"] if current else data.get("parent", "")
    if parent:
        require(
            parent in rows
            and not rows[parent]["parent"]
            and not rows[parent]["hidden"],
            "一级分类无效",
        )
    require(isinstance(data.get("name"), str), "分类名称无效")
    name = data["name"].strip()
    require(
        (current and name == current["name"])
        or (name and len(name) <= 120 and "/" not in name),
        "分类名称无效",
    )
    for key, row in rows.items():
        if key != path and row["parent"] == parent:
            require(
                name
                not in {
                    row["name"],
                    key.split("/", 1)[-1].strip(),
                    *row.get("previous", []),
                },
                "分类名称已使用",
            )
    icon, color = data["icon"], data["color"]
    require(
        isinstance(icon, str)
        and len(icon) <= 64
        and re.fullmatch("#[0-9a-fA-F]{6}", color),
        "图标或颜色无效",
    )
    key = path or (f"{parent}/{name}" if parent else name)
    require(replaying.get() or not system_path(name), "请选择收支分类")
    require(current or (key not in overrides and key not in rows), "分类名称已使用")
    previous = list(current.get("previous", [])) if current else []
    if current and current["name"] != name and current["name"] not in previous:
        previous.append(current["name"])
    overrides[key] = dict(
        parent=parent,
        name=name,
        icon=icon,
        color=color,
        hidden=False,
        previous=previous,
    )
    return {}


def matches(state, event, data, paths=None):
    if event["book"] != data["book"] or not event.get("category"):
        return False
    operation = {
        "refund": "expense",
        "receipt": "expense",
        "installment": "expense",
    }.get(event["kind"], event["kind"])
    return operation == data["operation"] and event_path(state, event) in (paths if paths is not None else (data["path"],))


def references(state, data, paths):
    for event in state["events"]:
        if any(
            matches(state, row, data, paths)
            for row in [event, *event.get("revisions", [])]
        ):
            yield ("event", event["id"], event.get("version", 1))
    for group in ("rules", "installments"):
        for item in state[group]:
            params = [
                item["params"],
                *(r["before"] for r in item.get("revisions", []) if "before" in r),
            ]
            if any(
                p.get("book") == data["book"]
                and p.get("operation", "expense") == data["operation"]
                and normalized_path(p.get("category", "")) in paths
                for p in params
            ):
                yield (group, item.get("id"), params)


def preview_events(state, data, paths):
    if data["task"] not in ("bills", "migrate"):
        return []
    events = (e for e in state["events"] if matches(state, e, data, paths))
    if data["task"] == "bills":
        from .reimbursements import visible_bill_rows
        return list(visible_bill_rows(state, events))
    return list(events)


def primary_plan(state, data, rows):
    key, task = data["path"], data["task"]
    require(
        data.get("scope") == "root"
        and isinstance(key, str)
        and key in rows
        and not rows[key]["parent"]
        and not rows[key]["hidden"],
        "请选择有效一级分类",
    )
    mode = data["workflow"]
    require(
        mode in ("family", "selection")
        and task in ("archive", "color", "delete", "bills", "migrate"),
        "分类操作无效",
    )
    if mode == "family":
        require("selection" not in data, "分类选择无效")
        selected = [key]
    else:
        selected = data.get("selection")
        require(
            isinstance(selected, list)
            and selected
            and all(
                isinstance(k, str) and k in rows and not rows[k]["hidden"]
                for k in selected
            )
            and len(set(selected)) == len(selected),
            "分类选择已变化",
        )
    paths = set(selected)
    children = [k for k, row in rows.items() if row["parent"] in paths]
    if task == "delete":
        require(all(k in paths for k in children), "已包含二级分类，无法删除")
        require(
            not any(references(state, data, paths)), "分类已被引用，请迁移账单或归档分类"
        )
    if task == "archive" or mode == "family" and task in ("color", "bills", "migrate"):
        paths.update(
            k for k in children if task in ("bills", "migrate") or not rows[k]["hidden"]
        )
    target = data.get("target")
    if task == "migrate":
        require(
            isinstance(target, str)
            and target in rows
            and not rows[target]["hidden"]
            and target not in paths,
            "目标分类无效",
        )
    else:
        require(not target, "目标分类无效")
    if task == "color":
        require(
            isinstance(data.get("color"), str)
            and re.fullmatch("#[0-9a-fA-F]{6}", data["color"]),
            "颜色无效",
        )
    events = preview_events(state, data, paths)
    if task == "migrate":
        require(events, "没有可迁移的账单")
    evidence = [
        data.get("owner"),
        data["book"],
        data["operation"],
        key,
        mode,
        task,
        selected,
        target,
        data.get("color"),
        rows,
        events,
    ]
    if task == "archive":
        evidence.append(list(references(state, data, paths)))
    token = hashlib.sha256(json.dumps(evidence, sort_keys=True).encode()).hexdigest()
    result = dict(
        token=token,
        count=len(events) if task in ("migrate", "bills") else len(paths),
        implicit=sorted(paths.difference(selected)),
    )
    if task == "bills":
        result["ids"] = [e["id"] for e in events]
    return result, paths, events


def child_preview(state, data, rows=None):
    book, op, key, task = (data[k] for k in ("book", "operation", "path", "task"))
    require(type(book) is int and op in ROOTS, "账本或分类类型无效")
    if rows is None:
        lookup(state["books"], book)
        rows = catalogs(state)[str(book)][op]
    if "expectedCatalog" in data:
        require(data["expectedCatalog"] == rows, "分类已变化，请重新打开")
    if "workflow" in data:
        return primary_plan(state, data, rows)[0]
    row = rows.get(key)
    root = data.get("scope") == "root"
    require(row and not row["hidden"] and bool(row["parent"]) != root, "请选择有效分类")
    descendants = [k for k, v in rows.items() if root and v["parent"] == key]
    family = {key, *descendants}
    target = data.get("target", "")
    selection = data.get("selection", [key])
    require(
        task
        in (("migrate", "bills", "delete", "demote", "color", "batch", "archive") if root else
            ("migrate", "bills", "delete", "reparent", "promote", "batch", "archive")),
        "分类操作无效",
    )
    require(task in ("migrate", "reparent", "demote") or not target, "目标分类无效")
    require(task in ("batch", "color") or selection == [key], "分类选择无效")
    if task in ("migrate", "reparent", "demote"):
        dest = rows.get(target)
        require(dest and not dest["hidden"] and target not in family, "目标分类无效")
    if task in ("reparent", "demote"):
        require(not dest["parent"] and target != row["parent"], "请选择其他一级分类")
    if task in ("demote", "delete") and root:
        require(not descendants, "此一级分类包含子分类，请先逐项调整子分类（包括已归档分类）")
    if task in ("promote", "reparent", "demote"):
        parent = target if task != "promote" else ""
        names = {row["name"], key.rsplit("/", 1)[-1], *row.get("previous", [])}
        require(
            not any(
                names.intersection(
                    {v["name"], k.rsplit("/", 1)[-1], *v.get("previous", [])}
                )
                for k, v in rows.items()
                if v["parent"] == parent
            ),
            "目标位置存在同名分类",
        )
    if task == "color":
        require(isinstance(data.get("color"), str) and re.fullmatch("#[0-9a-fA-F]{6}", data["color"]), "颜色无效")
    if task in ("batch", "color"):
        require(
            isinstance(selection, list)
            and selection and all(isinstance(k, str) for k in selection)
            and (root or key in selection)
            and len(selection) == len(set(selection))
            and all(
                k in rows
                and rows[k]["parent"] == (key if root else row["parent"])
                and not rows[k]["hidden"]
                for k in selection
            ),
            "请选择同组分类",
        )
    if task == "delete":
        require(not any(references(state, data, {key})), "分类已被引用，请迁移账单或归档分类")
    events = preview_events(state, data, family)
    if root and task == "migrate":
        require(events, "此分类及其子分类没有可迁移的账单")
    affected = dict.fromkeys([key, *selection, *([target] if target else [])])
    parents = [rows[k]["parent"] for k in affected if rows[k]["parent"]]
    affected.update(dict.fromkeys(parents))
    evidence = [
        data.get("owner"),
        book,
        op,
        key,
        task,
        target,
        selection,
        [(k, rows[k]) for k in affected],
        [
            {
                k: e.get(k)
                for k in (
                    "id",
                    "version",
                    "revision",
                    "date",
                    "postings",
                    "expense",
                    "income",
                    "note",
                    "currency",
                )
            }
            for e in events
        ],
    ]
    if root:
        evidence.extend(["root", data.get("color"), [(k, rows[k]) for k in descendants],
                         [(e["id"], event_path(state, e)) for e in events]])
    token = hashlib.sha256(json.dumps(evidence, sort_keys=True).encode()).hexdigest()
    result = dict(
        count=len(events) if task in ("migrate", "bills") else len(selection),
        token=token,
    )

    def label(k):
        item = rows[k]
        return (
            "-".join([rows[item["parent"]]["name"], item["name"]])
            if item["parent"]
            else item["name"]
        )

    result["source"] = label(key)
    if target:
        result["target"] = label(target)
    if task in ("batch", "color"):
        result["selected"] = [label(k) for k in selection]
    if task == "bills":
        result["bills"] = [
            {
                k: e.get(k)
                for k in ("id", "book", "date", "note", "currency", "expense", "income", "tags")
            }
            for e in events
        ]
    return result


def migrate_event_category(event, target):
    require("benefitOf" not in event, "关联优惠收入不支持改分类")
    previous = {k: v for k, v in event.items() if k != "revisions"}
    event.setdefault("revisions", []).append(previous)
    event.pop("preservedCategoryPath", None)
    event.update(category=target, version=event.get("version", 1) + 1)


def child_change(state, data, rows, overrides):
    task, key = data["task"], data["path"]
    require(task != "bills", "查看账单为只读操作")
    if "workflow" in data:
        preview, paths, events = primary_plan(state, data, rows)
        require(preview["token"] == data.get("confirmation"), "预览已过期，请重新预览")
        for k in sorted(paths):
            update = {}
            if task == "color":
                update["color"] = data["color"]
            elif task in ("archive", "delete"):
                update["hidden"] = True
                if task == "delete":
                    update["deleted"] = True
            overrides[k] = {**rows[k], **update}
        for event in events:
            migrate_event_category(event, data["target"])
        return {}
    preview = child_preview(state, data, rows)
    require(preview["token"] == data.get("confirmation"), "预览已过期，请重新预览")
    if task == "migrate":
        family = {key}
        if data.get("scope") == "root":
            family.update(k for k, row in rows.items() if row["parent"] == key)
        for k in sorted(family):
            overrides[k] = rows[k]
        for e in state["events"]:
            if matches(state, e, data, family):
                migrate_event_category(e, data["target"])
    elif task in ("reparent", "promote", "demote"):
        old_parent = rows[key]["parent"]
        if old_parent:
            overrides.setdefault(old_parent, rows[old_parent])
        overrides[key] = {
            **rows[key],
            "parent": data["target"] if task != "promote" else "",
        }
    elif task == "color":
        for k in data["selection"]:
            overrides[k] = {**rows[k], "color": data["color"]}
    else:
        for k in data["selection"] if task == "batch" else [key]:
            overrides[k] = {**rows[k], "hidden": True}
            if task == "delete":
                overrides[k]["deleted"] = True
    return {}
