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
| 表单叠层 | EntryPicker 处理账户、位置、标签、图片与标记。RuleAmountSheet、RuleNoteSheet、RuleCurrencySheet 复用 FieldSheet 的原生 dialog 和标题栏 | 金额及备注按完成，货币点选；各调用方决定何时应用。FieldSheet 沿用 useRulePicker 管理返回，内联计算器沿用无历史记录模式。备注、InstallmentPicker 和标签表单共享可视视口监听，分别计算软键盘避让。 |
| 模板选择与编辑 | App 的 templateList 路由展示 TransactionTemplates；点记录进入 postTemplate，侧滑编辑与新增使用 saveTemplate | 列表保留分组、侧滑、删除确认和路由返回。编辑使用同一记账表单壳；点模板只打开草稿，完成时按对应动作保存。 |

## 复用规则与例外

- ChoiceDialog 接收选项值、显示文本、可选的当前值和触发器。可立即切换的布尔设置继续使用 switch。字体选择有预览和“完成”，保留底部字体面板，复用外部点击与焦点循环。
- ReorderHandle 保留原生按钮语义和各页手柄图案；列表捕获主指针，负责命中位置与滚动。用 moveRow 生成预览顺序，调用方决定提交与冲突处理。账单的排序条件只改变比较函数。
- 原生模态继续使用 showModal 和 cancel。需要浏览器返回逐层退出的周期表单继续使用 useRulePicker；标签管理拥有自己的历史深度。普通记账的字段选择器保留本地取消和应用。LedgerMenu 含非模态锚定菜单及切换为模态的小票预览，保留自己的导航。
- FormSurface 的键盘监听只属于实际挂载根节点。内嵌编辑内容通过插槽复用外壳，页面继续管理草稿、撤销、忙状态和写入。删除确认、完整管理页及含地图或附件的工具保留专用内容和样式。
- 居中选项沿用 style.css 中的 language-dialog 样式与 reduced-motion 条件；重排手柄的触摸行为在 ReorderHandle，字段底部面板沿用 rule-field-sheets.css。局部样式负责变体和业务内容。

## 独立验收

在克隆根目录运行，使用预装依赖、合成数据和本机已安装的 Chromium。模板测试的参数指定本次构建目录。

```sh
candidate_dist=$(mktemp -d /tmp/ibook-ui-dist.XXXXXX)
npm run build -- --outDir "$candidate_dist"
node tests/appearance.mjs
node tests/bill-map.mjs
node tests/personalization.mjs
export REPORT_CHROMIUM=/absolute/path/to/chromium
node tests/settings-language.mjs "$candidate_dist"
node tests/personalization-browser.mjs "$candidate_dist"
APPEARANCE_SCREENSHOT_DIR=$(mktemp -d /tmp/ibook-ui-shots.XXXXXX) node tests/appearance-browser.mjs "$candidate_dist"
node tests/template-settings.mjs "$candidate_dist"
git diff --check
```

内存测试覆盖偏好选择、记账消费者、账单排序条件、二级分类取消和提交，以及标签排序显式保存。浏览器验收检查原生焦点、Escape、点击边界、触摸、模板草稿和层级返回。另需人工核对真机软键盘、安全区、长列表边缘滚动、拖动中断、动态效果及减少动态效果设置。

FieldSheet 通过 SFC 样式入口加载共享字段面板样式。表单键盘监听优先检查原生 `:modal`；选择器不可用时，通过 useRulePicker 调用 showModal 的记录与当前打开状态识别内层选择器。分类、工具及管理面板沿用 EntrySheet 的显式暂停条件。
