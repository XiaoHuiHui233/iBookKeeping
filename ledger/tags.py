"""Book-local presentation metadata. Journal entries and rules retain string tags."""

import hashlib
import json
import re
from collections import Counter
from contextvars import ContextVar
from copy import deepcopy
from pathlib import Path
from .service import lookup, require


# Version 1 is a journal interpreter: keep its palette/order and allocation
# stable. Version 0 is the old interpreter, including its exact nulls and hashes.
COLOR_VERSION = 1
color_version = ContextVar("tag_color_version", default=COLOR_VERSION)
PALETTE_V1 = tuple(json.loads((Path(__file__).resolve().parents[1] / "ui" / "tagColorCatalog.json").read_text(encoding="utf-8")))
SELECTION_ACTIONS = {"correct", "rule", "editRule", "advance", "expense", "income", "transfer", "repayment"}


def has_selection(p):
    return any(p.get(key) for key in ("tags", "newTags", "tagChanges"))


def uses_color_version(action, p):
    if action == "tag":
        return p.get("op") in ("addTag", "editTag")
    if action in ("saveTemplate", "postTemplate"):
        fields = p.get("fields")
        return isinstance(fields, dict) and bool(fields.get("tags"))
    return action in SELECTION_ACTIONS | {"createInstallment", "installment"} and has_selection(p)


def color_seed(book, name):
    # FNV-1a over Unicode scalar values (likewise in tagCatalog.ts). The book
    # and name seed the initial color, never recolor an existing saved tag.
    value = 2166136261
    for ch in f"{book}:{name}":
        value = ((value ^ ord(ch)) * 16777619) & 0xffffffff
    return value


def fallback_color(book, name):
    return PALETTE_V1[color_seed(book, name) % len(PALETTE_V1)]


def allocate_color(book, name, tags):
    concrete = [(tag.get("color") or "").lower() for tag in tags]
    used = Counter(concrete)
    last = next((color for color in reversed(concrete) if color), None)
    start = color_seed(book, name) % len(PALETTE_V1)
    # The newest concrete color cannot be immediately repeated. Prefer unused,
    # then least used, with a seeded rotation as the tie breaker.
    candidates = PALETTE_V1[start:] + PALETTE_V1[:start]
    return min((color for color in candidates if color != last), key=used.__getitem__)


def new_tag(book, name, tags, group=None, color=None):
    tag = dict(name=name, group=group, color=color, archived=False)
    if color_version.get() and color is None:
        tag.update(color=allocate_color(book, name, tags), colorSource="system")
    return tag


def edit_color(book, tag, name, color, specified, tags):
    if not color_version.get():
        tag["color"] = color
        return
    if specified and color is not None:
        tag["color"] = color
        tag.pop("colorSource", None)
    elif tag.get("color") is None and (specified or name != tag["name"]):
        # Retain the exact displayed fallback when renaming a legacy null.
        tag.update(color=fallback_color(book, tag["name"]), colorSource="system")
    elif specified and tag.get("colorSource") != "system":
        tag.update(color=allocate_color(book, name, tags), colorSource="system")


def references(state, book, *, include_templates=False):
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
    if include_templates:
        for template in state.get("transactionTemplates", []):
            if template["book"] == book:
                yield template["fields"], template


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
                tags.append(new_tag(book, name, tags, group, color))
            else:
                edit_color(book, tag, name, color, "color" in p, tags)
                if name != target:
                    # Include templates prospectively without changing legacy
                    # rename replay or the raw catalog/version calculation.
                    for row, entity in references(state, book, include_templates=bool(color_version.get())):
                        if target in row.get("tags", []):
                            entity["version"] = entity.get("version", 1) + 1
                            row["tags"] = [name if x == target else x for x in row["tags"]]
                tag.update(name=name, group=group)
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
    selected = p.get("tags", [])
    # Additional validation is only for new commands, not the old interpreter.
    if color_version.get():
        require(isinstance(selected, list), "标签无效")
        if "newTags" in p:
            names = p["newTags"]
            require(isinstance(names, list) and all(isinstance(n, str) and n.strip() and n in selected for n in names), "标签无效")

    def ensure(name):
        if name not in existing:
            require(isinstance(name, str) and 0 < len(name.strip()) <= 120, "标签名称无效")
            existing[name] = new_tag(book, name, c["tags"])
            c["tags"].append(existing[name])
            state.setdefault("tagBooks", {})[str(book)] = c

    for name in selected:
        require(isinstance(name, str), "标签无效")
        if name in retained:
            continue
        require(
            c["enabled"] and not existing.get(name, {}).get("archived"),
            "标签已关闭或归档",
        )
        ensure(name)
    # Rule creation already recorded new names in the book-local catalog.
    # Explicit entry favorite changes are applied separately by event().
    p.pop("newTags", None)
    # JSONB can reorder object keys in the journal. Apply favorite toggles in
    # a stable order so replay reconstructs the same ordered settings list.
    changes = p.get("tagChanges")
    if isinstance(changes, dict):
        if color_version.get():
            require(all(isinstance(n, str) and n.strip() and type(v) is bool for n, v in changes.items()), "标签无效")
            for name in sorted(changes):
                if changes[name] and name not in existing:
                    require(c["enabled"], "标签已关闭或归档")
                    ensure(name)
        p["tagChanges"] = dict(sorted(changes.items()))
