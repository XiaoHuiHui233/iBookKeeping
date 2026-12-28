# 清理 iCost 迁入内部标记（离线操作）

此修正只适用于获准的历史导入账本，无 HTTP 预览／写入入口、无自动迁移、无通用标签删除。仅接受九个精确名称：`iCost·已报销`、`iCost·待报销`、`iCost·报销入账`、`iCost·转账优惠`、`iCost·转账手续费`、`iCost·还款`、`iCost·还款优惠`、`iCost·还款手续费`、`iCost·退款入账`。同前缀的普通标签不是目标。

## 冻结证据和预览

由获准的数据操作者在已验收版本上核对原始迁入的 ID→名称映射及每条连接，保留原生备份、原状态和私有映射。真实资料不得进入仓库、看板、部署日志或开发容器。不能由金额、标签显示名或 `event.tags` 的顺序猜来源。以下为合成载荷（示例只含一笔；实际必须完整覆盖此书的候选集）：

```python
from ledger.historical_internal_tags import ACTION, preview, record, read
from ledger.tags import catalog

entry = dict(action=ACTION, key=f"{ACTION}:{book}", payload=dict(
    version=1, book=book,
    beforeCatalogVersion=catalog(state, book)["version"],
    beforeSettingsTags=state["settings"].get("tags"),
    events=[dict(id=21, beforeVersion=1,
        beforeTags=["常用", "iCost·还款"], sourceIds=["sample-left", "sample-right"],
        links=[dict(sourceId="sample-left", row="sample-row", tagId="sample-tag", name="iCost·还款"),
               dict(sourceId="sample-right", row="sample-row", tagId="sample-tag", name="iCost·还款")])],
))
```

- `ledger` 是已核实的 `Ledger`；`book` 是其账本 ID，不是数据库主键。`beforeTags`、`beforeSettingsTags` 保留完整原顺序；收藏缺省才传 `None`；流水 `beforeVersion` 取 `event.get("version", 1)`。`sourceIds` 原样取 `historical.source_ids`，与嵌套 `historical.tag_ids` 逐腿对应，未标记的腿仍保留在 `sourceIds`。`tagId` 是原始字符串，名称由 `settings.historicalTags` 核对，不得改这份历史字典。`row` 是该腿 `leg.data.row` 的原字符串。同一标签在同一笔的两条腿都存在时两条必须均列出；同一腿的同一标签不得重复。在确认 `kind=leg` 连入准确 event 且目标腿 ID 包含在原档案 `row.source_ids` 后，`row.source_status` 必须与去掉 `iCost·` 的名称精确匹配。`zero` 腿仅在 `history_only`、原额为零、原账单是没有非零分录和收支的 `metadata` 时可纳入。
- 已改名、同名非导入项、规则／分期／模板的引用、其他书的同名真实引用、来源或现态不符会拒绝整个批次，不部分写。收藏是全所有者旧字段，只移除已证明归属此批的标记，不触及其他书显式目录；仅依赖全局收藏的旧默认目录也不再继承已移除的内部标记。
- `preview(ledger, entry)` 预期返回 `validated` 与 `events`／`tags`／`links` 的计数（分别是流水、独立标签及源腿连接数）。它不写数据但获取账本行锁；不要放进 SQL `READ ONLY` 事务。先用独立 SQLite 或非生产恢复库及同一账本所有者、同一签名身份还原旧备份，再按批准的映射预演。两边版本锁不一致时先排查原有回放差异，不重写基线或伪造原值。

## 原子提交与恢复

1. 仅当已获准执行且确认目标状态与备份未漂移，调用 `record(ledger, entry)`。同一把账本行锁内重验，只过滤 `events[*].tags`、该书 `tagBooks[book].tags`、`settings.tags`，并递增目标流水 `version`。账本目录的原 `revision` 不变，`catalog(...)["version"]` 按新内容自然重算；旧目录编辑／旧流水编辑锁失效。其他标签的色、分组、顺序、归档状态以及所有真实分录、收支、关联、附件和历史档案原样保留。
2. 成功返回 `applied` 及相同计数，只追加一条 `legacy-internal-tags-v1:<book>` 签名命令，旧日志及 `historical` 原样。新进程用原载荷 `read(ledger, entry)`，期望 `valid`，并比对正常账单投影和确切状态差异。`missing` 表示未写入；`stale` 表示当期再次出现同名引用，不自动覆盖。原样重试且仍完整时返回 `unchanged`，不会追加命令；同一键不同输入拒绝。
3. 提取新原生备份，在隔离库从原基线、原档案起完整恢复并比对，确认早期目录编辑、清理与后续编辑按顺序生效。恢复只能重放已签命令，不接受未签或篡改载荷；旧备份没有清理命令，按旧状态恢复。备份和内部历史可保留原标记名称及 ID 作为证据，不把该证据当成当前账单标签。
