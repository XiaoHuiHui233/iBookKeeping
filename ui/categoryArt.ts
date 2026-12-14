import { appBase } from "./appBase";
import emojiCatalog from "./emojiCatalog.json";

import colorCatalog from "./colorCatalog.json";

const legacyEmojiGroups: Record<string, string> = {
  餐饮: "咖啡☕ 苹果🍎 葡萄🍇 西瓜🍉",
  物品: "礼物🎁 书籍📚 钥匙🔑",
  财务: "钱袋💰 钞票💵 硬币🪙",
  服饰: "衬衫👔 连衣裙👗 帽子🎩",
  交通: "自行车🚲 火车🚆 飞机✈️",
  医疗: "药丸💊 注射器💉 听诊器🩺",
  运动: "足球⚽ 篮球🏀 网球🎾",
  活动: "庆祝🎉 气球🎈 烟花🎆",
  动物: "猫🐱 狗🐶 兔子🐰",
  自然: "植物🌱 鲜花🌷 太阳☀️",
  建筑: "房屋🏠 城堡🏰 学校🏫",
  数码: "手机📱 电脑💻 相机📷",
  办公: "文件📁 铅笔✏️ 剪刀✂️",
  音乐: "吉他🎸 钢琴🎹 小提琴🎻",
  旅行: "行李🧳 帐篷⛺ 沙滩🏖️",
};
const legacyFamilies: Record<string, string> = {
  建筑: "旅行",
  数码: "物品",
  办公: "物品",
  音乐: "活动",
};
const fallbackFamilies = new Map(
  Object.entries(legacyEmojiGroups).flatMap(([family, words]) =>
    words
      .split(" ")
      .map(
        (word) =>
          [
            "emoji:" + word.replace(/^\p{Script=Han}+/u, ""),
            legacyFamilies[family] ?? family,
          ] as const,
      ),
  ),
);
export function fallbackEmojiFamily(token: string) {
  return fallbackFamilies.get(token);
}
export const emojiFamilies = Object.keys(emojiCatalog);
export const familyRoots: Record<string, string> = {
  日常: "日用",
  居家: "住房",
};
export const colorFamilies = Object.keys(colorCatalog);
type Choice = { label: string; token: string };
function choices(catalog: Record<string, string[][]>): Record<string, Choice[]> {
  return Object.fromEntries(Object.entries(catalog).map(([family, items]) => [
    family, items.map(([token, label]) => ({ token, label })),
  ]));
}
const emojiItems = choices(emojiCatalog);
const colorItems = choices(colorCatalog);
export function styledGroups(tab: string) {
  return tab === "Emoji" ? emojiItems : colorItems;
}
const paths = new Map<string, string>();
for (const [style, groups] of [["emoji", emojiItems], ["color", colorItems]] as const) {
  for (const items of Object.values(groups)) {
    for (const { token } of items) {
      const id = token.slice(("art:" + style + ":").length);
      paths.set(token, /^\d+-\d+-\d+$/.test(id)
        ? appBase + style + "-art/" + id + ".png"
        : appBase + "category-art/" + style + "/" + encodeURIComponent(id) + ".png");
    }
  }
}
// Small original food illustrations. Only static geometry is encoded; the
// persisted category and savings tokens stay independent of the renderer.
const gold = "#ffd34d", cream = "#ffe69c", red = "#ff6469", pink = "#ff999b";
const orange = "#ff9558", green = "#00c770", ivory = "#fffae3";
const shape = (fill: string, d: string) => `<path fill="${fill}" d="${d}"/>`;
const line = (d: string) => shape("none", d);
const dot = (fill: string, x: number, y: number, r: number) =>
  `<circle fill="${fill}" cx="${x}" cy="${y}" r="${r}"/>`;
const food: Record<string, string> = {
  米饭: shape("white", "M4 11C6 0 22 0 24 11Z") + shape(red, "M8 19h12q1 7-3 7h-6q-4 0-3-7Z") +
    shape(pink, "M5 10h18q3 0 2 4C22 26 6 26 3 14q-1-4 2-4Z"),
  元宵: shape("#008dff", "M10 20h9v5h-9ZM2 13c0-8 24-8 24 0v3H2Z") +
    dot(gold,14,8,5) + dot(gold,8,14,5) + dot(gold,20,14,5) +
    shape("#30c4ff", "M2 14q12 7 24 0C25 27 3 27 2 14Z"),
  面条: shape(orange,"M8 19h10l-1 5H9Z") + shape(gold,"M3 13h18l-2 7q-1 2-4 2H9q-3 0-4-2ZM3 13c0-2 18-2 18 0s-18 2-18 0Z") +
    shape(cream,"M11 15V5q0-2 2 0v10m0 0V5q0-2 2 0v10m0 0V5q0-2 2 0v9Z") + line("M9 6h16M9 6l16 2"),
  泡面: shape(pink,"M5 12h17l-2 10q-1 4-6 4t-6-4ZM8 5l16-1q3 1 0 2L8 6Z") +
    shape(red,"M5 13c0-4 17-4 17 0s-17 4-17 0Z") + shape(gold,"M5 5h4c-2 2 1 2-1 4s2 3 0 6l-3-1q-2-2 0-4-2-2 0-5Z"),
  鸡蛋: shape(gold,"M10 3c7 0 14 20 0 21S3 3 10 3Z") + shape("white","M18 3c7 0 14 21 0 21S11 3 18 3Z") + dot("#ffbd50",18,16,4.5),
  煎蛋: shape(ivory,"M11 6c4-9 14-2 14 7 0 11-8 12-14 8-3-2-7 4-9 0-2-3 2-5 2-8 0-6 2-8 7-7Z") + shape(gold,"M20 14c0 6-8 6-8 0s8-7 8 0Z"),
  牛奶: shape("#18e4d1","M5 9l4-6h10l4 6v14q0 2-2 2H7q-2 0-2-2Z") +
    shape("#74f1e6","M9 4V2h10v2ZM5 9h11v16H7q-2 0-2-2ZM16 9l3-5") + shape(gold,"M8 17c0-3 6-3 6 0s-6 3-6 0Z"),
  包子: shape(cream,"M3 12Q5 8 9 6q2-5 4-2 2-3 4 0 2-2 4 2C34 19 21 28 8 24 1 22 0 17 3 12Z") + line("M9 9q2-4 4-1 2-4 5-1m-4 2 1-2"),
  饺子: shape(gold,"M3 20q-2-2 0-5-1-4 3-5 1-3 4-3 2-3 5-1 3-2 5 1 4 1 4 4 3 2 2 5 3 4-2 5-10-3-19 0Z") +
    line("M5 17c3-10 16-10 18 1M3 15l3-1m0-4 3 2m1-5 3 3m2-4 1 4m4-3-1 4m5 0-2 3"),
  馒头: shape("#f9edce","M4 20C-1 13 3 9 11 7q9-3 12 2l3 7q0 6-14 7-6 1-8-3Z") + line("M6 21c1-6 17-10 20-5M6 12h1m4-2h1m4-1h1m3 2h1m-12 3h1m4-2h1"),
  饭团: shape(cream,"M9 6c2-3 8-3 10 0l5 9q3 8-5 9H9q-8-1-5-9Z") + shape(green,"M9 24v-5q0-3 3-3h4q3 0 3 3v5Z"),
  三明治: shape("#ffbd50","M4 13 15 3q3-3 8 3l3 4v9q0 2-2 2L6 23q-2 0-2-2Z") + shape(cream,"M4 13 15 3q3-3 8 3l3 4ZM4 16l22-3v5L4 20Z") + shape("#18e4d1","M9 16q1 3 5 1t6 1q2 3 3-4Z"),
  面包: shape(gold,"M3 17 7 12q0-3 5-3 1-3 5-2 2-3 7 0C31 12-3 29 3 17Z") + line("M7 12q3 0 5 2m0-5 5 2m0-4 4 2"),
  汉堡: shape(cream,"M3 13C5 0 22 0 25 13q-1 2-5 1t-6 0-6 0-5-1Z") + shape("#ffba57","M4 15h20v6q0 3-4 3H8q-4 0-4-3Z") +
    shape(red,"M4 18h20v4H4Z") + shape(green,"M5 16h18q4 2 0 3l-3-1q-3 2-6 0-3 2-6 0l-3 1q-4-1 0-3Z") + line("M7 10h.1M11 9h.1M15 7h.1M17 10h.1M20 9h.1"),
  薯条: shape(gold,"M8 15 5 6q0-2 2-1l3 6-2-8q1-2 2-1l3 10V2q1-2 2 0v10l3-9q2-1 2 1l-2 7 3-6q2-1 2 1l-3 9Z") +
    shape(red,"M5 12q1-3 4-1 5 5 10 0 3-2 4 1l-1 10q-1 4-4 4h-8q-3 0-4-4Z") + dot(cream,14,20,3),
  爆米花: shape(cream,"M5 8q-1-4 3-3 1-4 4-2 2-3 4 0 5-2 5 2 3-1 2 4L14 12Z") + shape(red,"M5 8q9 3 18 0l-2 16q-7 3-14 0Z") +
    '<path d="M9 10l1 14m3-14v15m3-15v15m4-15-1 14" stroke="white"/>' + dot(gold,14,17,2.6),
  牛角包: shape(orange,"M10 25C-6 23 7-3 23 4q3 1 3 5-8-3-16 10Z") + line("M4 18l6 1M5 13l8 3M13 4l4 8m2-9v7m4-6v4M9 9h.5M12 7h.3"),
  披萨: shape(gold,"M4 23 10 2q13 4 17 17L14 22q1 4-2 2l-1-2-2 1q1 4-2 1Z") + line("M10 5q9 2 14 14") + dot(green,8,11,3) + dot(orange,16,15,2.7) + dot("#35adff",8,19,1.8),
  胡萝卜: shape(green,"M15 10q-1-5 2-8 3 2 2 6 3-3 6-1 0 4-5 6Z") + shape(orange,"M6 25C2 24 6 3 18 10S13 25 6 25Z") + line("M17 14l3 3m-5 1 2 2"),
  南瓜: shape(orange,"M9 23c-8 4-9-10-3-15q3-2 6 0h4q4-3 7 1c5 6 3 17-4 14Z") + shape("#ffb752","M6 19q1-14 8-9 7-5 8 9 0 7-8 4-8 3-8-4Z") +
    shape(gold,"M11 13c0-6 6-6 6 0v8c0 5-6 5-6 0Z") + line("M14 10q1-8-2-8"),
};
const foodArt = new Map(Object.entries(food).map(([name, body]) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" stroke="#2e1604" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return ["art:color:" + name, "data:image/svg+xml," + encodeURIComponent(svg)];
}));
export function artwork(token: string) {
  const illustration = foodArt.get(token);
  if (illustration) return illustration;
  const path = paths.get(token);
  return path && token.startsWith("art:color:") ? path + "?v=independent-1" : path;
}

// Each illustration has its own silhouette and detail, on a 24-unit canvas.
const illustrations = [
  [
    "餐饮",
    "纸杯蛋糕",
    "#efacb1",
    "M4 12q-3-6 3-7 5-8 10 0 6 1 3 7l-3 9H7Z",
    "M4 12h16m-11 3 1 4m4-4-1 4",
  ],
  [
    "餐饮",
    "冰淇淋",
    "#f3b67d",
    "M5 11a7 7 0 1 1 14 0l-7 12Z",
    "M5 11h14m-10 3 5 3",
  ],
  [
    "餐饮",
    "吐司",
    "#e9b679",
    "M5 10q-5-3 0-6 7-4 14 0 5 3 0 6v11H5Z",
    "M8 18h8",
  ],
  [
    "餐饮",
    "甜甜圈",
    "#e7a9b1",
    "M2 12a10 9 0 1 1 20 0 10 9 0 1 1-20 0Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z",
    "m5-2 2-2m7-2 2 1m1 8 2-1",
  ],
  [
    "日常",
    "雨伞",
    "#eb777e",
    "M2 12a10 10 0 0 1 20 0l-4-1-3 2-3-2-3 2-3-2Z",
    "M12 12v7q0 4-3 2",
  ],
  ["日常", "水杯", "#73cddd", "M4 5h12v12q-6 7-12 0Z", "M16 7h3q5 5-3 7"],
  [
    "财务",
    "零钱",
    "#ffc352",
    "M2 10q9-7 19 0v7q-10 7-19 0Z",
    "M2 11q10 6 19 0",
  ],
  ["财务", "钱包", "#b98457", "M2 6l16-4v4h4v14H2Z", "M16 11h6v5h-6Z"],
  ["居家", "沙发", "#8bc9ac", "M4 12V6q8-3 16 0v6h2v8H2v-8Z", "M5 12v3h14v-3"],
  ["居家", "台灯", "#f6cc77", "M7 3h10l4 11H3Z", "M12 14v6m-6 1h12"],
  [
    "服饰",
    "短袖",
    "#82bce6",
    "m8 3-6 5 3 4 3-2v11h9V10l3 2 3-4-7-5Z",
    "M9 3q3 6 6 0",
  ],
  ["服饰", "手袋", "#ffaf81", "M4 9h16l2 12H2Z", "M8 10V7a4 4 0 0 1 8 0v3"],
  ["美妆", "口红", "#f47385", "M9 13V6l6-4v11Z", "M7 13h10v9H7Z"],
  [
    "美妆",
    "粉盒",
    "#f4b9bd",
    "M3 14a9 6 0 1 1 18 0v3a9 5 0 0 1-18 0Z",
    "M4 14q8 7 16 0",
  ],
  [
    "数码",
    "相机",
    "#99b6ce",
    "M2 7h5l2-3h6l2 3h5v13H2Z",
    "M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z",
  ],
  ["数码", "显示器", "#85cdcd", "M2 3h20v14H2Z", "M12 17v4m-5 0h10"],
  ["办公", "文件夹", "#f4bd69", "M2 4h8l2 3h10v13H2Z", "M3 10h18"],
  ["办公", "笔记本", "#93cbaa", "M5 2h15v20H5Z", "M8 3v18m3-14h6"],
  ["医疗", "药箱", "#eee4ce", "M2 7h20v14H2Z", "M8 7V4h8v3m-4 3v8m-4-4h8"],
  [
    "医疗",
    "胶囊",
    "#f38990",
    "M4 12l8-8a6 6 0 0 1 8 8l-8 8a6 6 0 0 1-8-8Z",
    "m8 8 8 8",
  ],
  ["应用软件", "窗口", "#9ccde0", "M2 4h20v16H2Z", "M2 9h20M5 6h2"],
  ["交通", "公交车", "#f5bd66", "M4 3h16v17H4Z", "M6 6h12v7H6Zm0 11h2m8 0h2"],
  [
    "娱乐",
    "游戏机",
    "#a799df",
    "M5 7h14l3 10q0 5-6 0H8q-6 5-6 0Z",
    "M6 10v5m-2-3h5m6-1h2m1 3h2",
  ],
  ["通讯", "手机", "#80c8cf", "M6 2h12v20H6Z", "M8 5h8v12H8Z"],
  [
    "汽车",
    "轿车",
    "#eb8a73",
    "m2 12 4-7h12l4 7v7H2Z",
    "M4 12h16m-15 4h3m8 0h3",
  ],
  [
    "学习",
    "课本",
    "#87c7ae",
    "M2 4q6-2 10 2 5-4 10-2v15q-6-1-10 2-5-3-10-2Z",
    "M12 6v14",
  ],
  [
    "运动",
    "球拍",
    "#8ec7e6",
    "M9 4q6-5 11 0t-1 11q-6 4-10-1T9 4Z",
    "m9 15-7 7",
  ],
  ["人情", "礼盒", "#eeaf95", "M3 8h18v13H3Z", "M2 8h20v4H2Zm9 0h2v13h-2Z"],
  ["旅行", "行李箱", "#e3b475", "M4 7h16v14H4Z", "M9 7V3h6v4m-7 3v8m8-8v8"],
  ["投资", "走势图", "#8fd1b6", "M2 3h20v17H2Z", "m5 15 4-5 4 2 6-7"],
  [
    "宠物",
    "鱼缸",
    "#8fd5e5",
    "M5 4h14l-2 4q9 10-1 13H8Q0 18 7 8Z",
    "M4 13h16m-12 3 4-2 3 2-3 2Z",
  ],
];
export const drawings = new Map<string, string[]>();
const colorFamilyAliases: Record<string, string> = {
  旅行: "旅游", 学习: "校园", 应用软件: "数码", 投资: "财务",
};
export const legacyColorFamilies = new Map<string, string>();
for (const [group, label, ...drawing] of illustrations) {
  const token = "art:color:" + label;
  legacyColorFamilies.set(token, colorFamilyAliases[group] ?? group);
  drawings.set(token, drawing);
}
