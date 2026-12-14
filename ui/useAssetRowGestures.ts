import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRowSwipe } from "./useRowSwipe";

export type AssetRowOperation = "delete" | "edit" | "hide" | "unhide";
export type AssetRowView = "visible" | "hidden";
export type AssetRowOrders = Record<string, number[]>;

// Rank rows after grouping. Member order (and the primary detail target) remains unchanged.
export function orderedAssetRows<T>(rows: T[], order: number[] | undefined, ids: (row: T) => number[]) {
  if (!Array.isArray(order) || !order.length) return rows;
  const ranks = new Map(order.map((id, index) => [id, index]));
  const rank = (row: T) => ids(row).reduce((min, id) => Math.min(min, ranks.get(id) ?? ranks.size), ranks.size);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

const holdMs = 480, slop = 8;
export const assetTrayWidth = 212;
const rowSelector = "[data-asset-row]";
const rowElements = (list: HTMLElement) => Array.from(list.children).filter((el): el is HTMLElement => el.matches(rowSelector));

// One arbiter per asset list. The original DOM order stays stable during the
// gesture (including pointer capture); only a successful write changes it.
export function useAssetRowGestures(inactive: () => boolean, reorder: (group: string, ids: number[]) => void) {
  const opened = ref<number>();
  const lift = shallowRef<{id: number; offsets: Map<number, number>}>();
  let press: {id: number; group: string; x: number; y: number; pointer: number; row: HTMLElement; timer?: number; trusted: boolean} | undefined;
  let sorting: {
    list: HTMLElement; rows: HTMLElement[]; signatures: string[]; mids: number[]; index: number; to: number;
    height: number; scrollStart: number; scroller: HTMLElement | null; y: number; moved: boolean;
  } | undefined;
  let animation: number | undefined;
  let suppressClick: number | undefined;
  const reveal = (id: number, show: boolean) => {
    if (show) opened.value = id;
    else if (opened.value === id) opened.value = undefined;
  };
  const swipe = useRowSwipe(() => assetTrayWidth, reveal);

  function clearTimer() {
    if (press?.timer !== undefined) {
      window.clearTimeout(press.timer);
      press.timer = undefined;
    }
  }
  function reset() {
    clearTimer();
    if (animation !== undefined) window.cancelAnimationFrame(animation);
    animation = undefined;
    sorting = undefined;
    press = undefined;
    lift.value = undefined;
    opened.value = undefined;
    swipe.reset();
  }
  function closeOutside(event: PointerEvent) {
    if (!event.isPrimary) {if (press) reset(); return;}
    if (opened.value !== undefined &&
        (event.target as Element | null)?.closest?.(rowSelector)?.getAttribute("data-asset-row") !== String(opened.value))
      opened.value = undefined;
  }
  onMounted(() => {
    document.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener("blur", reset);
  });
  onBeforeUnmount(() => {
    reset();
    document.removeEventListener("pointerdown", closeOutside, true);
    window.removeEventListener("blur", reset);
  });
  watch(inactive, reset, {flush:"sync"});

  const scrollTop = (scroller: HTMLElement | null) => scroller ? scroller.scrollTop : window.scrollY;
  const signature = (row: HTMLElement) => row.getAttribute("data-account-ids") ?? "";
  const rowId = (row: HTMLElement) => Number(row.getAttribute("data-asset-row"));
  function startSort() {
    if (!press || inactive()) return;
    press.timer = undefined;
    const {row, id, y, pointer, trusted} = press;
    const list = row.parentElement;
    if (!list) return;
    const rows = rowElements(list);
    const index = rows.indexOf(row);
    if (index < 0) return;
    suppressClick = id;
    opened.value = undefined;
    swipe.reset();
    if (rows.length < 2) return;
    const bounds = rows.map(el => el.getBoundingClientRect());
    const scroller = row.closest<HTMLElement>(".hidden-assets-dialog");
    sorting = {list, rows, signatures:rows.map(signature), mids:bounds.map(r => r.top + r.height/2),
      index, to:index, height:bounds[index].height, scroller, scrollStart:scrollTop(scroller), y, moved:false};
    if (trusted) row.setPointerCapture?.(pointer);
    lift.value = {id, offsets:new Map()};
    animation = window.requestAnimationFrame(autoScroll);
  }
  function updateSort(y: number) {
    if (!sorting || !press) return;
    const {rows, index, mids, height, scroller, scrollStart} = sorting;
    sorting.y = y;
    sorting.moved ||= Math.abs(y - press.y) >= slop;
    if (!sorting.moved) return;
    const center = mids[index], delta = y - press.y + scrollTop(scroller) - scrollStart;
    const offset = Math.min(mids.at(-1)! - center, Math.max(mids[0] - center, delta));
    let to = index;
    if (offset > 0) while (to < rows.length - 1 && center + offset >= mids[to + 1]) to++;
    if (offset < 0) while (to > 0 && center + offset <= mids[to - 1]) to--;
    sorting.to = to;
    const offsets = new Map([[press.id, offset]]);
    for (let i = Math.min(index, to); i <= Math.max(index, to); i++)
      if (i !== index) offsets.set(rowId(rows[i]), to > index ? -height : height);
    lift.value = {id:press.id, offsets};
  }
  function autoScroll() {
    if (!sorting) return;
    const {scroller, list, y, moved} = sorting;
    animation = window.requestAnimationFrame(autoScroll);
    if (!moved) return;
    const bounds = list.getBoundingClientRect();
    const viewport = scroller?.getBoundingClientRect();
    const top = Math.max(0, (viewport?.top ?? -56) + 56), bottom = Math.min(window.innerHeight, viewport?.bottom ?? Infinity);
    const edge = 44;
    const speed = y < top + edge && bounds.top < top ? -Math.min(14, (top + edge - y) / 3)
      : y > bottom - edge && bounds.bottom > bottom ? Math.min(14, (y - bottom + edge) / 3) : 0;
    if (speed) {
      const before = scrollTop(scroller);
      (scroller ?? window).scrollBy(0, speed);
      if (scrollTop(scroller) !== before) updateSort(y);
    }
  }
  function matches(e: PointerEvent, id: number) {return press?.id === id && press.pointer === e.pointerId;}
  function down(e: PointerEvent, id: number, group: string) {
    if (inactive() || !e.isPrimary || e.button !== 0 || press) return;
    suppressClick = undefined;
    if ((e.target as Element | null)?.closest?.(".asset-swipe-actions")) {
      // Touch drags don't always synthesize a click. This new tap belongs
      // to the tray, not the swipe that revealed it.
      swipe.reset();
      return;
    }
    swipe.down(e, id, opened.value === id);
    press = {id, group, pointer:e.pointerId, x:e.clientX, y:e.clientY, row:e.currentTarget as HTMLElement, trusted:e.isTrusted,
      timer:window.setTimeout(startSort, holdMs)};
  }
  function move(e: PointerEvent, id: number) {
    if (!matches(e, id) || !press) return;
    if (sorting) {updateSort(e.clientY); return;}
    if (Math.max(Math.abs(e.clientX - press.x), Math.abs(e.clientY - press.y)) >= slop) clearTimer();
    swipe.move(e, id);
  }
  function end(e: PointerEvent, id: number) {
    if (!matches(e, id) || !press) return;
    if (sorting) {
      if (e.type === "pointerup") updateSort(e.clientY);
      const {index, to, rows, list, signatures} = sorting;
      const {group} = press;
      const live = rowElements(list);
      const valid = !inactive() && e.type === "pointerup" && index !== to && live.length === rows.length &&
        live.every((row, i) => row === rows[i] && signature(row) === signatures[i]);
      reset();
      if (valid) {
        const order = signatures.slice();
        order.splice(to, 0, order.splice(index, 1)[0]);
        reorder(group, order.flatMap(ids => ids.split(",").map(Number)));
      }
    } else {
      clearTimer();
      swipe.end(e, id);
      press = undefined;
    }
  }
  function leave(e: PointerEvent, id: number) {
    if (!matches(e, id) || sorting || swipe.drag.value) return;
    clearTimer();
    swipe.leave(id);
    press = undefined;
  }
  function touchMove(e: TouchEvent, id: number) {
    if (press?.id !== id) return;
    if (e.touches.length > 1) {reset(); return;}
    // touch-action remains pan-y for normal scrolling. The non-passive
    // touchmove listener only cancels the browser pan after a stationary hold.
    if (sorting && e.cancelable) e.preventDefault();
  }
  function captureClick(e: MouseEvent, id: number) {
    if (suppressClick === id && e.detail) {
      suppressClick = undefined;
      e.preventDefault();
      e.stopPropagation();
    } else swipe.captureClick(e, id);
  }
  const swiping = (id: number) => swipe.drag.value?.id === id;
  const offset = (id: number) => swiping(id) ? swipe.drag.value!.offset : opened.value === id ? -assetTrayWidth : 0;
  return {opened, lift, reveal, reset, down, move, end, leave, touchMove, captureClick, swiping, offset};
}
export type AssetRowGestures = ReturnType<typeof useAssetRowGestures>;
