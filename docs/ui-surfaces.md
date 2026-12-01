# 前端面板与保存时机

从触发控件开始判断交互层级。能在原处点选并立即生效的设置使用居中选项；需要填写、预览或明确确认的内容保留草稿。新增面板前按下表查找入口。共享模块位于 `ui/surfaces/`。

| 交互 | 入口与实现 | 完成、取消和返回 |
| --- | --- | --- |
| 居中单选 | App 的语言；AppearanceSettings 的主题及外观选项；PersonalizationPage 的小数位、时间、分类、首页按钮和记账选项样式均使用 ChoiceDialog | 点选发出 select，由页面更新偏好；取消、Escape、点外部关闭并归还焦点。保留各变体的宽高、安全区、明暗主题和动画；个性化保留点内边距关闭。 |
| 标签分组重排 | TagManagement → ReorderHandle、useReorderPointer、moveRow | 拖动或上下键改分组草稿；“保存排序”提交顺序及版本。返回丢弃草稿。 |
| 二级分类重排 | ChildCategorySort → 同一组重排模块 | 拖动预览、靠边滚动、松手提交；空格或回车拾取，方向键或 Home/End 移动，再确认提交。Escape 先撤销移动；未移动时无写入。 |
| 首页底栏重排 | PersonalizationPage → 同一组重排模块 | 拖动松手写本地偏好，方向键每步生效；取消捕获丢弃预览。返回恢复设置页滚动位置与触发按钮焦点。 |
| 锚定选项 | RuleBills → RuleBillSortMenu；分类操作 → ChildCategoryActions。共用 useSurfacePlacement 的窗口监听和 outsideDialog 边界判断 | 周期账单先选时间或金额，再选升降序，仅影响列表展示。分类操作根据按钮位置决定上下方向，忙时由页面阻止关闭。 |
| 主表单 | Editor 挂载普通记账、纠错、套用模板或编辑模板用的 EntrySheet；其他编辑页沿用 Editor。两种根面板使用 useFormSurface | 已挂载的表单根节点负责 Tab 循环、初始焦点和快捷键；原生模态叠层优先接收键盘。金额、保存再记、交易提交和版本校验属于表单。 |
| 表单内展开 | EntrySheet → InlineFormPanel：报销、优惠、手续费、交易时间、设置和模板名称 | 展开后聚焦面板内控件，收起回到触发器；字段编辑保留在当前草稿。 |
| 表单叠层 | EntryPicker 处理账户、位置、标签、图片与标记。RuleAmountSheet、RuleNoteSheet、RuleCurrencySheet 复用 FieldSheet 的原生 dialog 和标题栏 | 金额及备注按完成，货币点选；各调用方决定何时应用。FieldSheet 沿用 useRulePicker 管理返回，每个数字弹框占用一条同地址历史记录。备注、InstallmentPicker 和标签表单共享可视视口监听，分别计算软键盘避让。 |
| 模板选择与编辑 | App 的 templateList 路由展示 TransactionTemplates；点记录进入 postTemplate，侧滑编辑与新增使用 saveTemplate | 列表保留分组、侧滑、删除确认和路由返回。编辑使用同一记账表单壳；点模板只打开草稿，完成时按对应动作保存。 |

## 复用规则与例外

- ChoiceDialog 接收选项值、显示文本、可选的当前值和触发器。可立即切换的布尔设置继续使用 switch。字体选择有预览和“完成”，保留底部字体面板，复用外部点击与焦点循环。
- ReorderHandle 保留原生按钮语义和各页手柄图案；列表捕获主指针，负责命中位置与滚动。用 moveRow 生成预览顺序，调用方决定提交与冲突处理。账单的排序条件只改变比较函数。
- 原生模态继续使用 showModal 和 cancel。需要浏览器返回逐层退出的周期表单继续使用 useRulePicker；标签管理拥有自己的历史深度。普通记账的字段选择器保留本地取消和应用。LedgerMenu 含非模态锚定菜单及切换为模态的小票预览，保留自己的导航。
- FormSurface 的键盘监听只属于实际挂载根节点。内嵌编辑内容通过插槽复用外壳，页面继续管理草稿、撤销、忙状态和写入。删除确认、完整管理页及含地图或附件的工具保留专用内容和样式。
- 居中选项沿用 style.css 中的 language-dialog 样式与 reduced-motion 条件；重排手柄的触摸行为在 ReorderHandle，字段底部面板沿用 rule-field-sheets.css。局部样式负责变体和业务内容。

## 数字键盘

新金额行可直接打开 RuleAmountSheet。普通数值输入旁的 ± 按钮使用 AmountCalculator，它把确认后的字符串写回当前字段。RuleAmountSheet 每次挂载从字段值创建草稿，使用 FieldSheet 的原生模态、标题栏和返回处理。清空和退格只编辑当前表达式。金额与汇率继续由 amount.ts 的有理数解析器处理，保留调用处的正负、空值、零、精度和币种校验。

| 从界面进入 | 消费者与完成动作 |
| --- | --- |
| 资产 → 添加账户 → 储蓄卡 → 账户余额 | Editor 的余额调整行直接打开 RuleAmountSheet，允许空余额、零和负余额，遵守所选币种精度。完成后仍需保存账户。 |
| 资产 → 调整余额、开立账户、信用额度；账单 → 退款；存钱 → 打卡 | Editor 的金额输入配 AmountCalculator。调整后余额可带符号。确认只修改表单草稿，由原表单保存。信贷开立时的欠款或贷款金额是原生输入。 |
| 记一笔、编辑、复制账单、编辑或套用模板 | EntrySheet 使用内嵌 NumericKeypad，把按键追加到主表达式，按原交易类型着色。完成、保存再记和保存模板继续使用记账表单的动作。优惠、手续费、到账金额和本笔汇率用 AmountCalculator，保留原主表达式。 |
| 周期入账 → 账单金额、转账到账金额 | RuleEditor 的主金额用 RuleAmountSheet，到账金额用 AmountCalculator。币种及周期规则在原表单校验。间隔和执行次数沿用原生输入，包括“不限制／填写限制次数”的两阶段选择。 |
| 分期管理 → 新增或编辑 | InstallmentForm 的分期本金、利息总额及恢复额度使用 RuleAmountSheet。关联已有消费时本金取自所选账单。总期数、开始序号和已入账期数沿用原生数字输入及当前业务上限。 |
| 存钱 → 建立计划 | SavingForm 的起始、目标、递增及每期／首期金额使用 RuleAmountSheet。宽屏 Editor 的相应输入使用 AmountCalculator。持续时长和期数沿用原生输入。 |
| 预算管理 → 总预算或分类预算 | BudgetPage 将独立字段的保存回调传给 RuleAmountSheet。完成即保存当前路径，空字符串映射为 null，数值零保留；写入失败保留草稿。 |
| 货币和汇率 → 设置汇率；记账 → 本笔汇率 | AmountCalculator 传入 fx，最多十位小数。设置页的保存及记账确认沿用各自原动作。 |
| 报销管理／账单报销 → 修改金额；房贷 → 建立期表、调息及提前还本 | Reimbursements 的单笔与批量金额、Mortgages 的本金和年利率均使用 AmountCalculator。年利率采用 percent 分支，最多八位小数。贷款期数沿用原生输入。 |

NumericKeypad 独占按键模板，键位和运算符取自 deviceAppearance。弹框按光标或选区编辑，内嵌账单按原行为在末尾编辑，两者共用 numericInput。需要不同的完成文字或写入动作时使用完成插槽和回调。日期、经纬度、账单日、还款日、原生整数和非数字选择保留各自的控件。

## 独立验收

在克隆根目录运行，使用预装依赖、合成数据和本机已安装的 Chromium。模板测试的参数指定本次构建目录。

```sh
candidate_dist=$(mktemp -d /tmp/ibook-ui-dist.XXXXXX)
npm run build -- --outDir "$candidate_dist"
node tests/numeric-keypad.mjs
node tests/appearance.mjs
node tests/bill-map.mjs
node tests/personalization.mjs
export REPORT_CHROMIUM=/absolute/path/to/chromium
node tests/numeric-browser.mjs "$candidate_dist"
node tests/settings-language.mjs "$candidate_dist"
node tests/personalization-browser.mjs "$candidate_dist"
APPEARANCE_SCREENSHOT_DIR=$(mktemp -d /tmp/ibook-ui-shots.XXXXXX) node tests/appearance-browser.mjs "$candidate_dist"
node tests/template-settings.mjs "$candidate_dist"
git diff --check
```

内存测试覆盖偏好选择、记账消费者、账单排序条件、二级分类取消和提交，以及标签排序显式保存。浏览器验收检查原生焦点、Escape、点击边界、触摸、模板草稿和层级返回。另需人工核对真机软键盘、安全区、长列表边缘滚动、拖动中断、动态效果及减少动态效果设置。

FieldSheet 通过 SFC 样式入口加载共享字段面板样式。表单键盘监听优先检查原生 `:modal`；选择器不可用时，通过 useRulePicker 调用 showModal 的记录与当前打开状态识别内层选择器。分类、工具及管理面板沿用 EntrySheet 的显式暂停条件。

数字键盘浏览器测试默认从指定构建目录提供静态文件，接口响应和预算写入均在测试进程内合成。宿主可用 NUMERIC_BASE 指定测试中列出的两个确切发布入口之一，只有白名单内的 GET 静态请求可向该入口取回内容，禁止跟随重定向。
