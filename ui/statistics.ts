import { computed } from "vue";
import { s } from "./store";

export const charts = {
  category: "分类统计",
  balance: "收支统计",
  claims: "报销统计",
  flow: "流转统计",
  spending: "消费趋势",
  assets: "资产趋势",
  summary: "账单汇总",
};
export type Chart = keyof typeof charts;
export const defaultOrder = Object.keys(charts) as Chart[];
export const statistics = computed(() => s.settings.statistics ?? {});
export const chartOrder = computed<Chart[]>(
  () => statistics.value.order ?? defaultOrder,
);
