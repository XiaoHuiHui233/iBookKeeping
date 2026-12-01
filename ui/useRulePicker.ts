import { isCurrencyReturn, outsideDialog, showPickerModal } from "./surfaces/dialog";
import { onBeforeUnmount, onMounted, ref } from "vue";

type NumericEntry = {
  url: string;
  id: number;
  afterPop?: () => void;
  close?: () => void;
};
const numericEntries: NumericEntry[] = [];
let sequence = 0;

// A removed account editor also owns the history step underneath its keypad.
export function afterNumericPop(callback: () => void) {
  const entry = numericEntries.at(-1);
  if (
    entry &&
    entry.url === location.href &&
    history.state?.numericSheet === entry.id
  )
    entry.afterPop = callback;
  else callback();
}

// The router dispatches owned Back steps before resetting the current editor.
export function popNumericSheet(event: PopStateEvent) {
  const entry = numericEntries.at(-1);
  if (
    !entry ||
    location.href !== entry.url ||
    event.state?.numericParent !== entry.id
  )
    return false;
  numericEntries.pop();
  const { numericParent, ...parentState } = history.state;
  history.replaceState(parentState, "");
  entry.close?.();
  entry.afterPop?.();
  event.stopImmediatePropagation();
  return true;
}

export function useRulePicker(
  close: () => void,
  backWithin?: () => boolean,
  useHistory = true,
  numeric = false,
) {
  const panel = ref<HTMLDialogElement>();
  let closing = false;
  let entry: NumericEntry | undefined;
  function back(event?: PopStateEvent) {
    if (isCurrencyReturn(event)) return;
    closing = false;
    if (backWithin?.()) return;
    panel.value?.close();
    close();
  }
  function dismiss() {
    if (closing) return;
    closing = true;
    if (useHistory) history.back();
    else back();
  }
  function backdrop(event: MouseEvent) {
    if (outsideDialog(event)) dismiss();
  }
  onMounted(() => {
    if (useHistory) {
      if (numeric) {
        const id = ++sequence;
        history.replaceState({ ...history.state, numericParent: id }, "");
        entry = { url: location.href, id, close: back };
        numericEntries.push(entry);
      }
      history.pushState(
        {
          ...history.state,
          rulePicker: true,
          ...(entry
            ? { numericSheet: entry.id, numericParent: undefined }
            : {}),
        },
        "",
      );
    }
    if (useHistory && !numeric) window.addEventListener("popstate", back);
    showPickerModal(panel.value);
  });
  onBeforeUnmount(() => {
    window.removeEventListener("popstate", back);
    if (!entry || !numericEntries.includes(entry)) return;
    entry.close = undefined;
    if (
      location.href === entry.url &&
      history.state?.numericSheet === entry.id
    ) {
      if (!closing) history.back();
    } else numericEntries.splice(numericEntries.indexOf(entry), 1);
  });
  return { panel, dismiss, backdrop, closing: () => closing };
}
