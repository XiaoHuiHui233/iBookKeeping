import { computed, ref, watchEffect } from "vue";
import { readPreference, writePreference } from './appearance';
import { glyphs } from './iconTokens';

// Local filled symbols use a 24-unit viewbox; keep toolbar line icons unchanged.
type Entry = [label: string, destination: string, tint: string, path: string];
const fileBox = 'M4 10Q4 8 6 8H18Q20 8 20 10V19Q20 22 17 22H7Q4 22 4 19Z';
const circle = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z';
export const settingsMenuOrder: Entry[][] = [
  [
    ['账单导入', 'billImport', '#7882ff', fileBox + ' M11 2h2v11l2-2 1.5 1.5L12 17 7.5 12.5 9 11l2 2Z'],
    ['账单导出', 'billExport', '#ffd000', fileBox + ' M11 17V6L9 8 7.5 6.5 12 2l4.5 4.5L15 8l-2-2v11Z'],
  ],
  [
    ['周期管理', 'rules', '#2fd159', circle + ' M12 6a6 6 0 1 0 6 6h-2a4 4 0 1 1-4-4v3l4-4-4-4Z'],
    ['分期管理', 'installments', '#ff585c', 'M1 6q0-2 2-2h18q2 0 2 2v2H1Z M1 10h22v8q0 2-2 2H3q-2 0-2-2Z M4 13h5v4H4Z'],
    ['分类管理', 'categories', '#0096ff', 'M12 1a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 15a4 4 0 1 0 0 8 4 4 0 1 0 0-8M5 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M19 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8'],
    ['标签管理', 'taxonomy', '#7366e8', 'M1 13 12 2h7l4 4v7L12 24Z M16 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4'],
    ['预算设置', 'budget', '#ff7426', 'M4 4q0-2 2-2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2Z M7 6h10v1.5H7ZM7 9h10v1.5H7ZM7 12h7v1.5H7Z'],
    ['报销功能', 'claimSettings', '#3e414a', 'M9 3 0 11l9 9v-3L3 11l6-5Z M14 3l-9 8 9 9v-5q6 0 10 6 0-13-10-13Z'],
    ['货币和汇率', 'currencySettings', '#008aff', circle + ' M11 5h2v2q5 0 3 5 2 5-3 5v2h-2v-2H9V7h2Z M11 9v2h2a1 1 0 0 0 0-2ZM11 13v2h2a1 1 0 0 0 0-2Z'],
  ],
  [
    ['资产设置', 'valuation', '#d539ed', glyphs.assetStack],
    ['统计设置', 'statistics', '#4764f5', 'M1 9h6v12H1ZM9 6h6v15H9ZM17 3h6v18h-6Z'],
    ['模板设置', 'accountTemplates', '#f45253', 'M8 2h12v16h-2V7H8ZM3 6h14v16H3ZM4.5 7.5v13h11v-13ZM6 13h5l-2-2 1-1 4 4-4 4-1-1 2-2H6Z'],
    ['退款设置', 'refundSettings', '#5a3b9d', glyphs.refundArrow],
    ['多账本功能', 'multiBookEnabled', '#677090', 'M1 3h4v19H1ZM7 7h4v15H7ZM13 2h4v20h-4ZM18 6l3-1 3 16-3 1Z'],
    ['存钱功能', 'savingsEnabled', '#3ec700', circle + ' M8 7h2l2 4 2-4h2l-3 6v4h-2v-4Z'],
    ['记账位置', 'locationSettings', '#000', 'M2 11 21 3 12 22l-1-10Z'],
    ['账单图片', 'billImageSettings', '#ff315e', 'M1 6q0-2 2-2h18q2 0 2 2v12q0 2-2 2H3q-2 0-2-2Z M6 7a2 2 0 1 0 0 4 2 2 0 1 0 0-4M3 17l5-5 2 2 5-6 6 9Z'],
    ['时间设置', 'timeSettings', '#4764f5', 'M4 11a9 9 0 1 1 2 7l1-1a7.5 7.5 0 1 0-1.5-6H9l-4.5 4L0 11Z M12 6h1.5v6l3 3-1 1-3.5-3Z'],
  ],
  [['记账地图', 'billMap', '#2fd159', 'M2 5l6-2v16l-6 2ZM9 3l6 2v16l-6-2ZM16 5l6-2v16l-6 2Z']],
  [['备份与恢复', 'backup', '#4bbc98', circle + ' M7 7a7 7 0 0 1 12 6l2-1-3 4-3-4 2 1a5 5 0 0 0-9-5Z M17 17A7 7 0 0 1 5 11l-2 1 3-4 3 4-2-1a5 5 0 0 0 9 5Z']],
  [
    ['个性化', 'personalization', '#575757', 'M6 3h12v1H6ZM4 5h16v1H4ZM2 8h20v13H2ZM10 11h2v3h3v2h-3v3h-2v-3H7v-2h3Z'],
    ['外观', 'theme', '#f09c4c', 'M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12M11 1h2v3h-2ZM11 20h2v3h-2ZM1 11h3v2H1ZM20 11h3v2h-3ZM4 5l1-1 2 2-1 1ZM17 18l1-1 2 2-1 1ZM4 19l2-2 1 1-2 2ZM17 6l2-2 1 1-2 2Z'],
  ],
];
export const settingsGroups = settingsMenuOrder;

export const languageNames = {
  system: '跟随系统', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', en: 'English',
} as const;
type Language = keyof typeof languageNames;
type Locale = Exclude<Language, 'system'>;

const defaultLanguage = document.documentElement.lang;

function browserLocale(): Locale {
  for (const tag of [...(navigator.languages ?? []), navigator.language, defaultLanguage]) {
    if (!tag) continue;
    const [language, ...parts] = tag.toLowerCase().split('-');
    if (language === 'en') return 'en';
    if (language === 'zh') {
      if (parts.includes('hans')) return 'zh-Hans';
      if (parts.some(part => ['hant', 'hk', 'tw', 'mo'].includes(part))) return 'zh-Hant';
      return 'zh-Hans';
    }
  }
  return 'zh-Hans';
}

const saved = readPreference('language');
const preference = ref<Language>(saved && Object.hasOwn(languageNames, saved) ? saved as Language : 'system');
export const language = computed(() => preference.value);
export function selectLanguage(value: Language) {
  preference.value = value;
  writePreference('language', value);
}
const systemLocale = ref(browserLocale());
window.addEventListener('languagechange', () => { systemLocale.value = browserLocale(); });
const locale = computed(() => preference.value === 'system' ? systemLocale.value : preference.value);
watchEffect(() => { document.documentElement.lang = locale.value; });

// Only UI labels from Settings and App navigation belong in this dictionary.
const labels: Record<string, [traditional: string, english: string]> = {
  '主题模式': ['主題模式', 'Theme mode'],
  '浅色模式': ['淺色模式', 'Light mode'],
  '深色模式': ['深色模式', 'Dark mode'],
  '键盘样式': ['鍵盤樣式', 'Keyboard style'],
  '记账数字字体': ['記帳數字字體', 'Amount font'],
  '收支配色': ['收支配色', 'Income and expense colors'],
  '账单金额颜色': ['帳單金額顏色', 'Color bill amounts'],
  '分类统计图标颜色': ['分類統計圖示顏色', 'Category report icon colors'],
  '收支日历样式': ['收支日曆樣式', 'Calendar style'],
  '键盘大小': ['鍵盤大小', 'Keyboard size'],
  '数字顺序': ['數字順序', 'Number order'],
  '删除键位置': ['刪除鍵位置', 'Delete key position'],
  '显示乘除运算符': ['顯示乘除運算符', 'Show multiply and divide'],
  '标准': ['標準', 'Standard'],
  '较大': ['較大', 'Large'],
  '升序': ['升序', 'Ascending'],
  '降序': ['降序', 'Descending'],
  '键盘右下': ['鍵盤右下', 'Bottom right'],
  '键盘左下': ['鍵盤左下', 'Bottom left'],
  '键盘右上': ['鍵盤右上', 'Top right'],
  '红色支出，绿色收入': ['紅色支出，綠色收入', 'Red expenses, green income'],
  '绿色支出，红色收入': ['綠色支出，紅色收入', 'Green expenses, red income'],
  '橙色支出，蓝色收入': ['橙色支出，藍色收入', 'Orange expenses, blue income'],
  '跟随饼图颜色': ['跟隨圓餅圖顏色', 'Use pie chart colors'],
  '跟随自定义配色': ['跟隨自訂配色', 'Use custom colors'],
  '饼图颜色': ['圓餅圖顏色', 'Pie chart colors'],
  '自定义配色': ['自訂配色', 'Custom colors'],
  '标准日历样式': ['標準日曆樣式', 'Standard calendar'],
  '热力图': ['熱力圖', 'Heatmap'],
  '选择字体': ['選擇字體', 'Choose font'],
  '完成': ['完成', 'Done'],
  '关闭': ['關閉', 'Close'],
  '活动金额：点数越多，金额越高': ['活動金額：點數越多，金額越高', 'Activity legend — more dots indicate higher amounts'],
  '支出': ['支出', 'Expense'],
  '收入': ['收入', 'Income'],
  '金额计算器': ['金額計算機', 'Amount calculator'],
  设置: ['設定', 'Settings'], 语言设置: ['語言設定', 'Language Settings'],
  跟随系统: ['跟隨系統', 'Follow System'], 取消: ['取消', 'Cancel'],
  账本: ['帳本', 'Books'], 资产: ['資產', 'Assets'], 存钱: ['存錢', 'Savings'], 统计: ['統計', 'Reports'],
  账单导入: ['帳單匯入', 'Import Bills'], 账单导出: ['帳單匯出', 'Export Bills'],
  周期管理: ['週期管理', 'Recurring Transactions'], 分期管理: ['分期管理', 'Installments'],
  分类管理: ['分類管理', 'Categories'], 标签管理: ['標籤管理', 'Tags'],
  预算设置: ['預算設定', 'Budget Settings'], 报销功能: ['報銷功能', 'Reimbursements'],
  货币和汇率: ['貨幣和匯率', 'Currencies and Exchange Rates'], 资产设置: ['資產設定', 'Asset Settings'],
  统计设置: ['統計設定', 'Report Settings'], 模板设置: ['範本設定', 'Template Settings'],
  退款设置: ['退款設定', 'Refund Settings'], 多账本功能: ['多帳本功能', 'Multiple Books'],
  存钱功能: ['存錢功能', 'Savings Plans'], 记账位置: ['記帳位置', 'Transaction Location'],
  账单图片: ['帳單圖片', 'Bill Images'], 时间设置: ['時間設定', 'Time Settings'],
  记账地图: ['記帳地圖', 'Transaction Map'], 备份与恢复: ['備份與還原', 'Backup and Restore'],
  个性化:['個人化','Personalization'], 外观: ['外觀', 'Appearance'], 自托管工具: ['自架工具', 'Self-Hosted Tools'],
  账本管理: ['帳本管理', 'Manage Books'], 房贷管理: ['房貸管理', 'Mortgages'],
  迁移历史: ['遷移歷史', 'Migration History'], 此设置暂未开放: ['此設定暫未開放', 'This setting is unavailable'],
  个人信息: ['個人資料', 'Profile'], 登录密码: ['登入密碼', 'Login Password'],
  周期入账: ['週期入帳', 'Recurring Transactions'], 报销管理: ['報銷管理', 'Manage Reimbursements'],
  报销设置: ['報銷設定', 'Reimbursement Settings'], 选择模板: ['選擇範本', 'Choose Template'],
  周期账单: ['週期帳單', 'Recurring Bills'], 收支日历: ['收支日曆', 'Transaction Calendar'],
  侧栏导航: ['側欄導覽', 'Sidebar Navigation'], 主导航: ['主導覽', 'Main Navigation'],
  返回: ['返回', 'Back'], 打开设置: ['開啟設定', 'Open Settings'], 更多: ['更多', 'More'],
  刷新数据: ['重新整理資料', 'Refresh Data'], 周期帮助: ['週期說明', 'Recurring Transaction Help'],
  新增周期: ['新增週期', 'Add Recurring Transaction'], 头像选项: ['頭像選項', 'Profile Picture Options'],
  更换头像: ['更換頭像', 'Change Profile Picture'], 查看个人信息: ['查看個人資料', 'View Profile'],
  保存失败: ['儲存失敗', 'Save failed'], 操作失败: ['操作失敗', 'Operation failed'],
};

export function translate(label: string) {
  if (locale.value === 'zh-Hans') return label;
  return labels[label]?.[locale.value === 'en' ? 1 : 0] ?? label;
}
