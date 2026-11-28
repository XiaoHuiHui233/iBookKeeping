import { outsideDialog, showPickerModal } from "./surfaces/dialog";
import { onBeforeUnmount, onMounted, ref } from "vue";

export function useRulePicker(
  close: () => void,
  backWithin?: () => boolean,
  useHistory = true,
) {
  const panel = ref<HTMLDialogElement>();
  let closing = false;
  function back() {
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
    if (useHistory)
      history.pushState({ ...history.state, rulePicker: true }, "");
    if (useHistory) window.addEventListener("popstate", back);
    showPickerModal(panel.value);
  });
  onBeforeUnmount(() => window.removeEventListener("popstate", back));
  return { panel, dismiss, backdrop };
}
