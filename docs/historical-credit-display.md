# 迁入信用展示资料（v1）

仅给「资产」信用账户行补已核实的账期、授信和占额。不会改写账户、流水、原生额度、贷款计划、分期计划、净资产或收支；不会从可用额反算授信、从截图倒计时倒算长期日历，也不发提醒。普通公开写接口不能绑定。要补贷款请用已有的 [历史贷款期表](historical-loan-plan.md)，不要创建替代账户或原生还款扣款。

## 资料与口径

以下是合成示例。每条只绑定到一个账本中的既有原币账户。另一币种即使与它显示在同一行，也必须独立核实。`book` 是账本内 ID，`--ledger` 是所属数据库 Ledger 主键。`sourceId` 匹配导入账户唯一 `source_id`；`holds` 的 `sourceKey` 匹配既有历史分期卡的唯一来源键，不是标题或金额。`validFrom` / `validThrough` 为证据有效期（闭区间，`YYYY-MM-DD`），不确定到哪天有效，就不能宣称无限期。金额统一为原币的整数分（原币 × 100）。

```json
{
  "version": 1, "book": 1, "account": 3, "currency": "USD", "sourceId": "synthetic-card",
  "validFrom": "2026-12-01", "validThrough": "2027-03-01",
  "schedule": {"statementMode": "monthEnd", "repaymentMode": "afterStatement", "repaymentOffsetDays": 6},
  "limit": 30000,
  "holds": [{"plan": 7, "sourceKey": "synthetic-plan", "occupies": true}]
}
```

- `schedule`、`limit`、`observation`、`holds` 独立可选；仅提供能核实的部分。`schedule` 沿用原生字段：固定日 `statementDay`、`repaymentDay`，或 `statementMode:"monthEnd"`、`repaymentMode:"afterStatement"` + `repaymentOffsetDays`；可附 `statementIncludesDay`。已有原生日历优先，不拼接跨来源的周期模式。只有落在绑定有效期内的完整导入账期才用于判断已出账待还；否则显示日历提示，不声称银行已出账或已经扣款。实际到期判断按台账内借贷动作，而非银行查询。
- `limit` 必须是金融机构确定的授信，不是当前可用额度。已有原生授信优先。可用额度是授信加截至展示日的原币账本余额、减去仍占额且未入账的部分。已记入本金的账单分期或一次性计欠不再冻结一次，已重建计划继续按原生规则。`holds` 只接受尚未重建的续期消费分期；只有确定未入账本金占用该额度时才填写 `occupies:true`，确定不占时用 `false`。未核对的活动续期意味着可用额未知，不假定占额为零；当期本金入账后移出该期的占额，真实还款才释放已经入账的那部分。未迁入、未生成续期或费用也冻结的合同，不能用这条本金规则猜余额；需先核对来源，或只使用当天观测。
- 只有可用额观察时，可传 `"observation":{"date":"2026-12-29","balance":-2000,"available":999}`（此时可省略 `limit`）。原币账本余额必须与观测日截止口径一致。只在该日且余额仍然匹配时显示为「核对值」，不外推到其他日，不冒充银行实时额。
- 贷款右上额、信用组欠款小计使用同一展示口径：只有截至资产日的账面本金与原生或已核实的历史贷款期表相符，才加剩余利息；否则保留原币记账余额，未知总本息显示「待核对」。右下 `总贷款` 不是剩余欠款。组头行数按实际渲染组，普通小计仍只纳入计入且非归档的账户，隐藏列表用该组已显示的账户；每个原币账户最多折算一次，不加已合计的多币组金额或尚未入账的信用分期冻结额。

## 可信主机预演、应用、读回

私有载荷与来源留在受限操作目录，不上传开发工作区和看板。先在隔离恢复库预演，正式数据由获准操作员单独绑定并核对。使用发布态项目运行环境和原签名密钥：

```sh
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --dry-run < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --apply < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
```

替换时预演及应用都加 `--previous <当前摘要>`；相同有效载荷重复应用不追加。只检查或预演不写。原生备份包含 `legacy-credit-display-v1`，恢复重新验证签名、原用户名称、目标与原始命令顺序；仍需原密钥。读回诊断只含摘要、有效期、字段类别和有效性，不是实际金融数据信息。应用后另从登录且归属该账本的 `/api/v1/credit` 带 `book`、`month`、`asOf` 读回该账户 `assetDisplay`，不变更流水。其余旧信用 API 字段保持原口径。无凭据、过期、币种或账本不匹配时，不输出该绑定的账期或金额。
