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
   ['记账位置', 'locationSettings', 'travel'], ['账单图片', 'billImageSettings', 'camera'], ['时间设置', '', 'clock']],
  [['记账地图', 'billMap', 'grid']],
  [['备份与恢复', 'backup', 'download']],
  [['外观', 'theme', 'settings']],
];
export const settingsGroups = settingsMenuOrder;
