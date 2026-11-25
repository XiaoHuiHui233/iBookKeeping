from .plans import schedule
from .service import lookup, require


def revise(s, action, p):
    plan = lookup(s["installments"], p["id"])
    posted = sum(bool(x["posted"]) for x in plan["rows"])
    version = plan.get("version", 1)
    require(
        version == p["version"] and posted == p["postedCount"], "期表已改变，请重新预览"
    )
    require(not plan["archived"], "已归档")
    current = plan["params"]
    history = plan.setdefault("revisions", [])
    if action == "undoInstallment":
        require(history, "没有可撤销的修订")
        updated = history[-1]["before"]
    else:
        updated = {
            **current,
            **{k: p[k] for k in ("interest", "interestFirst", "roundFirst") if k in p},
        }
    rows = schedule(updated, lookup(s["accounts"], current["account"])["currency"])
    changes = []
    for old, new in zip(plan["rows"], rows):
        if not old["posted"]:
            continue
        entry = lookup(s["events"], old["posted"])
        a = lookup(s["accounts"], current["account"])
        fee = new["interest"]
        principal = new["principal"] if current["mode"] == "purchase" else 0
        debit = -(fee + (0 if current.get("upfront") else principal))
        delta = debit - entry["postings"][0][1]
        changes.append(
            dict(
                event=entry["id"],
                balanceDelta=delta,
                expenseDelta=fee + principal - entry["expense"],
            )
        )
        a["balance"] += delta
        entry.update(
            postings=[[a["id"], debit]], expense=fee + principal, revision=version + 1
        )
        new["posted"] = entry["id"]
    history.append(
        dict(before=current, version=version, changes=changes, date=p["date"])
    )
    plan.update(rows=rows, params=updated, version=version + 1)
    return plan
