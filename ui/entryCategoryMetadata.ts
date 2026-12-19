import reference from "../ledger/expense_categories.json";

export const maskGroups = Object.entries(reference).map(([root, leaves]) => ({
  root,
  paths: [root, ...leaves.map((leaf) => root + "/" + leaf)],
}));
const masks = new Set(maskGroups.flatMap((group) => group.paths));
// Older icon choices persisted a short icon name, independently of the category name.
const aliases = new Map(
  [...masks].map((path) => [path.split("/").at(-1)!, path]),
);
export function maskPath(token: string) {
  if (token.startsWith("mask:")) {
    const path = token.slice(5);
    return masks.has(path) ? path : undefined;
  }
  return Object.hasOwn(categoryIcons, token) ? undefined : aliases.get(token);
}

// Paths use a shared 24 × 24 viewBox and inherit the circle's foreground.
export const categoryIcons: Record<string, string> = {
  投资: "M3 3v18h19 M6 15l5-6 4 3 6-8 M16 4h5v5",
  设置: "M3 6h5m5 0h8 M3 12h11m5 0h2 M3 18h3m5 0h10 M8 4h5v4H8Z M14 10h5v4h-5Z M6 16h5v4H6Z",
  福利: "M3 10h18v4H3Z M5 14v7h14v-7 M12 10v11 M12 10Q2 9 5 4q4-4 7 6 3-10 7-6 3 5-7 6Z",
  工资: "M3 5h18v14H3Z M7 8l5 5 5-5 M8 12h8m-8 3h8m-4-3v5",
  奖金: "M7 3h10v5a5 5 0 0 1-10 0Z M7 5H3q0 6 5 6m9-6h4q0 6-5 6 M12 13v6m-5 2h10",
  公积金: "m2 9 10-7 10 7Z M5 11v7m5-7v7m5-7v7m5-7v7 M2 21h20",
  "automatic:housing-fund": "M3 10 12 3l9 7v11H3Z M9 9l3 4 3-4 M9 13h6m-6 3h6m-3-3v6",
  红包: "M4 3h16v18H4Z M4 6q8 10 16 0 M10 11a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  退税: "M5 8V2h14v19l-3-2-3 2-3-2 M8 5h8 M3 14h9q4 0 4-4 M7 10l-4 4 4 4",
  意外收入: "m12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1Z",
  其他: "M3 5h7l2 3h9v12H3Z",
  社保: "m12 2 8 4v6q0 6-8 10-8-4-8-10V6Z M8 12l3 3 5-6",
  打牌: "m3 7 10-4 6 15-10 4Z M15 3h5v14 M9 12l1-3 3 2-1 3Z",
  利息: "M5 19 19 5 M4 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M14 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  出售: "M3 3h9l10 10-9 9L3 12Z M6 7a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  直播: "M2 6h14v13H2Z M16 11l6-4v11l-6-4Z",
};

export const iconGroups = {
  餐饮: "米饭 面条 鸡蛋 牛奶 饺子 三明治 咖啡 披萨".split(" "),
  财务: "工资 奖金 福利 公积金 红包 退税 投资 意外收入 社保 打牌 利息 出售 其他 直播".split(
    " ",
  ),
};
Object.assign(categoryIcons, {
  米饭: "M3 10h18a9 9 0 0 1-18 0Z M5 10a7 7 0 0 1 14 0 M8 18v2h8v-2",
  面条: "M3 12h18a9 8 0 0 1-18 0Z M6 4l15-1 M6 7l15-1 M9 3v8m3-8v8",
  鸡蛋: "M5 15c0-5 3-12 7-12s7 7 7 12a7 7 0 0 1-14 0Z M9 10l1-2",
  牛奶: "M7 3h10l3 5v13H5V8Z M5 8h15 M14 8v13 M8 16v-4l2 2 2-2v4",
  饺子: "M3 9q8-11 18 1-1 7-8 10Q9 12 3 9Z M6 8q6-4 12 3",
  三明治: "M3 11 12 4l9 7Z M3 14l4 2 4-2 4 2 6-2 M3 18h18v3H3Z",
  咖啡: "M3 8h14v6a7 7 0 0 1-14 0Z M17 9h2a3 3 0 0 1-2 6 M6 4v1m4-3v3 M2 21h17",
  披萨: "M3 19 12 3l9 16q-9 5-18 0Z M5 16q7 4 14 0 M10 12h1m3 2h1m-3-6h1",
});

export const colorfulChoices = {
  朝阳: ["#ffd053", "M2 18h20 M5 16a7 7 0 0 1 14 0Z"],
  青山: ["#60dfa9", "m2 19 7-13 4 7 3-5 6 11Z"],
  星光: ["#cc9aff", "m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z"],
} as const;
