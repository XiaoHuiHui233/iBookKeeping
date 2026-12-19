<script lang="ts">
import sources from "./accountLogoSources.json";
import { bank, preset } from "./accountLogoCrops.json";
import presets from "./presetLogoSources.json";
import { accountGroups } from "./accountTemplates";
import { accountSymbols } from "./accountSymbols";
const logos = new Map(sources.map((source) => [source.label, source]));
const sourceNames = new Map<string, string>();
for (const {label, basis} of sources) {
  if (basis?.sourceLabel && !logos.has(basis.sourceLabel)) {
    const prior = sourceNames.get(basis.sourceLabel);
    sourceNames.set(basis.sourceLabel, prior === undefined || prior === label ? label : "");
  }
}
const kinds = new Map(
  accountGroups.flatMap((group) =>
    group.items.map((item) => [item.name, item.kind] as const),
  ),
);
const presetArt = new Map(
  presets.flatMap((source) =>
    source.labels.map((label) => [label, source] as const),
  ),
);
const bankCrops = new Map(Object.entries(bank));
const presetCrops = new Map(Object.entries(preset));
const allCrops = [...bankCrops.values(), ...presetCrops.values()];
const logoById = new Map([...allCrops, ...presets, ...sources].map(item => [item.id, item]));
const bankById = new Map(sources.map(item => [item.id, item]));
const cropIds = new Set(allCrops.map(item => item.id));
</script>
<script setup lang="ts">
import { computed } from "vue";
import { appBase } from "./appBase";
import { accountCreditRowType } from "./assetPreferences";
import { glyphs } from "./iconTokens";
import Icon from "./Icon.vue";
import type { Row } from "./store";

const props = defineProps<{ bank?: string; account?: Row; members?: Row[]; creditRowType?: string }>();
const canonicalBank = (name?: string) => name && (sourceNames.get(name) || name);
const creditBankName = (a?: Row): string | undefined => canonicalBank(a?.accountDisplay?.bank ||
  (a?.importedBadge?.type === "bank" ? a.importedBadge.label : undefined));
const selectedSubtype = computed(() => {
  const a = props.account;
  if (a && kinds.has(a.subtype) && kinds.get(a.subtype) === a.kind)
    return a.subtype as string;
});
const bankName = computed(() => {
  const a = props.account;
  if (props.bank !== undefined) return props.bank;
  if (creditSubtype.value) return creditSubtype.value === "信用卡" ? creditBankName(a) : undefined;
  if (a?.importedBadge && a.accountDisplay?.bank) return a.accountDisplay.bank;
  if (a?.kind === "银行" && a.subtype === "储蓄卡") return a.accountDisplay?.bank;
  if (!selectedSubtype.value && a?.importedBadge?.type === "bank")
    return a.importedBadge.label;
});
const chosen = computed(() => {
  const icon = props.account?.accountDisplay?.icon;
  return typeof icon === "string" && Object.hasOwn(glyphs, icon)
    ? icon
    : undefined;
});
const creditSubtype = computed(() => {
  const a = props.account;
  if (!a || props.bank !== undefined) return;
  return props.creditRowType ?? accountCreditRowType(a);
});
const subtype = computed(() => {
  const a = props.account;
  if (creditSubtype.value) return creditSubtype.value;
  if (selectedSubtype.value) return selectedSubtype.value;
  if (a?.importedBadge?.type === "preset" && kinds.has(a.importedBadge.label))
    return a.importedBadge.label as string;
});
const bankLogo = computed(() => bankName.value && logos.get(bankName.value));
const groupCard = computed(() => creditSubtype.value === "信用卡" && !!props.members?.length);
// A group badge represents all its currencies, not whichever member happens
// to be first. Use a shared issuer only if the strongest evidence is unique.
const groupCardLogo = computed(() => {
  if (!groupCard.value) return;
  const unique = (values: unknown[]) => [...new Set(values.filter((id): id is string => typeof id === "string" && logoById.has(id)))];
  const members = props.members ?? [];
  const explicit = unique(members.map(member => member.presentationLogo));
  if (explicit.length) return explicit.length === 1 ? logoById.get(explicit[0]) : undefined;
  const known = unique(members.map(member => {
    const bank = creditBankName(member);
    return bank && (logos.get(bank) || bankCrops.get(bank))?.id;
  }));
  if (known.length === 1) return logoById.get(known[0]);
});
const presentationLogo = computed(() => {
  if (props.bank !== undefined) return;
  if (groupCard.value) return groupCardLogo.value;
  const explicit = logoById.get(props.account?.presentationLogo);
  if (explicit) return explicit;
  if (bankName.value && (bankLogo.value || bankCrops.has(bankName.value))) return;
  // A confirmed currency group is already one presentation identity. Keep a
  // verified member's binding if it is the only one, never guess between brands.
  const ids = new Set(props.members?.flatMap(member => {
    const id = member.presentationLogo;
    if (logoById.has(id)) return [id];
    return [];
  }));
  if (ids.size === 1) return logoById.get([...ids][0]);
});
const crop = computed(() =>
  bankName.value
    ? bankCrops.get(bankName.value)
    : presetCrops.get(subtype.value || ""),
);
const logo = computed(
  () =>
    !chosen.value &&
    (presentationLogo.value || (!groupCard.value && bankName.value
      ? bankLogo.value || crop.value
      : presetArt.get(subtype.value || "") || (!groupCard.value && crop.value))),
);
const symbolName = computed(() => {
  if (chosen.value || presentationLogo.value || (creditSubtype.value && logo.value)) return;
  if (creditSubtype.value)
    return Object.hasOwn(accountSymbols, creditSubtype.value) ? creditSubtype.value : "其他信用";
  if (bankName.value === "其他银行") return bankName.value;
  if (!bankName.value) return subtype.value;
});
const symbol = computed(() => accountSymbols[symbolName.value || ""]);
const fit = computed(() => {
  const item = presentationLogo.value ? bankById.get(presentationLogo.value.id) : bankLogo.value;
  const fit = item && item.basis?.comparisonFit104px;
  if (fit)
    return {
      transform: `translate(${(fit[1] / 104) * 100}%, ${(fit[2] / 104) * 100}%) scale(${fit[0] / 104})`,
    };
});
</script>

<template>
  <span
    class="account-badge"
    :class="{
      gold: chosen || symbol,
      brand: logo,
      crop: logo && cropIds.has(logo.id),
    }"
    :data-logo="logo ? logo.id : undefined"
    :data-symbol="symbol ? symbolName : undefined"
    :data-user-icon="chosen"
    :title="!logo && !chosen && !symbol ? '暂无已核实标识' : undefined"
    aria-hidden="true"
  >
    <img
      v-if="logo"
      :style="fit"
      :src="appBase + 'account-logos/' + logo.asset"
      alt=""
    />
    <svg v-else-if="symbol" viewBox="0 0 24 24" width="60%" fill="currentColor">
      <path :d="symbol" fill-rule="evenodd" />
    </svg>
    <Icon v-else-if="chosen" :name="chosen" />
    <span v-else class="empty-mark" />
  </span>
</template>

<style scoped>
.account-badge {
  box-sizing: border-box;
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  border: 2px solid light-dark(#dadada, #444);
  background: light-dark(#eee, #333);
  color: light-dark(#666, #aaa);
  overflow: hidden;
}
.account-badge.gold {
  background: #f5c048;
  color: white;
}
.account-badge[data-symbol="现金钱包"],
.account-badge[data-symbol="公积金"],
.account-badge[data-symbol="储蓄卡"] {
  background: #ffbd1d;
}
.account-badge[data-symbol="现金钱包"], .account-badge[data-symbol="公积金"] { border-width: 1px; }
.account-badge[data-symbol="其他银行"] {
  background: #f1c863;
}
.account-badge.brand {
  background: white;
}
.account-badge img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 50%;
}
.account-badge.crop {
  background: light-dark(#dadada, #444);
}
.account-badge.crop img {
  border-radius: 0;
  /* Center the 102px disc at (53, 53) in its 104px source. */
  transform: scale(calc(104 / 102)) translate(-0.961538%, -0.961538%);
}
.empty-mark {
  width: 15px;
  height: 2px;
  background: currentColor;
}
</style>
