import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";
import { cycleFocus, hasOpenModal } from "./dialog";

export function useFormSurface(
  handleKey: (event: KeyboardEvent) => void,
  initialFocus?: Ref<HTMLElement | undefined>,
  suspended?: () => boolean,
) {
  const root = ref<HTMLElement>();
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || suspended?.() ||
        hasOpenModal()) return;
    if (event.key === "Tab") cycleFocus(event, root.value);
    else handleKey(event);
  }
  onMounted(() => {
    if (!root.value) return;
    window.addEventListener("keydown", keydown, true);
    (initialFocus?.value ?? root.value).focus();
  });
  onBeforeUnmount(() => window.removeEventListener("keydown", keydown, true));
  return root;
}
