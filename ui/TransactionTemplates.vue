<script setup lang="ts">
import { computed, ref } from "vue";
import { s, book, acct, names, write, type Row } from "./store";
import CategorySymbol from "./CategorySymbol.vue";
import { categoryLabel, catalog } from "./categoryCatalog";
import { randomUUID } from "./uuid";
import Icon from "./Icon.vue";
import RuleSwipe from "./RuleSwipe.vue";

const { owner } = defineProps<{ owner: number }>();
const emit = defineEmits<{ open: [string, Row] }>();
const rows = computed(() =>
  s.transactionTemplates.filter((row) => row.book === book.value),
);
const groups = computed(() =>
  ["expense", "income", "transfer"]
    .map((op) => ({
      op,
      items: rows.value.filter((row) => row.fields.operation === op),
    }))
    .filter((group) => group.items.length),
);
function badges(row: Row) {
  const f = row.fields;
  const bookName = s.books.find((b) => b.id === row.book)?.name;
  return [
    f.category && "分类: " + categoryLabel(catalog(row.book, f.operation), f.category),
    "账户: " + (f.operation === "transfer"
      ? `${f.account == null ? "" : acct(f.account)} → ${f.to == null ? "" : acct(f.to)}`
      : f.account ? acct(f.account) : "无账户"),
    f.note && "备注: " + f.note,
    bookName && "账本: " + bookName,
  ].filter(Boolean);
}
const collapsed = ref<Record<string, boolean>>({});
const revealed = ref<number>();
const dialog = ref<HTMLDialogElement>();
const deleting = ref<Row>();
const busy = ref(false),
  message = ref("");
let deleteKey = "";
function open(action: string, row: Row) {
  revealed.value = undefined;
  if (action === "postTemplate" && !s.settings.templatesEnabled) {
    message.value = "模板功能已关闭";
    return;
  }
  emit("open", action, {
    ...row.fields,
    id: row.id,
    version: row.version,
    book: row.book,
    name: row.name,
  });
}
function confirm(row: Row) {
  deleting.value = row;
  deleteKey = randomUUID();
  message.value = "";
  dialog.value?.showModal();
}
async function remove() {
  if (busy.value || !deleting.value) return;
  busy.value = true;
  const { book, id, version } = deleting.value;
  try {
    await write("deleteTemplate", { owner, book, id, version }, deleteKey);
    dialog.value?.close();
    revealed.value = undefined;
  } catch (e) {
    message.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section v-for="{ op, items } in groups" :key="op" class="template-group">
    <button
      :aria-expanded="!collapsed[op]"
      @click="
        collapsed[op] = !collapsed[op];
        revealed = undefined;
      "
    >
      {{ names[op] }}模板<Icon name="right" :size="14" />
    </button>
    <div v-if="!collapsed[op]" class="template-records">
      <RuleSwipe
        v-for="row in items"
        :key="row.id"
        compact
        template-row
        :active="revealed === row.id"
        :paused="false"
        :pending="busy"
        @reveal="revealed = $event ? row.id : undefined"
        @select="open('postTemplate', row)"
        @edit="open('saveTemplate', row)"
        @remove="confirm(row)"
      >
        <CategorySymbol
          v-if="catalog(book, op)[row.fields.category]"
          :row="catalog(book, op)[row.fields.category]"
          :path="row.fields.category"
        />
        <span v-else class="template-fallback"
          ><Icon
            :name="
              op === 'transfer'
                ? 'transfer'
                : op === 'income'
                  ? 'coins'
                  : 'wallet'
            "
        /></span>
        <span class="template-copy"
          ><strong>{{ row.name }}</strong>
          <small v-for="(badge, i) in badges(row)" :key="i">{{ badge }}</small>
        </span>
        <b class="bookkeeping-number"
          >{{ row.fields.currency === "CNY" ? "¥" : row.fields.currency + " "
          }}{{ row.fields.amount }}</b
        ><Icon name="right" :size="14" />
      </RuleSwipe>
    </div>
  </section>
  <p v-if="!groups.length">暂无模板，点击右上角加号添加模板。</p>
  <p v-if="message && !dialog?.open" role="alert">{{ message }}</p>
  <dialog ref="dialog">
    <p>删除「{{ deleting?.name }}」？</p>
    <p v-if="message" role="alert">{{ message }}</p>
    <button :disabled="busy" @click="dialog?.close()">取消</button
    ><button :disabled="busy" @click="remove">确认删除</button>
  </dialog>
</template>
