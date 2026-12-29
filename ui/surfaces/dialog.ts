export type BillModalParent = {
  dialog: HTMLDialogElement;
  suspend: () => void;
  resume: (restore: boolean) => void;
  focusFallback?: () => void;
};

const suspendedBillParents = new WeakSet<HTMLDialogElement>();
export function billParentOpenOrSuspended(dialog?: HTMLDialogElement) {
  return !!dialog && (dialog.open || suspendedBillParents.has(dialog));
}
// Native lists stay under the bill; only suspend them for a non-native editor.
export function billModalParent(dialog: HTMLDialogElement, onAbandon?: () => void, focusFallback?: () => void): BillModalParent {
  return {
    dialog,
    suspend() { suspendedBillParents.add(dialog); dialog.close(); },
    resume(restore) {
      suspendedBillParents.delete(dialog);
      if (restore && dialog.isConnected) {
        if (!dialog.open) dialog.showModal();
      } else onAbandon?.();
    },
    focusFallback,
  };
}

const pickerModals = new WeakSet<HTMLDialogElement>();
let modalSelectorSupported = true;

export function showPickerModal(dialog?: HTMLDialogElement) {
  if (!dialog) return;
  dialog.showModal();
  pickerModals.add(dialog);
}

export function hasOpenModal() {
  if (modalSelectorSupported) {
    try {
      return !!document.querySelector("dialog:modal");
    } catch {
      modalSelectorSupported = false;
    }
  }
  return Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]"))
    .some(dialog => pickerModals.has(dialog));
}

export interface ChoiceDialogHandle {
  open(trigger?: HTMLElement): void;
  close(): void;
}

export function outsideDialog(event: MouseEvent) {
  if (event.target !== event.currentTarget) return false;
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return event.clientX < rect.left || event.clientX >= rect.right ||
    event.clientY < rect.top || event.clientY >= rect.bottom;
}

export function cycleFocus(event: KeyboardEvent, root?: HTMLElement) {
  if (event.key !== "Tab" || !root) return;
  const controls = Array.from(root.querySelectorAll<HTMLElement>(
    "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']",
  )).filter(el => el.getClientRects().length && !el.closest("[inert]"));
  const first = controls[0], last = controls.at(-1);
  if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

// Identify the exact history entry beneath the open currency dialog. Parent
// listeners may run before or after the dialog's own window listener.
let currencyReturn: { token: string; url: string } | undefined;
const handledCurrencyReturns = new WeakSet<Event>();

export function ownCurrencyHistory(token: string) {
  currencyReturn = { token, url: location.href };
  history.replaceState({ ...history.state, currencyReturn: token }, "");
  history.pushState({ ...history.state, currencyReturn: null, currencyPicker: token }, "");
}

export function isCurrencyReturn(event?: Event) {
  if (!event || event.type !== "popstate") return false;
  if (handledCurrencyReturns.has(event)) return true;
  if (!currencyReturn || location.href !== currencyReturn.url ||
      (event as PopStateEvent).state?.currencyReturn !== currencyReturn.token) return false;
  handledCurrencyReturns.add(event);
  return true;
}

export function releaseCurrencyHistory(token: string) {
  if (currencyReturn?.token === token) currencyReturn = undefined;
}
