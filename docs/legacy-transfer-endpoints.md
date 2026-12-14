# 历史转账空端修正（内部操作）

这不是账本 API、手工删除账户或批量修流水功能。操作者应先用原始 iCost 出账／入账列和稳定来源编号核对授权清单，在受信操作环境保留原备份和精确映射；开发、日志和 Git 不接触这些数据。不能用账户显示名、余额、符号或相似金额生成清单。应用没有自动迁移。

```python
from ledger.transfer_endpoints import ACTION, preview, record, read

entry = dict(action=ACTION, key=ACTION, payload=dict(
    version=1, book=book_id, accounts=verified_accounts, events=verified_events,
))
# verified_accounts: [{"id": int, "sourceId": 原值, "currency": str}, ...]
# verified_events: [{"id": int, "sourceIds": 原列表, "missing": "out"或"in",
#                    "postings": [[原账户ID, 原整数分], [原账户ID, 原整数分]]}, ...]
```

- `out` 是原转出账户为空，`in` 是原转入账户为空。零记账分期创建头仍按原始出账／入账顺序核对，不能用名义金额生成分录。保留原分录顺序、金额和 `sourceIds` 的数据类型与顺序作为校验输入。
- 先对同一账本运行 `preview(ledger, entry)`。只能得到无写入的 `validated` 和 `accounts`／`events` 计数（已完成同批次时为 `unchanged`）。这一步获取行锁；请不要用数据库只读事务执行 dry-run。旧备份应先在独立恢复库演练，新备份也应回放对比。持久化前切勿用 `record` 在生产「试跑」。
- 获准写入时只调用 `record(ledger, entry)`；它在同一行锁内重新验证完整输入并原子记录签名日志。再起独立进程运行 `read(ledger)`，只读期望 `{"status":"valid","accounts":N,"events":M}`；同时通过本地授权的账本投影对照精确映射、真实账户余额／历史、分期、附件和未受影响事件。不要输出现实源 ID 或明细。`missing` 意味着没有修正日志，`stale` 意味着修正后所核对的账户或分录已变化，需要调查，不应重跑覆盖。
- 原样重试只返回同一日志结果；任何不同批次或未授权范围都会拒绝。备份包含内部签名：须在同一账本所有者身份（用户名）、同一应用签名密钥和原有历史回放条件下验证恢复。旧备份不含修正，按原样回放；新备份签名校验通过才回放修正。原历史命令、档案与附件不重写。
- 账单分析 CSV 的缺失端为真正空列，原生流水交换 JSON 不将历史修正当可导入新交易；完整历史使用备份。普通转账中，任一端可明确选择「未指定账户」，并可在编辑、复制、转账模板与周期账单中使用，不需要占位账户。普通流水字段 `account` / `to` 均须明确提交（真实账户 ID 或 `null`）；遗漏不是未指定。只记实际指定的端；两端均未指定时保存金额和币种，不改账户余额。如有手续费，仍计手续费支出；只有实际转出账户存在时才从该账户扣手续费。只有已知的双端跨币种转账支持填写对方实收和汇率。原生流水交换 JSON v2 可交换普通未指定账户转账，不能替代已签名的历史修正。
