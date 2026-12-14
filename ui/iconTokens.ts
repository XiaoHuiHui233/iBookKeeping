// Paths use a common 24 × 24 viewBox and inherit the surrounding text color.
const paths = {
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 2c-6 5-6 15 0 20 6-5 6-15 0-20z M2 12h20 M4 6.5q8 3 16 0 M4 17.5q8-3 16 0',
  ledgerBook: 'M5 2h14a1 1 0 0 1 1 1v18H6a2 2 0 0 1-2-2V4a2 2 0 0 1 1-2z M8 6h8 M8 9h6 M7 14h10v4H7z',
  dockBook: 'M5 1h14q1.6 0 1.6 2v18q0 2-1.8 2H5.2q-1.8 0-1.8-2V3q0-2 1.6-2Z M7 4.5h10v1.2H7Z M7 7.5h6.6v1.2H7Z M8.5 11h7q2 0 2 2v5q0 1.8-2 1.8h-7q-2 0-2-1.8v-5q0-2 2-2Z',
  dockStack: 'M2 6 11 1q1-.55 2 0l9 5q1.4.85 0 1.8l-9 5q-1 .55-2 0l-9-5Q.6 6.85 2 6Z M1.6 10.5 11 15.7q1 .55 2 0l9.4-5.2v2.1L13 17.8q-1 .55-2 0l-9.4-5.2Z M1.6 15.6l9.4 5.2q1 .55 2 0l9.4-5.2v2.1L13 22.9q-1 .55-2 0l-9.4-5.2Z',
  dockDrop: 'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Z M12 6.3C10.6 8.5 8.4 11 8.4 13.7a3.6 3.6 0 0 0 7.2 0c0-2.7-2.2-5.2-3.6-7.4Z',
  dockBars: 'M1 9h4q1.5 0 1.5 1.5v9Q6.5 21 5 21H1q-1.5 0-1.5-1.5v-9Q-.5 9 1 9Z M10 6h4q1.5 0 1.5 1.5v12Q15.5 21 14 21h-4q-1.5 0-1.5-1.5v-12Q8.5 6 10 6Z M19 3h4q1.5 0 1.5 1.5v15Q24.5 21 23 21h-4q-1.5 0-1.5-1.5v-15Q17.5 3 19 3Z',
  railBook: 'M5 1h14q2 0 2 2v18q0 2-2 2H5q-2 0-2-2V3q0-2 2-2Z M5 3h14v18H5Z M7 6h10v1.2H7Z M7 9h6v1.2H7Z M7 11h10v8H7Z',
  railSettings: 'M10 1h4l.8 3 1.7.7 2.8-1.5 2.5 2.6-1.6 2.7.7 1.7 3 .8v3l-3 .8-.7 1.7 1.6 2.7-2.5 2.6-2.8-1.5-1.7.7-.8 3h-4l-.8-3-1.7-.7-2.8 1.5-2.5-2.6 1.6-2.7-.7-1.7-3-.8v-3l3-.8.7-1.7-1.6-2.7 2.5-2.6 2.8 1.5L9.2 4Z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  railRefresh: 'M13 5a8 8 0 1 0 6.8 6M13 2l3 3-3 3',
  assetStack: 'M1 7l11-6 11 6-11 6z M1 11l11 6 11-6v2l-11 6-11-6z M1 16l11 6 11-6v2l-11 6-11-6z',
  savingsDrop: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22z M12 5c-1 3-4 6-4 9a4 4 0 0 0 8 0c0-3-3-6-4-9z',
  eye: 'M1 12q11-15 22 0-11 15-22 0z M8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0', 
  book: 'M3 5q4-2 9 1 5-3 9-1v15q-4-2-9 1-5-3-9-1z M12 6v15',
  layers: 'm12 3 10 5-10 5L2 8z M3 12l9 5 9-5 M3 16l9 5 9-5',
  archive: 'M3 4h18v5H3z M5 9v11h14V9 M9 13h6',
  drop: 'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0c0-5-5-10-7-13z M8 15q0 3 3 4',
  bars: 'M4 21v-8h3v8z M10.5 21V7h3v14z M17 21V3h3v18z',
  more: 'M5 12h.1 M12 12h.1 M19 12h.1',
  user: 'M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0 M3 21a9 9 0 0 1 18 0',
  plus: 'M12 4v16 M4 12h16',
  minus: 'M4 12h16',
  back: 'm15 4-8 8 8 8',
  right: 'm9 5 7 7-7 7',
  refundArrow: 'M10 4 2 11l8 7v-4c5 0 8 1 11 6 0-8-4-12-11-12z',
  down: 'm5 9 7 7 7-7',
  loanIn: 'M12 3v12m-5-4 5 5 5-5M5 17v4h14v-4',
  loanOut: 'M12 16V4m-5 5 5-5 5 5M5 17v4h14v-4',
  up: 'm5 15 7-7 7 7',
  check: 'm4 12 5 5L20 6',
  close: 'm5 5 14 14 M19 5 5 19',
  calendar: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h1 M13 14h1 M8 17h1',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0 M15 15l6 6',
  settings: 'm10 3 4 0 1 3 3-1 2 3-2 3 2 2-1 4-4 0-1 4h-4l-1-4-4 0-1-4 2-2-2-3 2-3 3 1z M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  tag: 'M3 3h9l9 9-9 9-9-9z M7 7h.1',
  food: 'M4 3v5q0 4 3 4t3-4V3 M7 3v18 M19 3q-5 3-5 11h5 M19 3v18',
  shopping: 'M4 8h16l1 13H3z M8 9V7a4 4 0 0 1 8 0v2',
  travel: 'm3 13 7-3V4q2-4 4 0v6l7 3v2l-7-1v4l2 2v1l-4-1-4 1v-1l2-2v-4l-7 1z',
  transit: 'M3 15l2-7h14l2 7v4H3z M4 14h16 M6 19v2 M18 19v2 M6 16h1 M17 16h1',
  home: 'm2 11 10-8 10 8 M5 10v11h14V10 M10 21v-7h4v7',
  health: 'M4 7h16v14H4z M9 7V4h6v3 M12 10v8 M8 14h8',
  entertainment: 'M6 8q6-2 12 0 3 1 4 10 0 4-6-1H8q-6 5-6 1 1-9 4-10z M5 12h5 M7.5 9.5v5 M16 12h.1 M19 14h.1',
  gift: 'M3 9h18v4H3z M5 13v8h14v-8 M12 9v12 M12 9Q2 8 6 4q3-3 6 5 3-8 6-5 4 4-6 5z',
  wallet: 'M20 8V5H5a2 2 0 0 0 0 4h16v12H5q-2 0-2-2V7 M21 13h-6v4h6',
  cash: 'M2 5h20v14H2z M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M5 12h.1 M19 12h.1',
  card: 'M3 5h18v14H3z M3 10h18 M6 15h5',
  bank: 'm2 8 10-6 10 6z M5 11v7 M10 11v7 M14 11v7 M19 11v7 M3 21h18',
  chat: 'M16 8q-1-5-7-5-7 0-7 6 0 3 3 5l-1 3 4-2 M21 17l1 4-4-2q-8 1-8-5 0-5 6-5 7 0 7 5 0 2-2 3',
  mobile: 'M6 2h12v20H6z M10 5h4 M11 19h2',
  briefcase: 'M3 8h18v13H3z M8 8V4h8v4 M3 12q9 5 18 0 M12 13v3',
  transfer: 'M3 7h17l-4-4 M21 17H4l4 4',
  trend: 'm2 17 7-7 5 5 8-10 M16 5h6v6',
  target: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0 M12 12h.1',
  steps: 'M2 20h6v-5h5v-5h5V5h4',
  coins: 'M4 7a8 4 0 1 0 16 0 8 4 0 1 0-16 0 M4 7v10a8 4 0 0 0 16 0V7 M4 12a8 4 0 0 0 16 0',
  pie: 'M10 3a9 9 0 1 0 11 11H10z M14 2v8h8a9 9 0 0 0-8-8z',
  list: 'M4 6h.1 M8 6h13 M4 12h.1 M8 12h13 M4 18h.1 M8 18h13',
  edit: 'm4 15 12-12 5 5L9 20l-6 1z M13 6l5 5',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  bell: 'M4 17q2-2 2-7a6 6 0 0 1 12 0q0 5 2 7z M10 20q2 3 4 0',
  clock: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M12 6v6l4 3',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  receipt: 'M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h6',
  info: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M12 11v6 M12 7h.1',
  upload: 'M12 15V3l-5 5 M12 3l5 5 M4 16v5h16v-5',
  download: 'M12 3v12l-5-5 M12 15l5-5 M4 16v5h16v-5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  paperclip: 'm8 14 7-7a2 2 0 0 1 3 3l-8 8a4 4 0 0 1-6-6l9-9a6 6 0 0 1 8 8L11 21',
} as const;

export const glyphs = {
  ...paths,
  avatar: paths.user,
  next: paths.right,
  expense: paths.food,
  income: 'M12 3v13m-5-5 5 5 5-5 M4 18v3h16v-3',
  flag: 'M5 21V3l14 2-3 4 3 4-14-2',
} as const;

export type IconName = keyof typeof glyphs;
type Rule = readonly [RegExp, IconName];

function match(label: string, rules: readonly Rule[], fallback: IconName): IconName {
  return rules.find(([pattern]) => pattern.test(label))?.[1] ?? fallback;
}

const accountRules: Rule[] = [
  [/微信|wechat/i, 'chat'], [/支付宝|alipay|支付/, 'mobile'], [/现金|cash/i, 'cash'],
  [/信用|借记|储蓄卡|银行卡|credit|debit/i, 'card'], [/银行|bank/i, 'bank'],
  [/投资|证券|基金|股票/, 'trend'], [/借|贷|应收|应付/, 'transfer'], [/存款|储蓄/, 'coins'],
];
const settingRules: Rule[] = [
  [/分类/, 'grid'], [/标签/, 'tag'], [/账户|资产/, 'wallet'], [/账本/, 'book'],
  [/预算/, 'target'], [/密码|安全|隐私/, 'lock'], [/提醒|通知/, 'bell'],
  [/周期|日历/, 'calendar'], [/导出|备份/, 'download'], [/关于|帮助/, 'info'],
];
const planRules: Rule[] = [
  [/52|周/, 'steps'], [/365|天|日/, 'calendar'], [/flexible|自由|随心|灵活/, 'drop'],
  [/fixed|固定|定额|定期/, 'coins'],
];

export const iconForAccount = (label: string) => match(label, accountRules, 'wallet');
export const iconForSetting = (label: string) => match(label, settingRules, 'settings');
export const iconForPlan = (label: string) => match(label, planRules, 'target');
