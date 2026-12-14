<script setup lang="ts">
import CurrencyField from "./CurrencyField.vue";
import AccountBadge from "./AccountBadge.vue";
import { useSurfacePlacement } from "./surfaces/placement";
import { computed, nextTick, ref } from "vue";
import { useRulePicker } from "./useRulePicker";
import { currencies, fmt, write, type Row } from "./store";
import Icon from "./Icon.vue";
import { catalog, sections } from "./tagCatalog";
const props = defineProps<{
  owner: number;
  creditOnly: boolean;
  existingTagsOnly?: boolean;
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
const collapsed = ref(new Set<number | null>());
const tagButtons = ref<HTMLButtonElement[]>([]);
const titles: Record<string, string> = {
  count: "设置分期总期数", startOrdinal: "设置开始期数", note: "填写备注",
  account: "选择账户", tags: "选择标签",
};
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
    expanded: !!term.value || !collapsed.value.has(group.id),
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
    collapsed.value.delete(null);
    query.value = "";
    error.value = "";
    await nextTick();
    tagButtons.value
      .find((button) => button.value === name)
      ?.scrollIntoView({ block: "nearest" });
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
function toggle(name: string, group: number | null) {
  if (!draft.value.includes(name)) collapsed.value.delete(group);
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
useSurfacePlacement(keyboard, "keyboard");
</script>
<template>
  <dialog
    ref="panel"
    :data-field="field"
    :aria-label="title"
    :class="action ? 'action schedule-menu' : 'sheet'"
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
          <button type="button" aria-label="取消" @click="dismiss">×</button
          ><strong>{{ adding ? "添加账户" : titles[field] || title }}</strong>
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
          placeholder="填写备注"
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
          :placeholder="field === 'count' ? `最大 ${max} 期` : numeric ? '开始期数不能超过总期数' : '请输入分期名称'"
          maxlength="120"
          :aria-label="title"
        />
        <small v-if="field === 'name'">为这笔分期设置一个便于识别的名称</small>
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
            >币种<CurrencyField label="币种" v-model="unit" :choices="currencies" /></label
          >
        </template>
      </form>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="field === 'account' && !adding">
        <input
          type="search"
          v-model="query"
          placeholder="请输入账户名称"
          aria-label="搜索账户"
        />
        <div class="scroll">
          <button
            class="option no-account"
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
            <AccountBadge :account="a" /><span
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
          :aria-label="existingTagsOnly ? '搜索标签' : '搜索或创建标签'"
          :placeholder="existingTagsOnly ? '搜索标签' : '搜索或创建标签'"
        />
        <div class="scroll">
          <button
            v-if="
              !existingTagsOnly && current.enabled &&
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
            <button
              class="group-title"
              type="button"
              :aria-expanded="g.expanded"
              :disabled="!!term"
              @click="g.expanded ? collapsed.add(g.id) : collapsed.delete(g.id)"
            >
              {{ g.name }} ({{ g.tags.length }}) <Icon name="right" :size="14" />
            </button>
            <button
              v-for="t in g.tags"
              :key="t.name"
              ref="tagButtons"
              :value="t.name"
              v-show="g.expanded"
              class="tag"
              :aria-pressed="draft.includes(t.name)"
              :style="{ color: t.color || undefined }"
              @click="toggle(t.name, g.id)"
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
  color: var(--text);
  background: var(--card);
  overflow: auto;
  font: inherit;
}
.sheet {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-width: 100%;
  max-height: calc(var(--visible-height, 100dvh) - env(safe-area-inset-top) - 8px);
  border-radius: 29px 29px 0 0;
  padding: 7px 16px max(16px, env(safe-area-inset-bottom));
}
.sheet::backdrop { background: #0005; }
.sheet::before {
  content: "";
  display: block;
  width: 36px;
  height: 3px;
  flex: none;
  background: light-dark(#888, #c3c3c3);
  border-radius: 4px;
  margin: 0 auto;
}
.sheet form { margin: 0; }
.bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  text-align: center;
  min-height: 44px;
  margin-bottom: 10px;
  font-size: 16px;
}
.bar button {
  justify-self: start;
  padding: 0;
  background: transparent;
  color: var(--blue);
  min-height: 44px;
  min-width: 44px;
}
.bar button:first-child { color: inherit; font-size: 22px; text-align: left; }
.bar button:last-child { justify-self: end; text-align: right; }
input, textarea {
  width: 100%;
  height: 45px;
  box-sizing: border-box;
  border: 0;
  background: light-dark(var(--cell), #2a2a2a);
  color: inherit;
  padding: 12px;
  border-radius: 12px;
  font-size: 16px;
}
.sheet[data-field="account"] { height: min(609px, calc(var(--visible-height, 100dvh) * .715)); }
.sheet[data-field="tags"] { height: min(604px, calc(var(--visible-height, 100dvh) * .709)); }
.sheet:is([data-field="account"], [data-field="tags"])[open] { display: flex; flex-direction: column; }
.scroll { overflow: auto; min-height: 0; overscroll-behavior: contain; }
input[type="search"] {
  height: 44px;
  flex: none;
  background: light-dark(var(--cell), #262626);
  border-radius: 22px;
  margin-bottom: 10px;
}
.option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  padding: 6px 4px;
  min-height: 65px;
  border-radius: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  color: inherit;
  overflow-wrap: anywhere;
}
.option[aria-pressed="true"]::after { content: "✓"; color: var(--blue); }
.balance { margin-left: auto; text-align: right; }
[data-field="tags"] input { height: 40px; background: var(--cell); border-radius: 10px; }
.scroll section { margin: 0; padding: 0; }
.group-title {
  display: block;
  color: var(--muted);
  background: transparent;
  padding: 8px 0;
  font-weight: 600;
}
.group-title[aria-expanded="true"] svg { transform: rotate(90deg); }
.tag {
  background: light-dark(var(--cell), #272727);
  color: light-dark(var(--text), #d1d1d1);
  margin: 4px 8px 4px 0;
  padding: 3px 8px;
  min-height: 28px;
  font-size: 15px;
  border-radius: 7px;
  overflow-wrap: anywhere;
}
.tag[aria-pressed="true"] { outline: 2px solid var(--blue); outline-offset: -2px; }
.sheet:is([data-field="name"], [data-field="note"], [data-field="count"], [data-field="startOrdinal"]) {
  width: min(520px, calc(100% - 20px));
  margin-bottom: 8px;
  padding: 8px 15px max(16px, calc(env(safe-area-inset-bottom) - 8px));
  border-radius: 22px;
}
.sheet form > small { margin-top: 8px; line-height: 15px; font-size: 11px; }
.sheet textarea { display: block; height: 80px; }
</style>
