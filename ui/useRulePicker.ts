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
    if (event.target !== panel.value) return;
    const rect = panel.value!.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dismiss();
  }
  onMounted(() => {
    if (useHistory)
      history.pushState({ ...history.state, rulePicker: true }, "");
    if (useHistory) window.addEventListener("popstate", back);
    panel.value?.showModal();
  });
  onBeforeUnmount(() => window.removeEventListener("popstate", back));
  return { panel, dismiss, backdrop };
}
