import { s, type Row } from "./store";
import { categoryOperation } from "./categoryCatalog";
import { unassignedEndpoints } from "./transferProjection";

export function postedInstallment(event: Row) {
  const plan = s.installments.find(plan => plan.id === event.plan);
  const term = plan?.rows?.find((row: Row) => row.posted === event.id);
  return { mode: plan?.params?.mode, term };
}

export function eventSystemIcon(event: Row) {
  if (s.settings.categoryCatalog?.[event.book]?.[categoryOperation(event.kind)]?.[event.categoryPath ?? event.category ?? ""]) return;
  if (event.kind === "expense" && s.claims.some(claim => claim.event === event.id)) return "报销支出";
  if (event.kind === "principal" && event.plan) return "分期创建";
  if (event.kind === "installment") {
    const { mode, term } = postedInstallment(event);
    if (term && mode === "bill" && term.interest) return "分期利息";
    if (term && mode === "purchase" && !term.interest) return "分期本金";
  }
  if (event.kind === "principal" && event.mortgage && event.postings?.length === 1) return "增加债务";
  if (event.kind === "transfer" && unassignedEndpoints(event)) return "转账";
  if (["repayment","transfer","principal"].includes(event.kind) && event.postings?.length === 2)
    return ({还款:"削减债务",借入:"借入",借出:"借出",放款:"增加债务",收回借款:"转账"} as Record<string,string>)[event.operationLabel] ?? "转账";
  return ({opening:"账户创建",adjust:"余额调整",refund:"退款入账",receipt:"报销入账"} as Record<string,string>)[event.kind];
}
