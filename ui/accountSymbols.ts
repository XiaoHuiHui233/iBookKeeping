// Independent silhouettes for the functional (gold) plates in the type picker.
// Interior cut-outs use the evenodd fill rule.
const wallet =
  "M3 4h16q2 0 2 2v2h-6q-2 0-2 2v4q0 2 2 2h6v2q0 2-2 2H3q-2 0-2-2V6q0-2 2-2Zm13 6h6v4h-6z";
const card =
  "M2 5q0-2 3-2h14q3 0 3 3v2H2zm0 6h20v7q0 2-3 2H5q-3 0-3-2zm12 5v1h5v-1z";
const shield =
  "M12 2q4 3 9 3v7q0 7-9 10-9-3-9-10V5q5 0 9-3Zm-5 9 4 5 7-7-1-1-6 5-3-3z";
const hand =
  "M2 12h7l3 2h4q2 1 0 2h-6l-3-2-1 1 4 3h6l5-3q3-1 2 2l-8 5H8l-6-3zM10 3h8v2h-8zm-2 4h10v2H8z";
const book = "M2 5h20v14H2zm2 3v2h16V8zm2 5v2h6v-2z";
const bars = "M3 5h2v14H3zm4 5h3v9H7zm5-4h3v13h-3zm5-4h3v17h-3z";
const coins =
  "M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0Zm0 4q9 6 18 0v3q-9 6-18 0zm0 6q9 6 18 0v3q-9 6-18 0z";
const heart = "M12 21C8 19 2 14 2 8c0-6 7-8 10-3 4-5 10-3 10 3 0 6-6 11-10 13z";
const bag = "M7 3q2-3 5 0 3-3 5 0l-2 4q6 4 6 10 0 5-9 5t-9-5q0-6 6-10z";
const arrowCard = (incoming: boolean) =>
  book + (incoming ? " M7 15l4-3v2h4v2h-4v2z" : " M17 15l-4-3v2H9v2h4v2z");
export const accountSymbols: Record<string, string> = {
  现金钱包: wallet,
  储蓄卡: card,
  信用卡: card,
  其他银行:
    "M5 3 22 6l-1 5H3l1-7zM2 8h18v2H2zm0 4h18v8H2zm2 5v1h5v-1zm10 0v1h4v-1z",
  其他充值卡: wallet,
  贷款: "M2 8l10-6 10 6v2H2zm2 3h3v7H4zm6 0h3v7h-3zm7 0h3v7h-3zM2 19h20v3H2z",
  公积金: "M1 11 12 2l11 9h-3v10H4V11zm11 6C8.6 15 7 13.6 7 11.7 7 9.5 9.8 8.5 12 10.8 14.2 8.5 17 9.5 17 11.7 17 13.6 15.4 15 12 17z",
  医保卡:
    "M12 2q5 3 9 3v8q0 6-9 9-9-3-9-9V5q4 0 9-3zm0 4a3 3 0 1 0 0 6 3 3 0 1 0 0-6zm-5 7v3q5 4 10 0v-3l-2-1q-3 3-6 0z",
  养老金:
    "M15 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM3 21q1-10 7-12l5 6 4-2v8h-2v-6l-3 3-2-2v5z",
  存折: book,
  其他资产: bag,
  亲情账户: heart,
  其他信用:
    "M12 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zm0 1.6 1.5 3.2 3.5.4-2.5 2.5.6 3.5-3.1-1.7-3.1 1.7.6-3.5L7 8.7l3.5-.4zm-6.2 12 3 1.6-2.2 4.2-1-2.4-2.6.5zm12.4 0 2.8 3.9-2.6-.5-1 2.4-2.2-4.2z",
  公交卡:
    "M5 2h14q2 0 2 4v13h-2v3h-3v-3H8v3H5v-3H3V6q0-4 2-4zm1 4v6h12V6zm0 9v2h3v-2zm9 0v2h3v-2z",
  饭卡: book,
  话费: "M6 1h12q2 0 2 2v18q0 2-2 2H6q-2 0-2-2V3q0-2 2-2zm0 3v14h12V4zm5 16v1h3v-1z",
  会员卡: card,
  加油卡:
    "M3 3h10v18H2v-2h1zm2 2v5h6V5zm10-2 6 5v10q0 3-3 3t-3-3v-5h-2v-2h3q1 0 1 2v5q1 2 2 0V9l-4-4z",
  押金: "M6 19q-8-2-4-9 1-2 4-2 4-9 12-4l2 4q7 5 1 11h-7v-6h3l-5-5-5 5h3v6z",
  股票: "M6 1h2v5h3v12H8v5H6v-5H3V6h3zm-1 7v8h4V8zm11-7h2v4h3v11h-3v5h-2v-5h-3V5h3zm-1 6v7h4V7z",
  基金: bars + " M2 10l6-6 5 3 6-5h-3V0h7v7h-2V4l-8 6-5-3-5 5z",
  黄金: "M8 2h8l2 7H6zm2 2-1 3h6l-1-3zm-8 7h8l2 9H0zm2 2-1 5h6l-1-5zm10-2h8l2 9H12zm2 2-1 5h6l-1-5z",
  保险: shield,
  期货: "M7 6V4q0-3 5-3t5 3v2h4v14H2V6zm2 0h6V4q-3-3-6 0zm3 9a4 4 0 1 0 8 0 4 4 0 1 0-8 0z",
  定期存款:
    "M2 4h16V2l4 3-4 3V6H4v13h16V9h2v12H2zm4 6h2v7H6zm5-2h2v9h-2zm5 4h2v5h-2z",
  其它理财: coins,
  借出: hand,
  借入: "M22 14h-7l-3 2H8q-2-1 0-2h5l3-2-1-1-3 2H8l-5-2q-3-1-2 2l9 6h7l5 2zM7 3h8v2H7zm-1 4h10v2H6z",
  其他应收: arrowCard(true),
  其他应付: arrowCard(false),
};
