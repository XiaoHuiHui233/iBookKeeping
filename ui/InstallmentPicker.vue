<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { useRulePicker } from "./useRulePicker";
import { currencies, fmt, write, type Row } from "./store";
import { accountIcon } from "./assetPreferences";
import Icon from "./Icon.vue";
import { catalog, sections, tagColor } from "./tagCatalog";
const props = defineProps<{
  owner: number;
  creditOnly: boolean;
  currency: string;
  date: string;
  field: string;
  title: string;
  value: any;
  choices?: [any, string][];
  accounts: Row[];
  book: number;
  max: number;
}>();
const emit = defineEmits<{
  close: [];
  confirm: [value: any];
  tagVersion: [version: string];
}>();
const adding = ref(false),
  saving = ref(false),
  error = ref("");
const name = ref(""),
  kind = ref(props.creditOnly ? "信贷" : "钱包"),
  unit = ref(props.currency);
const { panel, dismiss, backdrop } = useRulePicker(
  () => emit("close"),
  () => {
    if (saving.value) {
      history.pushState({ ...history.state }, "");
      return true;
    }
    if (!adding.value) return false;
    adding.value = false;
    error.value = "";
    return true;
  },
);
function beginAdd() {
  history.pushState({ ...history.state }, "");
  adding.value = true;
}
async function saveAccount() {
  if (saving.value || !name.value.trim()) return;
  saving.value = true;
  try {
    await write("account", {
      owner: props.owner,
      book: props.book,
      date: props.date,
      name: name.value.trim(),
      kind: kind.value,
      currency: unit.value,
    });
    query.value = name.value.trim();
    dismiss();
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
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
const term = computed(() => query.value.trim());
const current = computed(() => catalog(props.book));
const groups = computed(() =>
  sections(current.value, props.value || []).map((group) => ({
    ...group,
    tags: group.tags.filter((t) => t.name.includes(term.value)),
  })),
);
async function createTag() {
  if (saving.value) return;
  saving.value = true;
  const name = term.value;
  try {
    const result = await write("tag", {
      owner: props.owner,
      book: props.book,
      version: current.value.version,
      op: "addTag",
      name,
      color: null,
      group: null,
    });
    emit("tagVersion", result.version);
    if (!draft.value.includes(name)) draft.value = [...draft.value, name];
    query.value = "";
    error.value = "";
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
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
    panel.value.style.setProperty("--visible-height", v.height + "px");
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
    :data-field="field"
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
      <form
        @submit.prevent="
          adding
            ? saveAccount()
            : entry && finish(numeric ? Number(draft) : draft)
        "
      >
        <div class="bar">
          <button type="button" @click="dismiss">取消</button
          ><strong>{{ adding ? "添加账户" : title }}</strong>
          <button
            v-if="field === 'account' && !adding"
            type="button"
            @click="beginAdd"
          >
            添加账户
          </button>
          <button v-else-if="adding" :disabled="saving || !name.trim()">
            创建
          </button>
          <button v-else-if="entry" type="submit">完成</button>
          <button
            v-else-if="field === 'tags'"
            type="button"
            :disabled="saving"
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
        <small v-if="field === 'name'">请输入分期名称</small>
        <small v-if="field === 'startOrdinal'">此前期次将跳过入账</small>
        <template v-if="adding">
          <label>账户名称<input v-model="name" required /></label>
          <label
            >类型<select v-model="kind">
              <option
                v-for="k in creditOnly
                  ? ['信贷']
                  : ['钱包', '银行', '信贷', '交通卡', '借入', '借出']"
              >
                {{ k }}
              </option>
            </select></label
          >
          <label
            >币种<select v-model="unit">
              <option v-for="code in currencies">{{ code }}</option>
            </select></label
          >
        </template>
      </form>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="field === 'account' && !adding">
        <input
          type="search"
          v-model="query"
          placeholder="搜索账户"
          aria-label="搜索账户"
        />
        <div class="scroll">
          <button
            class="option"
            :aria-pressed="value == null"
            @click="finish(null)"
          >
            不选择账户
          </button>
          <button
            v-for="a in matches"
            :key="a.id"
            class="option"
            :aria-pressed="a.id === value"
            @click="finish(a.id)"
          >
            <Icon :name="accountIcon(a)" /><span
              >{{ a.name }}<small>{{ a.kind }}</small></span
            >
            <span class="balance"
              >{{ a.currency }} {{ fmt(a.balance, a.currency)
              }}<small>余额</small></span
            >
          </button>
          <p v-if="!matches.length">无匹配账户</p>
        </div>
      </template>
      <template v-if="field === 'tags'">
        <input
          type="search"
          v-model="query"
          aria-label="搜索或创建标签"
          placeholder="搜索或创建标签"
        />
        <div class="scroll">
          <button
            v-if="
              current.enabled &&
              term &&
              !current.tags.some((t) => t.name === term)
            "
            :disabled="saving"
            @click="createTag"
          >
            创建「{{ term }}」
          </button>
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
              :style="{ color: tagColor(t) }"
              @click="toggle(t.name)"
            >
              {{ t.name }}
            </button>
          </section>
          <p v-if="!groups.some((g) => g.tags.length)">暂无匹配标签</p>
        </div>
      </template>
      <template v-if="field === 'event'">
        <button
          v-for="[key, label] in choices"
          :key="key"
          :aria-pressed="key === value"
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
  margin: 0 auto;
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
h3,
p {
  font-size: 14px;
  color: #bbb;
}
.action {
  inset-block: env(safe-area-inset-top) env(safe-area-inset-bottom);
  margin-block: auto;
}
.sheet {
  max-height: calc(
    var(--visible-height, 100dvh) - env(safe-area-inset-top) - 8px
  );
}
.sheet[data-field="account"] {
  height: min(609px, calc(var(--visible-height, 100dvh) * 0.715));
}
.sheet[data-field="tags"] {
  background: #1c1c1c;
  height: min(604px, calc(var(--visible-height, 100dvh) * 0.709));
}
.sheet:is([data-field="account"], [data-field="tags"])[open] {
  display: flex;
  flex-direction: column;
}
.sheet::before {
  height: 3px;
  flex: none;
}
.sheet::backdrop {
  background: #0005;
}
.scroll {
  overflow: auto;
  min-height: 0;
  overscroll-behavior: contain;
}
.option {
  min-height: 65px;
}
.option[aria-pressed="true"]::after {
  content: "✓";
  color: #408ff7;
}
input[type="search"] {
  height: 44px;
  background: #262626;
  flex: none;
}
[data-field="tags"] input {
  height: 40px;
  background: #232324;
}
.tag {
  min-height: 28px;
  padding: 3px 10px;
  background: #272727;
  font-size: 15px;
}
.sheet:is(
  [data-field="name"],
  [data-field="note"],
  [data-field="count"],
  [data-field="startOrdinal"]
) {
  width: min(520px, calc(100% - 20px));
  margin-bottom: 8px;
  padding: 8px 15px 19px;
  border-radius: 20px;
}
.sheet form { margin: 0; }
.sheet input:not([type="search"]) { height: 45px; }
.sheet form > small { line-height: 15px; font-size: 12px; }
.sheet textarea {
  display: block;
  height: 80px;
}
</style>
