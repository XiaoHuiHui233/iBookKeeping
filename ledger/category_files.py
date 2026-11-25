"""Portable category definitions. Array position carries sibling order."""

import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path

from .categories import ALIASES, EXPENSE, ROOTS, catalogs, normalized_path, system_path
from .service import require

FORMAT = "ibookkeeping.categories"
LIMIT = 1024 * 1024


@lru_cache
def icons():
    allowed = set(ROOTS["income"] + ROOTS["expense"])
    for root, children in EXPENSE.items():
        allowed.add("mask:" + root)
        allowed.update(children)
        allowed.update(f"mask:{root}/{child}" for child in children)
    allowed.update("legacy:" + icon for icon in ["tag", *(icon for _, icon in ALIASES)])
    allowed.update(
        [
            "设置",
            "米饭",
            "面条",
            "鸡蛋",
            "牛奶",
            "饺子",
            "三明治",
            "咖啡",
            "披萨",
            "color:朝阳",
            "color:青山",
            "color:星光",
        ]
    )
    for name in ("linear", "emoji", "color"):
        path = Path(__file__).resolve().parent.parent / "ui" / (name + "Catalog.json")
        for group in json.loads(path.read_text(encoding="utf8")).values():
            allowed.update(token for token, _ in group)
    allowed.update(
        "art:color:" + label
        for label in [
            "纸杯蛋糕",
            "冰淇淋",
            "吐司",
            "甜甜圈",
            "雨伞",
            "水杯",
            "零钱",
            "钱包",
            "沙发",
            "台灯",
            "短袖",
            "手袋",
            "口红",
            "粉盒",
            "相机",
            "显示器",
            "文件夹",
            "笔记本",
            "药箱",
            "胶囊",
            "窗口",
            "公交车",
            "游戏机",
            "手机",
            "轿车",
            "课本",
            "球拍",
            "礼盒",
            "行李箱",
            "走势图",
            "鱼缸",
        ]
    )
    return allowed


def valid_icon(token):
    return isinstance(token, str) and (
        token in icons()
        or re.fullmatch(
            r"emoji:[\U0001F000-\U0001FAFF\u2600-\u27bf\ufe0f\u200d]{1,12}", token
        )
    )


def scope(state, p):
    require(
        type(p.get("book")) is int
        and any(b["id"] == p["book"] for b in state["books"]),
        "账本无效",
    )
    require(p.get("operation") in ROOTS, "收支类型无效")
    return catalogs(state)[str(p["book"])][p["operation"]]


def validate(doc, op):
    require(
        isinstance(doc, dict)
        and set(doc) == {"format", "version", "operation", "categories"}
        and doc["format"] == FORMAT
        and type(doc["version"]) is int
        and doc["version"] == 1,
        "分类文件版本或格式无效",
    )
    require(doc["operation"] == op, "文件收支类型与当前分类不符")
    items = doc["categories"]
    require(isinstance(items, list) and len(items) <= 4096, "分类数量无效")
    seen = set()
    for row in items:
        require(
            isinstance(row, dict)
            and set(row) == {"parent", "name", "icon", "color", "hidden"},
            "分类字段无效",
        )
        parent, name = row["parent"], row["name"]
        require(
            isinstance(name, str)
            and name == name.strip()
            and 0 < len(name) <= 120
            and name not in {"__proto__", "constructor", "prototype"}
            and name.isprintable()
            and "/" not in name
            and not system_path(name),
            "分类名称无效",
        )
        require(
            isinstance(parent, str) and (not parent or ("", parent) in seen),
            "一级分类缺失或顺序无效",
        )
        require((parent, name) not in seen, "分类路径重复")
        seen.add((parent, name))
        require(
            type(row["hidden"]) is bool
            and valid_icon(row["icon"])
            and isinstance(row["color"], str)
            and re.fullmatch("#[a-fA-F0-9]{6}", row["color"]),
            "分类图标、颜色或归档状态无效",
        )


def export(state, p):
    rows = scope(state, p)
    items = [
        {
            "name": r["name"],
            "parent": rows[r["parent"]]["name"] if r["parent"] else "",
            "icon": r["icon"],
            "color": r["color"],
            "hidden": r["hidden"],
        }
        for r in rows.values()
    ]
    doc = {
        "format": FORMAT,
        "version": 1,
        "operation": p["operation"],
        "categories": items,
    }
    validate(doc, p["operation"])
    require(
        len(json.dumps(doc, ensure_ascii=False, indent=2).encode()) <= LIMIT,
        "分类文件过大",
    )
    return doc


def unique_fields(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "分类文件字段重复")
    return result


def merge(state, p, *, confirm=False):
    rows = scope(state, p)
    raw = p["file"]
    require(isinstance(raw, str) and len(raw.encode()) <= LIMIT, "分类文件过大")
    try:
        doc = json.loads(raw, object_pairs_hook=unique_fields)
    except (ValueError, RecursionError):
        raise ValueError("分类文件 JSON 无效") from None
    validate(doc, p["operation"])
    book, op = str(p["book"]), p["operation"]
    settings = state["settings"]
    overrides = settings.get("categoryCatalog", {}).get(book, {}).get(op, {})
    # Reserve historical keys, aliases and tombstones even if the current display name differs.
    reserved = {}
    for key, row in (overrides | rows).items():
        for name in [row.get("name"), key.split("/")[-1], *row.get("previous", [])]:
            reserved.setdefault((row.get("parent", ""), name), set()).add(key)
    legacy = {normalized_path(k) for k in settings.get("categories", [])}
    parents = {"": ""}
    additions, labels, conflicts, same = {}, [], [], 0
    for row in doc["categories"]:
        name, display_parent = row["name"], row["parent"]
        parent = parents.get(display_parent)
        label = "/".join(filter(None, (display_parent, name)))
        key = f"{parent}/{name}" if parent else name
        matches = reserved.get((parent, name), set())
        existing = rows.get(next(iter(matches))) if len(matches) == 1 else None
        if parent is None:
            conflicts.append(label + "（上级冲突）")
            continue
        if (
            matches
            and existing
            and existing["name"] == name
            and existing["color"].lower() == row["color"].lower()
            and all(existing[k] == row[k] for k in ("hidden", "icon"))
        ):
            key = next(iter(matches))
            same += 1
        elif (
            matches
            or key in overrides
            or key in rows
            or key in legacy
            or (
                parent
                and (rows.get(parent) or additions[parent])["hidden"]
                and not row["hidden"]
            )
        ):
            conflicts.append(label + "（名称或属性冲突）")
            continue
        else:
            additions[key] = {**row, "parent": parent}
            labels.append(label)
        if not display_parent:
            parents[name] = key
    plan = {"added": labels, "unchanged": same, "conflicts": conflicts}
    digest = hashlib.sha256(
        json.dumps(
            [p["owner"], book, op, raw, additions, plan], sort_keys=True
        ).encode()
    ).hexdigest()
    if confirm:
        require(p.get("digest") == digest, "分类已变化，请重新预览")
        if additions:
            target = (
                settings.setdefault("categoryCatalog", {})
                .setdefault(book, {})
                .setdefault(op, {})
            )
            target.update(additions)
            orders = (
                settings.setdefault("categoryOrder", {})
                .setdefault(book, {})
                .setdefault(op, {})
            )
            siblings = {row["parent"]: [] for row in additions.values()}
            for key, row in (rows | additions).items():
                if row["parent"] in siblings:
                    siblings[row["parent"]].append(key)
            orders.update(siblings)
    return {**plan, "digest": digest}
