import { shallowRef } from "vue";

/** Left-swipe tray, shared by ledger and hidden-asset rows. */
export function useRowSwipe(width: () => number, reveal: (id: number, open: boolean) => void) {
  const drag = shallowRef<{id: number; offset: number}>();
  let start: {id: number; pointer: number; x: number; y: number; open: boolean} | undefined;
  let suppressClick: number | undefined;

  function down(e: PointerEvent, id: number, open: boolean) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick = undefined;
    start = {id, pointer:e.pointerId, x:e.clientX, y:e.clientY, open};
  }
  function move(e: PointerEvent, id: number) {
    if (!start || start.id !== id || start.pointer !== e.pointerId) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!drag.value) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      suppressClick = id;
      if (Math.abs(dx) <= Math.abs(dy) * 1.25) {
        start = undefined;
        return;
      }
      if (e.isTrusted) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    const distance = width();
    drag.value = {id, offset:Math.max(-distance, Math.min(0, (start.open ? -distance : 0) + dx))};
  }
  function end(e: PointerEvent, id: number) {
    if (!start || start.id !== id || start.pointer !== e.pointerId) return;
    if (drag.value && e.type === "pointerup")
      reveal(id, drag.value.offset < (start.open ? -width() + 24 : -24));
    drag.value = undefined;
    start = undefined;
  }
  function leave(id: number) {
    if (!drag.value && start?.id === id) start = undefined;
  }
  function captureClick(e: MouseEvent, id: number) {
    if (suppressClick !== id || !e.detail) return;
    suppressClick = undefined;
    e.preventDefault();
    e.stopPropagation();
  }
  function reset() {
    start = undefined;
    suppressClick = undefined;
    drag.value = undefined;
  }
  return {drag, down, move, end, leave, captureClick, reset};
}
