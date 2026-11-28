import { onBeforeUnmount, onMounted } from "vue";

export function useSurfacePlacement(update: () => void, relativeTo: "anchor" | "keyboard") {
  const viewport = relativeTo === "anchor" ? window : window.visualViewport;
  const capture = relativeTo === "anchor";
  onMounted(() => {
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update, capture);
  });
  onBeforeUnmount(() => {
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update, capture);
  });
}
