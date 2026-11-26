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
  [['外观', 'theme', 'settings']],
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
  外观: ['外觀', 'Appearance'], 自托管工具: ['自架工具', 'Self-Hosted Tools'],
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
