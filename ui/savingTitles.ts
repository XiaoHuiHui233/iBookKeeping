import { onBeforeUnmount, ref } from "vue";

export function usePhoneSavingsWidth() {
  const media = matchMedia("(max-width: 767px)");
  const phone = ref(media.matches);
  const resize = () => {
    phone.value = media.matches;
  };
  media.addEventListener("change", resize);
  onBeforeUnmount(() => media.removeEventListener("change", resize));
  return phone;
}

export const phoneSavingTitles: Record<string, string> = {
  fixed: "定额存钱计划",
  flexible: "灵活存钱计划",
  "52-week": "52周存钱法",
  "365-day": "365存钱法",
};
