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
export function artwork(token: string) {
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
