# 已导入自动收入不计收支（内部操作）

资产账户 `included=false` 和流水 `excludeStats=true` 是独立标记。两个账户的显示、币种、余额不由本修正修改；使用原生 `editAccount` 单独保存 `included=false`，保留其他值。已是 `excludeStats=true` 的收入规则不要重新编辑，避免重新排期。

仅由已获准的数据操作者，在已上线版本上，用精确核定的既有自动收入清单执行。先保留原生备份，在同用户名、同签名密钥的独立恢复库预演原、新备份；旧备份不会凭空创建未记录的历史关联。不按账户名、日期、金额或备注寻找候选，不直接改账本 JSON，不改原已签日志，无 HTTP 写入／预览入口，无自动迁移。

```python
from ledger.historical_recurring_stats import ACTION, preview, record, read

entry = dict(action=ACTION, key=f"{ACTION}:{event_id}", payload=dict(
    version=1, book=book_id, account=account_id, event=event_id,
    sourceIds=original_source_ids, rule=rule_id, expectedExcludeStats=original_flag,
))
```

- `sourceIds` 原样取自该流水的 `historical.source_ids`，保留顺序和类型。`expectedExcludeStats` 只接受 `False`（原字段显式为 false）或 `None`（原字段缺省，不是数据库的 JSON null）。必须是历史导入所有者、已导入的单账户正收入且实际关联指定规则；规则为同账本、同账户且未来收入已经设为 `excludeStats=true`。其他流水、冲突关联和来源不符均拒绝。
- 对核准的每一笔先 `preview(ledger, entry)`，预期 `validated`；原样已完成则为 `unchanged`。预检无写入但取行锁，不能放在数据库 `READ ONLY` 事务。受授权时调用 `record(ledger, entry)`；同一行锁内重校验，原子写入流水标记和签名日志。多个核准的原生命令可由操作者在同一 `transaction.atomic()` 中执行，再由独立进程经 `read(ledger, entry)` 逐笔读回 `valid`。函数均返回状态及输入的 `event` ID，不应把这些标识、备份或签名放进报告。`missing` 是尚无日志，`stale` 提醒排查偏差，不应覆盖重试。
- 运行态已有的自动关联不变；签名备份回放若缺少已验证关联，只恢复该签名流水的原关联，再应用标记。其他手工账单、预算、分录、原币、真实流入、账户余额、期表和房贷不受本修正影响。相同命令幂等，错误归属、已签内容被篡改或日志被复制均拒绝。
- 数据验收分开比对：账户仍可见、原币余额不变且不进资产合计；指定历史行显示「自动」「不计收支」，不进收入统计但保留账户实际流入；同账户未核准的手工流水和规则参数／下一期不变。用新备份在独立恢复库重复上述读回。
