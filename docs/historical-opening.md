# 迁入话费账户期初修正（内部操作）

只在可信宿主由获准的数据操作者执行；不要新增网页、API 或公开脚本入口。私有对账清单、账户身份和流水映射不得进入版本库。先在隔离库恢复相同账本，以相同的签名身份演练、核验开户日与每笔余额，再核对线上代码版本。本卡不接触正式记录。

```python
from ledger.historical_opening import ACTION, preview, record, read
# ledger 是已核实由导入机主拥有的 Ledger。entry 按下面的契约构造。
# 在调用 record 前核对 preview，重复时必须用同一 key 和原载荷。
```

`entry` 字段恰为 `action`, `key`, `payload`。`action = ACTION = "legacy-account-opening-v1"`；`key = ACTION + ":" + uuid4().hex`（匿名，32 位小写十六进制）。`payload` 字段：

| 字段 | 含义 |
| --- | --- |
| `version`, `book`, `account` | 版本整数 `1`；已导入账本与已归档账户整数 ID |
| `sourceId`, `currency`, `preset` | 稳定来源 ID（保留原类型）；该账户原币；固定为经操作者核实的 `话费` |
| `date`, `time` | 开户当地日期 `YYYY-MM-DD` 和时间 `HH:MM` 或 `HH:MM:SS`（旧账本时区 Asia/Shanghai） |
| `opening`, `expectedBalance` | 原币整数分：旧系统期初、修正前现有余额（必须与已核实分录之和相同） |
| `expectedEventIds` | 该账户所有现有有效分录的事件 ID，包括零金额流水，不含仅影响对端的记录 |
| `discounts` | 已确认映射 `[{event, discount, bonusEvent, bonusFirst}]`；优惠为正整数分 |

`event` 是本账户的消费或充值原流水，不建立新消费或充值。`bonusEvent` 非空时必须对应本户已经收到的一条同秒、同优惠原币金额的独立入账，可为历史转账或原单腿 `income`（分类「转入」、备注「转账优惠」），且不存在复用。`bonusFirst` 决定同秒时，页面从上到下是否先显示优惠（`true`：顺时序先充值、后优惠）；没有本户优惠分录则传 `null`、`false`，仅展示优惠，不增记流水。不要以日期、备注或金额猜测映射。

`preview` 在行锁下仅校验，返回 `validated` 及预期修正后 `balance`。`record` 成功返回 `applied`、开户 `event` ID 及修正后 `balance`；同一 key 和完全相同载荷重试返回 `unchanged`，不再累计。操作后从新进程取同一账本用 `read` 核对 `valid` 和开户事件，并在原币账户读回分录余额及计入总资产口径。`read` 的 `missing` 表示无期初修正记录，`stale` 表示原证据或入账状态已改变，不应再套另一 key 重写。校验失败抛 `ValueError`，事务不产生写入。

备份条目保存的是签名后的命令，而不是可再次授权的 `entry`。重放绑定导入机主、请求号、新事件号和原流水摘要，不需要先取消归档；旧备份缺少话费徽标时同一签名会补齐已确认的预设。页面仅在本户展示经核实的优惠、顺序和备注清理；原账单、账户对端、收入/支出及真实入账分录不改。没有旧记录的正式映射不得执行。
