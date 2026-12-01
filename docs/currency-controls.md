# 单币种选择入口

RuleCurrencySheet 负责弹层、搜索、货币行、选中态和关闭后的焦点。CurrencyField 是原先六处原生下拉框共用的打开按钮。调用处提供候选时，弹层按传入顺序显示。只有需要汇率的页面读取 fx-quotes，货币设置复用页面已读取的报价和精度。

| 页面 | 入口和候选 | 选中后的行为 |
| --- | --- | --- |
| Editor | 新建储蓄卡；通用账户、存钱、预算创建表单。使用已启用的记账币种，储蓄卡继续校验余额小数位 | 更新草稿 |
| EntrySheet | 无绑定账户的普通记账、模板和更正流水。更正时保留原币种 | 更新本笔草稿 |
| EntryPicker | 普通记账、周期、模板内的添加账户，使用已启用币种 | 更新新账户草稿，创建时写入 |
| RuleEditor | 周期账单币种，保留当前值；绑定账户后其余项禁用 | 更新周期草稿 |
| InstallmentForm、InstallmentPicker | 消费分期、账单分期和内嵌添加账户。已有账户决定分期币种；既有计划沿用编辑限制 | 使用原字段更新、预览和保存逻辑 |
| SavingForm | 存钱计划的货币单位 | 沿用 currencyChanged 清理关联账户的逻辑 |
| App、Reimbursements | 资产展示币种、报销筛选。两者使用 historicalCurrencies，包含历史数据引用的币种 | 更新共享展示状态，报销按原条件重新加载 |
| CurrencySettings | 本位币排除现值；账本币种限可记账币种及当前账本币种；默认币种限可记账币种。保留排序、仅参考状态和报价来源 | 调用原 currencyPrefs 写入并重新加载，成功后关闭 |

覆盖审查包括遍历币种列表、unit 别名、表单赋值、全局 currency 和历史币种列表。报表与预算读取共享展示状态。账户编辑中的币种文本、转账两端继承的币种、退款与报销结算对账户币种的限制均保留。余额页、批量启用、排序、记账模式、精度与编辑汇率沿用原控件。

币种弹层打开时为当前历史项记录唯一标识。浏览器返回该地址和历史项时，路由和父选择器保留当前草稿，由币种弹层处理焦点。弹层卸载后标识失效。当前预算页面从共享展示状态取币种，通用编辑器中的预算分支没有独立的页面入口。

## 宿主回归

在同一份源码根目录运行。宿主需要 Node/npm、项目锁定的前端依赖、Django 和 Playwright Chromium；使用已有浏览器时设置 REPORT_CHROMIUM 为其可执行文件路径。浏览器脚本启动独立内存 SQLite 夹具，拦截 API 和 WebSocket。可选地址仅用于读取静态应用。

```sh
export PATH=/node/bin:$PATH
python3 tests/test_currency_controls.py
python3 tests/test_currency_reference.py
npm run build -- --outDir /tmp/ibk-currency-build
node tests/debit-account-form.mjs /tmp/ibk-currency-build / /tmp/ibk-currency-phone
node tests/debit-account-form.mjs /tmp/ibk-currency-build /ibookkeeping/ /tmp/ibk-currency-prefix
```

可在宿主分别验证这两个静态发布入口。

```sh
node tests/debit-account-form.mjs http://192.168.2.200:8017/ / /tmp/ibk-currency-lan
node tests/debit-account-form.mjs https://bsrserver.org.cn:8443/ibookkeeping/ /ibookkeeping/ /tmp/ibk-currency-https
```
