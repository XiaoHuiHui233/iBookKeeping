"""Book-local presentation metadata. Journal entries and rules retain string tags."""

import hashlib
import json
import re
from copy import deepcopy
from .service import lookup, require


def references(state, book):
    """Yield the tag-bearing payload and its optimistic-lock owner."""
    for row in state["events"]:
        if row["book"] == book:
            yield row, row
    for plan in state["installments"]:
        if plan.get("format") == 2 and plan["params"]["book"] == book:
            yield plan["params"], plan
    for rule in state["rules"]:
        if rule.get("params", {}).get("book") == book:
            yield rule["params"], rule


def catalog(state, book):
    saved = state.get("tagBooks", {}).get(str(book), {})
    result = deepcopy(
        {
            key: saved.get(key, default)
            for key, default in (
                ("enabled", True),
                ("groups", []),
                ("tags", []),
                ("revision", 0),
            )
        }
    )
    seen = {tag["name"] for tag in result["tags"]}
    names = list(state["settings"].get("tags", [])) if not saved else []
    for row, _ in references(state, book):
        names.extend(row.get("tags", []))
    for name in names:
        if name not in seen:
            result["tags"].append(
                dict(name=name, group=None, color=None, archived=False)
            )
            seen.add(name)
    result["version"] = hashlib.sha256(
        json.dumps(result, sort_keys=True).encode()
    ).hexdigest()
    return result


def change(state, p):
    book = p["book"]
    require(type(book) is int, "账本无效")
    lookup(state["books"], book)
    c = catalog(state, book)
    require(c.pop("version") == p["version"], "标签已更新，请重新打开操作")
    groups, tags = c["groups"], c["tags"]
    ids = [g["id"] for g in groups]
    op, target = p["op"], p.get("target")
    if op in ("renameGroup", "deleteGroup"):
        require(type(target) is int and target in ids, "分组不存在")
    if op in ("addGroup", "renameGroup", "addTag", "editTag"):
        name = p.get("name")
        require(
            isinstance(name, str) and 0 < len(name.strip()) <= 120,
            "名称须为 1 至 120 个字符",
        )
        name = name.strip()
    if op in ("addGroup", "renameGroup"):
        require(
            all(
                g["name"] != name or (op == "renameGroup" and g["id"] == target)
                for g in groups
            ),
            "分组名称已存在",
        )
        if op == "addGroup":
            state["seq"] += 1
            target = state["seq"]
            groups.append(dict(id=target, name=name))
        else:
            lookup(groups, target)["name"] = name
    elif op == "deleteGroup":
        groups.remove(lookup(groups, target))
        for tag in tags:
            if tag["group"] == target:
                tag["group"] = None
    elif op == "sort":
        order = p["order"]
        require(
            isinstance(order, list)
            and all(type(i) is int for i in order)
            and sorted(order) == sorted(ids),
            "分组顺序无效",
        )
        c["groups"] = [lookup(groups, i) for i in order]
    elif op == "toggle":
        require(type(p["enabled"]) is bool, "开关值无效")
        c["enabled"] = p["enabled"]
    elif op in ("addTag", "editTag", "archive", "restore"):
        tag = next((t for t in tags if t["name"] == target), None)
        require(op == "addTag" or tag is not None, "标签不存在")
        if op in ("archive", "restore"):
            tag["archived"] = op == "archive"
        else:
            group, color = p.get("group"), p.get("color")
            require(group is None or type(group) is int and group in ids, "分组不存在")
            require(
                color is None
                or isinstance(color, str)
                and re.fullmatch(r"#[0-9a-fA-F]{6}", color),
                "颜色无效",
            )
            require(
                all(t["name"] != name or (op == "editTag" and t is tag) for t in tags),
                "标签名称已存在",
            )
            if op == "addTag":
                tag = dict(archived=False)
                tags.append(tag)
            elif name != target:
                for row, entity in references(state, book):
                    if target in row.get("tags", []):
                        entity["version"] = entity.get("version", 1) + 1
                        row["tags"] = [name if x == target else x for x in row["tags"]]
            tag.update(name=name, group=group, color=color)
    else:
        raise ValueError("未知标签操作")
    c["revision"] += 1
    state.setdefault("tagBooks", {})[str(book)] = c
    return {"id": target if op == "addGroup" else 0}


def validate_selection(state, action, p, book):
    c = catalog(state, book)
    version = c.pop("version")
    require(version == p.pop("tagVersion", version), "标签已更新，请重新打开编辑器")
    retained = []
    if action == "correct":
        row = lookup(state["events"], p["id"])
        if row["book"] == book:
            retained = row.get("tags", [])
    elif action == "editRule":
        params = lookup(state["rules"], p["id"])["params"]
        if params["book"] == book:
            retained = params.get("tags", [])
    existing = {t["name"]: t for t in c["tags"]}
    for name in p.get("tags", []):
        require(isinstance(name, str), "标签无效")
        if name in retained:
            continue
        require(
            c["enabled"] and not existing.get(name, {}).get("archived"),
            "标签已关闭或归档",
        )
        if name not in existing:
            require(0 < len(name.strip()) <= 120, "标签名称无效")
            existing[name] = dict(name=name, group=None, color=None, archived=False)
            c["tags"].append(existing[name])
            state.setdefault("tagBooks", {})[str(book)] = c
    # Rule creation already recorded new names in the book-local catalog.
    # Explicit entry favorite changes are applied separately by event().
    p.pop("newTags", None)
    # JSONB can reorder object keys in the journal. Apply favorite toggles in
    # a stable order so replay reconstructs the same ordered settings list.
    changes = p.get("tagChanges")
    if isinstance(changes, dict):
        p["tagChanges"] = dict(sorted(changes.items()))
