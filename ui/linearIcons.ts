import { appBase } from "./appBase";
import source from "./linearCatalog.json";

type Choice = Readonly<{ label: string; token: string }>;
type Asset = Readonly<{ family: string; url: string }>;
const byToken = new Map<string, Asset>();
const byFamily = new Map<string, readonly Choice[]>();

for (const [family, entries] of Object.entries(source)) {
  const choices = entries.map(([token, label]) => {
    const filename = encodeURIComponent(token.slice("linear:".length)) + ".png";
    byToken.set(token, Object.freeze({ family, url: appBase + "linear-masks/" + filename + "?v=independent-1" }));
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
