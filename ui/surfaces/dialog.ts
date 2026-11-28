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
