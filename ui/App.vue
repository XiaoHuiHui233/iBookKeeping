<script setup lang="ts">
import { billModalParent, cycleFocus, isCurrencyReturn } from "./surfaces/dialog";
import CurrencyField from "./CurrencyField.vue";
import SavingForm from "./SavingForm.vue";
import { fmt as currencyAmount } from "./store";
import { archiveCards, archiveKinds, archivePeriods, chineseDate, type ArchiveCard } from "./savingTitles";
import { describe } from "./currencyCatalog";
import {
  accountCreditProfile, accountCreditRowType, accountGroup, accountType, assetCreditGroup, assetCreditGroupKey, currentCreditRow,
  assetLoanView, groupAssetRows, isMultiCurrencyCreditGroup,
  bookAccounts, canPostToAccount, preferences, groups as assetGroups, billVisible, isPersonalLoan,
} from "./assetPreferences";
import { defineAsyncComponent } from "vue";
const BillMap = defineAsyncComponent(() => import("./BillMap.vue").then(module => module.default));
import LocationSettings from "./LocationSettings.vue";
import AssetSettings from "./AssetSettings.vue";
import AnchoredActionMenu from "./surfaces/AnchoredActionMenu.vue";
import { appBase } from "./appBase";
import { appearance as systemAppearance, defaultAppearance } from "./systemAppearance";
import CurrencySettings from "./CurrencySettings.vue";
import StatisticsSettings from "./StatisticsSettings.vue";
import "./template-settings.css";
import TransactionTemplates from "./TransactionTemplates.vue";
import ClaimSettings from "./ClaimSettings.vue";
import RefundSettings from './RefundSettings.vue';
import type { BillModalParent, ChoiceDialogHandle } from "./surfaces/dialog";
import ChoiceDialog from "./surfaces/ChoiceDialog.vue";
import { language, languageNames, selectLanguage, settingsGroups, translate as t } from './settingsMenu';
import Reimbursements from "./Reimbursements.vue";
import { pendingTotal } from "./reimbursement";
import BudgetPage from "./BudgetPage.vue";
import RuleBills from "./RuleBills.vue";
import InstallmentManagement from "./InstallmentManagement.vue";
import RuleList from "./RuleList.vue";
import TagManagement from "./TagManagement.vue";
import RuleEditor from "./RuleEditor.vue";
import "./rules.css";
import DatabaseFiles from "./DatabaseFiles.vue";
import BillFiles from "./BillFiles.vue";
import { iconForPlan } from "./iconTokens";
import { popNumericSheet } from "./useRulePicker";
import { savingSymbol, phoneSavingTitles, usePhoneSavingsWidth } from "./savingTitles";
import { phone, readPreference, tablet, writePreference } from "./appearance";
import MobileAssetGroups from "./MobileAssetGroups.vue";
import HiddenAssetsList from "./HiddenAssetsList.vue";
import ArchivedAccounts from "./ArchivedAccounts.vue";
import AssetGroupToggle from "./AssetGroupToggle.vue";
import { accountOpening, accountPostingOrder } from "./historicalOpening";
import AssetRowContent from "./AssetRowContent.vue";
import AssetRowAmounts from "./AssetRowAmounts.vue";
import type { AssetRowOperation, AssetRowOrders, AssetRowView } from "./useAssetRowGestures";
import LoanManagement from "./LoanManagement.vue";
import AssetAccountDetail from "./AssetAccountDetail.vue";
import AssetCreditGroupDetail from "./AssetCreditGroupDetail.vue";
import { creditGroupRepaymentReceipt, isCreditGroupRepayment, sameCreditGroupMembers,
  type CreditGroupEntry, type CreditGroupPosting, type CreditGroupProjection, type CreditGroupRepaymentFields, type CreditGroupSurface } from "./creditGroupDetail";
import { detailMoney, type BillRepayment } from "./creditDetailSummary";
import { isTopUpAccount } from "./topUpAccount";
import AssetHeadline from "./AssetHeadline.vue";
import AssetAccountActions from "./AssetAccountActions.vue";
import BalanceAdjustmentSheet from "./BalanceAdjustmentSheet.vue";
import { loanAccountOnHome, loanHomeReturn, loanKinds, loanRoute, readLoanRoute, type LoanKind } from "./assetLoans";
import { randomUUID } from "./uuid";
import CategoryManager from "./CategoryManager.vue";
import { paramsCategoryLabel, eventCategoryLabel, categoryOperation } from "./categoryCatalog";
import CategorySymbol from "./CategorySymbol.vue";
import LedgerEventSymbol from "./LedgerEventSymbol.vue";
import LedgerMenu from "./LedgerMenu.vue";
import { bounds, includesType, monthAnchor, moveDate, type Range, type DataType } from "./ledgerRange";
import AppearanceSettings from "./AppearanceSettings.vue";
import { prefs as devicePrefs } from "./deviceAppearance";
import { billFlow, heatLevel } from "./appearanceOptions";
import TimeSettings from "./TimeSettings.vue";
import LedgerRow from "./LedgerRow.vue";
import TransactionTags from "./TransactionTags.vue";
import { catalog as tagCatalog } from "./tagCatalog";
import { computed, provide, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import {
  s,
  profileId,
  timePrefs, locationPreferences,
  usesBookState, hasActiveBookState, multiBookEnabled, savingsEnabled,
  book,
  day,
  month,
  today,
  currency,
  user,
  error,
  api,
  write,
  reload,
  ledgerFmt,
  names,
  acct,
  type Row,
  historicalCurrencies as currencies,
} from "./store";
import Icon from "./Icon.vue";
import "./bottom-tabs.css";
import "./management-phone.css";
import Editor from "./Editor.vue";
import SettingsIdentity from "./SettingsIdentity.vue";
import PersonalProfile from "./PersonalProfile.vue";
import BillDetail from "./BillDetail.vue";
import TransferBenefitSheet, {type TransferBenefit, type TransferBenefitChoice, type TransferBenefitInput} from "./TransferBenefitSheet.vue";
import Reports from "./Reports.vue";
import CategoryReport from "./CategoryReport.vue";
import type { CategoryReportSelection, OpenCategoryRank } from "./categoryReport";
import Mortgages from "./Mortgages.vue";
import SupplementalHistory from "./SupplementalHistory.vue";
import PersonalizationPage from "./PersonalizationPage.vue";
import {usePersonalization} from "./personalization";
import {amountMatches, copyDraft, displayAmount} from "./personalLedger";
import {displayPostingAmount, unassignedEndpoints, unassignedTransferDraft, unassignedTransferRoute} from "./transferProjection";
const {prefs:personal}=usePersonalization(()=>profileId.value);
const tabs = {
    books: "账本",
    assets: "资产",
    savings: "存钱",
    reports: "统计",
  },
  titles: Record<string, string> = {
    ...tabs,
    mortgages: "房贷管理",
    history: "迁移历史",
    settings: "设置",
    profile: "个人信息",
    password: "登录密码",
    taxonomy: "标签管理",
    billImport: "账单导入", billExport: "账单导出", backup: "备份与恢复",
    valuation: "资产设置", theme: "外观", bookSettings: "账本管理",
    rules: "周期入账",
    installments: "分期管理",
    claims: "报销管理",
    claimSettings: "报销设置", currencySettings:"货币和汇率",
    accountTemplates: "模板设置", templateList: "选择模板",
    refundSettings: "退款设置", billImageSettings: "账单图片",
  };

const visibleTabs = computed(() => Object.fromEntries(personal.value.tabOrder.filter(key => key !== "savings" || savingsEnabled.value).map(key=>[key,tabs[key]])));
const featurePending = ref(false);
const featureError = ref("");
function isFeature(key: string) {
  return key === "multiBookEnabled" || key === "savingsEnabled";
}
function featureValue(key: string) {
  return key === "multiBookEnabled" ? multiBookEnabled.value : savingsEnabled.value;
}
async function toggleFeature(key: string) {
  if (featurePending.value) return;
  const owner = profileId.value;
  featurePending.value = true;
  featureError.value = "";
  try { await write("settings", {owner, [key]: !featureValue(key)}); }
  catch (e) { if (profileId.value === owner) featureError.value = e instanceof Error ? e.message : t("保存失败"); }
  finally { featurePending.value = false; }
}
const hostTools = computed(() => [["账本管理", "bookSettings", "book"], ["房贷管理", "mortgages", "bank"], ["迁移历史", "history", "clock"]].filter(([, route]) => route !== "bookSettings" || multiBookEnabled.value || !s.books.length));
function chooseSetting(destination: string) {
  if (isFeature(destination)) void toggleFeature(destination);
  else if (destination === "categories") manageCategories.value = true;
  else nav(destination);
}
const languageDialog = ref<ChoiceDialogHandle>();
const languageChoices = Object.keys(languageNames) as (keyof typeof languageNames)[];
const templateHelp=ref<HTMLDialogElement>();
const ruleHelp=ref<HTMLDialogElement>();
const manageCategories=ref(false);
function routeFromHash() {
  const path = location.hash.slice(1);
  if ((path === "savings" || path.startsWith("savings/archive/")) && !savingsEnabled.value) {
    history.replaceState(null, "", "#books");
    return "books";
  }
  if (path.startsWith("valuation/") && !/^valuation\/(accountOrder|groups|expense|income)$/.test(path)) {
    history.replaceState(history.state, "", "#valuation");
    return "valuation";
  }
  if (path.startsWith("assets/loans") && !readLoanRoute(path)) {
    history.replaceState(null, "", "#assets");
    return "assets";
  }
  return path === "calendar" ? "books" : path || "books";
}
const route = ref(routeFromHash()),
  editorGeneration = ref(0),
  editor = ref(""),
  seed = ref<Row>({}),
  detail = ref<Row>(),
  summary = ref("收支"),
  calendar = ref(location.hash === "#calendar"),
  menu = ref<"ledger" | "context" | false>(false),
  hidden = ref(false),
  showHidden = ref(false),
  ready = ref(false),
  username = ref(""),
  password = ref(""),
  feedback = ref("");
provide("categoryBillDetails", openBillDetail);
provide("categoryBillAction", rowAction);
const categoryPage = shallowRef<{
  selection: CategoryReportSelection; trigger: HTMLButtonElement; token: string;
  book: number; user: string; route: string; scroll: number; returning?: boolean;
}>();
const categoryReceipt = shallowRef<{
  trigger: HTMLButtonElement; token: string; returning?: boolean; after?: (row: Row) => void;
}>();
const categoryBillScope = ref<string>();
const beginCategoryReport: OpenCategoryRank = (id, descendants, event, rank) => {
  if (categoryPage.value || detail.value || editor.value || !user.value || !profileId.value ||
      !["reports", "books"].includes(route.value)) return;
  const [categoryBook, operation, path] = JSON.parse(id) as [number, string, string];
  if (!categoryBook || !s.books.some(row => row.id === categoryBook) ||
      (rank.books.length && !rank.books.includes(categoryBook))) return;
  const { label, metric, start, end, period, currency, convert } = rank;
  const selection = { label, request: {
    owner: profileId.value, date: start, period, currency, convert, ...(period === "custom" ? {start, end} : {}),
    books: [...rank.books], accounts: [...rank.accounts], tags: [...rank.tags],
    category: { book: categoryBook, operation, path, metric, descendants },
  } };
  const trigger = event.currentTarget as HTMLButtonElement;
  const token = randomUUID();
  categoryPage.value = { selection, trigger, token, book: book.value, user: user.value, route: route.value, scroll: window.scrollY };
  history.pushState({ ...history.state, categoryReport: token }, "");
};
function openCategoryBills(scope: string) {
  const origin = categoryPage.value;
  if (!origin || origin.returning || categoryBillScope.value || detail.value || editor.value) return;
  categoryBillScope.value = scope;
  history.pushState({ ...history.state, categoryReportBills: scope }, "");
}
function openCategoryReceipt(row: Row, trigger: HTMLButtonElement) {
  const origin = categoryPage.value;
  if (!origin || origin.returning || categoryReceipt.value || detail.value || editor.value ||
      row.book !== origin.selection.request.category.book || row.currency !== origin.selection.request.currency) return;
  categoryReceipt.value = { trigger, token: origin.token };
  history.pushState({ ...history.state, categoryReportReceipt: true }, "");
  detail.value = row;
}
function finishCategoryReceipt(restore: boolean) {
  const receipt = categoryReceipt.value;
  if (!receipt) return;
  const row = detail.value;
  categoryReceipt.value = undefined;
  detailDialog.value?.close();
  detail.value = undefined;
  if (!restore) return;
  void nextTick(() => {
    if (categoryPage.value?.token !== receipt.token || detail.value || editor.value) return;
    if (receipt.trigger.isConnected) receipt.trigger.focus({ preventScroll: true });
    if (row) receipt.after?.(row);
  });
}
function finishCategoryReport(restore: boolean) {
  const origin = categoryPage.value;
  if (!origin) return;
  if (history.state?.categoryReport === origin.token) {
    const {categoryReport: _page, categoryReportBills: _bills, categoryReportReceipt: _receipt, ...state} = history.state;
    history.replaceState(state, "");
  }
  finishCategoryReceipt(false);
  categoryPage.value = undefined;
  categoryBillScope.value = undefined;
  if (restore) void nextTick(() => {
    if (categoryPage.value || origin.route !== route.value || origin.book !== book.value ||
        origin.user !== user.value || origin.selection.request.owner !== profileId.value) return;
    window.scrollTo(0, origin.scroll);
    const trigger = origin.trigger;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
    else {
      const category = origin.selection.request.category;
      const id = JSON.stringify([category.book, category.operation, category.path]);
      const marker = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-category-rank]")).find(button =>
        button.dataset.categoryRank === id && button.dataset.categoryScope === (category.descendants ? "root" : "exact"));
      (marker ?? assetHeader.value?.querySelector<HTMLButtonElement>("button"))?.focus({ preventScroll: true });
    }
  });
}
function closeCategoryReport() {
  const origin = categoryPage.value;
  if (!origin || origin.returning) return;
  if (categoryReceipt.value) return dismissTransactionDetail();
  if (history.state?.categoryReport === origin.token) {
    origin.returning = true;
    history.back();
  } else finishCategoryReport(true);
}
function syncCategoryReportHistory(event: PopStateEvent) {
  const origin = categoryPage.value;
  if (!origin) return false;
  const sameRoute = origin.route === routeFromHash();
  if (sameRoute && event.state?.categoryReport === origin.token) {
    origin.returning = false;
    categoryBillScope.value = event.state?.categoryReportBills;
    if (!event.state?.categoryReportReceipt) finishCategoryReceipt(true);
  } else finishCategoryReport(sameRoute);
  return sameRoute;
}
watch([route, book, profileId, user], () => finishCategoryReport(false), { flush: "sync" });
const loanKind = ref<LoanKind>();
const loanPage = computed(() => readLoanRoute(route.value));
// Keep the asset home (including expanded groups) mounted under management.
const assetHomeRoute = computed(() => route.value === "assets" || !!loanPage.value);
const accountId = ref<number>(), projectId = ref<number>();
const selectedAccount = computed(() => accounts.value.find(a => a.id === accountId.value && (showHidden.value || a.visible)));
const visiblePlans = computed(() => s.savings.filter(p => !p.archived));
const archiveRoot = computed(() => `savings/archive/${profileId.value}/${book.value}`);
const archivePath = computed(() => route.value.split("/"));
const archiveScope = computed(() => route.value === archiveRoot.value || route.value.startsWith(archiveRoot.value + "/"));
const archivePlans = computed(() => archiveScope.value ? s.savings.filter(p => p.archived && p.parameters?.book === book.value) : []);
const archivePlan = computed(() => archivePath.value.length <= 6 && (archivePath.value.length !== 6 || archivePath.value[5] === "edit")
  ? archivePlans.value.find(p => String(p.id) === archivePath.value[4]) : undefined);
const archiveList = computed(() => archivePath.value.length === 4);
const archiveEdit = computed(() => archivePath.value[5] === "edit");
const archiveDraft = ref<Row>({});
const archiveBusy = ref(false);
const archivePane = ref<HTMLElement>();
const archiveModal = ref<HTMLDialogElement>();
const archiveAction = ref("");
const archiveSelected = ref<ArchiveCard>();
const archiveSlots = computed(() => archivePlan.value ? archiveCards(archivePlan.value) : []);
const unmatchedChecks = computed(() => {
  const matched = new Set(archiveSlots.value.map(slot => slot.check));
  return archivePlan.value?.checks.filter((check: Row) => !matched.has(check)) ?? [];
});
const archiveEvent = computed(() => s.events.find(e => e.id === archiveSelected.value?.check?.event && e.book === book.value));
function archiveMoney(plan:Row, cents:number) {
  return describe(plan.currency).symbol + currencyAmount(cents, plan.currency);
}
function archivePercent(plan:Row) {
  return plan.target > 0 ? 100 * plan.saved / plan.target : 0;
}
function showArchiveAction(action:string, card?:ArchiveCard) {
  archiveAction.value = action;
  archiveSelected.value = card;
  archiveModal.value?.showModal();
}
function enterArchivePlan(plan:Row) {
  history.replaceState({...history.state, archiveScroll:archivePane.value?.scrollTop}, "");
  nav(archiveRoot.value + "/" + plan.id);
}
watch([route, () => archivePlan.value?.id, ready], async () => {
  archiveModal.value?.close();
  archiveSelected.value = undefined;
  const plan = archivePlan.value;
  if (plan && archiveEdit.value) archiveDraft.value = {...plan.parameters, name:plan.name, kind:plan.kind,
    date:plan.start, end:plan.end, currency:plan.currency, target:plan.kind === "flexible" ? plan.parameters.target || plan.target / 100 : plan.target / 100};
  await nextTick();
  if (archivePane.value) archivePane.value.scrollTop = archiveList.value ? history.state?.archiveScroll ?? 0 : 0;
}, {immediate:true});
async function saveArchive() {
  const plan = archivePlan.value;
  if (!plan || archiveBusy.value) return;
  const path = route.value;
  const changes:Row = {};
  const draft = archiveDraft.value;
  if (draft.name !== plan.name) changes.name = draft.name;
  if (draft.icon !== plan.parameters.icon || draft.iconColor !== plan.parameters.iconColor || draft.iconImage !== plan.parameters.iconImage) {
    changes.icon = draft.icon;
    changes.iconColor = draft.iconColor;
  }
  archiveBusy.value = true;
  try {
    if (Object.keys(changes).length) await write("editArchivedSaving", {owner:profileId.value, book:book.value, id:plan.id, changes});
    if (route.value === path) back();
  } catch (e) { error.value = String(e); }
  finally { archiveBusy.value = false; }
}
function accountReceiptVisible(account: Row, event: Row, archived = false) {
  // An explicitly opened archive exposes its complete current-book history.
  if (archived) return true;
  // Opening a hidden account explicitly shows its own postings, not other ledger lists.
  return (account.visible === false || billVisible(event)) && receiptTypeVisible(event);
}
function accountFlows(account: Row, archived = false) {
  let balance = account.balance;
  const groups: Record<string, {event: Row, delta: number, balance: number}[]> = {};
  const own = s.events.filter(e => e.book===book.value && e.postings.some(([id]: number[]) => id === account.id));
  const events = accountPostingOrder(own, accountOpening(s.historicalAccountOpenings, book.value, account.id));
  for (const event of events) {
    const delta = event.postings.reduce((sum: number, [id, amount]: number[]) => sum + (id === account.id ? amount : 0), 0);
    if (accountReceiptVisible(account, event, archived))
      (groups[bounds(event.date,"按月查看",timePrefs.value)[0].slice(0,7)] ||= []).push({event,delta,balance});
    balance -= delta;
  }
  return groups;
}
watch([user, currency], () => {
  accountId.value = undefined;
  projectId.value = undefined;
});
const monthList = ref(false);

const home = computed(() => tablet.value && route.value === "books" && !calendar.value && !monthList.value);
const settingsSplit = computed(() => tablet.value && ["rules","settings"].includes(route.value));
const hasAvatar = ref(false), avatarRevision = ref(0);
const displayName = ref("");
watch(profileId, id => { displayName.value = readPreference("display-name:" + id) || ""; });
function rename(name: string) {
  displayName.value = name;
  writePreference("display-name:" + profileId.value, name);
}
const avatarUrl = computed(() => hasAvatar.value
  ? appBase + "api/v1/profile/avatar?owner=" + profileId.value + "&v=" + avatarRevision.value
  : "");
function setAvatar(present: boolean) {
  hasAvatar.value = present;
  avatarRevision.value++;
}
const assetDisplayDay = ref(today());
function setAccount(data: Row) {
  systemAppearance.value = data.systemAppearance ?? defaultAppearance();
  profileId.value = data.profileId;
  setAvatar(data.hasAvatar);
  user.value = data.user;
}
async function refreshVisible() {
  if (!user.value || document.visibilityState !== "visible") return;
  assetDisplayDay.value = today();
  const owner = profileId.value;
  const priorAppearance = systemAppearance.value;
  try {
    const session = await api("session");
    if (!user.value || owner !== profileId.value) return;
    if (session.profileId !== owner) {
      if (editor.value === "correct") return;
      location.reload();
      return;
    }
    if (session.systemAppearance && priorAppearance === systemAppearance.value)
      systemAppearance.value = session.systemAppearance;
    if (session.hasAvatar !== hasAvatar.value) setAvatar(session.hasAvatar);
    await reload(true);
  } catch (e) {
    error.value = String(e);
  }
}
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void refreshVisible();
});
document.addEventListener("visibilitychange", refreshVisible);
window.setInterval(refreshVisible, 30000);
function nav(k: string) {
  if (k === "savings" && !savingsEnabled.value) k = "books";
  if (k === "settings" && route.value === k) return;
  if (k in tabs && k !== route.value) {
    if (!personal.value.retainSearchFilters) keyword.value = "";
    monthList.value = false;
    accountId.value = undefined;
    projectId.value = undefined;
  }
  history.pushState({ from: route.value }, "", "#" + k);
  calendar.value = false;
  window.scrollTo(0, 0);
  route.value = k;
  menu.value = false;
  detail.value = undefined;
  editor.value = "";
}
function openCalendar() {
  history.pushState({ from: "books" }, "", "#calendar");
  if (!personal.value.retainSearchFilters) keyword.value = "";
  calendar.value = true;
  window.scrollTo(0, 0);
}
function syncLocation(event?: Event) {
  if (event instanceof PopStateEvent && popNumericSheet(event)) return;
  if (isCurrencyReturn(event)) return;
  // A same-route Back from a nested rule picker belongs to the picker, not its draft.
  if (event instanceof PopStateEvent && ["rule", "editRule"].includes(editor.value)
      && route.value === routeFromHash() && document.querySelector(".rule-editor dialog[open]")) return;
  if (event instanceof PopStateEvent && syncBillHistory(event)) return;
  if (event instanceof PopStateEvent && syncCategoryReportHistory(event)) return;
  if (event instanceof PopStateEvent && syncAccountTransactionHistory(event)) return;
  if (event instanceof PopStateEvent && syncCreditGroupHistory(event)) return;
  if (event instanceof PopStateEvent && syncHiddenAssetsHistory(event)) return;
  if (event instanceof PopStateEvent && syncPhoneAssetOverlayHistory(event)) return;
  if (event?.type === "popstate" && ["account", "editAccount"].includes(editor.value)
      && route.value === routeFromHash()) return;
  calendar.value = location.hash === "#calendar";
  route.value = routeFromHash();
  menu.value = false;
  editor.value = "";
  detail.value = undefined;
}
window.addEventListener("hashchange", syncLocation);
window.addEventListener("popstate", syncLocation);
watch(savingsEnabled, enabled => {
  if (!enabled && (route.value === "savings" || route.value.startsWith("savings/archive/"))) syncLocation();
});
const bookReset = ref(0);
watch(book, (_, previous) => {
  if (previous && !multiBookEnabled.value) {
    bookReset.value++;
    editor.value = "";
    detail.value = undefined;
    seed.value = {};
    deletion.value = undefined;
    manageCategories.value = false;
    accountId.value = undefined;
    projectId.value = undefined;
    menu.value = false;
  }
});
function open(k: string, data: Row = {}) {
  if (k === "editAccount" && accountCreditProfile(data) === "revolving") {
    const facts = currentCreditRow(data, assetDisplayDay.value, credit.value?.[data.id]);
    if (facts) data = {...data, readCreditSchedule:facts.schedule, readCreditLimit:facts.limit};
  }
  editorGeneration.value++;
  editor.value = k;
  seed.value = data;
  error.value = "";
  menu.value = false;
}
const ruleBillsPage = computed(() => /^rule-bills\/\d+$/.test(route.value));
const billsRule = computed(() => s.rules.find(r => r.id === Number(route.value.split("/")[1])));
const openRow = ref<number>();
function closeOutside(e: Event) {
  if ((e.target as Element).closest(".swipe-row")?.getAttribute("data-event-id") !== String(openRow.value))
    openRow.value = undefined;
}
document.addEventListener("pointerdown", closeOutside, true);
document.addEventListener("focusin", closeOutside, true);
const deleteDialog = ref<HTMLDialogElement>();
const deletion = ref<{ book:number; id: number; version: number; owner: number; key: string; date: string }>();
const deletingReceipt = ref(false);
const deletingTransferBenefit = ref<TransferBenefit["mode"]>();
const deleting = ref(false), deleteError = ref("");
async function confirmDeletion() {
  const request = deletion.value;
  if (!request || deleting.value) return;
  const { key, ...data } = request;
  deleting.value = true;
  deleteError.value = "";
  try {
    await write("deleteEntry", data, key);
    if (deletion.value === request) {
      if (billDeletion.value) endBillDeletion(true);
      else closeDeletion(false);
    } else if (profileId.value === data.owner && detail.value?.book === data.book && detail.value?.id === data.id &&
        !s.events.some(e => e.book === data.book && e.id === data.id)) dismissUnavailableBill();
  } catch (e) {
    if (deletion.value === request) deleteError.value = String(e);
  } finally {
    deleting.value = false;
  }
}
function closeDeletion(restore = true) {
  const layer = billDeletion.value;
  billDeletion.value = undefined;
  if (layer && history.state?.billDelete === layer.key) {
    const {billDelete: _delete, ...state} = history.state;
    history.replaceState(state, "");
  }
  deleteDialog.value?.close();
  deletion.value = undefined;
  deletingTransferBenefit.value = undefined;
  if (restore && layer?.trigger.isConnected) void nextTick(() => layer.trigger.focus({preventScroll: true}));
}
function endBillDeletion(committed = false) {
  const layer = billDeletion.value;
  if (layer?.returning) return;
  if (layer && history.state?.billDelete === layer.key) {
    layer.returning = true;
    layer.committed = committed;
    history.back();
  } else {
    closeDeletion(!committed);
    if (committed && detail.value?.id === layer?.id) dismissTransactionDetail();
  }
}
watch([book,profileId,user],()=>{
  const benefit = transferBenefitEditor.value;
  // Retire the old receipt and drawer together when they still own the top
  // two history entries. Never replay an old-book draft or leave its Back stop.
  if (benefit && !benefit.returning && benefit.path === location.hash &&
      history.state?.billTransferBenefit === benefit.key && isSameBillReceipt(history.state)) {
    benefit.returning = true;
    dismissUnavailableBill();
  }
  if (billDeletion.value) closeDeletion(false);
  detail.value=undefined;
  if(seed.value.copied || ["account","editAccount","editCreditGroup"].includes(editor.value)){editor.value="";seed.value={};editorGeneration.value++}
},{flush:"sync"});
function draftFor(row:Row){
  if (!user.value || !profileId.value || !visibleReceipt(row) || isCreditGroupRepayment(row) ||
      (row.owner != null && row.owner !== profileId.value)) return;
  return copyDraft(row,book.value,bookAccounts(book.value,true),personal.value);
}
function correctionSeed(row: Row) {
  const amount = row.gross ?? (row.kind === "income" ? row.income : -(row.postings[0]?.[1] ?? row.income - row.expense));
  return {
    original: row, id: row.id, book: row.book, owner: profileId.value, operation: row.kind, version: row.version ?? 1,
    date: row.date, time: row.time ?? "00:00", timezone: row.timezone ?? "Asia/Shanghai", currency: row.currency,
    category: row.categoryPath ?? row.category, tags: [...(row.tags ?? [])],
    excludeBudget: !!row.excludeBudget, excludeStats: !!row.excludeStats, note: row.note, location: row.location,
    account: row.postings[0]?.[0] ?? null, to: row.postings[1]?.[0],
    amount: String(amount / 100), received: String((row.postings[1]?.[1] || 0) / 100),
    discount: String((row.discount || 0) / 100), fee: String((row.fee || 0) / 100), ...unassignedTransferDraft(row),
  };
}
function refundSeed(row: Row) {
  const refunded = s.events.reduce((sum, e) => sum + (e.original === row.id ? e.refunded || 0 : 0), 0);
  const eligible = bookAccounts(row.book,true).filter(a => a.currency === row.currency);
  return { owner: profileId.value, original: row, event: row.id, book: row.book, currency: row.currency,
    amount: ((row.expense - refunded) / 100).toFixed(2),
    account: (eligible.find(a => a.id === row.postings[0]?.[0]) ?? eligible[0])?.id,
    date: today() < row.date ? row.date : today() };
}
function rowAction(action: "refund" | "correct" | "deleteEntry", row: Row) {
  if (isTransferBenefitIncome(row) || (isCreditGroupRepayment(row) && action !== "deleteEntry")) return;
  if ((accountTransaction.value || categoryReceipt.value) && detail.value === row) {
    if (archiveTransactionReadOnly.value) return;
    dismissTransactionDetail(current => rowAction(action, current));
    return;
  }
  if (openRow.value === row.id)
    document.querySelector<HTMLButtonElement>(`.swipe-row[data-event-id="${row.id}"] .row`)?.focus();
  openRow.value = undefined;
  const owner = profileId.value;
  if (action === "deleteEntry") {
    if (row.canDelete) {
      deletingReceipt.value = row.kind === "receipt" || row.isReimbursementReceipt === true;
      deletingTransferBenefit.value = row.kind === "transfer" ? row.transferBenefit?.mode : undefined;
      deletion.value = { book:row.book, id: row.id, version: row.version || 1, owner, key: randomUUID(), date: today() };
      deleteError.value = "";
      detail.value = undefined;
      nextTick(() => deleteDialog.value?.showModal());
    }
    return;
  }
  if (action === "correct" && row.canEdit) open(action, correctionSeed(row));
  else if (action === "refund" && row.canRefund) open(action, refundSeed(row));
  detail.value = undefined;
}
async function run(fn: () => Promise<any>) {
  error.value = "";
  feedback.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = String(e);
  }
}
onMounted(() =>
  run(async () => {
    setAccount(await api("session"));
    if (user.value) await reload();
    ready.value = true;
  }),
);
async function login() {
  await run(async () => {
    const session = await api("login", { username: username.value, password: password.value });
    ready.value = false;
    try {
      setAccount(session);
      password.value = "";
      await reload();
    } catch (e) {
      user.value = "";
      throw e;
    } finally {
      ready.value = true;
    }
  });
}
const list = ref<Row[]>([]),
  summaryData = ref<Row>({}),
  after = ref<number | null>(null),
  loadingMonth = ref(false);
const keyword = ref("");
const receiptDialog = ref<HTMLDialogElement>();
const searchField = ref<HTMLInputElement>();
const query = computed(() => keyword.value.trim().toLowerCase());
const searchLimit = ref(50);
let normalScroll = 0;
watch(editor, (current, previous) => {
  if (!current && previous === "correct") void refreshVisible();
});

watch([()=>usesBookState(route.value),book], ([scoped,id],[previous,oldId]) => {
  if (user.value && ready.value && id && (scoped!==previous || scoped && id!==oldId)) {
    accountId.value=undefined;
    loanKind.value=undefined;
    void reload(true,profileId.value).catch(e=>{error.value=String(e)});
  }
});
watch([query, route, book, month, currency, day, calendar, profileId], () => { openRow.value = undefined; });
watch(query, (value, previous) => {
  searchLimit.value = 50;
  if (value && !previous) normalScroll = window.scrollY;
  if (!value && route.value === "books" && !calendar.value && user.value)
    nextTick(() => window.scrollTo(0, normalScroll));
});
function clearSearch() {
  keyword.value = "";
  searchField.value?.focus({ preventScroll: true });
}
function visibleReceipt(event:Row) {
  return billVisible(event) && receiptTypeVisible(event);
}
function receiptTypeVisible(event:Row) {
  if (event.kind === "receipt" || event.isReimbursementReceipt === true) return s.settings.showReceipts !== false;
  return event.kind !== "refund" || s.settings.showRefundReceipts !== false;
}
const mapEvents = computed(() => s.events.filter(e => e.book === book.value && visibleReceipt(e)));
const searchableEvents = computed(() => {
  const accounts = new Map(s.accounts.map(a => [a.id, a.name]));
  return s.events.filter(e => e.book === book.value && visibleReceipt(e)).map(event => {
    const transfer = ["transfer", "repayment"].includes(event.kind);
    const fields = [event.note, event.operationLabel || names[event.kind],
      !transfer && !event.operationLabel && eventCategoryLabel(event),
      ...event.tags, ...event.postings.map(([id]: [number, number]) => accounts.get(id))];
    return { event, fields: fields.filter(Boolean).map(value => value.toLowerCase()) };
  }).sort((a, b) => b.event.date.localeCompare(a.event.date)
    || (b.event.time || "00:00").localeCompare(a.event.time || "00:00")
    || b.event.id - a.event.id);
});
const matches = computed(() => searchableEvents.value.filter(row =>
  row.fields.some(field => field.includes(query.value)) || amountMatches(displayPostingAmount(row.event),query.value,personal.value.fuzzyAmount)));
const dayCaption = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric", day: "numeric", weekday: "long",
});
const heroMoney = (cents: number) => displayAmount(cents, personal.value, currency.value);
const collapsedDays = ref(new Set<string>());
watch([user, profileId, book, month, currency], () => {
  ++monthRequest;
  collapsedDays.value.clear();
  list.value = [];
  summaryData.value = {};
  after.value = null;
  loadingMonth.value = false;
}, { flush: "sync" });
function toggleDay(date: string) {
  if (collapsedDays.value.has(date)) collapsedDays.value.delete(date);
  else collapsedDays.value.add(date);
}
const range = ref<Range>("按月查看"), dataType = ref<DataType>("显示全部");
const searchMemory=new Map<string,{query:string,range:Range,type:DataType}>();
watch([user,profileId,book], ([u,id,b],[prev,oldId,oldBook])=>{
  const prior=JSON.stringify([prev,oldId,oldBook]);
  if(u===prev && id===oldId && personal.value.retainSearchFilters)
    searchMemory.set(prior,{query:keyword.value,range:range.value,type:dataType.value});
  if(u!==prev || id!==oldId) searchMemory.clear();
  const saved=personal.value.retainSearchFilters && searchMemory.get(JSON.stringify([u,id,b]));
  keyword.value=saved?saved.query:"";range.value=saved?saved.range:"按月查看";dataType.value=saved?saved.type:"显示全部";
},{flush:'sync'});
watch(()=>personal.value.retainSearchFilters,(on)=>{if(!on){searchMemory.clear();keyword.value="";range.value="按月查看";dataType.value="显示全部"}});
const ledgerPage = computed(() => route.value === "books" && !calendar.value);
const filteredLedger = computed(() => ledgerPage.value && (!tablet.value || range.value !== "按月查看" || dataType.value !== "显示全部"));
function showFilteredLedger() {
  if (tablet.value) monthList.value = true;
}
const anchorDate = computed(() => !month.value || day.value.startsWith(month.value + "-") ? day.value : month.value + "-01");
const interval = computed(() => bounds(range.value === "按月查看" ? monthAnchor(month.value, timePrefs.value.monthStart) : anchorDate.value, range.value, timePrefs.value));
const receiptDate = computed(() => range.value === "按月查看" &&
  (anchorDate.value < interval.value[0] || anchorDate.value > interval.value[1]) ? interval.value[0] : anchorDate.value);
const scopedEvents = computed(() => s.events.filter(e => e.book === book.value && e.currency === currency.value && billVisible(e)));
const periodEvents = computed(() => {
  const [start, end] = interval.value;
  return scopedEvents.value.filter(event =>
    event.date >= start && event.date <= end && includesType(event, dataType.value));
});
const rangeRows = computed(() => periodEvents.value
  .filter(visibleReceipt)
  .sort((a,b) => b.date.localeCompare(a.date)
    || (b.time || "00:00").localeCompare(a.time || "00:00") || b.id - a.id));
const rangeLimit = ref(50);
watch([range, dataType, day, month, book, currency], () => { rangeLimit.value = 50; openRow.value = undefined; collapsedDays.value.clear(); });
const visibleRows = computed(() => filteredLedger.value ? rangeRows.value.slice(0, rangeLimit.value) : list.value);
const dates = computed(() => [...new Set(visibleRows.value.map(e => e.date))]);
const rangeDays = computed(() => {
  const days: Record<string, {expense:number, income:number}> = {};
  for (const e of periodEvents.value) {
    const d = days[e.date] ||= {expense:0, income:0};
    if (!e.excludeStats) { d.expense += e.expense; d.income += e.income; }
  }
  return days;
});
const displayedDays = computed(() => filteredLedger.value ? rangeDays.value : summaryData.value.days);
const expense = computed(() => filteredLedger.value ? Object.values(rangeDays.value).reduce((sum,d)=>sum+d.expense,0) : summaryData.value.expense || 0),
  income = computed(() => filteredLedger.value ? Object.values(rangeDays.value).reduce((sum,d)=>sum+d.income,0) : summaryData.value.income || 0),
  budget = computed(() => summaryData.value.budget),
  pending = computed(() => {
    const events = new Map(s.events.filter(e => e.book === book.value && e.currency === currency.value).map(e => [e.id, e]));
    const rows = s.claims.flatMap(c => {
      const e = events.get(c.event);
      return e ? [{ book: e.book, currency: e.currency, date: e.date, remaining: c.remaining,
        status: c.status ?? (c.remaining > 0 ? "pending" : "settled") }] : [];
    });
    return pendingTotal(rows, book.value, currency.value, interval.value, s.settings.allClaims);
  }),
  received = computed(() => summaryData.value.received || 0);
let monthRequest = 0;
async function fetchMonth(more = false) {
  const request = ++monthRequest;
  if (!book.value || route.value !== "books") return;
  const query = new URLSearchParams({
    month: month.value,
    currency: currency.value,
  });
  if (calendar.value || home.value) query.set("day", day.value);
  if (more && after.value) query.set("after", String(after.value));
  if (!more) { list.value = []; summaryData.value = {}; after.value = null; }
  loadingMonth.value = true;
  try {
    const data = await api("books/" + book.value + "/month?" + query);
    if (request !== monthRequest) return;
    list.value = more ? [...list.value, ...data.rows] : data.rows;
    summaryData.value = data;
    after.value = data.after;
  } catch (e) {
    if (request === monthRequest) error.value = String(e);
  } finally {
    if (request === monthRequest) loadingMonth.value = false;
  }
}
watch([() => s.events, route, book, month, currency, calendar, home, day, () => timePrefs.value.monthStart], () =>
  fetchMonth(),
);
const credit = ref<Row>({}),
  valuation = ref<Row>(),
  valuationFailed = ref(false);
const assetSummaryRoute = computed(() => assetHomeRoute.value ? "assets" : route.value === "books" ? "books" : "");
watch([() => s.events, month, assetDisplayDay, assetSummaryRoute, currency, user, profileId, book, hasActiveBookState], async (_, __, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  valuation.value = undefined;
  credit.value = {};
  valuationFailed.value = false;
  if (!user.value || !assetSummaryRoute.value || !book.value) return;
  if (assetHomeRoute.value && !hasActiveBookState.value) return;
  error.value = "";
  feedback.value = "";
  try {
    const [result, limits] = await Promise.all([
      api("assetSummary", { currency: currency.value, book:book.value,owner:profileId.value }),
      api("credit", { month: month.value, book: book.value, owner: profileId.value, asOf: assetDisplayDay.value }),
    ]);
    if (!current) return;
    valuation.value = result;
    credit.value = limits;
  } catch (e) {
    if (current) {
      valuationFailed.value = true;
      error.value = String(e);
    }
  }
});
const prefs = computed(()=>preferences(book.value));
const accounts = computed(() => bookAccounts(book.value)),
  included = computed(() => accounts.value.filter((a) => a.included && a.currency===currency.value).map((a):Row=>({...a,balance:valuation.value?.balances?.[a.id] ?? 0}))),
  nativeTotals = computed(() => valuation.value?.native);
const budgetEnabled = computed(() => s.settings.budgetConfig?.[book.value]?.enabled ?? (summaryData.value.budget != null || Object.keys(s.settings.budgets || {}).some(key => key.startsWith(book.value + "/"))));
const homeMetrics = computed(() => [
  { label:"总支出", icon:"receipt", value:summaryData.value.expense, rows:[["收入",income.value],["结余",income.value-expense.value]] },
  { label:"剩余预算", icon:"target", value:budget.value == null ? null : budget.value-summaryData.value.budgetExpense, rows:[["总预算",budget.value],["剩余日均",budget.value!=null && daysLeft.value ? (budget.value-summaryData.value.budgetExpense)/daysLeft.value : null]] },
  { label:"待报销", icon:"wallet", value:summaryData.value.pending, rows:[["已报销",summaryData.value.allocated],["报销入账",received.value]] },
  { label:"净资产", icon:"layers", value:nativeTotals.value?.net, rows:[["总资产",nativeTotals.value?.assets],["总负债",nativeTotals.value?.debt]] },
].filter(item => (item.label !== "剩余预算" || budgetEnabled.value) && (item.label !== "待报销" || s.settings.claims)));
const lastDay = computed(() =>
  new Date(
    Number(month.value.slice(0, 4)),
    Number(month.value.slice(5)),
    0,
  ).getDate(),
);
const daysLeft = computed(() =>
  month.value < today().slice(0, 7)
    ? 0
    : lastDay.value -
      (month.value === today().slice(0, 7) ? Number(today().slice(-2)) - 1 : 0),
);
function planned(p: Row) {
  const spec = p.parameters,
    initial = Math.round(Number(spec.initial || 0) * 100);
  if (today() < p.start) return initial;
  if (today() >= p.end) return p.target;
  const elapsed = (Date.parse(today()) - Date.parse(p.start)) / 86400000;
  if (p.kind === "flexible")
    return Math.round(
      initial +
        ((p.target - initial) * elapsed) /
          ((Date.parse(p.end) - Date.parse(p.start)) / 86400000),
    );
  const unit = Math.round(Number(spec.amount) * 100),
    period =
      p.kind === "52-week"
        ? "week"
        : p.kind === "365-day"
          ? "day"
          : spec.period;
  let periods = Math.floor(elapsed / (period === "week" ? 7 : 1)) + 1;
  if (period === "month" || period === "year") {
    const start = new Date(p.start),
      now = new Date(today());
    periods =
      (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      now.getUTCMonth() -
      start.getUTCMonth() +
      1;
    const last = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
    ).getUTCDate();
    if (now.getUTCDate() < Math.min(start.getUTCDate(), last)) periods--;
    if (period === "year") periods = Math.floor((periods - 1) / 12) + 1;
  }
  return Math.min(
    p.target,
    initial +
      unit * periods + (p.kind === "fixed" ? 0 : Math.round(Number(spec.increment ?? spec.amount) * 100) * periods * (periods - 1) / 2),
  );
}
const assetPanel = ref<"groups" | "archive" | "">("");
const phoneAssetHome = computed(() => phone.value && assetHomeRoute.value && !assetPanel.value);
const phoneAssetDetail = computed(() => phoneAssetHome.value && !!selectedAccount.value);
function enterLoanManagement(kind: LoanKind) {
  if (!phoneAssetHome.value) {
    loanKind.value = loanKind.value === kind ? undefined : kind;
    return;
  }
  history.replaceState({ ...history.state, loanHome: {
    kind, scroll: window.scrollY, owner: profileId.value, book: book.value,
  } }, "");
  nav(loanRoute(kind));
}
function navigateLoan(path: string, replace = false) {
  if (!replace) nav(path);
  else {
    history.replaceState(history.state, "", "#" + path);
    route.value = path;
  }
}
function saveLoanPreferences(changes: Row) {
  if (!hasActiveBookState.value) return Promise.reject(new Error("账本尚未就绪"));
  return write("assetPreferences", { owner: profileId.value, book: book.value, changes });
}
const assetEye = ref<HTMLButtonElement>();
const hiddenAssetsDialog = ref<HTMLDialogElement>();
const hiddenAssetsOpen = ref(false);
const hiddenAssetsScrolled = ref(false);
const hiddenAssetsBack = ref<HTMLButtonElement>();
const phoneAssetMore = ref<HTMLButtonElement>();
const hiddenAssetsMore = ref<HTMLButtonElement>();
const hiddenQuickFocus = ref<HTMLButtonElement>();
const assetActionPanel = ref<InstanceType<typeof AssetAccountActions>>();
const hiddenAssetDetail = ref<InstanceType<typeof AssetAccountDetail>>();
const hiddenAssetId = ref<number>();
const hiddenScope = computed(() => user.value && hasActiveBookState.value ? `${profileId.value}/${book.value}` : "");
const hiddenAccount = computed(() => hiddenAssetsOpen.value && hiddenScope.value &&
  hiddenAssetsOwner === hiddenScope.value ? hiddenAssetAccounts.value.find(a => a.id === hiddenAssetId.value) : undefined);
const hiddenFlows = computed(() => hiddenAccount.value ? accountFlows(hiddenAccount.value) : {});
const hiddenCanEnter = computed(() => canPostToAccount(book.value, hiddenAccount.value || undefined));
const selectedCanEnter = computed(() => canPostToAccount(book.value, selectedAccount.value));
const selectedTopUp = computed(() => isTopUpAccount(selectedAccount.value));
const wideDetailActions = (account: Row | undefined) => route.value === "assets" && !assetPanel.value && !!account &&
  (isTopUpAccount(account) || ["revolving", "loan"].includes(accountCreditProfile(account) ?? ""));
const selectedAssetActions = computed(() => phoneAssetDetail.value || wideDetailActions(selectedAccount.value));
function canRepayAsset(account: Row) {
  const loan = assetLoanView(account);
  if (loan && (loan.settled || loan.remainingPrincipal === 0)) return false;
  // Preserve the legacy direct entrance for existing non-revolving 信贷 rows.
  return prefs.value.enabled && prefs.value.repayment && canPostToAccount(book.value, account) &&
    (accountCreditProfile(account) === "revolving" || !!loan || account.kind === "信贷");
}
type AssetAccountOperation = "hide" | "unhide" | "archive" | "delete";
type HiddenQuickOperation = "edit" | "unhide" | "delete";
const hiddenQuick = ref<{operation: HiddenQuickOperation; ids: number[]; selected?: number; scroll: number; trigger?: HTMLElement}>();
const quickMembers = computed(() => hiddenQuick.value && hiddenAssetsOwner === hiddenScope.value
  ? hiddenQuick.value.ids.flatMap(id => hiddenAssetAccounts.value.filter(a => a.id === id)) : []);
const actionAccount = computed(() => hiddenQuick.value
  ? quickMembers.value.find(a => a.id === hiddenQuick.value?.selected)
  : hiddenAssetsOpen.value ? hiddenAccount.value
  : selectedAssetActions.value && hiddenScope.value ? selectedAccount.value : undefined);
const assetAction = ref<"" | "menu" | "archive" | "delete">("");
const assetActionError = ref("");
const assetActionBusy = ref(false);
let assetOperationKey: {operation: AssetAccountOperation; key: string} | undefined;
const hiddenEditor = ref<{ key: number; scroll: number; trigger?: HTMLElement }>();
let hiddenAssetsOwner = "";
let hiddenListOrigin: { trigger: HTMLElement | null; scroll: number } | undefined;
let hiddenAssetsScroll: number | undefined;
let hiddenAssetsReturning = false;
let hiddenAssetsPointerStarted = false;
let assetEyePress: { id: number; x: number; y: number; timer: number } | undefined;

function showHiddenAssets() {
  const dialog = hiddenAssetsDialog.value;
  if (route.value !== "assets" || !hiddenScope.value || !phoneAssetHome.value || phoneAssetDetail.value || !dialog || hiddenAssetsOpen.value) return;
  hiddenAssetsOwner = hiddenScope.value;
  if (history.state?.assetHiddenList !== hiddenAssetsOwner)
    history.pushState({ ...history.state, assetHiddenList: hiddenAssetsOwner, hiddenAssetId: null }, "");
  hiddenAssetsScroll = window.scrollY;
  hiddenAssetsScrolled.value = false;
  hiddenAssetsPointerStarted = false;
  assetEye.value?.focus({ preventScroll: true });
  dialog.showModal();
  hiddenAssetsOpen.value = true;
  dialog.scrollTop = 0;
}
function closeHiddenAssets(restore = true) {
  if (hiddenEditor.value) {
    hiddenEditor.value = undefined;
    editor.value = "";
    seed.value = {};
  }
  hiddenAssetsDialog.value?.close();
  hiddenAssetsOpen.value = false;
  hiddenAssetId.value = undefined;
  hiddenListOrigin = undefined;
  hiddenQuick.value = undefined;
  resetAssetAction();
  hiddenAssetsOwner = "";
  if (restore && assetEye.value?.isConnected && hiddenAssetsScroll !== undefined) {
    window.scrollTo(0, hiddenAssetsScroll);
    assetEye.value.focus({ preventScroll: true });
  }
  hiddenAssetsScroll = undefined;
  hiddenAssetsReturning = false;
}
function guardHiddenAssetsClick(event: MouseEvent) {
  // Chromium can retarget a compatibility click to the new top-layer dialog
  // after the hold that opened it. Only accept pointer clicks started here.
  if (event.detail > 0 && !hiddenAssetsPointerStarted) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  hiddenAssetsPointerStarted = false;
}
function beginHiddenAssetsPointer() {
  hiddenAssetsPointerStarted = true;
}
function cancelHiddenAssetsPointer() {
  hiddenAssetsPointerStarted = false;
}
function dismissHiddenAssets() {
  if (hiddenAssetsReturning || assetActionBusy.value) return;
  if (hiddenQuick.value) { void finishHiddenQuick(); return; }
  if (assetAction.value) { void showAssetAction(""); return; }
  if (hiddenAssetDetail.value?.closePlan()) return;
  if (history.state?.assetHiddenList === hiddenAssetsOwner) {
    hiddenAssetsReturning = true;
    history.back();
  } else closeHiddenAssets();
}
function openHiddenAccount(account: Row, trigger: EventTarget | null) {
  if (!hiddenAssetsOpen.value || hiddenAssetsReturning || hiddenAssetId.value !== undefined || hiddenQuick.value ||
      !hiddenScope.value || hiddenAssetsOwner !== hiddenScope.value ||
      !hiddenAssetAccounts.value.some(a => a.id === account.id)) return;
  const dialog = hiddenAssetsDialog.value;
  if (!dialog?.open) return;
  hiddenListOrigin = { trigger: trigger as HTMLElement | null, scroll: dialog.scrollTop };
  history.pushState({ ...history.state, hiddenAssetId: account.id }, "");
  void showHiddenAccount(account.id);
}
async function showHiddenAccount(id?: number) {
  if (id === hiddenAssetId.value) return;
  resetAssetAction();
  if (id !== undefined && hiddenAssetId.value === undefined && hiddenAssetsDialog.value?.open) {
    // Forward can re-enter a detail without another click on the list.
    hiddenListOrigin = {trigger:hiddenListOrigin?.trigger ?? null, scroll:hiddenAssetsDialog.value.scrollTop};
  }
  hiddenAssetId.value = id;
  const origin = hiddenListOrigin;
  await nextTick();
  const dialog = hiddenAssetsDialog.value;
  if (!dialog?.open || id !== hiddenAssetId.value) return;
  dialog.scrollTop = id === undefined ? origin?.scroll ?? 0 : 0;
  if (id === undefined) {
    (origin?.trigger?.isConnected ? origin.trigger : hiddenAssetsBack.value)?.focus({ preventScroll: true });
  } else if (hiddenAccount.value) hiddenAssetDetail.value?.focusTitle();
  else hiddenAssetsBack.value?.focus({ preventScroll: true });
}
function resetAssetAction() {
  assetAction.value = "";
  assetActionError.value = "";
  assetOperationKey = undefined;
}
async function finishHiddenQuick() {
  const quick = hiddenQuick.value;
  if (!quick) return;
  hiddenQuick.value = undefined;
  resetAssetAction();
  await nextTick();
  const dialog = hiddenAssetsDialog.value;
  if (!dialog?.open || hiddenAssetsOwner !== hiddenScope.value || hiddenQuick.value || hiddenAssetId.value !== undefined) return;
  dialog.scrollTop = quick.scroll;
  (quick.trigger?.isConnected ? quick.trigger : hiddenAssetsBack.value)?.focus({preventScroll:true});
}
function quickHiddenAction(operation: HiddenQuickOperation, accounts: Row[], trigger?: HTMLElement) {
  const dialog = hiddenAssetsDialog.value;
  if (!dialog?.open || hiddenAssetsReturning || hiddenAssetId.value !== undefined || hiddenQuick.value ||
      assetActionBusy.value || !hiddenScope.value || hiddenAssetsOwner !== hiddenScope.value) return;
  if (operation === "edit" && isMultiCurrencyCreditGroup(accounts)) {
    openAssetCreditGroup(accounts, trigger ?? null, "hidden", true);
    return;
  }
  const ids = accounts.map(a => a.id).filter(id => hiddenAssetAccounts.value.some(a => a.id === id));
  if (!ids.length) return;
  hiddenQuick.value = {operation, ids, trigger, scroll:dialog.scrollTop};
  if (ids.length === 1) selectQuickMember(ids[0]);
  else void nextTick(() => hiddenQuickFocus.value?.focus({preventScroll:true}));
}
function selectQuickMember(id: number) {
  const quick = hiddenQuick.value;
  if (!quick || quick.selected !== undefined || !quickMembers.value.some(a => a.id === id)) return;
  quick.selected = id;
  if (quick.operation === "delete") void showAssetAction("delete");
  else {
    assetAction.value = "menu";
    if (quick.operation === "edit") openHiddenEditor("editAccount");
    else void changeAssetAccount("unhide");
  }
}
async function showAssetAction(action: typeof assetAction.value) {
  if ((action && !actionAccount.value) || assetActionBusy.value) return;
  if (action === "menu" && (editor.value || detail.value)) return;
  if (!action && hiddenQuick.value) { await finishHiddenQuick(); return; }
  resetAssetAction();
  assetAction.value = action;
  await nextTick();
  if (assetAction.value !== action) return;
  if (action) assetActionPanel.value?.focusFirst();
  else (hiddenAssetsOpen.value ? hiddenAssetsMore.value : phoneAssetMore.value)?.focus({ preventScroll: true });
}
watch([editor, detail], ([editing, transaction]) => {
  if ((editing || transaction) && assetAction.value === "menu" && !hiddenQuick.value) resetAssetAction();
});
async function changeAssetAccount(operation: AssetAccountOperation) {
  const account = actionAccount.value;
  const quick = hiddenQuick.value;
  const scope = hiddenScope.value;
  const inHidden = hiddenAssetsOpen.value;
  const visibility = operation === "hide" || operation === "unhide";
  if (!account || !scope || assetActionBusy.value || assetAction.value !== (visibility ? "menu" : operation) ||
      (operation === "unhide" && account.visible !== false) ||
      (operation === "hide" && (inHidden || account.visible === false)) ||
      (operation === "delete" && inHidden !== (account.visible === false))) return;
  const current = () => hiddenScope.value === scope && (inHidden
    ? hiddenAssetsOpen.value && hiddenAssetsOwner === scope && (quick ? hiddenQuick.value === quick : hiddenAssetId.value === account.id)
    : !hiddenAssetsOpen.value && (phoneAssetHome.value || wideDetailActions(account)) && accountId.value === account.id);
  if (!current()) return;
  if (assetOperationKey?.operation !== operation) assetOperationKey = {operation, key: randomUUID()};
  assetActionBusy.value = true;
  assetActionError.value = "";
  try {
    const command = operation === "delete" && !inHidden ? "deleteVisible" : operation;
    await writeAssetOrganization(command, account.id, undefined, assetOperationKey.key);
  } catch (e) {
    if (current()) {
      assetActionError.value = e instanceof Error ? e.message : String(e);
      void nextTick(() => {
        if (!current()) return;
        if (quick?.operation === "unhide") hiddenQuickFocus.value?.focus({preventScroll:true});
        else assetActionPanel.value?.focusFirst();
      });
    }
    return;
  } finally { assetActionBusy.value = false; }
  if (current()) {
    if (quick) await finishHiddenQuick();
    else if (inHidden) { resetAssetAction(); dismissHiddenAssets(); }
    else await closePhoneAssetDetail();
  }
}
function editAssetAction() {
  const account = actionAccount.value;
  if (!account || assetAction.value !== "menu" || assetActionBusy.value) return;
  assetActionPanel.value?.closeMenu();
  if (hiddenAssetsOpen.value) { openHiddenEditor("editAccount"); return; }
  phoneAssetMore.value?.focus({ preventScroll: true });
  resetAssetAction();
  open("editAccount", {...account, book: book.value});
}
const accountActionEvents = {change: showAssetAction, confirm: changeAssetAccount, edit: editAssetAction};
function loanMenuEntry(action: "repayment" | "adjust") {
  const account = actionAccount.value;
  if (!account || !assetLoanView(account) || assetAction.value !== "menu" || assetActionBusy.value) return;
  const inHidden = hiddenAssetsOpen.value;
  const trigger = inHidden ? hiddenAssetsMore.value : phoneAssetMore.value;
  assetActionPanel.value?.closeMenu();
  resetAssetAction();
  if (trigger?.isConnected) trigger.focus({preventScroll:true});
  if (action === "adjust") openBalanceAdjustment(inHidden ? "hidden" : "visible", account, trigger ?? null);
  else if (inHidden) openHiddenEditor("repayment", trigger);
  else openSelectedAssetEntry("repayment");
}
type AssetEntryKind = "entry" | "repayment" | "topUp";
function assetEntrySeed(account: Row, kind: AssetEntryKind, cap?: BillRepayment) {
  return {book: book.value, currency: account.currency, scopedAssetEntry: true,
    ...(kind === "repayment" ? {repayTo: account.id, ...(cap ? {billRepayment:cap, date:today()} : {})} : kind === "topUp" ? {to: account.id, operation: "transfer"}
      : {account: account.id, operation: "expense"})};
}
function openHiddenEditor(kind: "editAccount" | AssetEntryKind, trigger?: EventTarget | null, cap?: BillRepayment) {
  const account = kind === "editAccount" ? actionAccount.value : hiddenAccount.value;
  const dialog = hiddenAssetsDialog.value;
  if (!account || !dialog?.open || hiddenEditor.value || editor.value || detail.value || balanceAdjustment.value || assetActionBusy.value ||
      (kind === "editAccount" ? assetAction.value !== "menu" : !!assetAction.value) ||
      (kind !== "editAccount" && !hiddenCanEnter.value) || (kind === "topUp" && !isTopUpAccount(account)) ||
      (kind === "repayment" && !canRepayAsset(account))) return;
  resetAssetAction();
  const data = kind === "editAccount" ? {...account, book:book.value} : assetEntrySeed(account, kind, cap);
  suspendHiddenAssets(dialog, editorGeneration.value + 1, kind === "editAccount"
    ? hiddenQuick.value?.trigger ?? hiddenAssetsMore.value : (trigger as HTMLElement | null) ?? undefined);
  open(kind === "editAccount" ? kind : "entry", data);
}
function openLoanPlanSettings(account: Row, trigger: HTMLButtonElement, inHidden = false) {
  if (route.value !== "assets" || editor.value || detail.value || balanceAdjustment.value || assetAction.value || assetActionBusy.value ||
      !assetLoanView(account) || hiddenAssetsReturning) return;
  if (inHidden) {
    const dialog = hiddenAssetsDialog.value;
    if (!dialog?.open || hiddenEditor.value || hiddenAccount.value?.id !== account.id) return;
    suspendHiddenAssets(dialog, editorGeneration.value + 1, trigger);
  } else if (selectedAccount.value?.id !== account.id || hiddenAssetsOpen.value) return;
  open("editAccount", {...account, book:book.value});
}
function suspendHiddenAssets(dialog: HTMLDialogElement, key: number, trigger?: HTMLElement) {
  // The body-teleported editor must not be inert behind the native modal.
  hiddenEditor.value = {key, scroll:dialog.scrollTop, trigger};
  history.pushState({...history.state, hiddenAssetEditor:key}, "");
  dialog.close();
}
function closeEditor() {
  if (billEditor.value) {
    const session = billEditor.value;
    if (session.returning) return;
    if (history.state?.billEditor === session.key) { session.returning = true; history.back(); }
    else finishBillEditor(true);
    return;
  }
  const overlay = hiddenEditor.value;
  if (!overlay) editor.value = "";
  else if (history.state?.hiddenAssetEditor === overlay.key) {
    if (hiddenAssetsReturning) return;
    hiddenAssetsReturning = true;
    history.back();
  } else void resumeHiddenDetail();
}
async function resumeHiddenDetail() {
  const overlay = hiddenEditor.value;
  const id = hiddenAssetId.value;
  if (!overlay) return;
  hiddenAssetsReturning = false;
  hiddenEditor.value = undefined;
  editor.value = "";
  seed.value = {};
  await nextTick();
  const dialog = hiddenAssetsDialog.value;
  if (!dialog || !hiddenAssetsOpen.value || !hiddenScope.value || hiddenScope.value !== hiddenAssetsOwner ||
      id !== hiddenAssetId.value || editor.value) return;
  if (!dialog.open) dialog.showModal();
  if (id === undefined) { await finishHiddenQuick(); return; }
  dialog.scrollTop = overlay.scroll;
  if (!hiddenAccount.value) dismissHiddenAssets();
  else if (overlay.trigger?.isConnected) overlay.trigger.focus({ preventScroll: true });
  else hiddenAssetDetail.value?.focusTitle();
}
watch(hiddenAssetsDialog, (dialog, _, cleanup) => {
  if (!dialog) return;
  dialog.addEventListener("click", guardHiddenAssetsClick, true);
  cleanup(() => dialog.removeEventListener("click", guardHiddenAssetsClick, true));
});
function syncHiddenAssetsHistory(event: PopStateEvent) {
  const sameAssetPage = route.value === "assets" && routeFromHash() === "assets";
  if (sameAssetPage && (phoneAssetHome.value || hiddenAssetsOpen.value) && !phoneAssetDetail.value && hiddenScope.value &&
      event.state?.assetHiddenList === hiddenScope.value) {
    showHiddenAssets();
    hiddenAssetsReturning = false;
    const id = event.state.hiddenAssetId;
    void showHiddenAccount(Number.isSafeInteger(id) && id > 0 ? id : undefined);
    if (hiddenEditor.value && event.state.hiddenAssetEditor !== hiddenEditor.value.key) void resumeHiddenDetail();
    return true;
  }
  if (hiddenAssetsOpen.value) {
    closeHiddenAssets(sameAssetPage);
    return sameAssetPage;
  }
  return false;
}

function cancelAssetEyePress() {
  if (assetEyePress) window.clearTimeout(assetEyePress.timer);
  assetEyePress = undefined;
}
function startAssetEyePress(event: PointerEvent) {
  cancelAssetEyePress();
  if (!event.isPrimary || event.button !== 0) return;
  // Keep the compatibility mouse sequence from moving focus out of the sheet
  // when the finger is released after the sheet has already opened.
  event.preventDefault();
  const button = event.currentTarget as HTMLButtonElement;
  if (event.isTrusted) button.setPointerCapture?.(event.pointerId);
  assetEyePress = {
    id: event.pointerId, x: event.clientX, y: event.clientY,
    timer: window.setTimeout(() => {
      cancelAssetEyePress();
      showHiddenAssets();
    }, 550),
  };
}
function moveAssetEyePress(event: PointerEvent) {
  if (assetEyePress?.id === event.pointerId &&
      Math.hypot(event.clientX - assetEyePress.x, event.clientY - assetEyePress.y) > 10)
    cancelAssetEyePress();
}
function endAssetEyePress(event: PointerEvent) {
  moveAssetEyePress(event);
  if (assetEyePress?.id !== event.pointerId) return;
  cancelAssetEyePress();
  const button = event.currentTarget as HTMLButtonElement;
  if (button.contains(document.elementFromPoint(event.clientX, event.clientY))) hidden.value = !hidden.value;
}
function activateAssetEye(event: MouseEvent) {
  // Pointer taps have already been handled on pointerup. A compatibility click
  // after a hold or a cancelled drag must never change amount visibility.
  if (event.detail === 0) hidden.value = !hidden.value;
}
watch(assetEye, cancelAssetEyePress, { flush: "sync" });
watch([route, phoneAssetDetail, hiddenScope], () => {
  if (hiddenAssetsOpen.value && (route.value !== "assets" || phoneAssetDetail.value || hiddenAssetsOwner !== hiddenScope.value)) {
    if (history.state?.assetHiddenList === hiddenAssetsOwner && route.value === "assets") {
      const {assetHiddenList, hiddenAssetId: previousId, hiddenAssetEditor, ...state} = history.state;
      history.replaceState(state, "");
    }
    closeHiddenAssets(false);
  }
});
onMounted(() => {
  window.addEventListener("blur", cancelAssetEyePress);
  window.addEventListener("scroll", cancelAssetEyePress, { passive: true });
});
onBeforeUnmount(() => {
  cancelAssetEyePress();
  window.removeEventListener("blur", cancelAssetEyePress);
  window.removeEventListener("scroll", cancelAssetEyePress);
});
const assetHeader = ref<HTMLElement>();
const assetDetail = ref<InstanceType<typeof AssetAccountDetail>>();
const assetTitleCompact = ref(false);
let assetDetailOrigin: { trigger: HTMLElement; scroll: number } | undefined;
async function openPhoneAssetDetail(account: Row, target: EventTarget | null) {
  if (target instanceof HTMLElement) assetDetailOrigin = { trigger: target, scroll: window.scrollY };
  accountId.value = account.id;
  await nextTick();
  window.scrollTo(0, 0);
  assetDetail.value?.focusTitle();
}
async function closePhoneAssetDetail() {
  if (assetActionBusy.value) return;
  const origin = assetDetailOrigin;
  resetAssetAction();
  accountId.value = undefined;
  assetDetailOrigin = undefined;
  await nextTick();
  if (origin) {
    window.scrollTo(0, origin.scroll);
    (origin.trigger.isConnected ? origin.trigger : pageTitle.value)?.focus({ preventScroll: true });
  }
}
function backFromPhoneAssetDetail() {
  if (assetAction.value) void showAssetAction("");
  else void closePhoneAssetDetail();
}
watch([selectedAssetActions, accountId, hiddenScope], () => {
  if (!hiddenAssetsOpen.value) resetAssetAction();
});
function openSelectedAssetEntry(kind: AssetEntryKind, cap?: BillRepayment) {
  const account = selectedAccount.value;
  if (route.value !== "assets" || !account || !selectedCanEnter.value || assetAction.value || assetActionBusy.value ||
      hiddenAssetsOpen.value || editor.value || detail.value || balanceAdjustment.value ||
      (kind === "topUp" && !selectedTopUp.value) || (kind === "repayment" && !canRepayAsset(account))) return;
  open("entry", assetEntrySeed(account, kind, cap));
}
type PhoneAssetOverlay = "menu" | "groups" | "archive";
type ArchiveAccountAction = "menu" | "edit" | "restore" | "delete";
type ArchiveLayer = { view: "archive"; scope: string; epoch: string; account?: number; action?: ArchiveAccountAction };
const phoneAssetOverlay = ref<PhoneAssetOverlay | "">("");
// The archive is a standalone destination from both the phone and wide menus.
const archiveAllowed = computed(() => route.value === "assets" && !!hiddenScope.value);
const phoneAssetMenuAllowed = computed(() => phone.value && route.value === "assets" &&
  !selectedAccount.value && !!hiddenScope.value);
const phoneAssetMenuTrigger = ref<HTMLButtonElement>();
const wideAssetMenuTrigger = ref<HTMLButtonElement>();
const phoneAssetMenuFirst = ref<HTMLButtonElement>();
const assetPanelTitle = ref<HTMLElement>();
const archiveListView = ref<InstanceType<typeof ArchivedAccounts>>();
const archiveDetail = ref<InstanceType<typeof AssetAccountDetail>>();
const archiveMore = ref<HTMLButtonElement>();
const archiveDetailId = ref<number>();
const archiveAccountAction = ref<ArchiveAccountAction>();
const archiveGroupMember = ref<number>();
const archiveActionMenu = ref<InstanceType<typeof AssetAccountActions>>();
let archiveListOrigin: {id: number; trigger?: HTMLElement; scroll: number} | undefined;
let archiveScopeEpoch = randomUUID();
let phoneAssetOverlayReturning = false;
let phoneAssetPanelScroll: number | undefined;

function showAssetPanel(panel: "groups" | "archive") {
  if (panel === "archive") {
    if (!archiveAllowed.value) return;
    menu.value = false;
    history.pushState({ ...history.state, assetHomeOverlay: { scope: hiddenScope.value, view: "archive", epoch: archiveScopeEpoch } }, "");
    void renderPhoneAssetOverlay("archive");
  } else {
    assetPanel.value = panel;
    dismissMenu();
  }
}

async function renderPhoneAssetOverlay(view: PhoneAssetOverlay | "", restoreFocus = true) {
  if (phoneAssetOverlay.value === view) return;
  const homeScroll = phoneAssetPanelScroll;
  if (view === "groups" || view === "archive") phoneAssetPanelScroll ??= window.scrollY;
  else phoneAssetPanelScroll = undefined;
  phoneAssetOverlay.value = view;
  assetPanel.value = view === "menu" ? "" : view;
  if (view !== "archive") {
    archiveAccountAction.value = archiveDetailId.value = undefined;
    archiveGroupMember.value = undefined;
    archiveListOrigin = undefined;
  }
  if (!restoreFocus) return;
  await nextTick();
  if (phoneAssetOverlay.value !== view || !archiveAllowed.value) return;
  if (view === "menu") {
    phoneAssetMenuFirst.value?.focus({ preventScroll: true });
  } else if (view) {
    window.scrollTo(0, 0);
    assetPanelTitle.value?.focus({ preventScroll: true });
  } else {
    if (homeScroll !== undefined) window.scrollTo(0, homeScroll);
    (phoneAssetMenuTrigger.value ?? wideAssetMenuTrigger.value)?.focus({ preventScroll: true });
  }
}
function openPhoneAssetMenu() {
  if (!phoneAssetMenuAllowed.value || phoneAssetOverlay.value || !phoneAssetMenuTrigger.value) return;
  const state = { ...history.state, assetHomeOverlay: { scope: hiddenScope.value, view: "menu" } };
  if (history.state?.assetHomeOverlay) history.replaceState(state, "");
  else history.pushState(state, "");
  void renderPhoneAssetOverlay("menu");
}
function choosePhoneAssetPanel(view: "groups" | "archive") {
  if (!phoneAssetMenuAllowed.value || phoneAssetOverlay.value !== "menu" || phoneAssetOverlayReturning) return;
  // Back from the destination returns to the page, not the transient menu.
  history.replaceState({ ...history.state, assetHomeOverlay: { scope: hiddenScope.value, view, epoch: archiveScopeEpoch } }, "");
  void renderPhoneAssetOverlay(view);
}
function dismissPhoneAssetOverlay() {
  if (!phoneAssetOverlay.value || phoneAssetOverlayReturning) return;
  if (history.state?.assetHomeOverlay?.scope === hiddenScope.value) {
    phoneAssetOverlayReturning = true;
    history.back();
  } else void renderPhoneAssetOverlay("");
}
function currentArchiveLayer(): ArchiveLayer | undefined {
  const state = history.state?.assetHomeOverlay;
  if (archiveAllowed.value && phoneAssetOverlay.value === "archive" && state?.scope === hiddenScope.value &&
      state.view === "archive" && state.epoch === archiveScopeEpoch) return state;
}
async function renderArchiveDetail(id: number | undefined, action?: ArchiveAccountAction) {
  const previous = archiveDetailId.value;
  const closingAction = archiveAccountAction.value !== undefined && !action;
  archiveDetailId.value = id;
  archiveAccountAction.value = id === undefined ? undefined : action;
  if (id !== archiveGroupMember.value) archiveGroupMember.value = undefined;
  await nextTick();
  if (phoneAssetOverlay.value !== "archive" || archiveDetailId.value !== id || archiveAccountAction.value !== action) return;
  if (action === "menu") archiveActionMenu.value?.focusFirst();
  if (action || (id === previous && !closingAction)) return;
  if (id !== undefined) {
    if (id !== previous) window.scrollTo(0, 0);
    if (closingAction) archiveMore.value?.focus({preventScroll:true});
    else archiveDetail.value?.focusTitle();
  } else {
    const origin = archiveListOrigin;
    archiveListOrigin = undefined;
    if (origin) window.scrollTo(0, origin.scroll);
    if (origin && isArchivedAccount(origin.id) && origin.trigger?.isConnected) origin.trigger.focus({preventScroll:true});
    else archiveListView.value?.focusTitle();
  }
}
function openArchivedDetail(account: number, trigger: EventTarget | null) {
  const state = currentArchiveLayer();
  if (!state || state.account !== undefined || phoneAssetOverlayReturning || activeAssetCreditGroup.value || !isArchivedAccount(account)) return;
  archiveListOrigin = {id:account, scroll:window.scrollY, trigger:trigger instanceof HTMLElement ? trigger : undefined};
  history.pushState({...history.state, assetHomeOverlay:{...state, account}}, "");
  void renderArchiveDetail(account);
}
function openArchiveAction() {
  const state = currentArchiveLayer();
  const account = archiveAccount.value?.id;
  if (!state || account === undefined || state.account !== account || state.action || phoneAssetOverlayReturning || detail.value) return;
  history.pushState({...history.state, assetHomeOverlay:{...state, action:"menu"}}, "");
  void renderArchiveDetail(account, "menu");
}
function chooseArchiveAction(action: Exclude<ArchiveAccountAction, "menu">) {
  const state = currentArchiveLayer();
  if (state?.action !== "menu" || state.account !== archiveAccount.value?.id || phoneAssetOverlayReturning) return;
  // Replace the transient menu so Cancel or browser Back returns to the detail.
  archiveActionMenu.value?.closeMenu();
  history.replaceState({...history.state, assetHomeOverlay:{...state, action}}, "");
  void renderArchiveDetail(state.account, action);
}
function dismissArchiveAction() {
  if (archiveAccountAction.value === undefined || phoneAssetOverlayReturning) return;
  const state = currentArchiveLayer();
  if (state?.action && state.account === archiveDetailId.value) {
    phoneAssetOverlayReturning = true;
    history.back();
  } else void renderArchiveDetail(archiveDetailId.value);
}
function dismissArchivedDetail() {
  if (archiveDetailId.value === undefined || phoneAssetOverlayReturning) return;
  const state = currentArchiveLayer();
  if (state && state.account === archiveDetailId.value) {
    // Restore or invalidation can happen with a nested modal or loan plan open.
    const layers = archiveGroupMember.value !== undefined ? 1 : archiveLayerDepth(state, history.state);
    phoneAssetOverlayReturning = true;
    if (layers === 1) history.back();
    else history.go(-layers);
  } else void renderArchiveDetail(undefined);
}
function archiveLayerDepth(layer: ArchiveLayer, state: {assetLoanPlan?: string; accountTransaction?: string}) {
  return 1 + Number(!!layer.action) + Number(!!state.assetLoanPlan) + Number(!!state.accountTransaction);
}
function syncPhoneAssetOverlayHistory(event: PopStateEvent) {
  const here = archiveAllowed.value && location.hash === "#assets";
  const state = event.state?.assetHomeOverlay;
  phoneAssetOverlayReturning = false;
  if (here && state?.scope === hiddenScope.value &&
      (state.view === "archive" ? state.epoch === archiveScopeEpoch : phoneAssetMenuAllowed.value && ["menu", "groups"].includes(state.view))) {
    if (state.view === "archive") {
      const id: number | undefined = state.account;
      if (id !== undefined && event.state.assetCreditGroup &&
          (event.state.assetCreditGroup !== activeAssetCreditGroup.value?.token || id !== archiveGroupMember.value)) {
        // Forward into a closed group action cannot expose its native member view.
        history.back();
        return true;
      }
      if (id !== undefined && !isArchivedAccount(id)) {
        // Forward after a restore cannot reopen the former detail or strand the list
        // on a history entry that still points to an account that is no longer archived.
        phoneAssetOverlayReturning = true;
        history.go(-archiveLayerDepth(state, event.state));
        return true;
      }
      if (event.state.accountTransaction && event.state.accountTransaction !== accountTransaction.value?.key) {
        // Account transaction dialogs are scoped to their live read-only origin.
        phoneAssetOverlayReturning = true;
        history.back();
        return true;
      }
      if (id !== undefined && archiveDetailId.value === undefined)
        archiveListOrigin = {id, scroll:window.scrollY};
      void renderArchiveDetail(id, id === undefined ? undefined : state.action);
    }
    void renderPhoneAssetOverlay(state.view);
    return true;
  }
  if (!phoneAssetOverlay.value) return false;
  void renderPhoneAssetOverlay("", here);
  return here;
}
watch([phoneAssetMenuAllowed, archiveAllowed, hiddenScope], ([mobile, archive, scope], [,,previousScope]) => {
  if (scope !== previousScope) archiveScopeEpoch = randomUUID();
  if (!phoneAssetOverlay.value) return;
  if (scope === previousScope && (phoneAssetOverlay.value === "archive" ? archive : mobile)) return;
  phoneAssetOverlayReturning = false;
  void renderPhoneAssetOverlay("", false);
});
function closeAssetPanel() {
  if (phoneAssetOverlay.value) dismissPhoneAssetOverlay();
  else assetPanel.value = "";
}
const folderName = ref("");
const folderDialog = ref<HTMLDialogElement>();
const organizing = ref(false);
const fundsSection = "资金账户";
const creditSection = "信用账户";
const wideFundsCollapsed = ref(false);
const wideCreditCollapsed = ref(false);
const mobileAssetCollapsed = ref(new Set<string>());
const wideAssetCurrencyPrompt = ref<number>();
function selectWideAsset(account: Row) {
  wideAssetCurrencyPrompt.value = undefined;
  accountId.value = account.id;
}
watch([assetHomeRoute, book, profileId], () => {
  assetPanel.value = "";
  assetDetailOrigin = undefined;
  folderDialog.value?.close();
  folderName.value = "";
  wideFundsCollapsed.value = false;
  wideCreditCollapsed.value = false;
  mobileAssetCollapsed.value = new Set();
  wideAssetCurrencyPrompt.value = undefined;
});
const archivedIds = computed(() => new Set<number>(prefs.value.archivedAccounts ?? []));
const folders = computed<Record<string, number[]>>(() => prefs.value.folders ?? {});
const listedAccounts = computed(() => accounts.value.filter(a => !archivedIds.value.has(a.id)));
const inlineLoanRows = computed(() => listedAccounts.value.filter(a =>
  a.kind === loanKind.value && isPersonalLoan(a) && (a.visible || showHidden.value)));
const hiddenAssetAccounts = computed(() => listedAccounts.value.filter(a => !a.visible));
function nativeAssetBalances(cutoff?: string) {
  const totals = new Map<number, number>();
  for (const e of s.events) {
    if (e.book !== book.value || (cutoff && e.date > cutoff)) continue;
    for (const [id, delta] of e.postings) totals.set(id, (totals.get(id) ?? 0) + delta);
  }
  return totals;
}
const hiddenAssetNativeBalances = computed(() =>
  nativeAssetBalances(prefs.value.enabled && prefs.value.throughToday ? today() : undefined));

type AdjustmentView = "visible" | "hidden" | "loan" | "creditGroup";
type AdjustmentConfirmation = Parameters<InstanceType<typeof BalanceAdjustmentSheet>["$props"]["confirm"]>[0];
const balanceAdjustment = shallowRef<{
  view: AdjustmentView; route: string; scope: string; owner: number; book: number; account: number; currency: string;
  initial: {balance: number; date: string; throughToday: boolean}; trigger?: HTMLElement; scroll: number; groupToken?: string;
}>();
function adjustmentAccount(view: AdjustmentView, id: number) {
  if (view === "hidden") return hiddenAssetsDialog.value?.open ? hiddenAccount.value : undefined;
  if (archivedIds.value.has(id)) return;
  if (view === "creditGroup") return activeAssetCreditGroup.value?.surface === "archive" ? undefined :
    creditGroupMembers.value?.find(a => a.id === id && creditGroupChoices.value.adjust.includes(a.currency));
  if (view === "loan") return loanPage.value?.panel === "detail" && loanPage.value.accountId === id
    ? listedAccounts.value.find(a => a.id === id && a.kind === loanPage.value?.kind && isPersonalLoan(a)) : undefined;
  return route.value === "assets" && !hiddenAssetsOpen.value ? selectedAccount.value : undefined;
}
const selectedAdjustmentAccount = computed(() => {
  const draft = balanceAdjustment.value;
  if (!draft || draft.scope !== hiddenScope.value || draft.route !== route.value || editor.value || detail.value) return;
  if (draft.view === "creditGroup" && draft.groupToken !== activeAssetCreditGroup.value?.token) return;
  const account = adjustmentAccount(draft.view, draft.account);
  if (account?.id === draft.account && account.currency === draft.currency) return account;
});
const adjustmentCanRecord = computed(() => canPostToAccount(book.value, selectedAdjustmentAccount.value));
function openBalanceAdjustment(view: AdjustmentView, account: Row, trigger: EventTarget | null) {
  if (!hiddenScope.value || balanceAdjustment.value || editor.value || detail.value || assetAction.value || assetActionBusy.value ||
      adjustmentAccount(view, account.id)?.id !== account.id) return;
  const date = today();
  const throughToday = !!(prefs.value.enabled && prefs.value.throughToday);
  const balance = nativeAssetBalances(throughToday ? date : undefined).get(account.id) ?? 0;
  if (!Number.isSafeInteger(balance)) {
    error.value = "当前余额超出可调整范围";
    return;
  }
  balanceAdjustment.value = { view, route: route.value, scope: hiddenScope.value, owner: profileId.value,
    book: book.value, account: account.id, currency: account.currency, initial: { balance, date, throughToday },
    groupToken: view === "creditGroup" ? activeAssetCreditGroup.value?.token : undefined,
    trigger: trigger instanceof HTMLElement ? trigger : undefined,
    scroll: view === "creditGroup" ? creditGroupDialog.value?.scrollTop ?? 0 : view === "hidden" ? hiddenAssetsDialog.value?.scrollTop ?? 0 : window.scrollY };
}
async function confirmBalanceAdjustment(fields: AdjustmentConfirmation, key: string) {
  const draft = balanceAdjustment.value;
  if (!draft || !selectedAdjustmentAccount.value) throw Error("账户已切换，请重新打开");
  await write("adjust", {adjustVersion: 1, assetScope: true, owner: draft.owner, book: draft.book,
    account: draft.account, currency: draft.currency, ...fields}, key);
}
async function closeBalanceAdjustment() {
  const draft = balanceAdjustment.value;
  balanceAdjustment.value = undefined;
  if (!draft) return;
  await nextTick();
  if (balanceAdjustment.value || draft.route !== route.value || draft.scope !== hiddenScope.value ||
      adjustmentAccount(draft.view, draft.account)?.id !== draft.account) return;
  if (draft.view === "creditGroup" && draft.groupToken !== activeAssetCreditGroup.value?.token) return;
  if (draft.view === "hidden" || draft.view === "creditGroup") {
    const dialog = draft.view === "creditGroup" ? creditGroupDialog.value : hiddenAssetsDialog.value;
    if (dialog?.open) dialog.scrollTop = draft.scroll;
  } else window.scrollTo(0, draft.scroll);
  if (draft.trigger?.isConnected) draft.trigger.focus({preventScroll: true});
}
watch(selectedAdjustmentAccount, account => {
  if (!account && balanceAdjustment.value) balanceAdjustment.value = undefined;
});
function folderFor(id: number) {
  return Object.entries(folders.value).find(([, ids]) => ids.includes(id))?.[0];
}
async function organize(operation: string, account?: number, name?: string | null) {
  if (organizing.value) return;
  organizing.value = true;
  try {
    await writeAssetOrganization(operation, account, name);
    if (operation === "create") { folderDialog.value?.close(); folderName.value = ""; }
  } catch (e) { error.value = String(e); }
  finally { organizing.value = false; }
}
function writeAssetOrganization(operation: string, account?: number, name?: string | null, key?: string) {
  return write("assetPreferences", {book:book.value, owner:profileId.value, changes:{organize:{operation, account, name}}}, key);
}
async function commitArchiveAction(operation: "restore" | "delete", account: number, key: string) {
  const state = currentArchiveLayer();
  if (state?.action !== operation || state.account !== account || archiveAccount.value?.id !== account)
    throw new Error("该账户已不在当前账本的归档列表中");
  const scope = hiddenScope.value;
  await writeAssetOrganization(operation === "delete" ? "deleteArchived" : "restore", account, undefined, key);
  if (scope !== hiddenScope.value) return;
  const stillPresent = operation === "delete" ? accounts.value.some(a => a.id === account) : isArchivedAccount(account);
  if (stillPresent) throw new Error(`尚未读回${operation === "delete" ? "删除" : "恢复"}结果，请重试`);
}
function groupFor(account: Row) {
  return folderFor(account.id) ?? accountGroup(account);
}
function orderedGroupNames(rows: Row[]) {
  const shown = new Set(rows.map(groupFor));
  const order = prefs.value.enabled ? prefs.value.groups : assetGroups;
  return [...new Set<string>([...order, ...shown])].filter(name => shown.has(name));
}
const loansOnAssetHome = computed(() => prefs.value.loansOnAssetHome !== false);
const orderedGroups = computed(() => orderedGroupNames(listedAccounts.value.filter(a =>
  loanAccountOnHome(a, !prefs.value.enabled || loansOnAssetHome.value, isPersonalLoan) && (a.visible || showHidden.value))));
const groupScope = (a: Row) => [folderFor(a.id), !!a.visible, accountCreditProfile(a), isPersonalLoan(a)];
const assetRows = computed(() => groupAssetRows(
  listedAccounts.value.filter(a => a.visible || showHidden.value),
  s.accountPresentationGroups ?? [], groupFor,
  // The wide view can reveal hidden rows without merging them into visible rows.
  // Keep the explicit folder (even if named like a default group) and loan scopes.
  groupScope,
));
const shownAssetRows = computed(() => {
  if (!prefs.value.enabled || loansOnAssetHome.value) return assetRows.value;
  return new Map([...assetRows.value].map(([name, rows]) =>
    [name, rows.filter(row => loanAccountOnHome(row.first, false, isPersonalLoan))]));
});
const phoneAssetRows = computed(() => new Map([...shownAssetRows.value].flatMap(([name, rows]) => {
  const visible = rows.filter(row => row.first.visible);
  return visible.length ? [[name, visible] as const] : [];
})));
const hiddenCreditRows = computed(() => groupAssetRows(hiddenAssetAccounts.value, s.accountPresentationGroups ?? [], groupFor, groupScope));
type CreditGroupEntrance = "phone" | "hidden" | "wide" | "archive";
type GroupSelection = {key:string; token:string; scope:string; surface:CreditGroupEntrance; readSurface:CreditGroupSurface; trigger?:HTMLElement; scroll:number; editOnOpen:boolean};
const creditGroupDialog = ref<HTMLDialogElement>();
const creditGroupDetail = ref<InstanceType<typeof AssetCreditGroupDetail>>();
const activeAssetCreditGroup = shallowRef<GroupSelection>();
const groupProjection = shallowRef<CreditGroupProjection>();
const groupProjectionFailed = ref(false);
const groupConfigurationRevision = ref(0);
let groupReturning = false;
let groupWriteTrigger: HTMLElement | undefined;
let hiddenGroupSuspended = false;
const creditGroupMembers = computed(() => {
  const group = activeAssetCreditGroup.value;
  if (!group || route.value !== "assets" || group.scope !== hiddenScope.value) return;
  const surface = group.surface;
  if (surface === "archive" ? !currentArchiveScope.value || (archiveDetailId.value !== undefined && archiveDetailId.value !== archiveGroupMember.value)
      : (surface === "hidden"
        ? !hiddenAssetsOpen.value || hiddenAssetsOwner !== group.scope || hiddenAssetId.value !== undefined
        : hiddenAssetsOpen.value || !!assetPanel.value)) return;
  const rows = surface === "archive" ? archiveRows.value : surface === "hidden" ? hiddenCreditRows.value
    : surface === "phone" ? phoneAssetRows.value : shownAssetRows.value;
  return [...rows.values()].flat().find(row => group.readSurface === serviceGroupSurface(surface, row.members) && isMultiCurrencyCreditGroup(row.members) &&
    assetCreditGroupKey(row.members) === group.key)?.members;
});
const creditGroup = computed(() => creditGroupMembers.value && assetCreditGroup(creditGroupMembers.value, assetDisplayDay.value, credit.value));
function serviceGroupSurface(surface: CreditGroupEntrance, members: Row[]): CreditGroupSurface {
  return surface === "archive" ? "archive" : members[0].visible ? "visible" : "hidden";
}
watch([() => creditGroupMembers.value ? activeAssetCreditGroup.value : undefined, assetDisplayDay, () => s.events, () => s.settings, groupConfigurationRevision], async ([group, asOf], _, onCleanup) => {
  groupProjection.value = undefined;
  groupProjectionFailed.value = false;
  const members = creditGroupMembers.value, model = creditGroup.value;
  if (!group || !members || !model) return;
  let valid = true;
  onCleanup(() => { valid = false; });
  const requested = {book:book.value, owner:profileId.value, asOf, members:model.ids, surface:group.readSurface};
  try {
    const data = await api("creditGroup", requested) as CreditGroupProjection;
    if (!valid || activeAssetCreditGroup.value !== group || !creditGroupMembers.value) return;
    if (data.book !== requested.book || data.asOf !== asOf || data.currency !== "CNY" ||
        !sameCreditGroupMembers(data.members, requested.members)) throw Error("整卡账单范围不符");
    groupProjection.value = data;
    if (group.editOnOpen) {
      group.editOnOpen = false;
      await nextTick();
      if (valid && activeAssetCreditGroup.value === group) creditGroupDetail.value?.editAccount();
    }
  } catch {
    if (valid) groupProjectionFailed.value = true;
  }
});
const creditGroupPostings = computed<CreditGroupPosting[]>(() => {
  const members = creditGroupMembers.value, ids = creditGroup.value?.ids;
  if (!members || !ids) return [];
  const archived = activeAssetCreditGroup.value?.surface === "archive";
  const byId = new Map<number, Row>(members.map(a => [a.id, a]));
  const rows = new Map<number, CreditGroupPosting>();
  for (const event of s.events) {
    if (event.book !== book.value || rows.has(event.id) || (event.owner != null && event.owner !== profileId.value)) continue;
    if (isCreditGroupRepayment(event)) {
      const repayment = creditGroupRepaymentReceipt(event);
      if (repayment && sameCreditGroupMembers(repayment.members, ids) && accountReceiptVisible(members[0], event, archived))
        rows.set(event.id, {event, legs:[]});
      continue;
    }
    const amounts = new Map<number, number>();
    for (const [id, n] of event.postings) if (byId.has(id)) amounts.set(id, (amounts.get(id) ?? 0) + n);
    const legs = [...amounts].flatMap(([id, amount]) => {
      const account = byId.get(id)!;
      return accountReceiptVisible(account, event, archived) ? [{account, amount}] : [];
    });
    if (legs.length) rows.set(event.id, {event, legs});
  }
  return [...rows.values()];
});
const creditGroupDebt = computed(() => {
  const amount = cnyAssetBalance(creditGroupMembers.value ?? [], false, true);
  return typeof amount === "bigint" ? detailMoney(amount < 0n ? -amount : 0n, "CNY") : amount;
});
const creditGroupNames = computed(() => new Map(accounts.value.map(a => [a.id, a.name])));
async function showCreditGroup(restore = false) {
  const selection = activeAssetCreditGroup.value;
  await nextTick();
  if (!selection || selection !== activeAssetCreditGroup.value || !creditGroupMembers.value || editor.value || archiveAccountAction.value) return;
  if (hiddenGroupSuspended) {
    if (hiddenAssetsDialog.value && !hiddenAssetsDialog.value.open) hiddenAssetsDialog.value.showModal();
    hiddenGroupSuspended = false;
  }
  if (creditGroupDialog.value && !creditGroupDialog.value.open) creditGroupDialog.value.showModal();
  if (restore && groupWriteTrigger?.isConnected) groupWriteTrigger.focus({preventScroll:true});
  else creditGroupDetail.value?.focusBack();
  groupWriteTrigger = undefined;
}
function openAssetCreditGroup(members: Row[], trigger: EventTarget | null, surface: CreditGroupEntrance, editOnOpen = false) {
  const scope = hiddenScope.value;
  if (!scope || activeAssetCreditGroup.value || editor.value || detail.value || balanceAdjustment.value ||
      assetAction.value || visibleAssetAction.value || archiveAccountAction.value || !isMultiCurrencyCreditGroup(members)) return;
  const selection = {key:assetCreditGroupKey(members), token:randomUUID(), scope, surface, readSurface:serviceGroupSurface(surface, members), editOnOpen,
    trigger:trigger instanceof HTMLElement ? trigger : undefined,
    scroll:surface === "hidden" ? hiddenAssetsDialog.value?.scrollTop ?? 0 : window.scrollY};
  activeAssetCreditGroup.value = selection;
  if (!creditGroupMembers.value) { activeAssetCreditGroup.value = undefined; return; }
  accountTransactionError.value = "";
  history.pushState({...history.state, assetCreditGroup:selection.token}, "");
  void showCreditGroup();
}
async function finishCreditGroup(restore: boolean) {
  const group = activeAssetCreditGroup.value;
  if (!group) return;
  creditGroupDialog.value?.close();
  activeAssetCreditGroup.value = undefined;
  groupReturning = false;
  groupWriteTrigger = undefined;
  if (history.state?.assetCreditGroup === group.token && archiveGroupMember.value === undefined) {
    const {assetCreditGroup: _marker, ...other} = history.state;
    history.replaceState(other, "");
  }
  if ((editor.value === 'entry' && seed.value.assetGroupEntry) || editor.value === 'editCreditGroup') closeEditor();
  const resumeHidden = hiddenGroupSuspended;
  hiddenGroupSuspended = false;
  await nextTick();
  if (group.scope !== hiddenScope.value || route.value !== "assets") return;
  if (group.surface === "hidden" && hiddenAssetsOpen.value && hiddenAssetsDialog.value) {
    if (resumeHidden && !hiddenAssetsDialog.value.open) hiddenAssetsDialog.value.showModal();
    if (restore) hiddenAssetsDialog.value.scrollTop = group.scroll;
  } else if (restore) window.scrollTo(0, group.scroll);
  if (restore && group.trigger?.isConnected) group.trigger.focus({preventScroll:true});
}
function closeAssetCreditGroup() {
  const group = activeAssetCreditGroup.value;
  if (!group || editor.value || detail.value || balanceAdjustment.value || groupReturning) return;
  if (history.state?.assetCreditGroup === group.token) {
    groupReturning = true;
    history.back();
  } else void finishCreditGroup(true);
}
function syncCreditGroupHistory(event: PopStateEvent) {
  const group = activeAssetCreditGroup.value;
  if (!group) return false;
  if (event.state?.assetCreditGroup === group.token) return false;
  const same = group.scope === hiddenScope.value && routeFromHash() === "assets" &&
    (group.surface === "hidden" ? event.state?.assetHiddenList === group.scope && event.state?.hiddenAssetId == null
      : group.surface === "archive" ? event.state?.assetHomeOverlay?.view === "archive" && event.state?.assetHomeOverlay?.account === undefined
      : !event.state?.assetHiddenList && !event.state?.assetHomeOverlay);
  void finishCreditGroup(same);
  return same;
}
watch(creditGroupMembers, members => {
  if (!members && activeAssetCreditGroup.value) void finishCreditGroup(false);
});
watch([editor, archiveAccountAction], ([edit, archivedAction]) => {
  if (!activeAssetCreditGroup.value) return;
  if (edit || archivedAction) {
    creditGroupDialog.value?.close();
    if (activeAssetCreditGroup.value.surface === "hidden" && hiddenAssetsDialog.value?.open) {
      hiddenGroupSuspended = true;
      hiddenAssetsDialog.value.close();
    }
  } else void showCreditGroup(true);
});
const creditGroupChoices = computed(() => {
  const members = creditGroupMembers.value ?? [];
  const codes = (test: (a: Row) => boolean) => members.filter(a => test(a) && members.filter(x => x.currency === a.currency).length === 1)
    .map(a => a.currency as string).sort();
  const archived = activeAssetCreditGroup.value?.surface === "archive";
  return {entry:archived ? [] : codes(a => canPostToAccount(book.value, a)),
    adjust:archived ? [] : codes(() => true),
    repayment:archived ? [] : codes(a => a.currency !== "CNY" && canRepayAsset(a)), archive:archived ? codes(() => true) : []};
});
const canRepayGroupCny = computed(() => !!creditGroup.value && activeAssetCreditGroup.value?.readSurface !== "archive" &&
  prefs.value.enabled && prefs.value.repayment && !hidden.value);
const creditGroupCnyPayers = computed(() => {
  if (!canRepayGroupCny.value) return [];
  const ids = creditGroup.value!.ids;
  return bookAccounts(book.value, true).filter(a => a.currency === "CNY" && !ids.includes(a.id) &&
    (a.owner == null || a.owner === profileId.value));
});
async function confirmCreditGroupRepayment(fields: CreditGroupRepaymentFields, key: string) {
  const group = activeAssetCreditGroup.value, model = creditGroup.value;
  const scope = hiddenScope.value, owner = profileId.value, ledger = book.value;
  if (!group || !model || group.readSurface === "archive" || !canRepayGroupCny.value || !creditGroupDialog.value?.open ||
      !creditGroupCnyPayers.value.some(a => a.id === fields.account) || editor.value || detail.value || balanceAdjustment.value)
    throw Object.assign(Error("整卡或付款账户已不可用，请重新选择"), {status:400});
  const members = model.ids;
  const current = () => scope === hiddenScope.value && group === activeAssetCreditGroup.value && creditGroup.value?.key === model.key;
  const {id} = await api("write", {action:"repayCreditGroup", key, data:{owner, book:ledger, members,
    surface:group.readSurface, account:fields.account, amount:fields.amount, date:fields.date, time:fields.time, note:fields.note}});
  if (!current()) return;
  await reload(false, owner);
  if (!current()) return;
  const fresh = Number.isSafeInteger(id) ? s.events.find(e => e.id === id && e.book === ledger && (e.owner == null || e.owner === owner)) : undefined;
  const readback = fresh && creditGroupRepaymentReceipt(fresh);
  if (!readback || !sameCreditGroupMembers(readback.members, members) || readback.payer !== fields.account ||
      readback.amount !== BigInt(fields.amount.replace(".", "")) || fresh?.date !== fields.date ||
      fresh?.time?.slice(0, 5) !== fields.time || fresh?.note !== fields.note)
    throw Error("尚未读回本次整卡还款，请使用原请求重试，勿另记一笔。");
}
function adjustCreditGroupMember(code: string, trigger?: HTMLElement) {
  if (!creditGroupDialog.value?.open || !creditGroupChoices.value.adjust.includes(code)) return;
  const account = creditGroupMembers.value?.find(a => a.currency === code);
  if (account) openBalanceAdjustment("creditGroup", account, trigger ?? null);
}
function openCreditGroupEditor(trigger: HTMLButtonElement) {
  const group = activeAssetCreditGroup.value, members = creditGroupMembers.value;
  const projection = groupProjection.value;
  const config = projection?.configuration;
  if (!group || !members || !config || group.readSurface === "archive" || !creditGroupDialog.value?.open || editor.value || detail.value) return;
  if (assetCreditGroupKey(members) !== `${config.book}/${config.members.join(',')}` || config.currency !== "CNY") return;
  const types = new Set(members.map(accountCreditRowType));
  const groupType = types.size === 1 ? [...types][0] : undefined;
  const debt = projection?.debt === undefined ? creditGroupDebt.value :
    projection.debt === null ? "缺少汇率" : formatCnyMoney(BigInt(projection.debt));
  groupWriteTrigger = trigger;
  open("editCreditGroup", {book:config.book, currency:config.currency, kind:"信贷", subtype:groupType ?? "其他信用",
    name:config.name, note:config.note, groupConfig:config, groupSurface:group.readSurface, groupMembers:members,
    groupType:groupType ?? "信用账户", groupDebt:hidden.value ? "••••" : debt});
}
function openCreditGroupEntry(kind: "entry" | "repayment", code: string, trigger?: HTMLElement) {
  const group = activeAssetCreditGroup.value, members = creditGroupMembers.value;
  if (!group || !members || !creditGroupDialog.value?.open || editor.value || detail.value || !creditGroupChoices.value[kind].includes(code)) return;
  const account = members.find(a => a.currency === code)!;
  const surface = group.readSurface;
  if (surface === "archive") return;
  groupWriteTrigger = trigger;
  const scope: CreditGroupEntry = {members:creditGroup.value!.ids, surface, currency:code, side:kind === "repayment" ? "to" : "from"};
  open("entry", {...assetEntrySeed(account, kind), assetGroupEntry:scope});
}
function manageArchivedGroupMember(code: string, trigger?: HTMLElement) {
  const layer = currentArchiveLayer();
  const account = creditGroupMembers.value?.find(a => a.currency === code);
  if (!layer || layer.account !== undefined || !account || !creditGroupDialog.value?.open || !creditGroupChoices.value.archive.includes(code)) return;
  groupWriteTrigger = trigger;
  archiveGroupMember.value = account.id;
  history.pushState({...history.state, assetHomeOverlay:{...layer, account:account.id, action:"menu"}}, "");
  void renderArchiveDetail(account.id, "menu");
}
function openCreditGroupTransaction(id: number, button: HTMLButtonElement) {
  const row = creditGroupPostings.value.find(r => r.event.id === id);
  const member = row?.legs[0]?.account ?? (row && creditGroupMembers.value?.[0]);
  if (member) openAccountTransaction(id, button, member.id, "creditGroup");
}
const assetRowOrders = computed<Partial<Record<AssetRowView, AssetRowOrders>>>(() => prefs.value.rowOrder ?? {});
const assetOrderPending = ref(false);
const assetOrderError = ref<{view: AssetRowView; scope: string; message: string}>();
async function saveAssetRowOrder(view: AssetRowView, group: string, ids: number[]) {
  const scope = hiddenScope.value;
  if (!scope || !phoneAssetHome.value || phoneAssetDetail.value || assetOrderPending.value ||
      (view === "hidden" ? !hiddenAssetsOpen.value || hiddenAssetsOwner !== scope || !!hiddenQuick.value || hiddenAssetId.value !== undefined
        : hiddenAssetsOpen.value || !!visibleAssetAction.value || !!editor.value)) return;
  const available = view === "hidden" ? hiddenAssetAccounts.value.filter(a => groupFor(a) === group)
    : (phoneAssetRows.value.get(group) ?? []).flatMap(row => row.members);
  const eligible = new Set(available.map(a => a.id));
  if (ids.length !== eligible.size || new Set(ids).size !== ids.length || ids.some(id => !eligible.has(id))) return;
  assetOrderPending.value = true;
  assetOrderError.value = undefined;
  try {
    await write("assetPreferences", { owner:profileId.value, book:book.value,
      changes:{organize:{operation:"rowOrder", view, group, ids}} });
  } catch (e) {
    if (hiddenScope.value === scope)
      assetOrderError.value = {view, scope, message:e instanceof Error ? e.message : String(e)};
  } finally { assetOrderPending.value = false; }
}

type VisibleAssetOperation = Exclude<AssetRowOperation, "unhide">;
const visibleAssetDialog = ref<HTMLDialogElement>();
const visibleAssetConfirm = ref<InstanceType<typeof AssetAccountActions>>();
const visibleAssetAction = shallowRef<{operation: VisibleAssetOperation; ids: number[]; scope: string; key: string; trigger?: HTMLElement}>();
const visibleSelectedId = ref<number>();
const visibleActionError = ref("");
const visibleActionBusy = ref(false);
const visibleMembers = computed(() => {
  const action = visibleAssetAction.value;
  if (!action || action.scope !== hiddenScope.value) return [];
  const members = [...phoneAssetRows.value.values()].flatMap(rows => rows.flatMap(row => row.members));
  return action.ids.flatMap(id => members.filter(a => a.id === id));
});
const visibleSelected = computed(() => visibleMembers.value.find(a => a.id === visibleSelectedId.value));
function closeVisibleAssetAction(restoreFocus = true) {
  const trigger = visibleAssetAction.value?.trigger;
  visibleAssetDialog.value?.close();
  visibleAssetAction.value = undefined;
  visibleSelectedId.value = undefined;
  visibleActionError.value = "";
  if (restoreFocus && trigger?.isConnected) trigger.focus({preventScroll:true});
}
watch([hiddenScope, phoneAssetHome, phoneAssetDetail], () => {
  if (visibleAssetAction.value) closeVisibleAssetAction(false);
  assetOrderError.value = undefined;
});
async function quickVisibleAssetAction(operation: AssetRowOperation, members: Row[], trigger?: HTMLElement) {
  const scope = hiddenScope.value;
  if (operation === "unhide" || !scope || !phoneAssetHome.value || phoneAssetDetail.value || hiddenAssetsOpen.value ||
      visibleAssetAction.value || visibleActionBusy.value || assetOrderPending.value || editor.value) return;
  if (operation === "edit" && isMultiCurrencyCreditGroup(members)) {
    openAssetCreditGroup(members, trigger ?? null, "phone", true);
    return;
  }
  visibleAssetAction.value = {operation, ids:members.map(a => a.id), scope, key:randomUUID(), trigger};
  const action = visibleAssetAction.value;
  if (!visibleMembers.value.length) { closeVisibleAssetAction(); return; }
  if (visibleMembers.value.length === 1) selectVisibleMember(visibleMembers.value[0].id);
  await nextTick();
  if (visibleAssetAction.value === action && !visibleAssetDialog.value?.open) visibleAssetDialog.value?.showModal();
}
function selectVisibleMember(id: number) {
  const action = visibleAssetAction.value;
  const account = visibleMembers.value.find(a => a.id === id);
  if (!action || !account || visibleSelectedId.value !== undefined) return;
  visibleSelectedId.value = id;
  if (action.operation === "edit") {
    closeVisibleAssetAction(false);
    open("editAccount", {...account, book:book.value, currency:account.currency});
  } else if (action.operation === "hide") void commitVisibleAssetAction();
  else void nextTick(() => visibleAssetConfirm.value?.focusFirst());
}
async function commitVisibleAssetAction() {
  const action = visibleAssetAction.value, account = visibleSelected.value;
  if (!action || !account || action.operation === "edit" || visibleActionBusy.value) return;
  visibleActionBusy.value = true;
  visibleActionError.value = "";
  try {
    await writeAssetOrganization(action.operation === "hide" ? "hide" : "deleteVisible", account.id, undefined, action.key);
    if (visibleAssetAction.value === action) closeVisibleAssetAction();
  } catch (e) {
    if (visibleAssetAction.value === action) visibleActionError.value = e instanceof Error ? e.message : String(e);
  } finally { visibleActionBusy.value = false; }
}
function sectionSubtotal(section: string) {
  if (section === creditSection) {
    // Display grouping (including collapse and visibility) does not alter the
    // ordinary subtotal's inclusion/ledger scope or add a combined row twice.
    const members = listedAccounts.value.filter(a => groupFor(a) === section && accountGroup(a) === creditSection);
    return creditGroupSubtotal(members, true);
  }
  if (section === fundsSection) {
    // Use the subtotal's account scope, independent of display currency or
    // collapsed/hidden presentation rows. Each ledger account is valued once.
    const members = listedAccounts.value.filter(a => a.included && groupFor(a) === section);
    const balance = cnyAssetBalance(members);
    return `余额：${typeof balance === "bigint" ? yuanSymbol.value + formatCnyCents(balance) : balance}`;
  }
  if (assetRows.value.get(section)?.some(row => row.members.length > 1)) {
    const totals = new Map<string, number>();
    for (const a of listedAccounts.value) {
      if (a.included && groupFor(a) === section)
        totals.set(a.currency, (totals.get(a.currency) ?? 0) + (assetLoanValuation(a)?.balance ?? a.balance));
    }
    if (totals.size)
      return [...totals].map(([code, amount]) => code + " " + display(amount, code)).join(" · ");
  }
  const total = included.value
    .filter(a => !archivedIds.value.has(a.id) && groupFor(a) === section)
    .reduce((sum, a) => sum + (assetLoanValuation(a)?.balance ?? a.balance), 0);
  return currency.value + " " + display(total);
}
function loanTotal(kind: string) {
  // Like the active management list, do not include archived accounts.
  // Keep the existing valuation cutoff, currency and inclusion preference.
  return included.value.filter(a => a.kind === kind && !archivedIds.value.has(a.id) && isPersonalLoan(a))
    .reduce((sum, a) => sum + Math.abs(a.balance), 0);
}
function assetMoney(amount: number, code: string) {
  const formatted = display(amount, code);
  return hidden.value ? formatted : `${code === "CNY" ? describe(code).symbol : code} ${formatted}`;
}
function creditAssetMoney(amount: number, code: string) {
  return hidden.value ? "••••" : withCurrencySign(fmt(amount, code), describe(code).symbol);
}
function withCurrencySign(formatted: string, symbol: string) {
  return formatted.startsWith("-") ? `-${symbol}${formatted.slice(1)}` : symbol + formatted;
}
function assetSummaryText(amount: number | undefined, mobile: boolean) {
  if (hidden.value) return mobile ? "* * *" : "••••";
  if (amount == null) return valuationFailed.value ? "不可用" : "读取中";
  return mobile ? assetMoney(amount, currency.value) : display(amount);
}
const phoneAssetSummary = (amount: number) => assetSummaryText(amount, true);
const yuanSymbol = computed(() => describe("CNY").symbol);
function nativeAssetBalance(member: Row) {
  return valuation.value?.balances?.[member.id] ?? hiddenAssetNativeBalances.value.get(member.id) ?? 0;
}
function assetLoanValuation(member: Row) {
  if (!["loan", "mortgage"].includes(accountCreditProfile(member) ?? "")) return;
  const quoted = valuation.value?.loanDisplay?.[member.id];
  return {balance: quoted?.balance ?? nativeAssetBalance(member), verified: quoted != null};
}
function assetValuedBalance(member: Row) {
  return assetLoanValuation(member)?.balance ?? nativeAssetBalance(member);
}
function cnyAssetBalance(members: Row[], debtsOnly = false, wholeCard = false) {
  if (hidden.value) return "••••";
  if (!valuation.value || !hasActiveBookState.value) return wholeCard ? "—" : valuationFailed.value ? "不可用" : "读取中";
  let cents = 0n;
  const seen = new Set<number>();
  for (const member of members) {
    if (seen.has(member.id)) continue;
    seen.add(member.id);
    if (debtsOnly && assetValuedBalance(member) >= 0) continue;
    const value = valuation.value.balancesCny?.[member.id];
    if (value === null) return wholeCard ? "—" : "缺少汇率";
    if (typeof value !== "string" || !/^-?\d+$/.test(value)) return wholeCard ? "—" : "不可用";
    const amount = BigInt(value);
    cents += debtsOnly ? (amount < 0n ? -amount : 0n) : amount;
  }
  return cents;
}
function creditGroupSubtotal(members: Row[], includedOnly = false) {
  const scoped = members.filter(a => accountGroup(a) === creditSection);
  const debts = scoped.filter(a => !includedOnly || a.included);
  const code = scoped[0]?.currency ?? "CNY";
  if (scoped.every(a => a.currency === code)) {
    const text = hidden.value ? "••••" : !valuation.value || !hasActiveBookState.value
      ? valuationFailed.value ? "不可用" : "读取中"
      : creditAssetMoney(debts.reduce((total, a) => total - Math.min(0, assetValuedBalance(a)), 0), code);
    return `欠款: ${text}`;
  }
  const grouped = new Set<number>();
  let cardDebt = 0n;
  for (const row of [...groupAssetRows(scoped, s.accountPresentationGroups ?? [], groupFor, groupScope).values()].flat()) {
    if (!isMultiCurrencyCreditGroup(row.members)) continue;
    const counted = row.members.filter(a => !includedOnly || a.included);
    if (!counted.length) continue;
    counted.forEach(a => grouped.add(a.id));
    // A credited CNY contribution can reduce the total without changing any
    // member's original-currency balance or its sign.
    const value = cnyAssetBalance(counted, false, true);
    if (typeof value !== "bigint") return `欠款: ${value}`;
    if (value < 0n) cardDebt -= value;
  }
  const rest = debts.filter(a => !grouped.has(a.id));
  const cents = rest.length || !grouped.size ? cnyAssetBalance(rest, true) : 0n;
  return `欠款: ${typeof cents === "bigint" ? yuanSymbol.value + formatCnyCents(cardDebt + cents) : cents}`;
}
function formatCnyCents(cents: bigint) {
  // Apply the display preference to the exact sum of individually valued cents.
  const digits = personal.value.minimumDecimals;
  const step = 10n ** BigInt(Math.max(0, 2 - digits));
  const rounded = ((cents < 0n ? -cents : cents) + step / 2n) / step * step;
  const whole = (rounded / 100n).toLocaleString("zh-CN", {useGrouping: personal.value.groupThousands});
  const fraction = String(rounded % 100n).padStart(2, "0").slice(0, digits).padEnd(digits, "0");
  return `${cents < 0n && rounded ? "-" : ""}${whole}${digits ? "." + fraction : ""}`;
}
function formatCnyMoney(cents: bigint) {
  return withCurrencySign(formatCnyCents(cents), yuanSymbol.value);
}
function assetRowBalance(members: Row[]) {
  if (hidden.value) return "••••";
  const first = members[0];
  if (!first || !hasActiveBookState.value) return "读取中";
  const creditRow = members.every(member => accountGroup(member) === creditSection);
  // A row only needs FX if its confirmed presentation group contains
  // different currencies. Native balances must remain usable without FX.
  if (members.every(member => member.currency === first.currency)) {
    if (creditRow) return creditAssetMoney(members.reduce((sum, member) => sum + assetValuedBalance(member), 0), first.currency);
    return assetMoney(members.reduce((sum, member) => sum + (assetLoanValuation(member)?.balance ?? member.balance), 0), first.currency);
  }
  const balance = cnyAssetBalance(members, false, isMultiCurrencyCreditGroup(members));
  if (typeof balance !== "bigint") return balance === "不可用" ? "余额不可用" : balance;
  return creditRow ? formatCnyMoney(balance) : `${yuanSymbol.value} ${formatCnyCents(balance)}`;
}
function hiddenAssetMoney(amount: number, code: string) {
  return hidden.value ? "••••" : describe(code).symbol + fmt(amount, code);
}
function hiddenAssetBalance(members: Row[]) {
  if (hidden.value) return "••••";
  if (!hasActiveBookState.value) return "读取中";
  if (members.every(member => accountGroup(member) === creditSection)) return assetRowBalance(members);
  const code = members[0].currency;
  if (members.some(a => a.currency !== code)) {
    const result = hiddenAssetSubtotal(members);
    return result === "不可用" ? "余额不可用" : result;
  }
  return hiddenAssetMoney(members.reduce((total, a) => total + assetValuedBalance(a), 0), code);
}
// This is the subtotal of all rows shown in the hidden funds card, even
// when a row is not counted toward the ordinary assets/net-assets summary.
function hiddenAssetSubtotal(members: Row[]) {
  const cents = cnyAssetBalance(members);
  return typeof cents === "bigint" ? "¥" + formatCnyCents(cents) : cents;
}
const assetValuationText = computed(() => accounts.value.some(a => a.currency !== currency.value)
  ? `全账户估值 · ${currency.value} · ${valuation.value?.missing?.length
    ? "缺少汇率：" + valuation.value.missing.join("、")
    : assetSummaryText(valuation.value?.net, false)}`
  : "");
const archivedAccounts = computed(() => accounts.value.filter(a => archivedIds.value.has(a.id)));
const archivedGroups = computed(() => orderedGroupNames(archivedAccounts.value));
const archiveRows = computed(() => groupAssetRows(archivedAccounts.value, s.accountPresentationGroups ?? [], groupFor, groupScope));
const currentArchiveScope = computed(() => archiveAllowed.value && phoneAssetOverlay.value === "archive");
const archiveAccount = computed(() => currentArchiveScope.value ? archivedAccounts.value.find(a => a.id === archiveDetailId.value) : undefined);
watch(archiveAccount, account => {
  if (!account && currentArchiveScope.value) dismissArchivedDetail();
});
function isArchivedAccount(id: unknown) {
  return archivedAccounts.value.some(account => account.id === id);
}
function archivedAssetBalance(account: Row) {
  const loan = assetLoanValuation(account);
  if (loan) return creditAssetMoney(loan.balance, account.currency);
  const amount = display(account.balance, account.currency);
  return hidden.value ? amount : describe(account.currency).symbol + amount;
}
const phoneSavingsWidth = usePhoneSavingsWidth();
const savingMethods: Record<string,string> = {fixed:"定额存钱法", flexible:"灵活存钱法", "52-week":"52周存钱法", "365-day":"365存钱法"};
function selectMonth(e: Event) {
  const input = e.target as HTMLInputElement;
  if (!input.value) {
    input.value = month.value;
    return;
  }
  month.value = input.value;
  selectDay(1);
}
function selectDay(n: number) {
  day.value = month.value + "-" + String(n).padStart(2, "0");
}
const weekdays = computed(() => {
  const labels = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return [...labels.slice(timePrefs.value.weekStart), ...labels.slice(0, timePrefs.value.weekStart)];
});
const monthPadding = computed(() => {
  const first = month.value + "-01";
  const count = (new Date(first + "T00:00:00Z").getUTCDay() + 7 - timePrefs.value.weekStart) % 7;
  const outside = (index: number) => {
    const date = moveDate(first, index);
    return { n: Number(date.slice(-2)), lunar: lunarDayText(date) };
  };
  return {
    before: Array.from({ length: count }, (_, i) => outside(i - count)),
    after: Array.from({ length: (7 - (count + lastDay.value) % 7) % 7 }, (_, i) => outside(lastDay.value + i)),
  };
});
const calendarDays = computed(() => Array.from({ length: lastDay.value }, (_, index) => {
  const n = index + 1;
  const date = month.value + "-" + String(n).padStart(2, "0");
  const totals = summaryData.value.days?.[date];
  const hasExpense = Boolean(totals?.expense || totals?.hasExpense);
  const hasIncome = Boolean(totals?.income || totals?.hasIncome);
  return {
    n, date,
    expense: hasExpense ? totals.expense : null,
    income: hasIncome ? totals.income : null,
    lunar: summaryData.value.days && !hasExpense && !hasIncome ? lunarDayText(date) : "",
  };
}));
const heatMaximum = computed(()=>Math.max(0,...calendarDays.value.map(c=>Math.abs(c.expense ?? 0)+Math.abs(c.income ?? 0))));
const heatmap = computed(()=>devicePrefs.value.calendar === '热力图');
function fmt(n:number,code=currency.value){return ledgerFmt(n,code)}
function display(n: number, code = currency.value) {
  return hidden.value ? "••••" : fmt(n, code);
}
async function act(action: string, data: Row) {
  await run(async () => {
    await write(action, { date: today(), ...data });
    feedback.value = "已保存";
  });
}
const rootTab = computed(
  () => route.value in tabs && !(route.value === "books" && calendar.value),
);
const bottomEntry = computed(() => !tablet.value && rootTab.value && ledgerPage.value && !!s.books.length && personal.value.homeButtonStyle === "inline");
const symbols: Record<string, string> = {
  books: "dockBook", assets: "dockStack", savings: "dockDrop", reports: "dockBars",
};
const railSymbols: Record<string, string> = { ...symbols, books: "railBook", settings: "railSettings" };
const metrics = computed(() => ["收支", ...(budgetEnabled.value ? ["预算"] : []), ...(s.settings.claims ? ["报销"] : [])]);
watch(() => s.settings.claims, enabled => { if (!enabled && summary.value === "报销") summary.value = "收支" });
watch(budgetEnabled, enabled => { if (!enabled && summary.value === "预算") summary.value = "收支" });
const amountMode = ref(0);
const amounts = computed(() => [
  { key: "expense", label: "本" + periodName.value + "总支出", short: "总支出", value: expense.value },
  { key: "income", label: "本" + periodName.value + "总收入", short: "总收入", value: income.value },
  { key: "balance", label: "本" + periodName.value + "结余", short: "结余", value: income.value - expense.value },
]);
const offset = ref(0);
const previous = ref(summary.value);
let gesture: { id: number; x: number; y: number; horizontal: boolean } | undefined;
function position(metric: string) {
  return metrics.value.indexOf(metric) - metrics.value.indexOf(summary.value);
}
function slide(delta: number) {
  const next = metrics.value[metrics.value.indexOf(summary.value) + delta];
  if (!next) return;
  previous.value = summary.value;
  summary.value = next;
  offset.value = 0;
}
function startDrag(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest("select,button")) return;
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function moveDrag(e: PointerEvent) {
  if (gesture?.id !== e.pointerId) return;
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
  if (!gesture.horizontal) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
    if (Math.abs(dy) > Math.abs(dx)) { gesture = undefined; return; }
    gesture.horizontal = true;
  }
  const width = (e.currentTarget as HTMLElement).clientWidth;
  const index = metrics.value.indexOf(summary.value);
  offset.value = Math.max(index === metrics.value.length - 1 ? 0 : -width,
    Math.min(index === 0 ? 0 : width, dx));
}
function endDrag(e: PointerEvent) {
  if (gesture?.id !== e.pointerId) return;
  if (e.type === "pointerup") moveDrag(e);
  if (gesture && !gesture.horizontal && e.type === "pointerup" && summary.value === "报销") nav("claims");
  const dx = offset.value;
  gesture = undefined;
  if (dx) {
    previous.value = metrics.value.find(k => position(k) === (dx < 0 ? 1 : -1))!;
    if (e.type === "pointerup" && Math.abs(dx) >= 18) slide(dx < 0 ? 1 : -1);
    else offset.value = 0;
  }
}
function addTransaction() {
  const date = (calendar.value || home.value || (filteredLedger.value && range.value !== "按月查看")) && day.value.startsWith(month.value + "-")
    ? day.value : month.value === today().slice(0, 7) ? today() : month.value + "-01";
  open("entry", { date });
}
// Pointer Events cover mouse, pen and touch. Keep the release guard on the
// window because opening the template list removes the original button.
const templateButton = ref<HTMLButtonElement>();
const templateShortcut = computed(() => ledgerPage.value && !!s.settings.templatesEnabled);
let press: { id: number, x: number, y: number, timer: number } | undefined;
let blockedPointer: number | undefined;
let releaseTimer: number | undefined;

function clearClickGuard() {
  window.clearTimeout(releaseTimer);
  blockedPointer = undefined;
}
function cancelTemplatePress() {
  if (!press) return;
  window.clearTimeout(press.timer);
  blockedPointer = press.id;
  press = undefined;
}
function startTemplatePress(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  const button = event.currentTarget as HTMLButtonElement;
  // Releases and movement are also observed on window when capture is unavailable.
  if (event.isTrusted) button.setPointerCapture?.(event.pointerId);
  press = {
    id: event.pointerId, x: event.clientX, y: event.clientY,
    timer: window.setTimeout(() => {
      cancelTemplatePress();
      if (templateShortcut.value && button.isConnected) nav("templateList");
    }, 550),
  };
}
function moveTemplatePress(event: PointerEvent) {
  if (press?.id === event.pointerId &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10)
    cancelTemplatePress();
}
function endTemplatePress(event: PointerEvent) {
  if (press?.id === event.pointerId) {
    moveTemplatePress(event);
    if (event.type === "pointercancel") cancelTemplatePress();
    if (press) window.clearTimeout(press.timer);
    press = undefined;
  }
  if (blockedPointer === event.pointerId)
    releaseTimer = window.setTimeout(clearClickGuard, 800);
}
function guardTemplateClick(event: MouseEvent) {
  if (blockedPointer === undefined || !event.detail) return;
  if ("pointerId" in event && event.pointerId !== blockedPointer) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  clearClickGuard();
}
function templateKey(event: KeyboardEvent) {
  if (event.key !== "Enter" || !event.shiftKey) return;
  event.preventDefault();
  if (!event.repeat) {
    cancelTemplatePress();
    nav("templateList");
  }
}
function templateContextMenu(event: MouseEvent) {
  if (press) event.preventDefault();
}
const templateButtonBindings = computed(() => templateShortcut.value ? {
  title: "长按或按 Shift+Enter 选择模板",
  "aria-keyshortcuts": "Shift+Enter",
  style: { WebkitTouchCallout: "none", userSelect: "none" } as const,
  onPointerdown: startTemplatePress,
  onContextmenu: templateContextMenu,
  onLostpointercapture: (event: PointerEvent) => {
    if (press?.id === event.pointerId) cancelTemplatePress();
  },
  onBlur: cancelTemplatePress,
  onKeydown: templateKey,
} : {});
watch([templateButton, templateShortcut, route, calendar], cancelTemplatePress, { flush: "sync" });
const pressListeners = new AbortController();
onMounted(() => {
  const options = { capture: true, signal: pressListeners.signal };
  window.addEventListener("pointerdown", (event) => {
    if (press) cancelTemplatePress();
    if (event.isPrimary) clearClickGuard();
  }, options);
  window.addEventListener("pointermove", moveTemplatePress, options);
  window.addEventListener("pointerup", endTemplatePress, options);
  window.addEventListener("pointercancel", endTemplatePress, options);
  window.addEventListener("scroll", cancelTemplatePress, options);
  window.addEventListener("blur", cancelTemplatePress, { signal: pressListeners.signal });
  window.addEventListener("click", guardTemplateClick, options);
});
onBeforeUnmount(() => {
  pressListeners.abort();
  cancelTemplatePress();
  clearClickGuard();
});
const lunar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese-nu-latn", {
  day: "numeric", timeZone: "Asia/Shanghai",
});
function lunarDayText(day: string) {
  if (lunar.resolvedOptions().calendar !== "chinese") return "";
  const date = day + "T12:00:00+08:00";
  const d = Number(lunar.formatToParts(new Date(date)).find(p => p.type === "day")?.value);
  if (!(d >= 1 && d <= 30)) return "";
  if (d % 10 === 0) return ["初十", "二十", "三十"][d / 10 - 1];
  return ["初", "十", "廿"][Math.floor(d / 10)] + "一二三四五六七八九"[d % 10 - 1];
}
function monthDayLabel(date: string) {
  return Number(date.slice(5, 7)) + "月" + Number(date.slice(8, 10)) + "日";
}
function shiftRange(delta: number) {
  if (range.value === "按年查看") return shiftMonth(delta * 12);
  const next = moveDate(interval.value[0], delta * 7);
  month.value = next.slice(0,7);
  day.value = next;
}
const periodName = computed(() => filteredLedger.value ? range.value[1] : "月");
function shiftMonth(delta: number) {
  const [year, m] = month.value.split("-").map(Number);
  const next = new Date(year, m - 1 + delta, 1);
  month.value =
    next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0");
  selectDay(1);
}
const focusProfilePassword = ref(route.value === "password" || Boolean(history.state?.focusPassword));

const pageTitle = ref<HTMLElement>();
const compactReportHeader = computed(() => route.value === "reports" && !tablet.value && rootTab.value);
const reportTitleCompact = ref(false);
watch([compactReportHeader, pageTitle, assetHeader], ([active, title, header], _, cleanup) => {
  reportTitleCompact.value = false;
  if (!active || !title || !header) return;
  const sync = () => { reportTitleCompact.value = title.getBoundingClientRect().bottom <= header.getBoundingClientRect().bottom; };
  sync();
  window.addEventListener("scroll", sync, { passive: true });
  window.addEventListener("resize", sync);
  cleanup(() => {
    window.removeEventListener("scroll", sync);
    window.removeEventListener("resize", sync);
  });
}, { flush: "post" });
watch([phoneAssetHome, phoneAssetDetail, pageTitle, assetHeader], ([active, detailOpen, title, header], _, cleanup) => {
  assetTitleCompact.value = false;
  if (!active || detailOpen || !title || !header) return;
  function sync() {
    if (title && header) assetTitleCompact.value = title.getBoundingClientRect().bottom <= header.getBoundingClientRect().bottom;
  }
  sync();
  window.addEventListener("scroll", sync, { passive: true });
  window.addEventListener("resize", sync);
  cleanup(() => {
    window.removeEventListener("scroll", sync);
    window.removeEventListener("resize", sync);
  });
}, { flush: "post" });
watch([route, calendar], async ([current], [previous]) => {
  manageCategories.value=false;
  focusProfilePassword.value = route.value === "password" || Boolean(history.state?.focusPassword);
  await nextTick();
  if (route.value !== current || loanPage.value) return;
  if (current === "assets" && readLoanRoute(previous)) {
    const origin = loanHomeReturn(history.state, profileId.value, book.value);
    if (origin) {
      window.scrollTo(0, origin.scroll);
      const trigger = assetHeader.value?.closest("main")?.querySelector<HTMLElement>(`[data-loan-entry="${origin.kind}"]`);
      (trigger ?? pageTitle.value)?.focus({ preventScroll: true });
      return;
    }
  }
  if (route.value === "settings" && previous === "profile") {
    document.querySelector<HTMLButtonElement>(".settings-identity button")?.focus();
    return;
  }
  if (rootTab.value && previous in tabs && route.value !== previous) {
    window.scrollTo(0, 0);
    pageTitle.value?.closest("main")?.scrollTo(0, 0);
  }
  pageTitle.value?.focus({ preventScroll: true });
});
const menuTrigger = ref<HTMLButtonElement>();
const popover = ref<HTMLElement>();
const menuPosition = ref({ left: "0px", top: "0px" });
async function toggleMenu(kind: Exclude<typeof menu.value, false>, event: MouseEvent) {
  const trigger = event.currentTarget as HTMLButtonElement;
  if (menu.value === kind && menuTrigger.value === trigger) return dismissMenu();
  menuTrigger.value = trigger;
  menu.value = kind;
  await nextTick();
  const panel = popover.value;
  if (!panel || kind === "ledger") return;
  const rect = trigger.getBoundingClientRect();
  const rail = trigger.closest(".ipad-rail");
  menuPosition.value = {
    left: Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, rail ? rect.right + 8 : rect.right - panel.offsetWidth)) + "px",
    top: Math.max(8, Math.min(innerHeight - panel.offsetHeight - 8, rail ? rect.top : rect.bottom + 5)) + "px",
  };
  panel.querySelector<HTMLElement>("button,input,select")?.focus();
}
async function dismissMenu() {
  menu.value = false;
  await nextTick();
  menuTrigger.value?.focus({ preventScroll: true });
}
function outsideMenu(event: Event) {
  const target = event.target as Element;
  if (phoneAssetHome.value && target.closest("dialog.currency-sheet[open]")) return false;
  return menu.value && !target.closest("[data-menu-trigger], .popover, .ledger-panel, .ticket-wrap");
}
document.addEventListener("pointerdown", event => {
  if (outsideMenu(event)) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
document.addEventListener("click", event => {
  if (!outsideMenu(event)) return;
  event.preventDefault();
  event.stopPropagation();
  dismissMenu();
}, true);
window.addEventListener("resize", () => { if (menu.value) dismissMenu(); });
const detailDialog = ref<HTMLDialogElement>();
const billMessage = ref("");
let benefitMessageTimer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(benefitMessageTimer));
const billFlagPending = ref(false);
let billViewEpoch = 0;
const billDetail = ref<InstanceType<typeof BillDetail>>();
const billOrigin = shallowRef<{key: string; path: string; trigger?: HTMLElement; scroll: number; parent?: BillModalParent; readOnly: boolean; after?: (row: Row) => void; returning?: boolean}>();
function openBillDetail(row: Row, trigger?: HTMLElement, parent?: BillModalParent, readOnly = false) {
  if (!user.value || !profileId.value || !s.books.some(b => b.id === row.book) ||
      (row.owner != null && row.owner !== profileId.value) || detail.value || editor.value || deletion.value) return;
  const key = randomUUID();
  billOrigin.value = {key, path: location.hash, trigger: trigger ?? (document.activeElement as HTMLElement | undefined), scroll: window.scrollY, parent, readOnly};
  history.pushState({...history.state, billReceipt: key}, "");
  detail.value = row;
}
const billEditor = shallowRef<{key: string; path: string; id: number; book: number; owner: number;
  trigger: HTMLElement; scroll: number; parents: {dialog: HTMLDialogElement; scroll: number; scope?: BillModalParent}[]; returning?: boolean}>();
const billDeletion = shallowRef<{key: string; hash: string; id: number; trigger: HTMLElement; returning?: boolean; committed?: boolean}>();
function startBillEditor(action: string, values: Row, target: HTMLElement) {
  const row = detail.value;
  if (!row || editor.value || billEditor.value || deletion.value || billFlagPending.value || transferBenefitEditor.value) return;
  const managedParent = billOrigin.value?.parent, view = accountTransaction.value?.view;
  const lower = view === "hidden" || (view === "creditGroup" && activeAssetCreditGroup.value?.surface === "hidden")
    ? hiddenAssetsDialog.value : undefined;
  const upper = view === "creditGroup" ? creditGroupDialog.value : managedParent?.dialog;
  // Open native parents make the editor (a Teleport outside them) inert.
  const parents = [lower, upper].flatMap(dialog => dialog?.open
    ? [{dialog, scroll: dialog.scrollTop, scope: managedParent?.dialog === dialog ? managedParent : undefined}] : []);
  const key = randomUUID();
  billEditor.value = {key, path: location.hash, id: row.id, book: row.book, owner: profileId.value, trigger: target,
    scroll: billDetail.value?.scrollBody?.scrollTop ?? 0, parents};
  history.pushState({...history.state, billEditor: key}, "");
  detailDialog.value?.close();
  for (const {dialog, scope} of [...parents].reverse()) {
    if (scope) scope.suspend();
    else dialog.close();
  }
  open(action, {...values, billDetail: action !== "entry"});
}
function finishBillEditor(resumeParents: boolean, reopenReceipt = resumeParents) {
  const session = billEditor.value;
  if (!session) return;
  billEditor.value = undefined;
  editor.value = "";
  seed.value = {};
  if (history.state?.billEditor === session.key) {
    const {billEditor: _edit, ...state} = history.state;
    history.replaceState(state, "");
  }
  // Resume bottom-to-top before restoring the bill and focus.
  for (const {dialog, scope, scroll} of session.parents) {
    if (scope) scope.resume(resumeParents);
    else if (resumeParents && dialog.isConnected && !dialog.open) dialog.showModal();
    if (resumeParents && dialog.open) dialog.scrollTop = scroll;
  }
  if (!reopenReceipt) return;
  void nextTick(() => {
    if (billEditor.value || session.owner !== profileId.value || detail.value?.id !== session.id || detail.value?.book !== session.book) return;
    if (detailDialog.value && !detailDialog.value.open) detailDialog.value.showModal();
    if (billDetail.value?.scrollBody) billDetail.value.scrollBody.scrollTop = session.scroll;
    if (session.trigger.isConnected) session.trigger.focus({preventScroll: true});
  });
}
function isSameBillReceipt(state: {billReceipt?: string; categoryReportReceipt?: boolean; categoryReport?: string; accountTransaction?: string} | null) {
  return !!detail.value && (billOrigin.value
    ? state?.billReceipt === billOrigin.value.key : categoryReceipt.value
    ? state?.categoryReportReceipt === true && state.categoryReport === categoryReceipt.value.token
    : !!accountTransaction.value && state?.accountTransaction === accountTransaction.value.key);
}
function syncBillHistory(event: PopStateEvent) {
  const benefit = transferBenefitEditor.value;
  if (benefit && event.state?.billTransferBenefit !== benefit.key) {
    const sameReceipt = benefit.path === location.hash && benefitScopeCurrent(benefit) && isSameBillReceipt(event.state);
    finishTransferBenefitEditor(sameReceipt);
    if (sameReceipt) return true;
  }
  if (billDetail.value?.syncFieldHistory(event)) return true;
  const removing = billDeletion.value;
  if (removing && event.state?.billDelete !== removing.key) {
    const sameReceipt = removing.hash === location.hash && isSameBillReceipt(event.state);
    closeDeletion(sameReceipt && !removing.committed);
    if (sameReceipt) {
      if (removing.committed && detail.value?.id === removing.id) dismissTransactionDetail();
      return true;
    }
  }
  const session = billEditor.value;
  if (session && event.state?.billEditor !== session.key) {
    const sameRoute = session.path === location.hash && session.owner === profileId.value;
    const sameReceipt = sameRoute && isSameBillReceipt(event.state);
    const accountOrigin = accountTransaction.value;
    const sameParent = sameRoute && (accountOrigin ? isAccountTransactionParent(event, accountOrigin) :
      !!billOrigin.value?.parent?.dialog.isConnected);
    finishBillEditor(sameReceipt || sameParent, sameReceipt);
    if (sameReceipt) return true;
  }
  const origin = billOrigin.value;
  if (origin && event.state?.billReceipt !== origin.key) {
    const samePage = origin.path === location.hash && (!benefit || benefitScopeCurrent(benefit));
    finishTransactionDetail(samePage);
    if (samePage) return true;
  }
  return false;
}
const billReadOnly = computed(() => {
  if (billOrigin.value?.readOnly || archiveTransactionReadOnly.value) return true;
  const row = detail.value;
  if (!row) return false;
  const archived: number[] = preferences(row.book).archivedAccounts ?? [];
  return row.postings?.some(([id]: [number]) => archived.includes(id)) ||
    creditGroupRepaymentReceipt(row)?.members.some(id => archived.includes(id)) || false;
});
const canEditBill = computed(() => !!detail.value?.canEdit && !billReadOnly.value && !hidden.value &&
  !isTransferBenefitIncome(detail.value) && !isCreditGroupRepayment(detail.value));
const billFieldEdits = computed(() => {
  const row = detail.value;
  if (!row || billFlagPending.value) return [];
  const transferBenefit = transferBenefitBasis.value;
  if (!canEditBill.value) return transferBenefit ? ["优惠"] : [];
  const move = row.kind === "transfer" || row.kind === "repayment";
  const fields = ["时间", "金额", "备注"];
  if (row.kind === "expense" || row.kind === "income") fields.push("类型", "账户");
  if (row.kind === "expense" || transferBenefit) fields.push("优惠");
  if (tagCatalog(row.book).enabled) fields.push("标签");
  if (locationPreferences.value.enabled) fields.push("位置");
  if (move) {
    fields.push("转出账户", "转入账户");
    const codes = row.postings.map(([id]: [number]) => s.accounts.find(a => a.id === id)?.currency);
    if (codes[0] && codes[1] && codes[0] !== codes[1]) fields.push("实收");
    if (row.confirmedRate) fields.push("汇率");
  }
  if (!row.postings.length) fields.push("货币");
  return fields;
});
const billCopyDraft = computed(() => detail.value && !billReadOnly.value && !hidden.value && !isTransferBenefitIncome(detail.value)
  ? draftFor(detail.value) : undefined);
const billClaimed = computed(() => !!detail.value && (s.claims.some(c => c.event === detail.value?.id) || !!detail.value.claim || detail.value.isReimbursementReceipt === true));
function billAction(action: string, target: HTMLElement) {
  const row = detail.value;
  if (!row || editor.value || deletion.value || billFlagPending.value || transferBenefitEditor.value || transferBenefitPending.value) return;
  if (isTransferBenefitIncome(row)) {
    if (action !== "correct" && action !== "deleteEntry") return;
    billMessage.value = action === "correct" ? "此账单不支持修改" : "请返回原始账单处理删除";
    clearTimeout(benefitMessageTimer);
    benefitMessageTimer = setTimeout(() => { billMessage.value = ""; }, 3000);
    return;
  }
  if (billReadOnly.value) return;
  billMessage.value = "";
  if (hidden.value && action !== "deleteEntry") { billMessage.value = "请先取消金额遮蔽再操作。"; return; }
  if (action === "correct") {
    if (canEditBill.value) startBillEditor(action, correctionSeed(row), target);
    else billMessage.value = row.editBlockReason || "这笔账单不支持编辑。";
  } else if (action === "deleteEntry") {
    if (!row.canDelete) { billMessage.value = row.deleteBlockReason || "这笔账单不支持删除。"; return; }
    const key = randomUUID();
    billDeletion.value = {key, hash: location.hash, id:row.id, trigger:target};
    history.pushState({...history.state, billDelete: key}, "");
    deletingReceipt.value = row.kind === "receipt" || row.isReimbursementReceipt === true;
    deletingTransferBenefit.value = row.kind === "transfer" ? row.transferBenefit?.mode : undefined;
    deletion.value = {book: row.book, id: row.id, version: row.version ?? 1, owner: profileId.value, key: randomUUID(), date: today()};
    deleteError.value = "";
    void nextTick(() => deleteDialog.value?.showModal());
  } else if (action === "refund") {
    if (row.canRefund && !isCreditGroupRepayment(row)) startBillEditor(action, refundSeed(row), target);
    else billMessage.value = "这笔账单没有可登记的退款，或退款功能已关闭。";
  } else if (action === "copy") {
    if (billCopyDraft.value) startBillEditor("entry", billCopyDraft.value, target);
  } else if (action === "saveTemplate") {
    if (!["expense", "income", "transfer"].includes(row.kind)) { billMessage.value = "此账单类型不能存为模板。"; return; }
    const {original: _row, id: _id, version: _version, ...values} = correctionSeed(row);
    startBillEditor(action, {...values, confirmedRate: row.confirmedRate, rateTarget: row.rateTarget, billTemplate: true}, target);
  }
}
function editBillField(field: string, target: HTMLElement) {
  const row = detail.value;
  if (!row || !billFieldEdits.value.includes(field)) return;
  if (field === "优惠" && row.kind === "transfer") startTransferBenefitEditor(row, target);
  else startBillEditor("correct", {...correctionSeed(row), billField: field}, target);
}
async function setBillFlag(flag: "claim" | "excludeStats" | "excludeBudget") {
  const row = detail.value, owner = profileId.value, activeBook = book.value;
  if (!row || !owner || isTransferBenefitIncome(row) || isCreditGroupRepayment(row) || billReadOnly.value || billFlagPending.value || billEditor.value || deletion.value ||
      transferBenefitEditor.value || transferBenefitPending.value) return;
  billMessage.value = "";
  const epoch = billViewEpoch;
  const scope = () => epoch === billViewEpoch && owner === profileId.value && activeBook === book.value &&
    detail.value?.id === row.id && detail.value?.book === row.book;
  if (flag === "claim") {
    if (billClaimed.value) { billMessage.value = "这笔账单已有报销记录，不能在此取消。"; return; }
    if (row.kind !== "expense" || row.expense <= 0 || !s.settings.claims) {
      billMessage.value = "仅有可报销余额的支出可标记为待报销，请先启用报销功能。"; return;
    }
  } else if (!row.canEdit) { billMessage.value = row.editBlockReason || "这笔账单不支持修改统计标记。"; return; }
  const lock = {owner, book: row.book, version: row.version ?? 1};
  const readBack = () => {
    if (!scope()) return;
    const fresh = s.events.find(event => event.id === row.id && event.book === row.book);
    if (fresh) detail.value = fresh;
  };
  billFlagPending.value = true;
  try {
    if (flag === "claim") await write("claim", {...lock, event: row.id, currency: row.currency, date: today()});
    else await write("setBillFlag", {...lock, id: row.id, flag, value: row[flag] !== true});
    readBack();
    if (scope() && (flag === "claim" ? !billClaimed.value : (detail.value?.[flag] === true) === (row[flag] === true)))
      billMessage.value = "暂未读到更新后的账单，请返回后重新打开确认。";
  } catch (err) {
    if (!scope()) return;
    try { await reload(false, owner); readBack(); }
    catch { /* Keep last confirmed state and show the original write error. */ }
    if (scope()) billMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    billFlagPending.value = false;
  }
}
function finishTemplate(used: boolean) {
  if (billEditor.value) closeEditor();
  else { editor.value = ""; if (used && s.settings.templateReturnHome) nav("books"); }
}


type AccountTransactionOrigin = {
  key: string; id: number; account: number; scope: string; path: string; scroll?: number;
  view: "asset" | "hidden" | "archive" | "creditGroup"; groupToken?: string;
  trigger: HTMLElement; returning?: boolean; after?: (row: Row) => void; loanPrincipal?: number;
};
const accountTransaction = shallowRef<AccountTransactionOrigin>();
const archiveTransactionReadOnly = computed(() => accountTransaction.value?.view === "archive" ||
  (accountTransaction.value?.view === "creditGroup" && activeAssetCreditGroup.value?.surface === "archive"));
const accountTransactionNote = computed(() => {
  const event = detail.value, origin = accountTransaction.value;
  if (!event || !origin) return event?.note;
  return accountOpening(s.historicalAccountOpenings, book.value, origin.account)?.notes[event.id] ?? event.note;
});
const accountTransactionError = ref("");
const transactionUnavailable = "流水不存在或当前不可查看";
function currentBookTransaction(id: number) {
  return user.value && book.value ? s.events.find(e => e.id === id && e.book === book.value) : undefined;
}
function openReimbursementTransaction(id: number, trigger: HTMLElement) {
  const event = currentBookTransaction(id);
  if (!event) { error.value = transactionUnavailable; return; }
  if (error.value === transactionUnavailable) error.value = "";
  openBillDetail(event, trigger);
}
function sameAccountTransactionOrigin(origin: AccountTransactionOrigin) {
  if (origin.scope !== hiddenScope.value || origin.path !== route.value) return false;
  if (origin.view === "creditGroup") return !!origin.groupToken && origin.groupToken === activeAssetCreditGroup.value?.token &&
    !!creditGroupMembers.value?.some(a => a.id === origin.account);
  if (origin.view === "archive") return archiveAccount.value?.id === origin.account;
  if (origin.view === "hidden") return hiddenAccount.value?.id === origin.account &&
    (!!hiddenAssetsDialog.value?.open || !!billEditor.value?.parents.some(parent => parent.dialog === hiddenAssetsDialog.value));
  return !currentArchiveScope.value && !hiddenAssetsOpen.value && (loanPage.value?.panel === "detail"
    ? loanPage.value.accountId === origin.account : selectedAccount.value?.id === origin.account);
}
function isTransferBenefitIncome(row?: Row) {
  return row?.kind === "income" && Number.isSafeInteger(row.benefitOf) && row.benefitOf > 0;
}
function ownsCurrentBenefitReceipt(row: Row) {
  return !!user.value && !!profileId.value && row.book === book.value && s.books.some(b => b.id === row.book) &&
    (row.owner == null || row.owner === profileId.value);
}
function readableBenefitAccount(row: Row, id: number) {
  if (!ownsCurrentBenefitReceipt(row)) return;
  const account = s.accounts.find(a => a.id === id && !a.placeholder && (a.assetBook == null || a.assetBook === row.book) &&
    (a.owner == null || a.owner === profileId.value));
  if (!account) return;
  const prefs = preferences(row.book), origin = accountTransaction.value;
  const explicit = origin && sameAccountTransactionOrigin(origin) && (origin.view === "creditGroup"
    ? creditGroupMembers.value?.some(a => a.id === id) : origin.account === id);
  if (prefs.archivedAccounts?.includes(id) && !(explicit && archiveTransactionReadOnly.value)) return;
  if (account.visible === false && prefs.enabled && !prefs.hiddenBills && !explicit) return;
  return account;
}
function visibleBenefitReceipt(id: number) {
  const event = currentBookTransaction(id);
  if (event && ownsCurrentBenefitReceipt(event) && event.postings?.length &&
      event.postings.every(([account]: [number]) => readableBenefitAccount(event, account))) return event;
}
function linkedTransferBenefitFor(row: Row) {
  const from = visibleBenefitReceipt(row.id);
  if (!from || from.kind !== row.kind || !ownsCurrentBenefitReceipt(row)) return;
  const isIncome = isTransferBenefitIncome(from);
  const id = isIncome ? from.benefitOf : from.kind === "transfer" && from.transferBenefit?.mode === "credit" ? from.transferBenefit.incomeId : undefined;
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const target = visibleBenefitReceipt(id);
  if (!target) return;
  const [original, income] = isIncome ? [target, from] : [from, target];
  if (original.kind === "transfer" && isTransferBenefitIncome(income) && income.benefitOf === original.id &&
      original.transferBenefit?.mode === "credit" && original.transferBenefit.incomeId === income.id) return target;
}
const benefitLink = computed(() => detail.value && linkedTransferBenefitFor(detail.value));
const benefitDisplayAccount = computed(() => {
  const row = detail.value;
  if (row?.kind === "transfer" && row.transferBenefit && row.postings?.some(([id]: [number]) => id === row.transferBenefit.account))
    return readableBenefitAccount(row, row.transferBenefit.account);
});
const transferBenefitBasis = computed(() => {
  const row = detail.value;
  if (row?.kind !== "transfer" || row.canSetTransferBenefit !== true || hidden.value || billReadOnly.value || !visibleBenefitReceipt(row.id)) return;
  const missing = unassignedEndpoints(row);
  const out = missing ? missing.out : row.postings?.[0], into = missing ? missing.in : row.postings?.[1];
  const ids = [...new Set([out?.[0], into?.[0]])];
  const choices: TransferBenefitChoice[] = [];
  for (const id of ids) {
    if (typeof id !== "number") continue;
    const a = readableBenefitAccount(row, id);
    if (a && canPostToAccount(row.book, a)) choices.push({id: a.id, name: a.name, currency: a.currency});
  }
  const principal = missing?.principal ?? row.gross ?? Math.abs(out?.[1] ?? 0);
  if (!choices.length || !Number.isSafeInteger(principal) || principal <= 0) return;
  const payer = choices.find(a => a.id === out?.[0] && a.currency === row.currency)?.id;
  return {choices, payer, principal};
});
type TransferBenefitEditor = {
  key: string; path: string; owner: number; book: number; id: number; version: number;
  initial?: TransferBenefit; trigger: HTMLElement; returning?: boolean;
};
const transferBenefitEditor = shallowRef<TransferBenefitEditor>();
const transferBenefitPending = ref(false);
const transferBenefitMessage = ref("");
function benefitScopeCurrent(session: TransferBenefitEditor) {
  const row = detail.value;
  return session.owner === profileId.value && session.book === book.value && !!row && ownsCurrentBenefitReceipt(row) &&
    row.kind === "transfer" && row.id === session.id && session.path === location.hash;
}
function startTransferBenefitEditor(row: Row, trigger: HTMLElement) {
  if (!transferBenefitBasis.value || transferBenefitEditor.value || transferBenefitPending.value ||
      editor.value || deletion.value || billDetail.value?.fieldOpen) return;
  const current = visibleBenefitReceipt(row.id);
  if (current?.canSetTransferBenefit !== true) return;
  const key = randomUUID();
  transferBenefitMessage.value = "";
  transferBenefitEditor.value = {key, path: location.hash, owner: profileId.value, book: row.book,
    id: row.id, version: current.version ?? 1, initial: current.transferBenefit, trigger};
  history.pushState({...history.state, billTransferBenefit: key}, "");
}
function finishTransferBenefitEditor(restore: boolean) {
  const session = transferBenefitEditor.value;
  if (!session) return;
  transferBenefitEditor.value = undefined;
  if (history.state?.billTransferBenefit === session.key) {
    const {billTransferBenefit: _marker, ...state} = history.state;
    history.replaceState(state, "");
  }
  if (restore) void nextTick(() => {
    if (benefitScopeCurrent(session) && session.trigger.isConnected) session.trigger.focus({preventScroll: true});
  });
}
function closeTransferBenefitEditor() {
  const session = transferBenefitEditor.value;
  if (!session || session.returning) return;
  if (history.state?.billTransferBenefit === session.key) { session.returning = true; history.back(); }
  else finishTransferBenefitEditor(benefitScopeCurrent(session));
}
watch(transferBenefitBasis, (basis) => { if (!basis && detail.value) closeTransferBenefitEditor(); });
async function saveTransferBenefit(input: TransferBenefitInput, key: string) {
  const session = transferBenefitEditor.value, basis = transferBenefitBasis.value;
  if (!session || session.returning || transferBenefitPending.value || !benefitScopeCurrent(session) || !basis) return;
  const inSheet = () => transferBenefitEditor.value?.key === session.key && !session.returning && benefitScopeCurrent(session);
  const allowed = basis.choices.find(a => a.id === input.account);
  const cents = Number(input.amount.replace(".", ""));
  if (input.amount !== "0" && (!allowed || (input.mode === "instant" && (basis.payer !== allowed.id || cents > basis.principal)))) {
    transferBenefitMessage.value = "受益账户或立减金额不再有效，请重新选择。";
    return;
  }
  const current = visibleBenefitReceipt(session.id);
  if (current?.canSetTransferBenefit !== true) { closeTransferBenefitEditor(); return; }
  transferBenefitMessage.value = "";
  transferBenefitPending.value = true;
  try {
    let failure = "", writeSucceeded = false;
    if ((current.version ?? 1) === session.version) {
      try {
        await api("write", {action: "setTransferBenefit", data: {owner: session.owner, book: session.book,
          id: session.id, version: session.version, mode: input.mode, amount: input.amount, account: input.account}, key});
        writeSucceeded = true;
      } catch (e) { failure = e instanceof Error ? e.message : "优惠保存失败"; }
    } else failure = "账单版本已更新";
    if (session.owner !== profileId.value || session.book !== book.value || !user.value) return;
    try { await reload(false, session.owner); }
    catch {
      if (inSheet()) transferBenefitMessage.value = writeSucceeded ? "已发送保存请求，暂未读回，请重试确认。" : failure;
      return;
    }
    if (!inSheet()) return;
    const fresh = visibleBenefitReceipt(session.id);
    if (fresh?.kind !== "transfer" || fresh.canSetTransferBenefit !== true) {
      closeTransferBenefitEditor();
      if (benefitScopeCurrent(session)) billMessage.value = "原始账单当前不可修改优惠。";
      return;
    }
    const observed: TransferBenefit | undefined = fresh.transferBenefit;
    if (writeSucceeded && (input.amount === "0" ? !observed : observed?.mode === input.mode &&
        observed.amount === cents && observed.account === input.account && observed.currency === allowed?.currency &&
        (input.mode === "instant" ? observed.incomeId === null : Number.isSafeInteger(observed.incomeId) && observed.incomeId! > 0))) {
      closeTransferBenefitEditor();
      return;
    }
    const version = fresh.version ?? 1;
    if (version !== session.version) {
      transferBenefitEditor.value = {...session, version, initial: observed};
      transferBenefitMessage.value = `${failure ? `${failure}。` : "账单已更新。"}已读取当前优惠，请确认后再保存。`;
    } else transferBenefitMessage.value = failure || "暂未读到更新后的优惠，请重试确认。";
  } finally { transferBenefitPending.value = false; }
}
// A reciprocal link changes the receipt in place, not the history entry,
// account scope, or return target of the surface that opened it.
const benefitAnchor = shallowRef<{id: number; target: number}>();
function showBenefitReceipt(row: Row) {
  detail.value = row;
  void nextTick(() => {
    if (detail.value?.id === row.id && detail.value?.book === row.book && detailDialog.value?.open && !editor.value)
      billDetail.value?.focusBack();
  });
}
function switchTransferBenefitReceipt() {
  const row = detail.value, link = benefitLink.value;
  if (!row || !link || editor.value || deletion.value || billFlagPending.value || billDetail.value?.fieldOpen || transferBenefitEditor.value) return;
  benefitAnchor.value = benefitAnchor.value?.id === link.id ? undefined : {id: row.id, target: link.id};
  showBenefitReceipt(link);
}
watch(() => {
  const origin = benefitAnchor.value;
  if (!origin) return;
  const account = accountTransaction.value;
  const anchor = account ? (sameAccountTransactionOrigin(account) && accountTransactionEvent(account.id, account.account, account.view))
    : visibleBenefitReceipt(origin.id);
  const target = anchor ? linkedTransferBenefitFor(anchor) : undefined;
  return {origin, anchor, target: target?.id === origin.target ? target : undefined};
}, (fresh) => {
  if (!fresh || !detail.value || fresh.origin !== benefitAnchor.value || (deleting.value && !fresh.target)) return;
  if (!fresh.anchor || (!fresh.target && (billEditor.value || billDeletion.value || transferBenefitEditor.value || billDetail.value?.fieldOpen))) {
    dismissUnavailableBill();
    return;
  }
  if (fresh.target) detail.value = fresh.target;
  else { benefitAnchor.value = undefined; showBenefitReceipt(fresh.anchor); }
});
function accountTransactionEvent(id: number, accountId: number, view: AccountTransactionOrigin["view"] = "asset") {
  if (view === "creditGroup") return creditGroupPostings.value.find(row => row.event.id === id &&
    (row.legs.some(leg => leg.account.id === accountId) || (!row.legs.length && creditGroupMembers.value?.some(a => a.id === accountId))))?.event;
  const event = currentBookTransaction(id);
  const account = accounts.value.find(a => a.id === accountId);
  if (!account || !event) return;
  const archived = view === "archive" && archiveAccount.value?.id === accountId;
  if (event.postings.some(([id]: number[]) => id === accountId) && accountReceiptVisible(account, event, archived)) return event;
  // A separate expense is reachable from this loan only through an exact,
  // server-validated binding and a visible principal posting in this scope.
  const payment = assetLoanView(account)?.plan?.payments.find(p => p.interestEvent === id);
  if (payment && (archived || receiptTypeVisible(event))) {
    const principal = currentBookTransaction(payment.principalEvent);
    if (principal && principal.postings.some(([id]: number[]) => id === accountId) && accountReceiptVisible(account, principal, archived)) return event;
  }
}
const linkedLoanReceipt = computed(() => {
  const origin = accountTransaction.value;
  if (!origin || origin.view === "creditGroup" || !sameAccountTransactionOrigin(origin)) return;
  const account = accounts.value.find(a => a.id === origin.account);
  const principal = origin.loanPrincipal ?? origin.id;
  const payment = account && assetLoanView(account)?.plan?.payments.find(row => row.principalEvent === principal);
  if (!payment || payment.interestEvent == null) return;
  const showingInterest = origin.id === payment.interestEvent;
  const target = showingInterest ? principal : payment.interestEvent;
  const event = accountTransactionEvent(target, origin.account, origin.view);
  if (event) return {principal, event, label: showingInterest ? "本金原流水" : "利息原流水"};
});
function switchLoanReceipt() {
  const origin = accountTransaction.value, link = linkedLoanReceipt.value;
  if (!origin || origin.returning || !link || detail.value?.id !== origin.id) return;
  // Keep the original modal/history entry and its row focus target. Only the
  // exact, currently viewable receipt from the verified plan may be shown.
  accountTransaction.value = {...origin, id:link.event.id, loanPrincipal:link.principal};
  detail.value = link.event;
}
function openAccountTransaction(id: number, trigger: HTMLButtonElement, account?: number, view: AccountTransactionOrigin["view"] = "asset") {
  if (account === undefined || detail.value || accountTransaction.value || balanceAdjustment.value || editor.value || assetAction.value || assetActionBusy.value || hiddenAssetsReturning || !hiddenScope.value) return;
  const origin = {key:randomUUID(), id, account, trigger, view, scope:hiddenScope.value, path:route.value,
    groupToken:view === "creditGroup" ? activeAssetCreditGroup.value?.token : undefined,
    scroll:view === "archive" ? window.scrollY : undefined};
  if (!sameAccountTransactionOrigin(origin) || (view === "archive" && archiveAccountAction.value)) return;
  const event = accountTransactionEvent(id, account, view);
  accountTransactionError.value = event ? "" : transactionUnavailable;
  if (!event) return;
  trigger.focus({preventScroll:true});
  history.pushState({...history.state, accountTransaction:origin.key}, "");
  accountTransaction.value = origin;
  detail.value = event;
}
watch([route, hiddenScope, accountId, hiddenAssetId, archiveDetailId], () => { accountTransactionError.value = ""; });
watch(() => {
  const origin = accountTransaction.value;
  return origin && sameAccountTransactionOrigin(origin) && accountTransactionEvent(origin.id, origin.account, origin.view);
}, event => {
  if (!accountTransaction.value || benefitAnchor.value) return;
  // A refresh may remove the posting or update its permitted actions.
  if (event) detail.value = event;
  else {
    const origin = accountTransaction.value;
    if (billDeletion.value && deleting.value) return;
    origin.after = undefined;
    if (sameAccountTransactionOrigin(origin)) {
      accountTransactionError.value = transactionUnavailable;
      dismissUnavailableBill();
    } else finishTransactionDetail(false);
  }
});
function finishTransactionDetail(restore = true) {
  billViewEpoch++;
  benefitAnchor.value = undefined;
  finishTransferBenefitEditor(false);
  const row = detail.value, originAtOpen = billOrigin.value;
  if (originAtOpen) {
    billOrigin.value = undefined;
    if (history.state?.billReceipt === originAtOpen.key) {
      const {billReceipt: _receipt, ...state} = history.state;
      history.replaceState(state, "");
    }
    if (restore) void nextTick(() => {
      if (detail.value || editor.value || originAtOpen.path !== location.hash) return;
      window.scrollTo(0, originAtOpen.scroll);
      if (originAtOpen.trigger?.isConnected) originAtOpen.trigger.focus({preventScroll: true});
      else if (originAtOpen.parent?.dialog.open) originAtOpen.parent.focusFallback?.();
      if (row) originAtOpen.after?.(row);
    });
  }
  if (billEditor.value) finishBillEditor(restore);
  if (billDeletion.value) closeDeletion(false);
  const origin = accountTransaction.value;
  if (origin && history.state?.accountTransaction === origin.key) {
    const {accountTransaction: _marker, ...state} = history.state;
    history.replaceState(state, "");
  }
  detailDialog.value?.close();
  accountTransaction.value = undefined;
  detail.value = undefined;
  if (!origin || !restore) return;
  void nextTick(() => {
    if (!sameAccountTransactionOrigin(origin) || detail.value || editor.value) return;
    if (origin.scroll !== undefined) window.scrollTo(0, origin.scroll);
    if (origin.trigger.isConnected) origin.trigger.focus({preventScroll:true});
    else if (origin.view === "creditGroup") creditGroupDetail.value?.focusBack();
    else (origin.view === "archive" ? archiveDetail.value : origin.view === "hidden" ? hiddenAssetDetail.value : assetDetail.value)?.focusTitle();
    const current = origin.after && accountTransactionEvent(origin.id, origin.account, origin.view);
    if (current) origin.after?.(current);
    if (origin.view === "creditGroup" && editor.value) groupWriteTrigger = origin.trigger;
    const dialog = hiddenAssetsDialog.value;
    if (origin.view === "hidden" && editor.value && dialog?.open) suspendHiddenAssets(dialog, editorGeneration.value, origin.trigger);
  });
}
function dismissTransactionDetail(after?: (row: Row) => void) {
  const receipt = categoryReceipt.value;
  if (receipt) {
    if (receipt.returning) return;
    receipt.after = after;
    if (history.state?.categoryReport === receipt.token && history.state?.categoryReportReceipt) {
      receipt.returning = true;
      history.back();
    } else finishCategoryReceipt(true);
    return;
  }
  const origin = accountTransaction.value;
  if (!origin) {
    const originAtOpen = billOrigin.value;
    if (originAtOpen && history.state?.billReceipt === originAtOpen.key) {
      if (!originAtOpen.returning) { originAtOpen.after = after; originAtOpen.returning = true; history.back(); }
      return;
    }
    const row = detail.value;
    finishTransactionDetail();
    if (row) after?.(row);
    return;
  }
  if (origin.returning) return;
  origin.after = after;
  if (history.state?.accountTransaction === origin.key) {
    origin.returning = true;
    history.back();
  } else finishTransactionDetail();
}
function isAccountTransactionParent(event: PopStateEvent, origin: AccountTransactionOrigin) {
  return origin.path === routeFromHash() && sameAccountTransactionOrigin(origin) && (origin.view === "creditGroup"
    ? event.state?.assetCreditGroup === origin.groupToken : origin.view === "hidden"
    ? event.state?.assetHiddenList === origin.scope && event.state?.hiddenAssetId === origin.account
    : origin.view === "archive" ? event.state?.assetHomeOverlay?.account === origin.account
    : !event.state?.assetHiddenList && !event.state?.assetHomeOverlay);
}
function syncAccountTransactionHistory(event: PopStateEvent) {
  const origin = accountTransaction.value;
  if (!origin || event.state?.accountTransaction === origin.key) return false;
  const sameLayer = isAccountTransactionParent(event, origin);
  finishTransactionDetail(sameLayer);
  return sameLayer;
}
function dismissUnavailableBill() {
  // Close stale content immediately. Child history entries must not restore it.
  detailDialog.value?.close();
  if ((billEditor.value && history.state?.billEditor === billEditor.value.key) ||
      billDetail.value?.fieldOpen || (billDeletion.value && history.state?.billDelete === billDeletion.value.key) ||
      (transferBenefitEditor.value && history.state?.billTransferBenefit === transferBenefitEditor.value.key)) history.go(-2);
  else dismissTransactionDetail();
}
// Re-read the exact receipt from the fresh state after field editing/refund.
watch(() => {
  const row = detail.value;
  return row && !accountTransaction.value && !benefitAnchor.value
    ? s.events.find(event => event.id === row.id && event.book === row.book &&
      (event.owner == null || event.owner === profileId.value)) : undefined;
}, (fresh, previous) => {
  const row = detail.value;
  if (!row || accountTransaction.value || benefitAnchor.value) return;
  if (fresh && fresh.id === row.id && fresh.book === row.book) detail.value = fresh;
  else if (previous && row.id === previous.id && row.book === previous.book && !deleting.value) dismissUnavailableBill();
});
watch(detail, async (value, old) => {
  if (!value) { billMessage.value = ""; finishTransactionDetail(false); return; }
  if (value.id !== old?.id) { clearTimeout(benefitMessageTimer); billMessage.value = ""; }
  if (billEditor.value) return;
  await nextTick();
  // showModal places this later dialog above any existing native account dialog.
  if (detail.value && !billEditor.value && !detailDialog.value?.open) detailDialog.value?.showModal();
});
function fallbackParent() {
  const loan = loanPage.value;
  if (loan) return loan.panel === "list" ? "assets" : loanRoute(loan.kind);
  if (route.value.startsWith("savings/archive/")) return archiveList.value || !archiveScope.value ? "savings" : archiveEdit.value ? route.value.slice(0,-5) : archiveRoot.value;
  if (route.value === "personalization/tab-order") return "personalization";
  if (route.value === "theme/keyboard") return "theme";
  if (route.value === "theme") return "settings";
  if (route.value.startsWith("valuation/")) return "valuation";
  if (ruleBillsPage.value) return "rules";
  if (route.value === "templateList") return "accountTemplates";
  if (["chartOrder", "chartVisibility"].includes(route.value)) return "statistics";
  if (["accountTemplates", "profile", "password", "billImport", "billExport", "backup", "billMap", "personalization", "locationSettings", "billImageSettings", "timeSettings", "statistics"].includes(route.value)) return "settings";
  return "books";
}
function back() {
  if (editor.value) closeEditor();
  else if (detail.value) dismissTransactionDetail();
  else if (archiveAccountAction.value !== undefined) dismissArchiveAction();
  else if (activeAssetCreditGroup.value) creditGroupDetail.value?.back();
  else if (archiveDetailId.value !== undefined) {
    if (!archiveDetail.value?.closePlan()) dismissArchivedDetail();
  } else if (phoneAssetOverlay.value) dismissPhoneAssetOverlay();
  else if (menu.value) menu.value = false;
  else if (!loanPage.value && phoneAssetDetail.value) backFromPhoneAssetDetail();
  else if (!rootTab.value) {
    if (history.state?.from) history.back();
    else {
      history.replaceState(null, "", "#" + fallbackParent());
      syncLocation();
    }
  }
}
window.addEventListener("keydown", (e) => {
  if (menu.value && e.key === "Escape") {
    dismissMenu();
    e.preventDefault();
    return;
  }
  if (menu.value && e.key === "Tab") {
    const panel = popover.value || document.querySelector(".ledger-overlay");
    const items = Array.from(panel?.querySelectorAll<HTMLElement>("button,input,select") || []).filter(el => !el.closest("[inert]"));
    const first = items[0], last = items.at(-1);
    if (e.shiftKey && document.activeElement === first || !e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  }
  if (e.key === "Escape" && openRow.value !== undefined) {
    document.querySelector<HTMLButtonElement>(`.swipe-row[data-event-id="${openRow.value}"] .row`)?.focus();
    openRow.value = undefined;
    e.preventDefault();
    return;
  }
  if (
    e.key === "Escape" &&
    !e.defaultPrevented &&
    !document.querySelector('[aria-modal="true"]:not(dialog),dialog[open]')
  )
    back();
});
</script>
<template>
  <div v-if="error" role="alert" class="alert" @click="error = ''">
    {{ error }} ×
  </div>
  <main v-if="!ready">正在读取账册…</main>
  <main v-else-if="!user" class="login">
    <form @submit.prevent="login">
      <h1>iBookKeeping</h1>
      <p>登录个人账本</p>
      <label
        >用户名<input
          v-model="username"
          autocomplete="username"
          required /></label
      ><label
        >密码<input
          type="password"
          v-model="password"
          autocomplete="current-password"
          required /></label
      ><button class="primary">登录</button>
    </form>
  </main>
  <div v-else-if="route.startsWith('savings/archive/') && savingsEnabled" ref="archivePane" class="saving-archive">
    <header class="archive-bar">
      <button aria-label="返回" @click="back"><Icon name="back"/></button>
      <h1>{{ archiveEdit && archivePlan ? phoneSavingTitles[archivePlan.kind] : archivePlan?.name || '已归档计划' }}</h1>
      <button v-if="archiveEdit && archivePlan" form="archive-form" aria-label="确认" :disabled="archiveBusy"><Icon name="check"/></button>
      <button v-else-if="archivePlan" aria-label="添加" @click="showArchiveAction('guidance')"><Icon name="plus"/></button>
    </header>
    <form v-if="archiveEdit && archivePlan" id="archive-form" @submit.prevent="saveArchive">
      <SavingForm :f="archiveDraft" :owner="profileId" archived />
      <p class="archive-info">{{ chineseDate(archivePlan.start) }} - {{ chineseDate(archivePlan.end) }}<br>目标金额：{{ archiveMoney(archivePlan,archivePlan.target) }}</p>
    </form>
    <template v-else>
      <div class="archive-group">
        <component :is="archiveList ? 'button' : 'article'" class="archive-summary"
          v-for="p in archiveList ? archivePlans : archivePlan ? [archivePlan] : []" :key="p.id"
          @click="archiveList && enterArchivePlan(p)">
          <div class="archive-top">
            <span class="archive-icon"><img v-if="p.parameters.iconImage?.startsWith('data:image/png;base64,')" :src="p.parameters.iconImage" alt="">
              <CategorySymbol v-else-if="savingSymbol(p.parameters)" :row="savingSymbol(p.parameters)" path="" />
              <Icon v-else :name="iconForPlan(p.kind)" /></span>
            <div class="archive-heading"><div class="archive-title"><b>{{ p.name }}</b><div class="archive-pills"><small>{{ archiveKinds[p.kind] }}</small>
              <small v-if="p.kind !== 'flexible'">{{ archivePeriods[p.kind==='52-week'?'week':p.kind==='365-day'?'day':p.parameters.period ?? 'month'] }}</small></div></div>
              <div class="archive-range">{{ chineseDate(p.start) }} - {{ chineseDate(p.end) }}</div>
            </div>
            <button v-if="!archiveList" class="archive-more" @click="showArchiveAction('more')">更多</button>
          </div>
          <div>目标金额：{{ archiveMoney(p,p.target) }}</div>
          <div class="archive-metrics"><div class="archive-tile"><span>已存金额<strong>{{ archiveMoney(p,p.saved) }}</strong></span>
            <span>剩余未存<strong>{{ archiveMoney(p,Math.max(0,p.target-p.saved)) }}</strong></span></div>
          <div class="archive-progress">进度: <i><u :style="{width:Math.min(100,archivePercent(p))+'%'}"/></i>{{ archivePercent(p).toFixed(2) }}%</div></div>
          <span v-if="archiveList" class="archive-chevron">›</span>
        </component>
      </div>
      <p v-if="archiveList ? !archivePlans.length : !archivePlan" class="archive-empty">暂无数据</p>
      <template v-if="archivePlan">
        <h2>{{ archivePlan.kind==='flexible'?'存钱账单':'存钱卡片' }}</h2>
        <p v-if="archivePlan.historicalUndated">其中 {{ archiveMoney(archivePlan,archivePlan.historicalUndated) }} 的存入日期未记录。</p>
        <div class="archive-slots"><button v-for="(card,i) in archiveSlots" :key="i" @click="showArchiveAction('card',card)">
          <b>{{ archiveMoney(archivePlan,card.amount) }}</b><small>{{ chineseDate(card.date) }}</small>
          <i :class="{checked:card.check}" :aria-label="card.check?'已打卡':'未打卡'">{{ card.check?'✓':'' }}</i>
        </button></div>
        <template v-if="unmatchedChecks.length"><h2>其他打卡记录</h2>
          <button v-for="(check,i) in unmatchedChecks" :key="i" @click="showArchiveAction('card',{...check,date:check.date,amount:check.amount,check})">
            {{ chineseDate(check.date) }}　{{ archiveMoney(archivePlan,check.amount) }}</button></template>
      </template>
    </template>
    <dialog ref="archiveModal" class="archive-dialog" v-if="archivePlan">
      <button v-if="archiveAction==='more'" @click="archiveModal?.close(); nav(route+'/edit')">编辑</button>
      <p v-else-if="archiveAction==='guidance'">此计划已归档，无法补记存钱。</p>
      <template v-else-if="archiveSelected"><h2>{{ archiveSelected.check?'已打卡':'未打卡' }}</h2>
        <p>{{ chineseDate(archiveSelected.date) }}</p>
        <p>{{ archiveSelected.check ? archiveMoney(archivePlan,archiveSelected.check.amount) : '尚未存入金额' }}</p>
        <button v-if="archiveEvent" aria-haspopup="dialog" @click="openBillDetail(archiveEvent, $event.currentTarget as HTMLElement, undefined, true)">查看账单</button>
      </template>
      <button @click="archiveModal?.close()">取消</button>
    </dialog>
  </div>
  <BillMap v-else-if="route === 'billMap'" :key="profileId+'/'+book" :rows="mapEvents" :masked="hidden" @back="back" @transaction="openBillDetail" />
  <PersonalizationPage v-else-if="route === 'personalization' || route === 'personalization/tab-order'" :key="profileId"
    :owner="profileId" :sorting="route === 'personalization/tab-order'" @sort="nav('personalization/tab-order')" @back="back" />
  <TimeSettings v-else-if="route === 'timeSettings'" :key="profileId" :owner="profileId" @back="back" />
  <LocationSettings v-else-if="route === 'locationSettings'" :key="profileId" :owner="profileId" @back="back" />
  <StatisticsSettings v-else-if="['statistics','chartOrder','chartVisibility'].includes(route)" :key="profileId" :owner="profileId" :route="route" @navigate="nav" @back="back" />
  <AssetSettings v-else-if="route === 'valuation' || route.startsWith('valuation/')" :panel="route.split('/')[1] || ''" :masked="hidden" :key="profileId+'/'+book" :owner="profileId" @open="nav('valuation/'+$event)" @back="back">
    <template v-if="phone" #display>
      <span>展示币种<small v-if="assetValuationText">{{ assetValuationText }}</small></span>
      <CurrencyField label="展示币种" v-model="currency" :choices="currencies" />
    </template>
  </AssetSettings>
  <CurrencySettings v-else-if="route === 'currencySettings'" :key="profileId" :owner="profileId" @back="back" />
  <InstallmentManagement v-else-if="route === 'installments'" :key="[profileId,bookReset].join('/')" @back="back" @transaction="openBillDetail"/>
  <TagManagement v-else-if="route === 'taxonomy'" :key="profileId + '/' + book" :owner="profileId" :book="book" @back="back" />
  <PersonalProfile v-else-if="route === 'profile' || route === 'password'" :key="route + profileId" :focus-password="focusProfilePassword" :display-name="displayName" @rename="rename" :owner="profileId" :avatar-url="avatarUrl" @avatar="setAvatar" @back="back" @logout="user = ''; detail = undefined; editor = ''; nav('books')" />
  <ArchivedAccounts v-else-if="assetHomeRoute && assetPanel === 'archive'" :key="hiddenScope"
    ref="archiveListView"
    :accounts="archivedAccounts" :groups="archivedGroups" :rows="archiveRows" :group-balance="assetRowBalance"
    :as-of="assetDisplayDay" :credit="credit" :cny-money="formatCnyMoney" :masked="hidden"
    :balance="archivedAssetBalance" :money="assetMoney" :selected="archiveAccount?.id" :commit="commitArchiveAction"
    :operation="archiveAccountAction === 'restore' || archiveAccountAction === 'delete' ? archiveAccountAction : undefined"
    :inert="archiveAccountAction === 'edit'" @open="openArchivedDetail" @dismiss="dismissArchiveAction" @back="back"
    @open-group="(members, trigger) => openAssetCreditGroup(members, trigger, 'archive')">
    <template #detail="{titleId}">
      <section v-if="archiveAccount && archiveGroupMember !== undefined" class="archive-group-management">
        <button type="button" @click="dismissArchiveAction">返回</button>
        <h1 :id="titleId">管理归档记录 · {{ archiveAccount.name }} ({{ archiveAccount.currency }})</h1>
        <button ref="archiveMore" type="button" aria-expanded="true" aria-haspopup="dialog" @click="dismissArchiveAction">更多</button>
        <AssetAccountActions v-if="archiveAccountAction === 'menu' && archiveMore" ref="archiveActionMenu" archived mode="menu"
          :account="archiveAccount" :anchor="archiveMore" :busy="false" error="" @change="$event === 'delete' ? chooseArchiveAction('delete') : dismissArchiveAction()"
          @edit="chooseArchiveAction('edit')" @restore="chooseArchiveAction('restore')" />
      </section>
      <AssetAccountDetail v-else-if="archiveAccount" :key="archiveAccount.id" ref="archiveDetail" :account="archiveAccount" :loan-valuation="assetLoanValuation(archiveAccount)"
        :flows="accountFlows(archiveAccount, true)" :credit="credit[archiveAccount.id]" :display="display"
        :show-signs="personal.showSigns" :masked="hidden" :title-id="titleId" archived mobile
        :transaction-error="accountTransactionError" :lookup-transaction="(id, account) => accountTransactionEvent(id, account, 'archive')"
        @back="back" @transaction="(id, trigger) => openAccountTransaction(id, trigger, archiveAccount?.id, 'archive')">
        <template #more>
          <button ref="archiveMore" type="button" class="account-detail-more archive-detail-more" aria-haspopup="dialog"
            :aria-expanded="archiveAccountAction === 'menu'" @click="openArchiveAction">更多</button>
        </template>
        <template #actions>
          <AssetAccountActions v-if="archiveAccountAction === 'menu' && archiveMore" ref="archiveActionMenu" archived mode="menu"
            :account="archiveAccount" :anchor="archiveMore" :busy="false" error="" @change="$event === 'delete' ? chooseArchiveAction('delete') : dismissArchiveAction()"
            @edit="chooseArchiveAction('edit')" @restore="chooseArchiveAction('restore')" />
        </template>
      </AssetAccountDetail>
    </template>
  </ArchivedAccounts>
  <template v-else
    ><nav v-if="tablet && !loanPage && !categoryPage" class="ipad-rail" :aria-label="t('侧栏导航')" :inert="!!editor || !!detail">
      <button class="avatar" :aria-label="t('打开设置')" data-menu-trigger @click="nav('settings')"><img v-if="avatarUrl" :src="avatarUrl" alt=""/><Icon v-else name="user"/></button>
      <button v-for="(label,k) in {...visibleTabs,settings:'设置'}" :key="k" class="rail-tab" :aria-current="(route in tabs ? route : 'settings') === k ? 'page' : undefined" @click="nav(k)">
        <Icon :name="railSymbols[k]"/>{{ t(label) }}
      </button>
      <div class="rail-actions"><button :aria-label="t('刷新数据')" @click="refreshVisible"><Icon name="railRefresh" :size="22"/></button><button v-if="ledgerPage" :aria-label="t('更多')" data-menu-trigger aria-haspopup="dialog" :aria-expanded="menu === 'ledger'" @click="toggleMenu('ledger', $event)"><Icon name="more"/></button></div>
    </nav><nav v-else-if="rootTab && !editor && !detail && !phoneAssetDetail && !categoryPage" class="tabs bottom-tabs"
      :class="{ 'with-dock-entry': bottomEntry, 'asset-mobile-tabs': phoneAssetHome }"
      :style="{ '--tab-index': Object.keys(visibleTabs).indexOf(route), '--tab-count': Object.keys(visibleTabs).length }"
      :aria-label="t('主导航')">
      <span class="tab-track" aria-hidden="true"><i /></span>
      <button
        v-for="(name, k) in visibleTabs"
        :key="k"
        :class="{ active: route === k }"
        :aria-current="route === k ? 'page' : undefined"
        @click="nav(k)"
      >
        <Icon :name="symbols[k]" :size="24" />{{ t(name) }}
      </button>
      <button v-if="bottomEntry" ref="templateButton" v-bind="templateButtonBindings" aria-label="记一笔"
        class="dock-entry" @click="addTransaction">
        <Icon name="plus" :size="25" />
      </button>
    </nav>
    <LoanManagement v-if="loanPage && s.books.length" :key="`${profileId}/${book}`" :page="loanPage" :owner-book="book"
      :accounts="accounts" :archived-ids="archivedIds" :on-home="loansOnAssetHome" :asset-enabled="prefs.enabled"
      :active="hasActiveBookState" :blocked="!!editor || !!detail" :balance="a => assetRowBalance([a])" :save="saveLoanPreferences"
      @navigate="navigateLoan" @back="back" @add="data => open('account', data)">
      <template #detail="{ account }">
        <AssetAccountDetail ref="assetDetail" :account="account" :loan-valuation="assetLoanValuation(account)" :flows="accountFlows(account)" :display="display" :show-signs="personal.showSigns" editable
          :transaction-error="accountTransactionError" :lookup-transaction="accountTransactionEvent" @transaction="(id, trigger) => openAccountTransaction(id, trigger, account.id)"
          @edit="open('editAccount',{...account})" @adjust="openBalanceAdjustment('loan', account, $event)" />
      </template>
    </LoanManagement>
    <main v-show="!loanPage || !s.books.length" :key="bookReset" :class="['page', assetHomeRoute ? 'assets' : route, { 'home-page': (rootTab || !!loanPage) && (!assetHomeRoute || !assetPanel), 'phone-asset-home': phoneAssetHome, 'phone-asset-detail': phoneAssetDetail }]" :inert="!!editor || !!detail || !!categoryPage">
      <header v-if="!phoneAssetDetail && !['theme','theme/keyboard'].includes(route) && !route.startsWith('budget') && !['billImport','billExport','claims','claimSettings'].includes(route)" ref="assetHeader" class="topline" :class="{ 'asset-title-compact': phoneAssetHome && assetTitleCompact, 'report-sticky-header': compactReportHeader, 'report-title-compact': compactReportHeader && reportTitleCompact }">
        <button v-if="!rootTab" class="round" :aria-label="t('返回')" @click="back">
          <Icon :name="route === 'templateList' && phone ? 'close' : 'back'" />
        </button>
        <button
          v-else-if="route === 'assets'"
          class="round"
          aria-label="添加账户"
          @click="open('account')"
        >
          <Icon name="plus" />
        </button>
        <div v-if="tablet || (!rootTab && (!loanPage || !s.books.length))" class="page-title" :class="{ 'rule-bills-title': ruleBillsPage }">
          <h2 tabindex="-1" ref="pageTitle" :title="ruleBillsPage ? billsRule?.params.name : undefined">
            {{ ruleBillsPage ? (billsRule?.params.name || paramsCategoryLabel(billsRule?.params) || names[billsRule?.params.operation] || t("周期账单")) : calendar ? t("收支日历") : t(titles[assetHomeRoute ? 'assets' : route]) }}
          </h2>
          <button v-if="route==='accountTemplates'" class="heading-help-target" aria-label="模板帮助" @click="templateHelp?.showModal()">?</button>
          <button v-if="settingsSplit || route==='rules'" class="rule-help" :aria-label="t('周期帮助')" @click="ruleHelp?.showModal()">?</button>
        </div>
        <span v-if="phoneAssetHome" class="assets-compact-title" aria-hidden="true">{{ t('资产') }}</span>
        <span v-if="compactReportHeader" class="report-compact-title" aria-hidden="true">{{ t('统计') }}</span>
        <button v-if="calendar" class="round" aria-label="记一笔" @click="addTransaction"><Icon name="plus" /></button>
        <div v-if="ledgerPage" v-show="!tablet" id="ledger-header-search"></div>
        <div class="tools">
          <span v-if="route === 'reports'" id="report-header-filter" v-show="!tablet"></span>
          <button v-if="route==='templateList'" class="round" aria-label="添加模板" @click="open('saveTemplate')"><Icon name="plus"/></button>
          <span v-if="ruleBillsPage" id="rule-bills-tools"></span>
          <button v-if="tablet && route === 'books' && monthList && !calendar" @click="if(!personal.retainSearchFilters) keyword=''; monthList=false">账本首页</button><template v-if="home"><button @click="receiptDialog?.showModal()">记账小票</button><button @click="monthList=true; nextTick(() => searchField?.focus())">搜索账单</button><button @click="nav('reports')">按月统计</button></template>
          <template v-if="settingsSplit || route==='rules'"><button class="round" :aria-label="t('新增周期')" @click="open('rule')"><Icon name="plus"/></button></template>
          <button v-if="tablet && route==='assets' && selectedCanEnter && !selectedTopUp" @click="openSelectedAssetEntry('entry')">记一笔</button>
          <button v-if="!tablet && ledgerPage" class="round" :aria-label="t('更多')" data-menu-trigger aria-haspopup="dialog" :aria-expanded="menu === 'ledger'" @click="toggleMenu('ledger', $event)"><Icon name="more"/></button>
          <button v-if="phoneAssetMenuAllowed && !assetPanel" ref="phoneAssetMenuTrigger" class="round" type="button"
            :aria-label="t('更多')" aria-haspopup="dialog" aria-controls="asset-home-menu" :aria-expanded="phoneAssetOverlay === 'menu'"
            @click="openPhoneAssetMenu"><Icon name="more" /></button>
          <button v-else-if="route==='assets' && !tablet && !phone" ref="wideAssetMenuTrigger" class="round" :aria-label="t('更多')" data-menu-trigger aria-haspopup="dialog" :aria-expanded="menu === 'context'" @click="toggleMenu('context', $event)"><Icon name="more"/></button>
          <button v-else-if="route==='savings'" class="round" :aria-label="t('更多')" data-menu-trigger aria-haspopup="dialog" :aria-expanded="menu === 'context'" @click="toggleMenu('context', $event)"><Icon name="more"/></button>
          <button
            v-if="!ruleBillsPage && !['settings','rules','currencySettings','refundSettings','billImageSettings','accountTemplates','templateList'].includes(route)" class="round avatar"
            :aria-label="t('打开设置')" data-menu-trigger @click="nav('settings')"
          >
            <img v-if="avatarUrl" :src="avatarUrl" alt="" /><Icon v-else name="user" />
          </button>
        </div>
      </header>
      <AnchoredActionMenu v-if="phoneAssetMenuAllowed && phoneAssetOverlay === 'menu' && phoneAssetMenuTrigger"
        id="asset-home-menu" class="asset-mobile-menu" :anchor="phoneAssetMenuTrigger" placement="trigger"
        :label="t('更多')" @dismiss="dismissPhoneAssetOverlay">
        <button ref="phoneAssetMenuFirst" type="button" @click="choosePhoneAssetPanel('groups')"><Icon name="layers" :size="21" />{{ t('分组管理') }}</button>
        <button type="button" @click="choosePhoneAssetPanel('archive')"><Icon name="archive" :size="21" />{{ t('已归档账户') }}</button>
      </AnchoredActionMenu>
      <BudgetPage v-if="route.startsWith('budget') && book && profileId" :key="[profileId,book,currency].join('/')" :owner="profileId" :route="route" @navigate="nav" @back="back"/>
      <dialog v-if="home" ref="receiptDialog" class="day-receipt" aria-label="记账小票">
        <header><h2>记账小票</h2><button @click="receiptDialog?.close()">关闭</button></header>
        <p>{{ s.books.find(b=>b.id===book)?.name }} · {{ day }} · {{ currency }}</p>
        <button v-for="event in list" :key="event.id" type="button" class="row day-receipt-row" aria-haspopup="dialog"
          @click="openBillDetail(event, $event.currentTarget as HTMLElement, receiptDialog && billModalParent(receiptDialog))">
          <LedgerEventSymbol v-if="categoryOperation(event.kind)" :event="event" category-only />
          <span class="grow">{{ event.operationLabel || names[event.kind] }}<small>{{ eventCategoryLabel(event) }}</small><TransactionTags :event="event" /></span>
          <span v-for="[id,delta] in event.postings" :key="id">{{ unassignedTransferRoute(event, acct) ?? acct(id) }}<small class="bookkeeping-number" :data-flow="billFlow(event,devicePrefs.bills)">{{ fmt(delta,s.accounts.find(a=>a.id===id)?.currency) }} {{ s.accounts.find(a=>a.id===id)?.currency }}</small></span>
          <span v-if="event.missingTransferSide === 'both'">{{ unassignedTransferRoute(event, acct) }}<small class="bookkeeping-number">{{ fmt(displayPostingAmount(event), event.currency) }} {{ event.currency }}</small></span>
        </button>
        <button v-if="after" @click="fetchMonth(true)">加载更多流水</button>
        <p v-if="!list.length">暂无数据</p>
        <p>支出 {{ fmt(summaryData.days?.[day]?.expense) }} · 收入 {{ fmt(summaryData.days?.[day]?.income) }}</p>
        <button @click="receiptDialog?.close(); monthList=true">查看账单</button>
      </dialog>
      <LedgerMenu v-if="menu === 'ledger' && menuTrigger" :anchor="menuTrigger" v-model:range="range" v-model:data-type="dataType"
        :date="receiptDate" :events="scopedEvents" @choose="showFilteredLedger" @close="dismissMenu" />
      <template v-else-if="menu">
        <div ref="popover" class="popover" role="dialog" :aria-label="t('更多')" :style="menuPosition">
            <template v-if="route === 'assets'">
              <button @click="showAssetPanel('groups')">分组</button>
              <button @click="showAssetPanel('archive')">归档</button>
              <button @click="hidden=!hidden">{{ hidden ? "显示" : "遮蔽" }}金额</button>
              <button @click="showHidden=!showHidden">{{ showHidden ? "收起" : "查看" }}隐藏账户</button>
            </template>
            <button v-else @click="nav(archiveRoot)"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 4h18v5H3zM5 9v11h14V9M9 13h6"/></svg> 已归档计划</button>

        </div>
      </template>
      <h1 v-if="(rootTab || (loanPage && s.books.length)) && !tablet" v-show="!phoneAssetDetail" tabindex="-1" ref="pageTitle">{{ t(titles[assetHomeRoute ? 'assets' : route]) }}</h1>
      <p role="status" v-if="feedback && route !== 'billImport' && route !== 'billExport'">{{ feedback }}</p>
      <template
        v-if="
          !s.books.length &&
          !['profile', 'settings', 'password', 'billImport', 'billExport', 'backup', 'theme', 'theme/keyboard', 'currencySettings', 'valuation', 'bookSettings', 'taxonomy'].includes(route)
        "
        ><section>
          <h2>创建第一本账册</h2>
          <button class="primary" @click="open('book')">新建账本</button
          ><button @click="nav('backup')">从备份恢复</button>
        </section></template
      >
      <template v-else-if="route === 'books'">
        <Teleport v-if="!calendar && !home" defer to="#ledger-header-search" :disabled="tablet">
          <div class="ledger-search" role="search">
            <Icon v-if="!tablet" name="search" :size="18" />
            <input ref="searchField" type="search" aria-label="搜索交易" placeholder="搜索交易"
              autocomplete="off" spellcheck="false" v-model="keyword" @keydown.esc="clearSearch" />
            <button v-if="keyword" type="button" @click="clearSearch">清除搜索</button>
          </div>
        </Teleport>
        <template v-if="query && !calendar && !home">
          <section class="transaction-list" v-if="matches.length" aria-label="搜索结果">
            <LedgerRow v-for="{ event } in matches.slice(0, searchLimit)" :key="event.id"
              :event="event" show-date-and-currency :active="openRow === event.id" @reveal="openRow = $event ? event.id : undefined"
                @details="openBillDetail(event, $event)" @action="rowAction($event, event)" />
          </section>
          <p v-else role="status">没有匹配的交易</p>
          <button v-if="matches.length > searchLimit" @click="searchLimit += 50">加载更多流水</button>
        </template>
        <div v-else-if="home" class="ipad-split ledger-panes">
          <div class="ipad-pane">
            <div v-if="summaryData.days" class="metric-cards">
              <article v-for="item in homeMetrics" :key="item.label">
                <small><Icon :name="item.icon" :size="16"/> {{ item.label }}</small>
                <button v-if="item.label!=='总支出'" class="metric-link" :aria-label="item.label" @click="item.label==='剩余预算' ? nav('budgetManage') : nav(item.label==='待报销'?'claims':'assets')"><Icon name="right" :size="14"/></button>
                <strong :data-flow="item.label==='总支出'?'expense':undefined">{{ item.label === '净资产' ? assetSummaryText(item.value ?? undefined, false) : item.value == null ? '未设置' : fmt(item.value, currency) }}</strong>
                <small>{{ currency }}</small><div class="metric-secondary"><span v-for="[label,value] in item.rows">{{ label }}<b :data-flow="label==='收入'?'income':undefined">{{ item.label === '净资产' && hidden ? '••••' : value==null ? '—' : fmt(Number(value), currency) }}</b></span></div>
              </article>
            </div>
            <Reports home :open-category="beginCategoryReport" />
          </div>
          <div class="ipad-pane day-pane">
            <section><div class="period"><button aria-label="上个月" @click="shiftMonth(-1)">‹</button><label class="month-picker">{{ Number(month.slice(0,4)) }}年{{ Number(month.slice(5)) }}月<input type="month" aria-label="月份" :value="month" @change="selectMonth"/></label><button aria-label="下个月" @click="shiftMonth(1)">›</button></div>
            </section><section class="month-card"><small v-if="heatmap">{{t('活动金额：点数越多，金额越高')}}</small><div class="grid week-strip">
              <span v-for="w in weekdays">{{
                w
              }}</span><span
                v-for="i in (new Date(month + '-01T00:00:00Z').getUTCDay() + 7 - timePrefs.weekStart) % 7"
              ></span
              ><button
                v-for="cell in calendarDays" :key="cell.date"
                :data-heat="heatmap ? heatLevel(cell.expense,cell.income,heatMaximum) : undefined"
                :aria-label="heatmap ? cell.date+' '+t('支出')+' '+fmt(cell.expense ?? 0,currency)+' '+t('收入')+' '+fmt(cell.income ?? 0,currency) : undefined"
                @click="selectDay(cell.n)"
                :aria-pressed="day === cell.date"
                :class="{ active: day === cell.date }"
              >
                {{ cell.n }}
                <small v-if="cell.expense !== null" class="calendar-expense"><span class="sr-only">支出</span>{{ cell.expense < 0 ? "+" : "" }}{{ fmt(-cell.expense,currency) }}</small>
                <small v-if="cell.income !== null"><span class="sr-only">收入</span><span class="calendar-income">{{ cell.income > 0 ? "+" : "" }}{{ fmt(cell.income,currency) }}</span></small>
                <small v-if="cell.lunar" class="lunar">{{ cell.lunar }}</small>
              </button>
            </div>
          </section>
            <h2 v-if="list.length">{{ day }} 流水</h2>
            <small v-if="list.length && summaryData.days">支出 {{ fmt(summaryData.days?.[day]?.expense) }} · 收入 <span class="calendar-income">{{ fmt(summaryData.days?.[day]?.income) }}</span> · {{ currency }}</small>
            <section v-if="list.length" class="transaction-list"><LedgerRow v-for="e in list" :key="e.id" :event="e" :active="openRow===e.id" @reveal="openRow=$event ? e.id : undefined" @details="openBillDetail(e, $event)" @action="rowAction($event,e)"/></section>
            <p v-else class="empty">{{ loadingMonth ? '读取流水中…' : '暂无数据' }}</p>
            <button v-if="after" @click="fetchMonth(true)">加载更多流水</button>
            <button ref="templateButton" v-bind="templateButtonBindings" class="ipad-fab" :class="{ 'ipad-dock-entry': personal.homeButtonStyle === 'inline' }" aria-label="记一笔" @click="addTransaction"><Icon name="plus"/></button>
          </div>
        </div>
        <template v-else>
          <div class="period" :class="{ 'calendar-period': calendar }">
            <template v-if="filteredLedger && range !== '按月查看'">
              <button :aria-label="'上一' + periodName" @click="shiftRange(-1)">‹</button>
              <span>{{ range === '按年查看' ? month.slice(0,4) + '年' : interval.map(monthDayLabel).join('~') }}</span>
              <button :aria-label="'下一' + periodName" @click="shiftRange(1)">›</button>
            </template><template v-else>
            <button aria-label="上个月" @click="shiftMonth(-1)">
              <Icon name="back" :size="16" /></button
            ><label class="ledger-month">{{ Number(month.slice(0,4)) }}年{{ Number(month.slice(5)) }}月<input
              aria-label="月份"
              type="month"
              :value="month"
              @change="selectMonth"
            /></label><button aria-label="下个月" @click="shiftMonth(1)">
              <Icon name="right" :size="16" /></button></template
            ><button v-if="!calendar" class="calendar-link" @click="openCalendar">
              <Icon name="calendar" :size="16" />收支日历
            </button>
          </div>
          <small v-if="!calendar && range==='按月查看' && timePrefs.monthStart!==1">{{ interval.join(" 至 ") }}</small>
          <article
            v-if="!calendar"
            class="hero ledger-summary"
            :data-metric="summary"
            tabindex="0"
            :aria-label="periodName + '度汇总'"
            @keydown.left.self.prevent="slide(-1)"
            @keydown.right.self.prevent="slide(1)"
            @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag"
            @pointercancel="endDrag" @lostpointercapture="endDrag"
          >
            <div class="summary-window">
              <div v-for="k in metrics.filter(key => Math.abs(position(key)) <= 1)" :key="k" class="summary-panel"
                :data-position="position(k)" :data-card="k" :inert="k !== summary"
                :class="{ snapping: !offset && (k === summary || k === previous) }"
                :style="{ transform: 'translateX(calc(' + position(k) * 100 + '% + ' + offset + 'px))' }">
                <template v-if="k === '收支'">
                  <small :data-amount="amounts[amountMode].key"><Icon name="wallet" :size="16" /> <span>{{ tablet ? amounts[amountMode].label : amounts[amountMode].short }}</span>
                    <button class="amount-switch" type="button" :aria-label="'切换至' + amounts[(amountMode + 1) % 3].label"
                      @click="amountMode = (amountMode + 1) % 3"><Icon name="transfer" :size="15" /></button>
                  </small>
                  <strong :data-flow="amounts[amountMode].key"><AssetHeadline :text="heroMoney(amounts[amountMode].value)" /></strong>
                  <div class="submetrics">
                    <span v-for="item in amounts.filter((_, i) => i !== amountMode)" :key="item.key">{{ item.short }}<b :data-flow="item.key">{{ tablet ? fmt(item.value) : heroMoney(item.value) }}</b></span>
                  </div>
                </template>
                <template v-if="k === '预算'"
                  ><small><Icon name="wallet" :size="16" />剩余月预算<span v-if="tablet || currency !== 'CNY'"> · {{ currency }}</span></small
                  ><strong><AssetHeadline :text="budget == null ? '未设置' : heroMoney(budget - (summaryData.budgetExpense ?? expense))" /></strong>
                  <div class="submetrics">
                    <span
                      >总预算<b>{{ budget == null ? "—" : heroMoney(budget) }}</b></span
                    ><span
                      >剩余日均<b>
                        {{
                          budget != null && daysLeft
                            ? heroMoney(Math.round((budget - (summaryData.budgetExpense ?? expense)) / daysLeft))
                            : "—"
                        }}</b
                      ></span
                    >
                  </div></template
                >
                <template v-if="k === '报销'"
                  ><small class="claims-caption">
                    <Icon name="wallet" :size="16" /><span>待报销<span v-if="s.settings.allClaims || tablet"> · {{ s.settings.allClaims ? "全部时段" : "本" + periodName }}</span></span>
                    <button @pointerdown.stop @click.stop="nav('claims')">报销管理</button>
                  </small>
                  <strong><AssetHeadline :text="heroMoney(pending)" /></strong>
                  <div class="submetrics">
                    <span
                      >已报销<b :data-unit="describe(currency).symbol">{{ fmt(summaryData.allocated) }}</b></span
                    ><span
                      >报销入账<b :data-unit="describe(currency).symbol">{{ fmt(received) }}</b></span
                    >
                  </div></template
                >
              </div>
            </div>
            <div class="dots" aria-hidden="true"><span v-for="k in metrics" :class="{ active: summary === k }"></span></div>
            <span class="sr-only" aria-live="polite">{{ summary }}汇总</span>
          </article>
          <section v-if="calendar" class="ledger-calendar"><small v-if="heatmap">{{t('活动金额：点数越多，金额越高')}}</small>
            <div class="grid">
              <span v-for="w in weekdays" class="weekday">{{ w }}</span><span
                v-for="pad in monthPadding.before" class="outside-month" aria-hidden="true"
              >{{ pad.n }}<small>{{ pad.lunar }}</small></span
              ><button
                v-for="cell in calendarDays" :key="cell.date"
                :data-heat="heatmap ? heatLevel(cell.expense,cell.income,heatMaximum) : undefined"
                :aria-label="heatmap ? cell.date+' '+t('支出')+' '+fmt(cell.expense ?? 0,currency)+' '+t('收入')+' '+fmt(cell.income ?? 0,currency) : undefined"
                @click="selectDay(cell.n)"
                :aria-pressed="day === cell.date"
                :class="{ active: day === cell.date }"
              >
                {{ cell.n }}
                <small v-if="cell.expense !== null" class="calendar-expense"><span class="sr-only">支出</span>{{ cell.expense < 0 ? "+" : "" }}{{ fmt(-cell.expense,currency) }}</small>
                <small v-if="cell.income !== null"><span class="sr-only">收入</span><span class="calendar-income">{{ cell.income > 0 ? "+" : "" }}{{ fmt(cell.income,currency) }}</span></small>
                <small v-if="cell.lunar" class="lunar">{{ cell.lunar }}</small>
              </button>
              <span v-for="pad in monthPadding.after" class="outside-month" aria-hidden="true">{{ pad.n }}<small>{{ pad.lunar }}</small></span>
            </div>
          </section>
          <div v-if="!bottomEntry && (!calendar || tablet)" class="toolbar">
            <button
              aria-label="记一笔"
              ref="templateButton"
              v-bind="templateButtonBindings"
              class="add-entry"
              @click="addTransaction"
            >
              <Icon name="plus" :size="28" />
            </button>
          </div>
          <div class="day-group" v-for="d in dates" :key="d">
            <small>
              <time :datetime="d">{{ dayCaption.format(new Date(d + 'T12:00:00')) }}</time>
              <span v-if="displayedDays?.[d]?.expense != null">支出 {{ tablet ? fmt(displayedDays[d].expense) : heroMoney(displayedDays[d].expense) }}</span>
              <button type="button" class="day-toggle" :aria-label="d + ' 流水'"
                :aria-expanded="!collapsedDays.has(d)" :aria-controls="'entries-' + d"
                @click="toggleDay(d)"><span aria-hidden="true"></span></button>
            </small>
            <section class="transaction-list" :id="'entries-' + d" v-show="!collapsedDays.has(d)">
              <LedgerRow v-for="e in visibleRows.filter((x) => x.date === d)" :key="e.id"
                :event="e" :currency-mark="!tablet && !calendar" :active="openRow === e.id" @reveal="openRow = $event ? e.id : undefined"
                @details="openBillDetail(e, $event)" @action="rowAction($event, e)" />
            </section>
          </div>
          <button v-if="filteredLedger && rangeLimit < rangeRows.length" @click="rangeLimit += 50">加载更多流水</button>
          <button v-if="!filteredLedger && after" :disabled="loadingMonth" @click="fetchMonth(true)">
            加载更多流水
          </button>
          <p v-if="loadingMonth">读取流水中…</p>
          <p v-else-if="!visibleRows.length && !error" :class="{ 'calendar-empty': calendar }">{{ calendar ? '暂无数据' : '所选日期没有流水' }}</p>
        </template>
      </template>
      <template v-else-if="assetHomeRoute"
        ><section v-if="assetPanel === 'groups'" class="asset-organization">
          <header>
            <button @click="closeAssetPanel">返回</button>
            <h2 ref="assetPanelTitle" tabindex="-1">{{ phoneAssetOverlay ? t("分组管理") : "资产分组" }}</h2>
          </header>
          <button @click="folderDialog?.showModal()">创建分组</button>
          <dialog ref="folderDialog" class="asset-folder-dialog" aria-labelledby="folder-title" @close="folderName=''">
            <form @submit.prevent="organize('create', undefined, folderName.trim())">
              <header><button type="button" @click="folderDialog?.close()">取消</button><h2 id="folder-title">创建新分组</h2><button :disabled="organizing || !folderName.trim()">完成</button></header>
              <label>分组名称<input v-model="folderName" required maxlength="60" /></label>
            </form>
          </dialog>
          <section v-for="group in new Set([...orderedGroupNames(listedAccounts), ...Object.keys(folders)])" :key="group">
            <h3>{{ group }}</h3>
            <div class="row" v-for="a in listedAccounts.filter(account => groupFor(account) === group)" :key="a.id">
              <label>{{ a.name }} · {{ a.currency }}<select :value="folderFor(a.id) ?? ''" :disabled="organizing" @change="organize('move', a.id, ($event.target as HTMLSelectElement).value || null)">
                <option value="">{{ accountGroup(a) }}</option>
                <option v-for="(_,name) in folders" :key="name">{{ name }}</option>
              </select></label>
              <button :disabled="organizing" @click="organize('archive', a.id)">归档</button>
            </div>
          </section>
        </section><div v-else class="ipad-split"><div v-show="!phoneAssetDetail" class="ipad-pane"><article class="hero">
          <button v-if="tablet" ref="wideAssetMenuTrigger" class="asset-more" data-menu-trigger aria-haspopup="dialog" :aria-expanded="menu === 'context'" @click="toggleMenu('context', $event)">更多</button>
          <div v-if="phoneAssetHome" class="asset-net-caption">
            <small title="纳入汇总的净资产">净资产</small>
            <button ref="assetEye" type="button" class="asset-phone-eye" :aria-label="hidden?'显示金额':'遮蔽金额'"
              aria-describedby="asset-eye-help"
              aria-keyshortcuts="Shift+Enter" title="长按或按 Shift+Enter 查看已隐藏资产"
              @pointerdown="startAssetEyePress" @pointermove="moveAssetEyePress" @pointerup="endAssetEyePress"
              @pointercancel="cancelAssetEyePress" @lostpointercapture="cancelAssetEyePress" @blur="cancelAssetEyePress"
              @contextmenu.prevent @click="activateAssetEye" @keydown.shift.enter.exact.prevent="!$event.repeat && showHiddenAssets()">
              <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path v-if="!hidden" fill="currentColor" fill-rule="evenodd" d="M1 12c2.6-4.5 6.5-7.8 11-7.8s8.4 3.3 11 7.8c-2.6 4.5-6.5 7.8-11 7.8S3.6 16.5 1 12Zm11-4.2a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4Zm0 2.1a2.1 2.1 0 1 1-2.1 2.1c0-1.2.9-2.1 2.1-2.1Z" />
                <path v-else d="M1 8Q12 20 23 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                <path v-if="hidden" d="M5 12l-3 3m7-1-1 4m7-4 1 4m3-6 3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
            <span id="asset-eye-help" hidden>长按或按 Shift+Enter 查看已隐藏资产。</span>
          </div>
          <small v-else>{{ tablet ? "净资产" : "纳入汇总的净资产" }} · {{ currency }}</small>
          <button v-if="tablet" class="asset-eye" :aria-label="hidden?'显示金额':'遮蔽金额'" @click="hidden=!hidden"><Icon name="eye" :size="19"/></button>
          <strong v-if="phoneAssetHome" :class="{ 'asset-net-masked': hidden }"><AssetHeadline :text="assetSummaryText(nativeTotals?.net, true)" /></strong>
          <strong v-else>{{ assetSummaryText(nativeTotals?.net, false) }}</strong>
          <div class="submetrics">
            <span
              >总资产<b>{{ assetSummaryText(nativeTotals?.assets, phoneAssetHome) }}</b></span
            ><span
              >总负债<b>{{ assetSummaryText(nativeTotals?.debt, phoneAssetHome) }}</b></span
            >
          </div>
        </article>
        <div v-if="prefs.enabled && prefs.loans" class="loans">
          <button v-for="k in loanKinds" :key="k" type="button" :data-loan-entry="k" :aria-label="k+'管理'"
            :aria-expanded="phoneAssetHome ? undefined : loanKind===k" @click="enterLoanManagement(k)">
            <span v-if="phoneAssetHome" class="asset-phone-loan-icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path :transform="k === '借入' ? 'rotate(180 8 8)' : undefined" d="M7 2q1-1 2 0l4.3 4.7Q14.5 8 13 8h-2.3v5.4q0 1-1 1H6.3q-1 0-1-1V8H3Q1.5 8 2.7 6.7Z" />
              </svg>
            </span>
            <span v-else-if="tablet" class="loan-icon"><Icon :name="k==='借入'?'down':'up'"/></span><small>总{{ k }}</small>
            <b v-if="phoneAssetHome" class="asset-loan-amount">{{ phoneAssetSummary(loanTotal(k)) }}</b>
            <template v-else>{{ display(loanTotal(k)) }}</template>
          </button>
        </div>
        <section v-if="!phoneAssetHome && prefs.enabled && prefs.loans && loanKind">
          <h2>{{ loanKind }}管理</h2>
          <p v-if="!inlineLoanRows.length" role="status">暂无数据</p>
          <button v-for="a in inlineLoanRows" :key="a.id" @click="open('editAccount',{...a})">{{ a.name }} · {{ assetRowBalance([a]) }}</button>
          <button @click="open('account',{kind:loanKind,loan:true})">新增{{ loanKind }}账户</button>
        </section>
        <p v-if="phoneAssetHome && assetOrderError?.view === 'visible' && assetOrderError.scope === hiddenScope" role="alert" class="asset-order-error">排序未保存：{{ assetOrderError.message }}</p>
        <MobileAssetGroups v-if="phoneAssetHome" :key="profileId+'/'+book" v-model:collapsed="mobileAssetCollapsed"
          :names="orderedGroups.filter(name => phoneAssetRows.has(name))" :rows="phoneAssetRows" :subtotal="sectionSubtotal" :money="creditAssetMoney" :balance="assetRowBalance"
          :credit="credit" :as-of="assetDisplayDay" :type-for="accountType" :row-orders="assetRowOrders.visible" :masked="hidden" :cny-money="formatCnyMoney"
          :inactive="!!visibleAssetAction || hiddenAssetsOpen || assetOrderPending || !!editor" @open="openPhoneAssetDetail"
          @open-group="(members, trigger) => openAssetCreditGroup(members, trigger, 'phone')"
          @action="quickVisibleAssetAction" @reorder="(group, ids) => saveAssetRowOrder('visible', group, ids)" />
        <template v-else><section
          class="asset-account-group" :class="{ 'asset-wide-credit-group': k === creditSection }" :key="k" v-for="k in orderedGroups"
        >
          <h2 v-if="k === fundsSection">
            <button type="button" class="asset-wide-funds-toggle" :aria-expanded="!wideFundsCollapsed"
              @click="wideFundsCollapsed = !wideFundsCollapsed">
              <span>{{ k }} ({{ shownAssetRows.get(k)?.length ?? 0 }})</span>
              <small class="asset-group-total">{{ sectionSubtotal(k) }}</small>
              <Icon name="down" :size="14" />
            </button>
          </h2>
          <h2 v-else-if="k === creditSection">
            <AssetGroupToggle :name="k" :count="shownAssetRows.get(k)?.length ?? 0"
              :total="hidden ? undefined : sectionSubtotal(k)" :expanded="!wideCreditCollapsed" @toggle="wideCreditCollapsed = !wideCreditCollapsed" />
          </h2>
          <h2 v-else>
            {{ k }} <span v-if="tablet">({{ shownAssetRows.get(k)?.length }})</span>
            <small>纳入小计 {{ sectionSubtotal(k) }}</small>
          </h2>
          <AssetRowContent layout="wide"
            v-show="(k !== fundsSection || !wideFundsCollapsed) && (k !== creditSection || !wideCreditCollapsed)"
            v-for="{ first: a, members } in shownAssetRows.get(k)" :key="a.id"
            :members="members" :type-for="accountType" :as-of="assetDisplayDay" :credit="credit"
            :balance="assetRowBalance" :money="creditAssetMoney" :cny-money="formatCnyMoney" :masked="hidden"
            :pressed="accountId === a.id" :currency-prompt="wideAssetCurrencyPrompt === a.id"
            @open="members.length > 1 ? wideAssetCurrencyPrompt = a.id : selectWideAsset(a)"
            @open-group="(group, trigger) => openAssetCreditGroup(group, trigger, 'wide')"
          >
            <template #under-name="{ describeMember }">
              <template v-if="members.length > 1">
                <div v-for="member in members" :key="member.id">
                  <button class="account-name" :aria-label="member.name+' '+member.currency+'详情'" :aria-pressed="accountId===member.id"
                    :aria-describedby="describeMember(member)" @click="selectWideAsset(member)">{{ member.currency }} ›</button>
                  <button class="account-edit" :aria-label="'编辑'+member.name+' '+member.currency" @click="open('editAccount', { ...member })"><Icon name="edit" :size="16" /></button>
                  <small v-if="member.note">{{ member.note }}</small>
                </div>
              </template>
              <template v-else>
                <small v-if="a.note">{{ a.note }}</small>
              </template>
            </template>
            <template #figures="{describeMember, scheduleFor, scheduleTitle, amountsFor, hasSecondary, creditRow}">
              <div v-if="members.length > 1" class="asset-wide-multi">
                <AssetRowAmounts :balance="assetRowBalance(members)" :currency="a.currency" :money="creditAssetMoney" />
                <template v-for="member in members" :key="member.id">
                  <button v-if="(!hidden && (creditRow || hasSecondary(member))) || scheduleFor(member)" type="button"
                    :aria-label="`${member.name} ${member.currency}金额详情`" :aria-describedby="describeMember(member)"
                    @click="selectWideAsset(member)">
                    <small class="asset-row-hint" :title="scheduleTitle(member)">{{ member.currency }} {{ scheduleFor(member) }}</small>
                    <AssetRowAmounts v-if="!hidden && (creditRow || hasSecondary(member))" v-bind="amountsFor(member)"
                      :balance="creditRow ? assetRowBalance([member]) : undefined" :currency="member.currency" :money="creditAssetMoney" />
                  </button>
                </template>
              </div>
              <template v-else>
                <button class="account-edit" :aria-label="'编辑' + a.name" @click="open('editAccount', { ...a })"><Icon name="edit" :size="16" /></button>
                <span class="asset-wide-amount">
                  <AssetRowAmounts v-bind="amountsFor(a)" :balance="assetRowBalance(members)" :currency="a.currency" :money="creditAssetMoney" :masked="hidden" />
                  <span aria-hidden="true">›</span>
                </span>
              </template>
            </template>
          </AssetRowContent>
        </section>
        <button @click="nav('valuation')">资产设置</button>
        <label>展示币种<CurrencyField label="展示币种" v-model="currency" :choices="currencies" /></label>
        <button @click="nav('currencySettings')">货币和汇率</button>

        <div v-if="!tablet" class="toolbar">
          <button @click="hidden = !hidden">
            {{ hidden ? "显示" : "遮蔽" }}金额</button
          ><button @click="showHidden = !showHidden">
            {{ showHidden ? "收起" : "查看" }}隐藏账户
          </button>
        </div>
        <p v-if="assetValuationText">{{ assetValuationText }}</p></template>
        </div><div v-if="tablet || selectedAccount" class="ipad-pane account-flow" :key="selectedAccount?.id">
          <template v-if="selectedAccount">
          <AssetAccountDetail ref="assetDetail" :account="selectedAccount" :loan-valuation="assetLoanValuation(selectedAccount)" :flows="accountFlows(selectedAccount)" loan-settings
            :display="display" :credit="credit[selectedAccount.id]" :mobile="phoneAssetDetail" :show-signs="personal.showSigns"
            :masked="hidden" :can-enter="selectedCanEnter" :blocked="assetActionBusy || !!assetAction"
            :transaction-error="accountTransactionError" :lookup-transaction="accountTransactionEvent" @transaction="(id, trigger) => openAccountTransaction(id, trigger, selectedAccount?.id)"
            @back="backFromPhoneAssetDetail" @entry="openSelectedAssetEntry('entry')" @top-up="openSelectedAssetEntry('topUp')"
            @plan-edit="openLoanPlanSettings(selectedAccount, $event)" :repay="canRepayAsset(selectedAccount)"
            @repayment="(trigger, cap) => openSelectedAssetEntry('repayment', cap)" @adjust="openBalanceAdjustment('visible', selectedAccount, $event)">
            <template #more>
              <button ref="phoneAssetMore" type="button" class="account-detail-more" aria-label="更多" aria-haspopup="dialog" :aria-expanded="assetAction === 'menu'"
                :disabled="assetActionBusy || !actionAccount" @click="showAssetAction(assetAction ? '' : 'menu')">更多</button>
            </template>
            <template #actions>
              <AssetAccountActions v-if="actionAccount && assetAction" ref="assetActionPanel" :account="actionAccount"
                :anchor="phoneAssetMore" :mode="assetAction" :busy="assetActionBusy" :error="assetActionError"
                :loan="!!assetLoanView(actionAccount)" :repay="canRepayAsset(actionAccount)" v-on="accountActionEvents" @loan-entry="loanMenuEntry" />
            </template>
          </AssetAccountDetail>
          </template>
          <p v-else class="choose-empty">请选择资产账户</p>
        </div></div>
        <dialog v-if="visibleAssetAction" ref="visibleAssetDialog" class="delete-dialog visible-asset-dialog"
          aria-labelledby="visible-asset-action-title" @cancel.prevent="!visibleActionBusy && closeVisibleAssetAction()">
          <h2 id="visible-asset-action-title">{{ visibleSelectedId === undefined ? '选择账户币种' : visibleAssetAction.operation === 'delete' ? '删除账户' : '隐藏账户' }}</h2>
          <template v-if="visibleSelected && visibleAssetAction.operation === 'delete'">
            <AssetAccountActions ref="visibleAssetConfirm" :account="visibleSelected" mode="delete"
              :busy="visibleActionBusy" :error="visibleActionError"
              @change="closeVisibleAssetAction()" @confirm="commitVisibleAssetAction" />
          </template>
          <template v-else>
            <template v-if="visibleSelectedId === undefined">
              <button v-for="a in visibleMembers" :key="a.id" type="button" @click="selectVisibleMember(a.id)">{{ a.currency }}</button>
            </template>
            <p v-if="visibleActionBusy" role="status">正在保存…</p>
            <p v-if="!visibleMembers.length && !visibleActionError && !visibleActionBusy" role="status">账户不可用</p>
            <p v-if="visibleActionError" role="alert">{{ visibleActionError }}</p>
            <div class="visible-asset-buttons">
              <button type="button" autofocus :disabled="visibleActionBusy" @click="closeVisibleAssetAction()">取消</button>
              <button v-if="visibleSelected && visibleActionError" type="button" :disabled="visibleActionBusy" @click="commitVisibleAssetAction">重试隐藏</button>
            </div>
          </template>
        </dialog>
        <dialog v-if="phoneAssetHome || hiddenAssetsOpen" ref="hiddenAssetsDialog" class="hidden-assets-dialog"
          :class="{'hidden-assets-scrolled':hiddenAssetsScrolled, 'hidden-detail-open':hiddenAssetId !== undefined}" aria-labelledby="hidden-assets-title"
          @scroll.passive="hiddenAssetsScrolled = ($event.currentTarget as HTMLElement).scrollTop > 0"
          @pointerdown.capture="beginHiddenAssetsPointer" @pointercancel.capture="cancelHiddenAssetsPointer"
          @cancel.prevent="dismissHiddenAssets" @keydown="cycleFocus($event, hiddenAssetsDialog)">
          <header v-if="!hiddenAccount">
            <button ref="hiddenAssetsBack" type="button" autofocus aria-label="返回" @click="dismissHiddenAssets"><Icon name="back" :size="23" /></button>
            <h2 id="hidden-assets-title">{{ hiddenAssetId === undefined ? '已隐藏资产' : '账户详情' }}</h2>
          </header>
          <section v-if="hiddenQuick && (hiddenQuick.selected === undefined || assetAction === 'menu' || !actionAccount)"
            class="hidden-asset-actions hidden-asset-quick-actions" aria-label="账户操作">
            <template v-if="hiddenQuick.selected === undefined">
              <h3>选择账户币种</h3>
              <button v-for="a in quickMembers" :key="a.id" type="button" @click="selectQuickMember(a.id)">{{ a.currency }}</button>
              <button ref="hiddenQuickFocus" type="button" @click="finishHiddenQuick()">取消</button>
            </template>
            <template v-else>
              <p v-if="assetActionBusy" role="status">正在保存…</p>
              <p v-else-if="!actionAccount && !assetActionError" role="status">账户不可用</p>
              <button ref="hiddenQuickFocus" type="button" :disabled="assetActionBusy" @click="finishHiddenQuick()">返回列表</button>
            </template>
            <p v-if="assetActionError" role="alert">{{ assetActionError }}</p>
          </section>
          <AssetAccountActions v-else-if="hiddenQuick && actionAccount && assetAction" ref="assetActionPanel" class="hidden-asset-quick-actions"
            :account="actionAccount" :mode="assetAction" :busy="assetActionBusy" :error="assetActionError" v-on="accountActionEvents" />
          <p v-if="hiddenAssetId === undefined && assetOrderError?.view === 'hidden' && assetOrderError.scope === hiddenScope" role="alert" class="asset-order-error">排序未保存：{{ assetOrderError.message }}</p>
          <HiddenAssetsList v-if="hiddenAssetsOpen" v-show="hiddenAssetId === undefined"
            :key="profileId+'/'+book" :accounts="hiddenAssetAccounts" :groups="s.accountPresentationGroups ?? []"
            :order="prefs.enabled ? prefs.groups : assetGroups" :group-for="groupFor" :split-by="groupScope" :type-for="accountType" :subtotal="hiddenAssetSubtotal"
            :credit-subtotal="creditGroupSubtotal" :balance="hiddenAssetBalance" :money="creditAssetMoney" :credit="credit" :as-of="assetDisplayDay" :masked="hidden" :cny-money="formatCnyMoney"
            :row-orders="assetRowOrders.hidden"
            :inactive="!!hiddenQuick || hiddenAssetId !== undefined || assetOrderPending"
            :inert="!!hiddenQuick" @open="openHiddenAccount" @action="quickHiddenAction"
            @open-group="(members, trigger) => openAssetCreditGroup(members, trigger, 'hidden')"
            @reorder="(group, ids) => saveAssetRowOrder('hidden', group, ids)" />
          <div v-if="hiddenAssetId !== undefined" class="account-flow hidden-account-flow">
            <template v-if="hiddenAccount">
              <AssetAccountDetail :key="hiddenAssetId" ref="hiddenAssetDetail"
                :account="hiddenAccount" :loan-valuation="assetLoanValuation(hiddenAccount)" :flows="hiddenFlows" :display="display" :credit="credit[hiddenAccount.id]"
                :repay="canRepayAsset(hiddenAccount)"
                mobile daily loan-settings title-id="hidden-assets-title" :show-signs="personal.showSigns" :masked="hidden"
                :can-enter="hiddenCanEnter" :blocked="assetActionBusy || !!assetAction || !!hiddenEditor"
                :transaction-error="accountTransactionError" :lookup-transaction="accountTransactionEvent" @transaction="(id, trigger) => openAccountTransaction(id, trigger, hiddenAccount?.id, 'hidden')"
                @back="dismissHiddenAssets" @entry="openHiddenEditor('entry', $event)" @repayment="(trigger, cap) => openHiddenEditor('repayment', trigger, cap)" @top-up="openHiddenEditor('topUp', $event)"
                @plan-edit="openLoanPlanSettings(hiddenAccount, $event, true)"
                @adjust="openBalanceAdjustment('hidden', hiddenAccount, $event)">
                <template #more>
                  <button ref="hiddenAssetsMore" type="button" class="account-detail-more" aria-label="更多" aria-haspopup="dialog" :aria-expanded="assetAction === 'menu'"
                    :disabled="assetActionBusy" @click="showAssetAction(assetAction ? '' : 'menu')">更多</button>
                </template>
                <template #actions>
                  <AssetAccountActions v-if="actionAccount && assetAction" ref="assetActionPanel" :account="actionAccount"
                    :anchor="hiddenAssetsMore" :mode="assetAction" :busy="assetActionBusy" :error="assetActionError"
                    :loan="!!assetLoanView(actionAccount)" :repay="canRepayAsset(actionAccount)" v-on="accountActionEvents" @loan-entry="loanMenuEntry" />
                </template>
              </AssetAccountDetail>
            </template>
            <p v-else role="status">账户不可用</p>
          </div>
        </dialog></template
      >
      <template v-else-if="route === 'savings'"
        ><div class="ipad-split"><div class="ipad-pane"><div class="methods">
          <button
            v-for="k in ['fixed', 'flexible', '52-week', '365-day']"
            @click="open('saving', { kind: k })"
          >
            <span class="badge" aria-hidden="true">
              <b v-if="(tablet || phoneSavingsWidth) && ['52-week','365-day'].includes(k)">{{ k.split("-")[0] }}</b>
              <svg v-else-if="phoneSavingsWidth" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path v-if="k==='flexible'" d="M12 1S5 11 5 15a7 7 0 0 0 14 0c0-4-7-14-7-14Z"/>
                <path v-else d="M5 3h13a2 2 0 0 1 2 2v8h-2V8H5v11h9v2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 7h2v2H7zm4 0h2v2h-2zm4 0h2v2h-2zm-8 4h2v2H7zm4 0h2v2h-2zm7 1h2v3h3v2h-3v3h-2v-3h-3v-2h3z"/>
              </svg>
              <Icon v-else :name="tablet ? (k==='fixed' ? 'calendar' : 'drop') : iconForPlan(k)" />
            </span>{{ tablet || phoneSavingsWidth ? savingMethods[k] : names[k]+"计划" }}
          </button>
        </div>

        <section v-if="tablet && visiblePlans.length"><button class="project-choice" :aria-pressed="projectId===p.id" v-for="p in visiblePlans" @click="projectId=p.id">{{ p.name }}</button></section><p v-else-if="tablet" class="savings-empty">暂无数据</p>
        </div><div class="ipad-pane"><p v-if="tablet && !visiblePlans.some(p=>p.id===projectId)" class="choose-empty">请选择存钱项目</p>
        <section v-for="p in visiblePlans.filter(p=>!tablet || p.id===projectId)">
          <small>{{ names[p.kind] }} · {{ p.end }} 截止</small>
          <h2><CategorySymbol v-if="savingSymbol(p.parameters)" :row="savingSymbol(p.parameters)" path="" /> {{ p.name }}</h2>
          <strong
            >{{ fmt(p.saved, p.currency) }} / {{ fmt(p.target, p.currency) }} {{ p.currency }}</strong
          >
          <p>
            截至今天计划进度 {{ fmt(planned(p), p.currency) }} · 实际 {{ fmt(p.saved, p.currency) }}
          </p>
          <progress :value="p.saved" :max="p.target"></progress>
          <p>
            剩余 {{ fmt(Math.max(0, p.target - p.saved), p.currency) }} ·
            {{
              p.archived
                ? "已归档"
                : p.saved >= p.target
                  ? "已完成"
                  : today() > p.end
                    ? "已到期"
                    : "进行中"
            }}
          </p>
          <details>
            <summary>打卡明细</summary>
            <p v-for="c in p.checks">{{ c.date }}　{{ fmt(c.amount, p.currency) }}</p>
          </details>
          <button v-if="!p.archived" @click="open('checkin', { id: p.id })">
            存钱打卡</button
          ><button
            v-if="!p.archived"
            @click="act('archive', { group: 'savings', id: p.id })"
          >
            归档
          </button>
        </section>
        <p class="empty" v-if="!tablet && !visiblePlans.length">暂无数据</p></div></div></template
      >
      <SupplementalHistory
        v-else-if="route === 'history'"
        @open="openBillDetail"
      />
      <RuleBills v-else-if="ruleBillsPage" :key="route" :rule="billsRule" @details="openBillDetail" @action="rowAction" />
      <Mortgages v-else-if="route === 'mortgages'" />
      <Reports v-else-if="route === 'reports'" :open-category="beginCategoryReport" :open-receipt="openBillDetail" />
      <template v-else-if="route === 'rules' || route === 'settings'"
        >
        <div class="ipad-split">
          <div v-if="route === 'settings' || tablet" class="ipad-pane settings">
            <SettingsIdentity :key="profileId" :owner="profileId" :avatar-url="avatarUrl" :name="displayName || user"
              @profile="nav('profile')" @uploaded="owner => owner === profileId && setAvatar(true)" />
            <section v-for="items in settingsGroups" :key="items[0][0]" class="settings-menu-group">
              <button v-for="[label, destination, tint, path] in items" :key="label" :title="destination ? undefined : t('此设置暂未开放')"
                :role="isFeature(destination) ? 'switch' : undefined"
                :aria-checked="isFeature(destination) ? featureValue(destination) : undefined"
                :disabled="!destination || (isFeature(destination) && featurePending) || (!book && ['categories','budget'].includes(destination))" @click="chooseSetting(destination)">
                <svg viewBox="0 0 24 24" aria-hidden="true" :style="{background: tint}"><path :d="path" fill="currentColor" fill-rule="evenodd"/></svg>{{ t(label) }}
              </button>
            </section>
            <p v-if="featureError" role="alert">{{ featureError }}</p>
            <h3 class="host-tools-title" id="host-tools-title">{{ t("自托管工具") }}</h3>
            <section class="settings-menu-group" aria-labelledby="host-tools-title">
              <button v-for="[label, destination, icon] in hostTools" :key="destination" @click="nav(destination)">
                <Icon :name="icon"/>{{ t(label) }}
              </button>
            </section>
            <section class="settings-menu-group language-group">
              <button aria-haspopup="dialog" @click="languageDialog?.open($event.currentTarget as HTMLElement)">
                <Icon name="globe"/>{{ t('语言设置') }}
                <span>{{ t(languageNames[language]) }}</span>
              </button>
            </section>
            <ChoiceDialog ref="languageDialog" class="language-dialog" :aria-label="t('语言设置')"
              :options="languageChoices" :label="choice => t(languageNames[choice])"
              :cancel-label="t('取消')" @select="selectLanguage"/>
            <CategoryManager :key="profileId" v-if="manageCategories" :owner="profileId" :book="book" @close="manageCategories=false"/>
        </div><div v-if="route==='rules' || tablet" class="ipad-pane"><RuleList :owner="profileId" @bills="nav('rule-bills/'+$event)" @edit="open('editRule',$event)" @toggle="act('settings',{owner:profileId,recurring:!s.settings.recurring})"/>
        <dialog ref="ruleHelp" aria-modal="true" :aria-label="t('周期帮助')"><p>服务端按规则时区执行周期记账。修改仅影响后续入账。</p><button @click="ruleHelp?.close()">关闭</button></dialog></div></div></template
      >
      <section v-else-if="route==='accountTemplates'" class="template-preferences">
        <label v-for="[flag,label,description] in [
          ['templatesEnabled','开启模板','开启后，可以使用模板功能进行快捷记账'],
          ['templateReturnHome','记账后返回首页','模板记账成功后可直接返回首页']
        ]" :key="flag" class="row">
          <span>{{label}}<small>{{description}}</small></span>
          <input type="checkbox" role="switch" :aria-label="label" :checked="s.settings[flag]" @click.prevent="act('settings',{owner:profileId,[flag]:!s.settings[flag]})"/>
        </label>
        <button @click="nav('templateList')">模板管理<Icon name="right" :size="14"/></button>
        <dialog ref="templateHelp"><p>在模板管理中保存常用记账信息。选择模板后可修改本次账单，点击完成即可记账。</p><button @click="templateHelp?.close()">关闭</button></dialog>
      </section>
      <TransactionTemplates v-else-if="route==='templateList'" :key="profileId+'/'+book" :owner="profileId" @open="open"/>
      <ClaimSettings v-else-if="route === 'claimSettings'" :owner="profileId" @back="back" @manage="nav('claims')" />
      <RefundSettings v-else-if="['refundSettings', 'billImageSettings'].includes(route)" :key="profileId + route" :owner="profileId" :bill-images="route === 'billImageSettings'" />
      <Reimbursements v-else-if="route === 'claims'" @back="back" :owner="profileId" @detail="openReimbursementTransaction" />
      <AppearanceSettings v-else-if="route==='theme'||route==='theme/keyboard'" :key="route+profileId" :keyboard="route==='theme/keyboard'" @keyboard="nav('theme/keyboard')" @back="back"/>

      <section v-else-if="route === 'bookSettings'">
        <button v-if="multiBookEnabled || !s.books.length" @click="open('book')">新建账本</button>
        <label v-if="multiBookEnabled && s.books.length > 1">切换账本<select v-model="book"><option v-for="b in s.books" :key="b.id" :value="b.id">{{ b.name }}</option></select></label>
        <p v-else>当前账本：{{ s.books.find(b => b.id === book)?.name || "未创建" }}</p>
      </section>
      <BillFiles v-else-if="route === 'billImport' || route === 'billExport'" :key="route + profileId" :owner="profileId" :importing="route === 'billImport'" @back="back" />
      <DatabaseFiles v-else-if="route === 'backup'" :key="profileId" :owner="profileId" /></main
  ></template>
  <CategoryReport v-if="categoryPage" :key="categoryPage.token" :selection="categoryPage.selection"
    :bill-scope="categoryBillScope" :blocked="!!detail || !!editor || !!deletion"
    @back="closeCategoryReport" @bills="openCategoryBills" @transaction="openCategoryReceipt" />
  <div v-if="detail">
    <dialog
      ref="detailDialog"
      class="bill-detail-dialog" aria-label="账单详情"
      @keydown="$event.key === 'Escape' ? $event.stopPropagation() : cycleFocus($event, detailDialog)" @cancel.prevent="dismissTransactionDetail()"
    >
      <BillDetail ref="billDetail" :key="detail.id" :event="detail" :note="accountTransactionNote"
        :read-only="billReadOnly" :masked="hidden" :claimed="billClaimed" :pending="billFlagPending"
        :field-edits="billFieldEdits" :message="billMessage" :linked="linkedLoanReceipt?.label"
        :benefit-parent="benefitLink?.kind === 'transfer' ? benefitLink : undefined"
        :benefit-income="benefitLink?.kind === 'income'" :benefit-account="benefitDisplayAccount"
        :can-copy="!!billCopyDraft" :can-view-claim="!billReadOnly && (detail.claim || s.claims.some(c => c.event === detail?.id))"
        @view-claim="dismissTransactionDetail(() => nav('claims'))"
        @close="dismissTransactionDetail()" @action="billAction" @field="editBillField" @flag="setBillFlag" @linked="switchLoanReceipt"
        @benefit-link="switchTransferBenefitReceipt" />
      <TransferBenefitSheet v-if="transferBenefitEditor && transferBenefitBasis" v-bind="transferBenefitBasis"
        :initial="transferBenefitEditor.initial" :revision="transferBenefitEditor.version"
        :pending="transferBenefitPending" :message="transferBenefitMessage" :save="saveTransferBenefit" @close="closeTransferBenefitEditor" />
    </dialog>
  </div>
  <dialog v-if="creditGroupMembers && creditGroup" ref="creditGroupDialog" class="credit-group-dialog"
    aria-label="账户详情" :data-credit-group="creditGroup.key" :data-credit-surface="activeAssetCreditGroup?.surface"
    @cancel.stop.prevent="creditGroupDetail?.back()" @keydown="cycleFocus($event, creditGroupDialog)">
    <AssetCreditGroupDetail ref="creditGroupDetail" :members="creditGroupMembers" :as-of="assetDisplayDay"
      :masked="hidden" :archived="activeAssetCreditGroup?.surface === 'archive'"
      :rows="creditGroupPostings" :projection="groupProjection" :load-failed="groupProjectionFailed"
      :debt="creditGroupDebt" :quota="creditGroup.quota" :fallback-schedule="creditGroup.schedule?.fields"
      :choices="creditGroupChoices" :repayment-payers="creditGroupCnyPayers"
      :confirm-repayment="canRepayGroupCny ? confirmCreditGroupRepayment : undefined" :account-name="id => creditGroupNames.get(id)" :native-money="creditAssetMoney" :cny-money="formatCnyMoney"
      :transaction-error="accountTransactionError" @back="closeAssetCreditGroup" @transaction="openCreditGroupTransaction"
      @entry="openCreditGroupEntry" @adjust="adjustCreditGroupMember" @manage-archive="manageArchivedGroupMember" @edit="openCreditGroupEditor" />
  </dialog>
  <dialog v-if="deletion" ref="deleteDialog" class="delete-dialog" :class="{'receipt-delete':deletingReceipt}" role="alertdialog" aria-modal="true"
    aria-labelledby="delete-title" @cancel.prevent="!deleting && endBillDeletion()" @close="deletion && endBillDeletion()">
    <h2 id="delete-title">确定删除这条数据？</h2>
    <p v-if="deletingReceipt">删除这条记录，该批次账单的报销状态会恢复为待报销。</p>
    <p v-if="deletingTransferBenefit">{{ deletingTransferBenefit === 'credit' ? '删除原始账单会同时撤销转账优惠和关联收入。' : '删除原始账单会同时撤销立减优惠。' }}</p>
    <p v-if="deleteError" role="alert">{{ deleteError }}</p>
    <div><button autofocus :disabled="deleting" @click="endBillDeletion()">取消</button>
      <button :disabled="deleting" @click="confirmDeletion">确定删除</button></div>
  </dialog>
  <RuleEditor v-if="['rule','editRule'].includes(editor)" :rule="editor==='editRule'?seed:undefined" :owner="profileId" @close="editor=''" />
  <Editor v-else-if="editor" :key="profileId + '/' + editorGeneration" @template-saved="finishTemplate" @fresh="open('entry')" :owner="profileId" :action="editor" :seed="seed" :scoped-asset="!!hiddenEditor || !!activeAssetCreditGroup || !!billEditor" @credit-group-saved="groupConfigurationRevision++" @close="closeEditor" />
  <Editor v-if="archiveAccountAction === 'edit' && archiveAccount" :key="`${hiddenScope}:${archiveAccount.id}:archive-editor`"
    :owner="profileId" action="editAccount" :seed="{...archiveAccount, book}" scoped-asset archived-asset @close="dismissArchiveAction" />
  <BalanceAdjustmentSheet v-if="balanceAdjustment && selectedAdjustmentAccount" :book="balanceAdjustment.book"
    :currency="balanceAdjustment.currency" :initial="balanceAdjustment.initial" :masked="hidden"
    :can-record="adjustmentCanRecord" :confirm="confirmBalanceAdjustment" @close="closeBalanceAdjustment" />
</template>

<style scoped>
.day-receipt-row { width: 100%; text-align: start; }
.asset-account-group .asset-row-balance { min-width: 0; overflow-wrap: anywhere; text-align: end; font-variant-numeric: tabular-nums; }
.delete-dialog { inset:0; margin:auto; width:min(80vw,310px); padding:22px 18px 16px; color:white; background:#292929; border:0; border-radius:20px; text-align:center }
.credit-group-dialog { width:min(100%, 44rem); max-height: min(90dvh, 52rem); padding: 0 max(18px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left));
  border:0; border-radius:20px; color:var(--text); background:light-dark(var(--bg), #111); overscroll-behavior:contain; }
@media (max-width:600px) {
  .credit-group-dialog { position: fixed; inset: 0; margin: 0; width: 100%; height: 100%; max-width: none; max-height: none; border-radius: 0; }
}
.credit-group-dialog::backdrop { background:rgb(0 0 0 / 42%); }
.visible-asset-dialog { color: var(--text); background: var(--card); }
.visible-asset-buttons { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.asset-order-error { margin: 12px 16px; color: var(--coral); }
.delete-dialog.receipt-delete {
  width:min(320px,calc(100% - 32px)); min-height:173px; text-align:left; border-radius:33px;
  padding:22px; color:var(--text); background:color-mix(in srgb,var(--cell) 89%,transparent); backdrop-filter:blur(22px)
}
.receipt-delete h2#delete-title {margin:0}
.delete-dialog.receipt-delete p {color:var(--muted);font-size:14px;line-height:1.4;margin:6px 0 12px}
@media(max-width:600px) and (min-height:640px) {.delete-dialog.receipt-delete {top:26px}}
.delete-dialog.receipt-delete button {background:color-mix(in srgb,var(--text) 12%,var(--cell));border-radius:30px;color:var(--text);min-height:48px}
.delete-dialog.receipt-delete button:last-child {color:light-dark(#a62e2b,#ff8983)}
.delete-dialog::backdrop { background:#0008 }
.delete-dialog h2 { font-size:17px; margin:0 0 20px }
.delete-dialog div { display:flex; gap:10px }
.delete-dialog button { flex:1; background:#ddd; color:#222; min-height:44px }
.delete-dialog.visible-asset-dialog button:last-child { background:#eb544d; color:white }
.delete-dialog[aria-labelledby="delete-title"]:not(.receipt-delete) {
  inset:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
  width:min(320px, calc(100% - 32px)); padding:20px 16px 16px; border-radius:34px;
  color:var(--text); background:light-dark(rgb(245 245 246 / 85%), rgb(32 32 32 / 81%));
  backdrop-filter:blur(20px); box-shadow:inset 0 0 0 1px rgb(255 255 255 / 10%);
}
.delete-dialog:not(.receipt-delete) #delete-title { font-size:16px; font-weight:500; line-height:22px; margin:0 0 18px }
.delete-dialog[aria-labelledby="delete-title"]:not(.receipt-delete) div { gap:8px }
.delete-dialog[aria-labelledby="delete-title"]:not(.receipt-delete) button {
  border-radius:24px; min-height:48px; font-size:17px; color:inherit;
  background:light-dark(rgb(255 255 255 / 74%), rgb(255 255 255 / 12%));
}
.delete-dialog[aria-labelledby="delete-title"]:not(.receipt-delete) button:last-child { color:light-dark(#ab2725, #ff4945) }
</style>
