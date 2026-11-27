import { computed, ref, watchEffect } from "vue";
import { readPreference, writePreference } from './appearance';
import type { IconName } from './iconTokens';

type Entry = [label: string, destination: string, icon: IconName];
// An empty destination keeps a reference row visible without implying it works.
export const settingsMenuOrder: Entry[][] = [
  [['账单导入', 'billImport', 'download'], ['账单导出', 'billExport', 'upload']],
  [['周期管理', 'rules', 'clock'], ['分期管理', 'installments', 'card'],
   ['分类管理', 'categories', 'grid'], ['标签管理', 'taxonomy', 'tag'],
   ['预算设置', 'budget', 'target'], ['报销功能', 'claimSettings', 'receipt'],
   ['货币和汇率', 'currencySettings', 'coins']],
  [['资产设置', 'valuation', 'wallet'], ['统计设置', 'statistics', 'bars'], ['模板设置', 'accountTemplates', 'layers'],
   ['退款设置', 'refundSettings', 'refundArrow'], ['多账本功能', 'multiBookEnabled', 'book'], ['存钱功能', 'savingsEnabled', 'drop'],
   ['记账位置', 'locationSettings', 'travel'], ['账单图片', 'billImageSettings', 'camera'], ['时间设置', 'timeSettings', 'clock']],
  [['记账地图', 'billMap', 'grid']],
  [['备份与恢复', 'backup', 'download']],
  [['外观', 'theme', 'settings'], ['个性化','personalization','settings']],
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
  '主屏幕图标更换': ['主畫面圖示更換', 'Home screen icon'],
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
  '安装或重新安装时，主屏幕图标由浏览器和系统决定。': ['安裝或重新安裝時，主畫面圖示由瀏覽器和系統決定。', 'Your browser and operating system choose the home screen icon when you install or reinstall the app.'],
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
