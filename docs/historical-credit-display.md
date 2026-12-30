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
- **共享授信**：须确认人民币整卡授信 `limitCny`，而非某成员的原币额度；核实各成员导入期初、实际欠款、原生或迁入分期占用口径。迁入续期按原有 `holds` 在所属成员单独绑定。已入账逐笔锁定人民币，未入账的占额按估值日折算；每个成员使用额不低于零，整卡人民币还款从合计占用中只释放一次；不拿一币溢缴冲抵另一币的欠款。已占额的本金入账由占额移到余额，不再扣一次。若任何成员的占额未知，不出计算值。
- **独立额度**：用 `mode:"independent"`，不填 `limitCny`；每个成员都要有确认的原币授信及完整余额、占额资料。按项目同日人民币估值规则及货币精度折合每个成员的可用额再求和。某币种有非零金额却缺少可用汇率时明确提示「缺少汇率」；证据不完整显示「待核对」，不汇总已知的部分。

验收读回最小 ID 成员的 `assetDisplay.groupQuota`：`members` 应为全部成员 ID（升序），`availableCny` 为十进制整分字符串或 `null`，`observed`/`missingRate` 只在对应情况出现。其他成员不重复输出组额度。成员身份、账本、原币或有效期不符时不上屏。旧绑定不含整卡资料，仍可用于原币账期与明细，不能自动充当合并额度。

前端 `assetCreditGroup(members, asOf, credit)` 只接收 `groupAssetRows` 的最终成员；返回 `key`（账本 ID / 升序成员 ID，用于当前登录身份及入口内的查看，不是写入 ID）、`ids`、`quota` 和一致的 `schedule`。`AssetRowContent` 通过 `openGroup(members, trigger)` 把整卡交给目标界面。组级查看与原生流水写入端分开，不能用额度证据中的最小 ID 默认写到某个币种账户。

### 统一详情、账单与记账端

- 手机、宽屏、隐藏列表及归档列表都打开 `AssetCreditGroupDetail.vue`。`members` 是当前账本内、由同一个经过核实的合并关系和当前展示范围得出的确切成员；不按币种建详情，不从名称反推合并。信用单卡和整卡复用账单卡及日/月流水组件。整卡当前欠款来自截至当天逐笔人民币入账的净额，不重复叠加未入账分期；额度仍单独计算。原币流水逐笔展示实际挂账腿，组内转账只出现一条，保存两端原币及原始精度；计入账单时组内本金不算新欠款或还款，实际费用仍计入。
- 登录后 `POST /api/v1/creditGroup` 传 `{owner,book,asOf,members,surface}`。`members` 是升序原生账户 ID，`surface` 为 `visible`、`hidden` 或 `archive`。服务端重验同一账本、已核实关系及当前名称、账户类别、分组、可见性和归档身份；接口只读。响应回显 `book`、`asOf`、`members`，`currency` 固定为 `CNY`。`schedule`、`billingCycle` 和 `statements` 供整卡账单与布局复用，只有一致的已核实账期才用于归期；没有完整有效账期时 `billingCycle:null`，流水按自然月排列。`statements` 按出账日索引，`total`、`remaining` 为人民币分字符串或 `null`。`flowsCny` 按原始流水 ID 索引，均为人民币有符号分字符串或 `null`，不替代原币流水。`null` 不等于零。已出账待还用原生先冲较早账单的规则，未来流水不能冲抵当日应还。
- 账单金额只显示本笔挂账原币。`balancesCny` 按流水 ID 返回每笔发生后的整卡有符号余额（人民币分字符串），不是该笔的折合金额。按业务日期、时分秒、流水 ID 顺序累计，日/月流入流出取 `flowsCny`，创建余额不算收支。单笔、整卡与资产合计均不重新估值既有外币余额。原币账本与单币信用账户不变。
- 新增多币信用卡外币流水在持锁写入时依次采用真实人民币对端本金、本笔明确确认的 CNY 汇率、账单日适用的最近报价。`event.cardCny` 以原币账户 ID 为键存金额、汇率、业务日、报价日、来源及逐笔四舍五入的人民币分；命令的 `cardLocks` 随完整逻辑备份导出。回放校验币种、日期、原币金额、折合金额、账户及事件，不重查现行汇率。只改备注不重新计价；修改金额、端点、日期或明确汇率后重新锁定。新外币流水没有适用汇率会拒绝入账，不隐式按零入账。
- 旧命令没有锁定证据则保留原貌。只有明确的人民币腿、实际成交证据或已确认汇率可计入；不能仅凭目前表中有历史报价猜测原账单汇率。缺失时该笔折合金额以及自此受影响的累计余额均为 `null`，界面用 `—` 占位，后续已知收付仍单独展示；不按名称或同日同额合并，不把外币欠款作为兜底。后台只读 `python manage.py audit_credit_cny --ledger <账本库ID> --book <账本ID>` 返回需补证的成员与流水 ID，不修改任何账务。
- 「人民币整卡还款」直接填写实际扣款。`POST api/v1/write` 使用 `action=repayCreditGroup`、幂等 `key` 及 `data={owner,book,members,surface,account,amount,date,time,note}`。`account` 是卡外人民币付款账户，`amount` 为人民币元字符串。只有一笔 `repayment`：实际扣款记在付款账户，`cardRepayment` 保存确切成员 ID 列表和人民币正数分作为整卡收款端，不造外币入账、不挑一个子账户抵扣。`repaymentsCny` 为真实人民币还款显示额；旧跨币入账以实际人民币对端为据，卡外手续费不算还款。先冲早期账单，本期不重复冲减；撤销删除原事件即可，不允许普通更正改成外币转账。整卡还款仍存在时不允许拆散其成员。只选部分成员、不足以归属整卡还款时不猜分摊额。完整逻辑备份可恢复；普通交易交换文件不是备份。
- 在详情点「记一笔」或实际外币还款时选择对应原币子户；选择只在唯一且可记账的本组成员中解析，不能以组键直接写。普通接口保留 `assetGroupEntry:{members,surface,currency,side}`，`side:"from"` 锁定记账端，`side:"to"` 锁定实际原币入账端。归档只读。

### 合成验收

`tests/test_card_cny.py` 在隔离环境运行，默认内存 SQLite；`CARD_TEST_PG=1` 仅用于 `/db` 套接字上的一次性 `test_ledger`。设置 `EXPORT_CARD_FIXTURE=1` 输出 `ACCEPTANCE` 行，用于把后端恢复后的投影直接传给 Vue 内存测试。期初欠款 100 元，USD 65.42 × 6.7132 → 439.18 元，欠款 539.18 元；单笔还款 200 元后为 339.18 元。覆盖无人民币成员的三外币整卡、跨期抵扣、同秒顺序、逐笔舍入、并发幂等、调整汇率后恢复、失败回滚及旧命令缺证。

### 账单卡、分期和已核实的还款优惠

- 整卡详情从 `/api/v1/creditGroup` 读投影；单一原币账户从 `/api/v1/credit` 的 `assetDisplay` 读同口径字段（原币整分数字，整卡为 CNY 整分字符串）。`debt` 是当前含已入账的总欠款，`statements[出账日].remaining` 是在台账内的该期剩余应还，下一期的 `total` 是截至当天的未出账额，均不替代可用额度或银行实时报表。`nextIssue` 是实际出账日，排除出账当天的流水时，当天仍然出账、交易归入下一账期；完整账期没有流水也有账单卡。没有验证过的完整账期不能报已还清。切到未出账、已还清或金额未知的账单不开放「本期还款」；可用的还款入口只打开原生记账表单，不代填还款、不扣款、不发提醒。
- `pendingInstallments:{total,interest}` 是已保存期表中未入账、未跳过的本息；先行入账的本金不计入待入账。`null` 表示无待入账期表；整卡内部金额为 `null` 则是缺汇率。`installmentProgress` 按原生已入账期次的流水 ID 映射 `{ordinal,count}`，不用备注识别。占额仍沿用上述 `holds` 和原生规则：已占本金由占额移到实际账面，真实还款才释放实际占用；未预占的已入账利息按实际分录占用。待入账数字、已出账未还和额度不能相加作总欠款。
- 专用签名载荷可增加 `repaymentBenefits`，必须是已存在且属于同一账本、同一原币信用账户的两条已核实原流水。金额为实际独立优惠**原币分录**的正数整数分，两条流水的 `sourceIds` 原样取原始数据，不从日期、备注、同额或同名猜测。若原始优惠没有独立入账，不用这个字段补造交易。以下是合成例：

  ```json
  {"repaymentBenefits":[{"payment":{"event":21,"sourceIds":["sample-payment"]},"bonus":{"event":22,"sourceIds":["sample-benefit"]},"amount":200}]}
  ```

- 先用下方相同的只读、预演、签名应用和 `--previous` 契约；再以原币账户或整卡详情 API 读回 `repaymentBenefits:{"21":{"bonus":22,"amount":200,"currency":"USD"}}`。两笔必须仍在作用域内且未更正，才显示独立优惠及原始还款的胶囊；关系是持久历史事实，不随授信观察有效期失效。已核实的独立优惠只能冲抵一次，胶囊没有账务分录。分录、流水原始类型、净资产与报表的统计口径均保持原样；签名状态、原始来源和凭据不随该投影公开。

### 编辑与原生回放

从统一详情的「更多 → 修改账户」只进入一个整卡编辑器。当前欠款为只读估值；没有 CNY 原币分户也能保存 CNY 账单配置，原币分录、开户状态和单币授信不变。普通信用账户、其他信用、花呗使用同一配置组件，修改自己的原币授信和账期；贷款复用提醒模式、保留其独立期表。提醒只存设置，不发送消息、不安排扣款。

- **整卡读回**：以私有来源映射核对账本及全部当前成员，先读上述 `creditGroup`；取 `configuration.revision`、名称、备注、`included`、`limitCny`、`schedule` 及提醒偏好。`limitCny` 为分字符串或 `null`，`included:null` 表示原成员计入方式不一致，不是关闭。名称是整卡显示别名，不参与账户匹配；普通信用账户即使同名仍独立。
- **整卡保存**：向 `POST /api/v1/write` 提交 `{action:"editCreditGroup",key:<新幂等键>,data:{editVersion:1,owner,book,members,surface,revision,...更改项}}`。仅支持 `visible` / `hidden`；归档仍只读整卡配置。`limitCny` 写十进制**元**字符串（最多两位小数），传 `null` 明确取消整卡额度；`schedule` 一次传全套当前字段（`{}` 可清除日历）；`repaymentReminderMode` 支持 `off`、`threeAndDue`、`sevenAndDue`，`reminderTime` 用 `HH:MM` 或 `null`。`name`、`note`、`included` 均可选；只有显式切换 `included` 才更新确切组成员的计入属性。其余未提交项不变，不能附余额调整或币种。配置以账本／准确成员存一份；已变更的成员范围或过时 `revision` 拒绝。请求回执给新 `revision`，余额与账期以再次读取 `creditGroup` 和 `/api/v1/credit` 为准。
- **单账户保存**：沿用 `editAccount`，用准确账户 ID；`limit` 按原币十进制元字符串，`accountDisplay` 为版本 1 的**完整**展示字段，保留当前银行、可选记账及其他参数；新提醒字段同上，旧 `repaymentReminder:true` 等同提前三天＋当天，`false` 或缺省视为关闭。只改提醒不复制签名资料到账户，不传 `balanceAdjustment`。重新读取当前账本账户及 `credit` 复核。
- 明确保存的整卡账期和共享额度各自优先；未覆盖时才用已核实的旧账期和有效签名额度证据。新的整卡额度不再叠加旧观测值或各币种额度；用原币占额和已有汇率只扣一次。签名绑定流程仍负责特定观察日、来源证明及历史占额，不由此编辑器改写。
- 正式绑定由获准操作者在发布后另作。先在隔离恢复库演练，正式提交后按确切组和单账户分别读回名称、原币原值、出账日边界、还款日、提醒及额度；原生账本备份按命令顺序回放。主会话只在独立核实后填写真实账户值，不按显示名、银行、尾号或试算金额猜身份。

## 可信主机预演、应用、读回

私有载荷与来源留在受限操作目录，不上传开发工作区和看板。先在隔离恢复库预演，正式数据由获准操作员单独绑定并核对。使用发布态项目运行环境和原签名密钥：

```sh
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --dry-run < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID" --apply < "$PRIVATE_PROFILE"
python manage.py historical_credit_display --ledger "$LEDGER_PK" --book "$BOOK_ID" --account "$ACCOUNT_ID"
```

替换时预演及应用都加 `--previous <当前摘要>`；相同有效载荷重复应用不追加。只检查或预演不写。原生备份包含 `legacy-credit-display-v1`，恢复重新验证签名、原用户名称、目标与原始命令顺序；仍需原密钥。读回诊断只含摘要、有效期、字段类别和有效性，不是实际金融数据信息。应用后另从登录且归属该账本的 `/api/v1/credit` 带 `book`、`month`、`asOf` 读回该账户 `assetDisplay`，不变更流水。其余旧信用 API 字段保持原口径。无凭据、过期、币种或账本不匹配时，不输出该绑定的账期或金额。
