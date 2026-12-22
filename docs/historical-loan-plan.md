# 历史贷款期表绑定（v1 与缩期阶段 v2）

这是旧贷款的**只读展示资料**，不是银行扣款、账户余额调整、原生房贷计划或账单导入。由获准的数据操作者在可信主机核对资料和精确流水 ID 后执行。浏览器没有导入或编辑历史绑定的入口；计划页「编辑」打开已有的贷款账户设置，不会改这里的历史凭据。

## 私有载荷（旧计划 v1）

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

资产估值与「总贷款」不同：按估值日的账面本金加可核实的计划利息，只计一次。资产汇总的 `balances` 仍是分录余额（表单及调账基准）；`loanDisplay` 是已核实的贷款原币展示余额，`balancesCny` 是全部账户的人民币估值，无汇率为 `null`。`native` 只合计当前展示币种，顶层合计是全币种折算。资产余额、详情「剩余未还」、净资产和报表共用同一估值规则；包含与隐藏是不同设置。没有适用期表、余额锚点不符、完整期表已超出最后一期时只用账面余额。历史估值不早于证据生效日；较早的 v2 回执仅在其日期用自己的 `remainingInterestAfter`，不把现行期表补到过往。展示不产生分录，不影响真实收支或还款进度。

## 缩期后在贷阶段（v2）

在同一个已核实的迁入贷款账户上，用缩期后新阶段的本金和重新编号的总期数。保留 v1 的原关联格式、命令和金额单位；把 `version` 改为 `2`、`principal` 改为新阶段起始本金，增加 `stage`。以下仅为合成载荷：

```json
{
  "version": 2, "book": 1, "account": 2, "sourceId": "synthetic-stage-loan", "currency": "CNY",
  "principal": 7000, "totalPeriods": 3, "paidPeriods": 1, "settledOn": null,
  "stage": {"openingEvent": 11, "balanceEvent": 21, "remainingPrincipal": 4000, "remainingInterest": 800,
            "firstRepaymentDate": "2024-02-10", "rate": "2.65", "method": "等额本息"},
  "payments": [
    {"date": "2024-02-10", "principalEvent": 21, "interestEvent": 22, "principal": 3000, "interest": 200,
     "periods": [1], "remainingInterestAfter": 800}
  ],
  "installments": [
    {"period": 1, "date": "2024-02-10", "status": "paid", "principal": 3000, "interest": 200, "rate": "2.65"},
    {"period": 2, "date": "2024-03-10", "status": "remaining", "principal": 1900, "interest": 500, "rate": "2.65"}
  ],
  "adjustments": []
}
```

- `openingEvent` 是原生账本中标定阶段起点的**既有**本金分录 ID（例如缩期前的部分提前还款）。按本账本、此贷款的日期、时间和原生 ID 顺序累加，起点分录之后须刚好欠新阶段的 `principal`；此分录不能同时计入阶段 `payments`。`balanceEvent` 是取证时该贷款最后一笔使本金变动的分录；阶段尚无还款时可以与 `openingEvent` 相同。`remainingPrincipal` 必须与该锚点及当前账本余额相符。不能为了使锚点匹配而补交易或改原分录。
- `firstRepaymentDate`、`rate`、`method` 来自新阶段计划，方法限等额本息或等额本金。`paidPeriods` 是银行已证实的**连续已还前缀**，不是扣款笔数，不能用经过月份代替。`installments` 只列已证实的期次，`1..paidPeriods` 可省略、列出的必须为 `paid`；在贷后续期为 `remaining`。本金、利息或利率未知填 `null`；整个期次未知则不填。实际还款可不填 `periods`，有引用时只引用已核实的 `paid` 行。未来计划不是实际付款。
- `remainingInterest` 是针对同一余额锚点核对的汇总，未知填 `null`。若完整待还表的本金和利息均已核实，可由期表汇总；若同时提供汇总，两者须相符。稀疏待还表的已知部分不能超过汇总。已还总本息和阶段总本息依赖实际本金/利息配对完整，缺失本金或独立利息证据时仅显示已核对明细，不补算。每笔还款可独立填 `remainingInterestAfter`，只在该次还后剩余利息已核实时填写；否则详情只显示还后本金。不得拿后来调整过的余额或利率倒填旧回执。
- 下期永远是 `paidPeriods+1`，即使已经过计划还款日；只读取该期的日期和本息金额，不从后一期借用或从年利率推算。凭据、当前本金余额或最新本金分录变化后，旧绑定读回 `stale`、不再提供确认数字；原生流水仍照常。以新证据重新 `--dry-run`，再连同原摘要替换。旧 v1 结清计划仍按原约定读回，请勿把它替换成另一账户的在贷阶段。
- 有效的已认证 `historicalLoanPlans` 读回还有阶段 `nextPeriod`、`stage.{stageKey,firstRepaymentDate,rate,method}`、原币 `totals`、原扣款关联和期表；不返回证据锚点或导入来源。`stageKey` 只标识该账本中此账户的阶段，当下一账期续签同一阶段时不变；不要把它传到私有绑定载荷。图形账户里的「编辑」通过原生 `editAccount` 持久化 `accountDisplay.loanStageTerms`（同阶段的 `stageKey` 与可编辑的账户设置），已还期数只读、币种锁定；账户设置和提醒都不改签名期表、账务或排程。没有外发提醒。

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
