import { appBase } from "./appBase";
import source from "./linearCatalog.json";

type Choice = Readonly<{ label: string; token: string }>;
type Asset = Readonly<{ family: string; url: string }>;
const byToken = new Map<string, Asset>();
const byFamily = new Map<string, readonly Choice[]>();

// Original single-stroke food symbols. The 24-unit design has a 4-unit
// transparent margin to match the optical size of the other catalog masks.
const bowl = "M4 8h16q2 0 2 2a10 9 0 0 1-20 0q0-2 2-2Zm3 10q0 4 3 4h4q3 0 3-4";
const foodLines: Record<string, string> = {
  米饭: bowl + "M4 8c3-8 13-8 16 0M12 5q2 0 3 1",
  元宵: bowl + "M4 8a5 5 0 0 1 10 0m-2-4q6-2 7 4m-2-4 2-3m0 5 3-2",
  面条: "M3 10h18a9 9 0 0 1-18 0Zm6 9q0 3 2 3h2q2 0 2-3M7 4h15M7 6h15M10 10V3m2.5 7V3m2.5 7V3",
  泡面: "M4 10h16l-1 9q-.3 3-3 3H8q-3 0-3-3ZM3 6l18-3M7 9C4 6 10 6 6 2m5 7c-2-3 3-3 0-7m5 7c-2-4 3-4 0-7",
  鸡蛋: "M12 3c8 0 12 18 0 18S4 3 12 3ZM9 9h.4M11 7h.1",
  煎蛋: "M2 13C2 5 11 1 15 4c2 1 0 5 5 9 8 8-17 15-18 1ZM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM12 11q2 0 2 2",
  牛奶: "M3 12 7 4h11l4 8v6q0 3-3 3H6q-3 0-3-3ZM7 4V2h11v2m0 0-4 8H3m11 0v9m-8-3v-4l2.5 2 2.5-2v4",
  包子: "M2 13c0-5 3-5 6-9 1-1 2 1 4 1s3-2 4-1c3 4 6 4 6 9 0 10-20 10-20 0ZM6 12q1-3 4-5m-1 5 2-4m3 4-1-4m6 4q-1-3-4-5",
  饺子: "M3 9Q1 5 5 5q1-3 4-2 3-2 5 1 4-1 4 2 4 0 3 4 2 2 0 4 1 3-2 4 0 5-5 2Q11 12 3 9ZM7 7c8-4 13 4 10 9",
  馒头: "M3 14C0 11 10-1 15 3l6 6C25 13 12 25 9 21ZM9 21C6 17 17 6 21 9M6 13q2-5 7-7",
  饭团: "M9 5q3-4 6 0l7 11q1 4-3 4H5q-4 0-3-4ZM12 9h.4m-3 3h.1m5.9 0h.1M12 15h.2M7 16h.1M17 16h.1",
  三明治: "M3 9 9 5q1-1 3 0l8 3q2 2 0 3H4q-3 0-1-2Zm0 0h16M2 13q2 2 4 1t4 0 4 0 4 0 4-1M4 17h16a1.5 1.5 0 0 1 0 3H4a1.5 1.5 0 0 1 0-3Z",
  面包: "M3 10q-2-6 4-6h10q6 0 4 6v7q0 3-3 3H6q-3 0-3-3ZM12 4q5 1 3 6v7q0 3-3 3M6 9h.1M8 7h.1m0 4h.1",
  汉堡: "M3 8c3-8 15-8 18 0q0 2-2 2H5Q3 10 3 8ZM2 15q2-3 4-1t4 0 4 0 4 0 4 1M3 17h18q0 5-5 5H8q-5 0-5-5Z",
  薯条: "M5 9q-1 0-1 2l1.5 9q.5 2 3 2h7q2.5 0 3-2l1.5-9q0-2-1-2-7 4-14 0ZM6 9V5a1.5 1.5 0 0 1 3 0v5m0-5V3a1.5 1.5 0 0 1 3 0v7m0-4q2-2 3 0V5a1.5 1.5 0 0 1 3 0v4m-3-4v5M15 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  爆米花: "M5 9h14l-1 9q-.3 3-3 3H9q-2.7 0-3-3Zm1 0Q4 6 8 6q-1-4 3-2 1-4 4-1 3-1 3 3 3 0 1 3M9 12l1 8m2 0V9m3 2-1 9",
  牛角包: "M4 16q-4-1 1-6Q8 4 14 3l1 2q4-2 5 1 3 1 2 5l-4-1-4 2-3 2-4 2-3-1Zm0-1q-3 3 1 6l2-5m-2-6 5 4m-4-7 5 6m3-10 1 8m4-5-1 4",
  披萨: "M9 4q3-4 6 0l7 12c3 7-23 7-20 0ZM4 14q8 5 16 0M7 8c6 0 2 7-2 4m9-9q-2 5 4 6m-5 7q1-5 5-2",
  胡萝卜: "M5 22c-4 0 0-19 10-14s-3 14-10 14Zm9-14q-2-5 1-7 3 2 1 7 2-3 5-2 0 3-4 4m-4 4 2 2m0-4 2 2",
  南瓜: "M8 9h8a6.5 6.5 0 0 1 0 13H8A6.5 6.5 0 0 1 8 9ZM12 9c-5 0-5 13 0 13s5-13 0-13Zm0 0q0-6 5-7",
};

function maskUrl(family: string, label: string, token: string) {
  const id = token.slice("linear:".length);
  const path = family === "餐饮" && foodLines[label];
  if (!path) return appBase + "linear-masks/" + encodeURIComponent(id) + ".png?v=independent-1";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" id="mask-${id}" viewBox="-4 -4 32 32"><path fill="none" stroke="black" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" d="${path}"/></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

for (const [family, entries] of Object.entries(source)) {
  const choices = entries.map(([token, label]) => {
    byToken.set(token, Object.freeze({ family, url: maskUrl(family, label, token) }));
    return Object.freeze({ token, label });
  });
  byFamily.set(family, Object.freeze(choices));
}

export const linearFamilies = Object.freeze([...byFamily.keys()]);
const allChoices = Object.freeze([...byFamily.values()].flat());

export function linearChoices(family: string, search = "") {
  return search ? allChoices : byFamily.get(family) ?? [];
}

export function linearIcon(token: string) {
  return byToken.get(token);
}
