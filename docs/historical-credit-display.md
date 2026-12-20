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

## 已合并的多币种信用卡

列表使用现有 `assetSummary.balancesCny` 显示一份人民币账面余额；它与银行可用额度不同。额度由 `/api/v1/credit` 的 `assetDisplay.groupQuota` 单独投影，不随账本展示币种切换，也不从一张子卡的额度、余额或合并名称推断。整行（含金额）指向同一个整卡入口，不先选币种，也不进入某个子账户。原币分录及独立单币卡不变。账期只在各成员已核实的日历和当前待还状态一致时显示一次；有不同账期或资料缺失时不选第一张充数。

核对后在同一账本内，以既有 `accountPresentationGroups` 中**当前实际合并行的全部成员**为范围。原组中已改名另列的人民币卡不算成员；不存在历史合并关系时也不能按名称或银行猜一个。只在实际行中**数值最小的成员账户 ID** 的证据载荷增加 `groupQuota`。需确认每个成员的账户 ID、唯一导入来源标识和原币，以及发卡行实际使用的额度口径；账户名称和原币额度相同不证明共享，币种不同也不证明独立。签名绑定沿用下方命令，不改原账户或原分录。更新已有资料时，保留仍有效的已核实账期、占额等字段，并用当前摘要作 `--previous`。以下仅为合成片段（附加到 `account:3`；金额均为分）：

```json
{
  "groupQuota": {
    "mode": "shared",
    "limitCny": 200000,
    "members": [
      {"account": 3, "sourceId": "synthetic-card", "currency": "USD"},
      {"account": 4, "sourceId": "synthetic-card-cny", "currency": "CNY"}
    ],
    "observation": {"date": "2026-12-29", "balances": {"3": -2000, "4": 0}, "availableCny": 79000}
  }
}
```

- **整卡人民币可用额已核实**：提供观测日、当日截止时每个成员的原币账面余额（含明确的零）及整卡人民币可用额。该值优先，只在观测日且全部原币余额仍匹配时标注「核对值」；不外推到次日。只有这一份证据时可省略 `mode`、`limitCny`。不能从当日可用额反推授信。
- **共享授信**：须确认人民币整卡授信 `limitCny`，而非某成员的原币额度；核实各成员导入期初、实际欠款、原生或迁入分期占用口径。迁入续期按原有 `holds` 在所属成员单独绑定。同一原币先将账面余额与占额作净额，非负的实际用额折合人民币后只扣一次；不拿一币溢缴冲抵另一币的欠款。已占额的本金入账由占额移到余额，不再扣一次。若任何成员的占额未知，不出计算值。
- **独立额度**：用 `mode:"independent"`，不填 `limitCny`；每个成员都要有确认的原币授信及完整余额、占额资料。按项目同日人民币估值规则及货币精度折合每个成员的可用额再求和。某币种有非零金额却缺少可用汇率时明确提示「缺少汇率」；证据不完整显示「待核对」，不汇总已知的部分。

验收读回最小 ID 成员的 `assetDisplay.groupQuota`：`members` 应为全部成员 ID（升序），`availableCny` 为十进制整分字符串或 `null`，`observed`/`missingRate` 只在对应情况出现。其他成员不重复输出组额度。成员身份、账本、原币或有效期不符时不上屏。旧绑定不含整卡资料，仍可用于原币账期与明细，不能自动充当合并额度。

前端 `assetCreditGroup(members, asOf, credit)` 只接收 `groupAssetRows` 的最终成员；返回 `key`（账本 ID / 升序成员 ID，用于当前登录身份及入口内的查看，不是写入 ID）、`ids`、`quota` 和一致的 `schedule`。`AssetRowContent` 通过 `openGroup(members, trigger)` 把整卡交给目标界面。组级查看与原生流水写入端分开，不能用额度证据中的最小 ID 默认写到某个币种账户。

### 统一详情、账单与记账端

- 手机、宽屏、隐藏列表及归档列表都打开 `AssetCreditGroupDetail.vue`。`members` 是当前账本内、由同一个经过核实的合并关系和当前展示范围得出的确切成员；不按币种建详情，不从名称反推合并。当前欠款是该组 `assetSummary.balancesCny` 的负余额转正，额度仍只读 `groupQuota`。原币流水逐笔展示实际挂账腿，组内转账只出现一条，保存两端原币及原始精度；计入账单时组内本金不算新欠款或还款，实际费用仍计入。
- 登录后 `POST /api/v1/creditGroup` 传 `{owner,book,asOf,members,surface}`。`members` 是升序原生账户 ID，`surface` 为 `visible`、`hidden` 或 `archive`。服务端重验同一账本、已核实关系及当前名称、账户类别、分组、可见性和归档身份；接口只读。响应回显 `book`、`asOf`、`members`，`currency` 固定为 `CNY`。`schedule`、`billingCycle` 和 `statements` 供整卡账单与布局复用，只有一致的已核实账期才用于归期；没有完整有效账期时 `billingCycle:null`，流水按自然月排列。`statements` 按出账日索引，`total`、`remaining` 为人民币分字符串或 `null`。`flowsCny` 按原始流水 ID 索引，均为人民币有符号分字符串或 `null`，不替代原币流水。`null` 不等于零。已出账待还用原生先冲较早账单的规则，未来流水不能冲抵当日应还。
- 折算历史原币优先用可验证的 CNY 实际转账对端（不含非本卡费用）或本笔确认汇率，其次用已有的交易日或更早的有效报价。没有可用证据则保留原币并标记缺汇率；不拿今天的汇率改历史。当前账面折合余额的估值口径与历期账单独立，页面不代表银行实时报出的账单或额度。
- 在详情点「记一笔／还款」后才选该笔金额币种；选择只在唯一且可记账的本组成员中解析，不能以组键直接写。仍调用普通 `/api/v1/write` 的 `expense`、`income` 或 `transfer`；从整卡来的新流水附 `assetGroupEntry:{members,surface,currency,side}`。`side:"from"` 锁定记账端，`side:"to"` 锁定还款入账端；跨币不自动填折算实收。服务端在原有账户／币种校验之外重验组和该端；备份仍回放原命令及原币端点。归档显示混合历史但不允许记账、复制或更正历史；独立的「管理归档」复用原生的归档编辑、恢复及删除保护。

## 可信主机预演、应用、读回

私有载荷与来源留在受限操作目录，不上传开发工作区和看板。先在隔离恢复库预演，正式数据由获准操作员单独绑定并核对。使用发布态项目运行环境和原签名密钥：

```sh
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --dry-run < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --apply < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
```

替换时预演及应用都加 `--previous <当前摘要>`；相同有效载荷重复应用不追加。只检查或预演不写。原生备份包含 `legacy-credit-display-v1`，恢复重新验证签名、原用户名称、目标与原始命令顺序；仍需原密钥。读回诊断只含摘要、有效期、字段类别和有效性，不是实际金融数据信息。应用后另从登录且归属该账本的 `/api/v1/credit` 带 `book`、`month`、`asOf` 读回该账户 `assetDisplay`，不变更流水。其余旧信用 API 字段保持原口径。无凭据、过期、币种或账本不匹配时，不输出该绑定的账期或金额。
