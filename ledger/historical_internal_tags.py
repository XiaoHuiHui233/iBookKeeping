"""Signed offline cleanup of verified iCost import markers, not a tag-delete API."""
from collections import Counter
from re import fullmatch

from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac

from .categories import event_path, preserve_category_path
from .extras.models import HistoryItem
from .models import Ledger
from .report_projection import decimal_minor
from .service import require
from .tags import catalog
from .transfer_endpoints import baseline_required, canonical, id_, source_id

ACTION = "legacy-internal-tags-v1"
KEY_PREFIX = ACTION + ":"
MARKERS = frozenset("iCost·" + name for name in (
    "已报销", "待报销", "报销入账", "转账优惠", "转账手续费", "还款", "还款优惠", "还款手续费", "退款入账",
))


def exact(row, fields):
    require(type(row) is dict and row.keys() == set(fields.split()), "历史标签修正字段无效")


def is_digest(value):
    return type(value) is str and fullmatch(r"[0-9a-f]{64}", value) is not None


def tag_list(value):
    return type(value) is list and all(type(name) is str and name for name in value)


def source_list(value):
    return (type(value) is list and all(source_id(i) for i in value)
            and len(set(map(str, value))) == len(value))


def unpack(entry):
    exact(entry, "action key payload")
    require(entry["action"] == ACTION and type(entry["key"]) is str, "历史标签修正命令无效")
    return entry["key"], entry["payload"]


def validate(key, p):
    exact(p, "version book beforeCatalogVersion beforeSettingsTags events")
    require(type(p["version"]) is int and p["version"] in (1, 2) and id_(p["book"]) and p["book"] < 2**53
            and key == f"{KEY_PREFIX}{p['book']}" and is_digest(p["beforeCatalogVersion"])
            and (p["beforeSettingsTags"] is None or tag_list(p["beforeSettingsTags"]))
            and type(p["events"]) is list and bool(p["events"]), "历史标签修正批次无效")
    events, id_to_name, name_to_id, all_sources = {}, {}, {}, set()
    for item in p["events"]:
        exact(item, "id beforeVersion beforeTags sourceIds links" + (" beforeCategoryPath" if p["version"] == 2 else ""))
        require(p["version"] == 1 or type(item["beforeCategoryPath"]) is str, "历史标签流水分类路径无效")
        require(id_(item["id"]) and item["id"] < 2**53 and item["id"] not in events
                and id_(item["beforeVersion"]) and tag_list(item["beforeTags"])
                and source_list(item["sourceIds"]) and bool(item["sourceIds"])
                and type(item["links"]) is list and bool(item["links"]), "历史标签原流水或来源无效")
        events[item["id"]] = item
        require(all(type(src) is str and len(src) <= 64 for src in item["sourceIds"]), "历史标签原腿编号无效")
        refs = set(item["sourceIds"])
        require(not all_sources.intersection(refs), "历史标签来源流水重复")
        all_sources.update(refs)
        seen = set()
        for link in item["links"]:
            exact(link, "sourceId row tagId name")
            src, row, tag, name = (link[k] for k in ("sourceId", "row", "tagId", "name"))
            require(type(src) is str and src in refs
                    and type(row) is str and source_id(row) and len(row) <= 64
                    and type(tag) is str and source_id(tag) and type(name) is str and name in MARKERS
                    and item["beforeTags"].count(name) == 1, "历史标签源腿、标签编号或原名无效")
            pair = src, tag
            require(pair not in seen and id_to_name.setdefault(tag, name) == name
                    and name_to_id.setdefault(name, tag) == tag, "历史标签连接重复或编号与名称冲突")
            seen.add(pair)
    return events, id_to_name


def authorize(ledger):
    from .historical import OWNER

    require(ledger.owner.get_username() == OWNER, "历史标签修正授权不符")
    baseline_required(ledger)


def used_names(row, names):
    """Check structured tags in rule, plan and template payloads, including undo data."""
    if type(row) is list:
        return any(used_names(child, names) for child in row)
    if type(row) is dict:
        return (names.intersection(row.get("tags", ())) or names.intersection(row.get("tagChanges", {}))
                or any(used_names(child, names) for child in row.values()))
    return False


def reject_foreign_references(state, book, names, *, cleared=False):
    for k in ("rules", "installments", "transactionTemplates"):
        require(not used_names(state.get(k, []), names), "历史标签在规则、分期或模板中有非目标引用")
    for key, saved in state.get("tagBooks", {}).items():
        if key != str(book) or cleared:
            require(not any(tag["name"] in names for tag in saved.get("tags", ())), "历史标签目录存在非目标同名项")


def reject_native_catalog_origins(ledger, book, names):
    # A same-name re-creation/rename is not the original catalog identity,
    # even if an old source event happens to involve that spelling as well.
    cmds = ledger.command_set.filter(action="tag", payload__book=book).values_list("payload", flat=True)
    for tag in cmds.iterator():
        op, old, new = tag.get("op"), tag.get("target"), tag.get("name")
        if op == "addTag" and new in names or op == "editTag" and old != new and (old in names or new in names):
            raise ValueError("历史标签曾原生创建或重命名，不能自动区分同名项")


def zero_metadata(event):
    return (event.get("kind") == "metadata" and all(type(event.get(k)) is int and event[k] == 0 for k in ("income", "expense"))
            and type(event.get("postings")) is list and all(type(leg) is list and len(leg) == 2 and id_(leg[0])
                and type(leg[1]) is int and leg[1] == 0 for leg in event["postings"]))


def check_source_legs(ledger, events, current):
    wanted = {src: item["id"] for item in events.values() for src in item["sourceIds"]}
    items = HistoryItem.objects.filter(archive__ledger=ledger)
    row_ids = {edge["row"] for item in events.values() for edge in item["links"]}
    rows = {k: v for k, v in items.filter(kind="row").values_list("reference", "data").iterator() if k in row_ids}
    legs = {}
    for ref, ident, data in items.filter(kind="leg").values_list("reference", "event", "data").iterator():
        if ref in wanted:
            require(ident == wanted[ref] and type(data) is dict and data.get("status") in ("native", "zero"),
                    "历史标签档案源腿不属于该流水")
            legs[ref] = data
        elif ident in events and type(data) is dict and data.get("status") in ("native", "zero"):
            raise ValueError("历史标签档案有未列出的原流水源腿")
    require(legs.keys() == wanted.keys(), "历史标签档案缺少原流水源腿")
    for item in events.values():
        for edge in item["links"]:
            ref, row_id = edge["sourceId"], edge["row"]
            leg, row = legs[ref], rows.get(row_id)
            require(leg.get("row") == row_id and type(row) is dict and source_list(row.get("source_ids"))
                    and ref in row["source_ids"] and row.get("source_status") == edge["name"].removeprefix("iCost·"),
                    "历史标签档案原表行、状态或来源不符")
        for src in item["sourceIds"]:
            leg = legs[src]
            if leg["status"] == "zero":
                row = rows.get(leg.get("row"))
                require(zero_metadata(current[item["id"]]) and type(row) is dict
                        and row.get("disposition") == "history_only" and decimal_minor(row.get("source_amount")) == 0,
                        "历史标签 zero 源腿必须是已证实无分录金额的历史元数据")


def original_edges(history, mapping):
    if "tag_ids" not in history:
        return set()
    sources, per_leg = history.get("source_ids"), history["tag_ids"]
    require(source_list(sources) and type(per_leg) is list and len(sources) == len(per_leg)
            and all(source_list(ids) for ids in per_leg), "历史标签导入源腿与标签编号未一一对应")
    return {(src, ident) for src, ids in zip(sources, per_leg, strict=True) for ident in ids if ident in mapping}


def original_markers(settings, mapping):
    original = settings.get("historicalTags")
    require(type(original) is dict and all(type(ident) is str and source_id(ident) and type(name) is str
            for ident, name in original.items()), "缺少历史标签原始名称目录")
    ids = {ident: name for ident, name in original.items() if name in MARKERS}
    approved = set(mapping.values())
    require({ident: name for ident, name in ids.items() if name in approved} == mapping,
            "历史标签编号与原始名称目录不符或存在同名项")
    return ids


def amend(ledger, p, events, mapping):
    state, book = ledger.state, p["book"]
    require(sum(type(b["id"]) is int and b["id"] == book for b in state["books"]) == 1, "历史标签账本不符")
    current = catalog(state, book)
    settings = state["settings"]
    favorites = settings.get("tags", [])
    require(tag_list(favorites) and settings.get("tags") == p["beforeSettingsTags"]
            and current["version"] == p["beforeCatalogVersion"], "历史标签目录或收藏原值已变化")
    names = set(mapping.values())
    original_ids = original_markers(settings, mapping)
    counts = Counter(tag["name"] for tag in current["tags"] if tag["name"] in MARKERS)
    require(counts == Counter(names) and set(favorites).intersection(MARKERS) <= names
            and all(favorites.count(name) <= 1 for name in names), "历史标签目录或收藏有未证实或重复同名项")
    reject_foreign_references(state, book, names)
    reject_native_catalog_origins(ledger, book, names)

    source_counts = Counter()
    verified = {}
    updated = []
    for row in state["events"]:
        hist = row.get("historical", {})
        sources = hist.get("source_ids", [])
        source_counts.update(map(str, sources))
        item = events.get(row["id"])
        present = set(row.get("tags", [])).intersection(MARKERS if row["book"] == book else names)
        original = original_edges(hist, original_ids)
        if item is None:
            require(not present and not original, "历史标签存在未证实或未列出的流水引用")
            updated.append(row)
            continue
        require(type(row["id"]) is int and row["id"] not in verified and type(row["book"]) is int and row["book"] == book
                and sources == item["sourceIds"]
                and not row.get("revisions"), "历史标签原流水或来源归属不符")
        version = row.get("version", 1)
        require(type(version) is int and version == item["beforeVersion"] and row.get("tags") == item["beforeTags"],
                "历史标签流水原值已变化")
        links = item["links"]
        require(present == {edge["name"] for edge in links}
                and original == {(edge["sourceId"], edge["tagId"]) for edge in links}, "历史标签逐腿来源或名称不符、已重命名")
        category = {}
        if p["version"] == 2:
            path = item["beforeCategoryPath"]
            require(path == event_path(state, row), "历史标签流水原分类路径已变化")
            category = preserve_category_path(row, path)
        verified[row["id"]] = row
        updated.append({**row, **category, "tags": [tag for tag in row["tags"] if tag not in present], "version": version + 1})
    require(verified.keys() == events.keys() and all(source_counts[src] == 1 for item in events.values() for src in item["sourceIds"]),
            "历史标签原流水或来源缺失、重复")
    check_source_legs(ledger, events, verified)

    amended = {**state, "events": updated}
    if "tags" in settings:
        amended["settings"] = {**settings, "tags": [name for name in favorites if name not in names]}
    saved = state.get("tagBooks", {}).get(str(book), {})
    if "tags" in saved:
        amended["tagBooks"] = {**state["tagBooks"], str(book): {**saved, "tags": [
            tag for tag in saved["tags"] if tag["name"] not in names]}}
    return amended


def sign(ledger, key, payload):
    return salted_hmac(ACTION, canonical([ledger.owner.get_username(), key, payload]), algorithm="sha256").hexdigest()


def verify(ledger, key, envelope):
    exact(envelope, "amendment signature")
    p, signature = envelope["amendment"], envelope["signature"]
    require(is_digest(signature) and constant_time_compare(signature, sign(ledger, key, p)), "历史标签修正日志签名无效")
    return p


def intact(state, book, mapping, events):
    try:
        names = set(mapping.values())
        original_markers(state["settings"], mapping)
        reject_foreign_references(state, book, names, cleared=True)
        for row in state["events"]:
            item = events.get(row["id"])
            if item and "beforeCategoryPath" in item and row.get("version", 1) <= item["beforeVersion"] + 1:
                if (row.get("version", 1) != item["beforeVersion"] + 1
                        or event_path(state, row) != item["beforeCategoryPath"]):
                    return False
        return (not names.intersection(state["settings"].get("tags", ()))
                and not any(names.intersection(row.get("tags", ())) for row in state["events"]))
    except ValueError:
        return False


def counts(events, mapping):
    return dict(events=len(events), tags=len(mapping), links=sum(len(item["links"]) for item in events.values()))


def persist(ledger, state, key, envelope, result):
    ledger.state = state
    ledger.save(update_fields=["state"])
    ledger.command_set.create(action=ACTION, key=key, payload=envelope, result=result)
    return result


def existing(ledger, key, p):
    prior = ledger.command_set.filter(key=key).first()
    if prior is None:
        return False
    require(prior.action == ACTION and canonical(verify(ledger, key, prior.payload)) == canonical(p), "历史标签修正命令冲突")
    return True


def operate(ledger, entry, mode):
    ledger = Ledger.objects.select_for_update().get(pk=ledger.pk)
    key, p = unpack(entry)
    events, mapping = validate(key, p)
    authorize(ledger)
    totals = counts(events, mapping)
    if existing(ledger, key, p):
        valid = intact(ledger.state, p["book"], mapping, events)
        if mode == "read":
            return dict(status="valid" if valid else "stale", **totals)
        require(valid, "历史标签修正读回不符，不允许重复覆盖")
        return dict(status="unchanged", **totals)
    if mode == "read":
        return dict(status="missing")
    require(p["version"] == 2, "新历史标签修正须提供原分类路径（版本 2）")
    state = amend(ledger, p, events, mapping)
    if mode == "preview":
        return dict(status="validated", **totals)
    return persist(ledger, state, key, {"amendment": p, "signature": sign(ledger, key, p)}, dict(status="applied", **totals))


@transaction.atomic
def preview(ledger, entry):
    return operate(ledger, entry, "preview")


@transaction.atomic
def record(ledger, entry):
    return operate(ledger, entry, "record")


@transaction.atomic
def read(ledger, entry):
    return operate(ledger, entry, "read")


@transaction.atomic
def replay(ledger, entry):
    locked = Ledger.objects.select_for_update().get(pk=ledger.pk)
    key, envelope = unpack(entry)
    authorize(locked)
    p = verify(locked, key, envelope)
    events, mapping = validate(key, p)
    require(not locked.command_set.filter(key=key).exists(), "历史标签修正命令重复回放")
    state = amend(locked, p, events, mapping)
    return persist(locked, state, key, envelope, dict(status="applied", **counts(events, mapping)))
