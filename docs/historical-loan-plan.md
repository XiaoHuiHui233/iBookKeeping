# 历史贷款期表绑定（v1）

这是旧贷款的**只读展示资料**，不是银行扣款、账户余额调整、原生房贷计划或账单导入。由获准的数据操作者在可信主机核对资料和精确流水 ID 后执行。浏览器没有导入或编辑历史绑定的入口；计划页「编辑」打开已有的贷款账户设置，不会改这里的历史凭据。

## 私有载荷

以下是合成示例。`book` 是所属账本 ID；`account` 是贷款账户 ID；`sourceId` 必须与该账户唯一的导入 `source_id` 匹配。账户必须仍是该账本可见范围内的历史贷款（可隐藏但不是占位），没有原生 mortgage。币种必须一致。金额是 iBookKeeping 的整数分（存储单位为原币 × 100）；年利率是**百分数**的十进制字符串，例如 `"3.50"` 表示 3.50%。日期格式为 `YYYY-MM-DD`。

```json
{
  "version": 1, "book": 1, "account": 2, "sourceId": "synthetic-loan", "currency": "CNY",
  "principal": 10000, "totalPeriods": 3, "paidPeriods": 1, "settledOn": "2024-01-20",
  "installments": [
    {"period": 1, "date": "2024-01-10", "status": "paid", "principal": 3000, "interest": 500, "rate": "3.5"},
    {"period": 3, "date": "2024-03-10", "status": "waived", "principal": 4000, "interest": 400, "rate": "3.2"}
  ],
  "payments": [
    {"date": "2024-01-10", "principal": 3000, "interest": 500, "principalEvent": 11, "interestEvent": 12, "periods": [1]},
    {"date": "2024-01-20", "principal": 7000, "interest": 100, "principalEvent": 15, "interestEvent": 16}
  ],
  "adjustments": [
    {"id": "rate-1", "kind": "rate", "date": "2024-01-15", "rateBefore": "3.5", "rateAfter": "3.2"},
    {"id": "settlement-1", "kind": "settlement", "date": "2024-01-20", "balanceBefore": 7000, "balanceAfter": 0, "principalEvent": 15}
  ]
}
```

- `installments` 只录已证实的原计划期次（支持稀疏），状态是 `paid` 已还、`remaining` 待还、`waived` 提前结清未扣款；字段 `principal`、`interest`、`rate` 不详时用 `null`。`paidPeriods` 按来源期表的口径，不是扣款笔数；一笔实际扣款可关联多期，也可不填 `periods`。结清计划不能含 `remaining`；仍在还款的计划 `settledOn` 为 `null`，不能含 `waived`。
- `payments` 的 `principalEvent`、`interestEvent` 是 native `events.id`，不是备份行序号或导入编号。明确核对账本、日期、币种和账务类型；本金需有同币真实 `repayment` 的两端分录，利息需匹配同币独立 `expense` 及实际支出金额。只有确实零利息才填 `0` 和 `interestEvent:null`。若知道本金但缺利息证据，暂不要绑定这笔；原本金流水仍可查看。跨计划或同计划不可重复使用同一原流水。不按日期、同秒、备注、金额或名称推断关联。
- `adjustments` 仅记录已证实的计划变化。`kind` 可为 `rate`（必需 `rateAfter`）、`custom`（至少一项变更资料）、`settlement`（日期与 `settledOn` 一致）。`id` 是该计划内唯一匿名稳定标识，可用 ASCII 字母、数字、`_.:-`。可选 `period`、`rateBefore`、`rateAfter`、`balanceBefore`、`balanceAfter`、`principal`、`interest`；可显式用 `principalEvent` 引用同日已绑定的原还款。余额变化属于历史资料而非流入流出。
- 真实还款日的前后欠款按当前账本的账户分录回算，不依赖计划余额说明。只有声明了结清日、该日有已绑定还款且结清日末及当前实际账本余额都为零，才接受结清。只在已核对本金加实际剩余本金等于贷款本金、且能确认剩余利息时显示总本息；原计划取消的未来利息不算真实已还或尚应还。

列表使用 `loanAssetSummary(account)`：`total` 是原币整数分，未核实则缺省（不以本金或余额替代）；`monthlyDay` 是原约定的每月日号，取首还日或旧固定日。原生房贷从已入账及剩余期表读取本息，校验本金合计后再给 `total`。原约定月历提示可以在结清后继续显示；`settled` 只表示实际还款状态，不以它屏蔽参考日历或把参考日历用作实际待还。

## 本地操作与读回

`LEDGER_PK` 是 `Ledger.id`，不同于 `BOOK_ID`。把载荷留在可信主机受限工作区，不把文件、可识别标识或原金额放进 Git、看板或通知。用现役版 `manage.py` 和现有私有运维通道执行（命令行只传目标编号，载荷走标准输入）。

```sh
python manage.py historical_loan_plan --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
python manage.py historical_loan_plan --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --dry-run < "$PRIVATE_PLAN"
python manage.py historical_loan_plan --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --apply < "$PRIVATE_PLAN"
python manage.py historical_loan_plan --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
```

先备份并在副本核对。`--dry-run` 用与写入相同的账本锁和校验，不保存任何内容。首次应 `missing`；成功后独立命令应为 `valid`，摘要与 `--apply` 的 `digest` 一致，且期次、扣款、调整计数与批准载荷相同。替换必须在预演和应用时都附上 `--previous <当前读回摘要>`；完全相同、仍有效的载荷重跑不会重复追加。`stale` 意味着原账本证据已变化；此时校验失败的绑定不会出现在界面，原生流水仍照常。需继续保留历史关联时，按新的确证资料重新核对，不为通过校验而改原流水。

原 `/api/v1/state?owner=…&book=…` 的 `historicalLoanPlans` 返回当前已登录账本的有效展示投影，省略 `sourceId` 和签名资料。原流水入口使用既有交易详情权限，只额外允许精确绑定的那笔利息。没有执行扣款的 API、调度器工作或计划事件。操作仅追加 `legacy-loan-plan-v1` 命令并修改当前只读投影，不改此前的已签日志。原生备份包含该命令；恢复重验签名、相同用户标识、账本/账户/来源和历史顺序，须保留原签名密钥。不同用户或不同密钥的服务器不能代签恢复旧记录。
