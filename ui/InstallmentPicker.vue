<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { useRulePicker } from "./useRulePicker";
import { fmt, type Row } from "./store";
import { iconForAccount } from "./iconTokens";
import Icon from "./Icon.vue";
import { catalog, sections, tagColor } from "./tagCatalog";
const props = defineProps<{
  field: string;
  title: string;
  value: any;
  choices?: [any, string][];
  accounts: Row[];
  book: number;
  max: number;
}>();
const emit = defineEmits<{ close: []; confirm: [value: any] }>();
const { panel, dismiss, backdrop } = useRulePicker(() => emit("close"));
const draft = ref(Array.isArray(props.value) ? [...props.value] : props.value);
const query = ref("");
const numeric = computed(() => ["startOrdinal", "count"].includes(props.field));
const entry = computed(
  () => numeric.value || ["name", "note"].includes(props.field),
);
const action = computed(
  () => !entry.value && !["account", "tags", "event"].includes(props.field),
);
const matches = computed(() =>
  props.accounts.filter((a) =>
    [a.name, a.kind, a.currency]
      .join(" ")
      .toLowerCase()
      .includes(query.value.trim().toLowerCase()),
  ),
);
const groups = computed(() => sections(catalog(props.book), props.value || []));
function toggle(name: string) {
  draft.value = draft.value.includes(name)
    ? draft.value.filter((x: string) => x !== name)
    : [...draft.value, name];
}
function finish(value: any) {
  emit("confirm", value);
  dismiss();
}
function keyboard() {
  const v = window.visualViewport;
  if (v && panel.value && !action.value) {
    panel.value.style.bottom =
      Math.max(0, innerHeight - v.height - v.offsetTop) + "px";
    panel.value.style.maxHeight = Math.max(0, v.height - 12) + "px";
  }
}
onMounted(() => {
  keyboard();
  window.visualViewport?.addEventListener("resize", keyboard);
  window.visualViewport?.addEventListener("scroll", keyboard);
});
onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener("resize", keyboard);
  window.visualViewport?.removeEventListener("scroll", keyboard);
});
</script>
<template>
  <dialog
    ref="panel"
    :aria-label="title"
    :class="action ? 'action' : 'sheet'"
    @cancel.prevent="dismiss"
    @click="backdrop"
  >
    <template v-if="action">
      <button
        v-for="[key, label] in choices"
        :key="String(key)"
        :aria-pressed="key === value"
        @click="finish(key)"
      >
        {{ label }}
      </button>
      <button @click="dismiss">取消</button>
    </template>
    <template v-else>
      <form @submit.prevent="entry && finish(numeric ? Number(draft) : draft)">
        <div class="bar">
          <button type="button" @click="dismiss">取消</button
          ><strong>{{ title }}</strong>
          <button v-if="entry" type="submit">完成</button>
          <button
            v-else-if="field === 'tags'"
            type="button"
            @click="finish(draft)"
          >
            完成
          </button>
        </div>
        <textarea
          v-if="field === 'note'"
          v-model="draft"
          autofocus
          :aria-label="title"
          rows="3"
        />
        <input
          v-else-if="entry"
          v-model="draft"
          autofocus
          required
          :type="numeric ? 'number' : 'text'"
          :inputmode="numeric ? 'numeric' : 'text'"
          :min="numeric ? 1 : undefined"
          :max="numeric ? max : undefined"
          maxlength="120"
          :aria-label="title"
        />
      </form>
      <template v-if="field === 'account'">
        <input
          type="search"
          v-model="query"
          placeholder="搜索账户"
          aria-label="搜索账户"
        />
        <button
          v-for="a in matches"
          :key="a.id"
          class="option"
          :aria-pressed="a.id === value"
          @click="finish(a.id)"
        >
          <Icon :name="iconForAccount(a.kind)" /><span
            >{{ a.name }}<small>{{ a.kind }}</small></span
          >
          <span class="balance"
            >{{ a.currency }} {{ fmt(a.balance, a.currency)
            }}<small>余额</small></span
          >
        </button>
        <p v-if="!matches.length">无匹配账户</p>
      </template>
      <template v-if="field === 'tags'">
        <section
          v-for="g in groups.filter((g) => g.tags.length)"
          :key="g.id ?? 'none'"
        >
          <h3>{{ g.name }}</h3>
          <button
            v-for="t in g.tags"
            :key="t.name"
            class="tag"
            :aria-pressed="draft.includes(t.name)"
            @click="toggle(t.name)"
          >
            <i :style="{ background: tagColor(t) }" />{{ t.name }}
          </button>
        </section>
        <p v-if="!groups.some((g) => g.tags.length)">暂无标签</p>
      </template>
      <template v-if="field === 'event'">
        <button
          v-for="[key, label] in choices"
          :key="key"
          class="option"
          @click="finish(key)"
        >
          {{ label }}
        </button>
        <p v-if="!choices?.length">暂无可关联的原消费</p>
      </template>
    </template>
  </dialog>
</template>
<style scoped>
dialog {
  box-sizing: border-box;
  border: 0;
  color: #fafafa;
  background: #272727;
  overflow: auto;
  font: inherit;
}
dialog::backdrop {
  background: #0008;
}
.action {
  width: min(320px, 92%);
  border-radius: 30px;
  padding: 16px;
}
.action button {
  display: block;
  width: 100%;
  min-height: 48px;
  background: #414141;
  border-radius: 28px;
  color: white;
}
.action button + button {
  margin-top: 8px;
}
.sheet {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-width: 100%;
  max-height: 80dvh;
  border-radius: 24px 24px 0 0;
  padding: 8px 16px max(16px, env(safe-area-inset-bottom));
}
.sheet::before {
  content: "";
  display: block;
  width: 36px;
  height: 4px;
  background: #737373;
  border-radius: 4px;
  margin: auto;
}
.bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  text-align: center;
  min-height: 50px;
}
.bar button {
  justify-self: start;
  padding: 0;
  background: transparent;
  color: #75afff;
  min-height: 44px;
}
.bar button:last-child {
  justify-self: end;
}
input,
textarea {
  width: 100%;
  box-sizing: border-box;
  border: 0;
  background: #383838;
  color: white;
  font: inherit;
  font-size: 16px;
  padding: 12px;
  border-radius: 12px;
}
.option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  padding: 10px 4px;
  min-height: 52px;
  border-radius: 0;
  border-bottom: 1px solid #393939;
  background: transparent;
  color: inherit;
  overflow-wrap: anywhere;
}
.option svg {
  width: 28px;
  flex: none;
}
small {
  display: block;
  color: #aaa;
}
.balance {
  margin-left: auto;
  text-align: right;
}
.tag {
  background: #373737;
  color: inherit;
  margin: 3px;
  padding: 8px 12px;
  border-radius: 20px;
}
.tag[aria-pressed="true"] {
  outline: 2px solid #408ff7;
}
.tag i {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 6px;
  border-radius: 50%;
}
h3,
p {
  font-size: 14px;
  color: #bbb;
}
</style>
