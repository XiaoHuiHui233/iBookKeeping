import { onBeforeUnmount } from "vue";

export function moveRow<T>(rows: T[], from: number, to: number) {
  if (from < 0 || from >= rows.length || to < 0 || to >= rows.length || from === to)
    return rows;
  const next = rows.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

export function useReorderPointer() {
  let capture: { element: HTMLElement; id: number } | undefined;
  function begin(event: PointerEvent, element?: HTMLElement) {
    if (capture || !element || !event.isPrimary || event.button !== 0) return false;
    element.setPointerCapture(event.pointerId);
    capture = { element, id: event.pointerId };
    return true;
  }
  function owns(event: PointerEvent) {
    return capture?.id === event.pointerId;
  }
  function release() {
    const previous = capture;
    capture = undefined;
    if (previous?.element.hasPointerCapture(previous.id))
      previous.element.releasePointerCapture(previous.id);
  }
  onBeforeUnmount(release);
  return { begin, owns, release, active: () => !!capture };
}
