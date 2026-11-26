<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { selectableBooks, api, download, fmt, names, reload, s, today, type Row } from "./store";
import Icon from "./Icon.vue";
const heading = ref<HTMLElement>(),
  summary = ref<HTMLElement>();
onMounted(() => heading.value?.focus({ preventScroll: true }));
const props = defineProps<{ importing: boolean; owner: number }>();
defineEmits<{ back: [] }>();
const help = ref<HTMLDialogElement>(),
  file = ref<File>(),
  source = ref("csv"),
  targetBook = ref(0),
  account = ref(0);
const preview = ref<Row>(),
  outcome = ref(""),
  error = ref(""),
  busy = ref(false),
  count = ref<number>();
const dates = s.events.map((e) => e.date as string).sort();
const start = ref(dates[0] || today().slice(0, 7) + "-01"),
  end = ref([today(), dates.at(-1) || ""].sort()[1]);
const kind = ref(""),
  output = ref("csv");
const filters = computed(() => ({
  owner: props.owner,
  start: start.value,
  end: end.value,
  book: targetBook.value,
  account: account.value,
  kind: kind.value,
}));
let generation = 0,
  request: Row | undefined;
watch(
  [source, file, targetBook, account],
  () => {
    generation++;
    preview.value = undefined;
    request = undefined;
    error.value = "";
    outcome.value = "";
  },
  { flush: "sync" },
);
watch(
  filters,
  async (f, _, cleanup) => {
    if (props.importing) return;
    let current = true;
    cleanup(() => {
      current = false;
    });
    outcome.value = "";
    count.value = undefined;
    error.value = "";
    try {
      const r = await api("bill-export", f);
      if (current) count.value = r.count;
    } catch (e) {
      if (current) error.value = String(e);
    }
  },
  { immediate: true, flush: "sync" },
);
function csvFile(text: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function template() {
  csvFile(
    "\ufeff日期,类型,金额,币种,备注\r\n" +
      today() +
      ",支出,12.50,CNY,示例午餐\r\n" +
      today() +
      ",收入,100.00,CNY,示例收入\r\n",
    "账单导入模板.csv",
  );
}
async function action(confirm = false) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  outcome.value = "";
  const version = generation;
  try {
    if (!props.importing) {
      const r = await api("bill-export", {
        ...filters.value,
        output: output.value,
      });
      if (r.count !== count.value) {
        count.value = r.count;
        throw Error("匹配数量已更新，请核对后导出");
      }
      const name = "普通流水_" + start.value + "_" + end.value + ".";
      if (output.value === "csv") csvFile(r.csv, name + "csv");
      else download(r.file, name + "json");
      outcome.value = "已生成 " + r.count + " 笔流水文件";
    } else if (confirm && preview.value?.token && request) {
      const r = await api("bill-confirm", {
        ...request,
        token: preview.value.token,
      });
      preview.value = undefined;
      request = undefined;
      outcome.value = "本次已处理 " + r.count + " 笔流水";
      await reload();
    } else if (file.value) {
      preview.value = undefined;
      if (file.value.size > 1048576) throw Error("文件超过 1 MiB");
      const bytes = await file.value.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw Error("文件编码无效，请另存为 UTF-8");
      }
      const data = {
        owner: props.owner,
        source: source.value,
        book: targetBook.value,
        account: account.value,
        text,
      };
      const r = await api("bill-preview", data);
      if (generation === version) {
        request = data;
        preview.value = r;
        await nextTick();
        summary.value?.focus({ preventScroll: true });
        summary.value?.scrollIntoView({ block: "start" });
      }
    }
  } catch (e) {
    error.value = String(e);
    preview.value = undefined;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="bill-workspace">
    <header class="bill-bar">
      <button class="round" aria-label="返回" @click="$emit('back')">
        <Icon name="back" />
      </button>
      <h2 ref="heading" tabindex="-1">
        {{ importing ? "账单导入" : "账单导出" }}
      </h2>
      <button aria-label="使用帮助" @click="help?.showModal()">帮助</button
      ><button
        class="primary"
        :disabled="
          busy ||
          (importing
            ? !file || (source === 'csv' && (!targetBook || !account))
            : !count)
        "
        @click="action()"
      >
        {{ busy ? "处理中" : importing ? "解析" : "导出" }}
      </button>
    </header>
    <div class="bill-body">
      <p
        v-if="
          importing &&
          (!s.books.length || !s.accounts.length) &&
          source === 'csv'
        "
        role="status"
      >
        {{ s.books.length ? "导入 CSV 前，请先创建目标账户。" : "导入 CSV 前，请先建好目标账本和账户。" }}
      </p>
      <fieldset :disabled="busy" v-if="importing">
        <legend>来源文件</legend>
        <small>模板 CSV 或原生 JSON · 最大 1 MiB · 最多 500 条操作</small>
        <label
          >文件格式<select
            aria-label="文件格式"
            v-model="source"
            @change="file = undefined"
          >
            <option value="csv">模板 CSV · UTF-8</option>
            <option value="json">iBookKeeping 流水 JSON</option>
          </select></label
        >
        <label class="file-box"
          >选择流水文件<input
            :key="source"
            type="file"
            :accept="source === 'csv' ? '.csv' : '.json'"
            @change="file = ($event.target as HTMLInputElement).files?.[0]"
        /></label>
        <button v-if="source === 'csv'" @click="template">
          <Icon name="download" :size="16" /> 下载 CSV 模板
        </button>
      </fieldset>
      <fieldset :disabled="busy">
        <legend>{{ importing ? "导入目标" : "流水范围" }}</legend>
        <template v-if="!importing"
          ><div class="dates">
            <label>开始日期<input type="date" v-model="start" /></label
            ><label>结束日期<input type="date" v-model="end" /></label></div
        ></template>
        <template v-if="!importing || source === 'csv'"
          ><label
            >账本<select aria-label="账本" v-model="targetBook">
              <option :value="0">
                {{ importing ? "请选择目标账本" : "全部账本" }}
              </option>
              <option v-for="b in selectableBooks" :value="b.id">
                {{ b.name }} · #{{ b.id }}
              </option>
            </select></label
          >
          <label
            >账户<select aria-label="账户" v-model="account">
              <option :value="0">
                {{ importing ? "请选择目标账户" : "全部账户" }}
              </option>
              <option
                v-for="a in s.accounts.filter(
                  (a) => !importing || !a.placeholder,
                )"
                :value="a.id"
              >
                {{ a.name }} · {{ a.currency }} · #{{ a.id }}
              </option>
            </select></label
          ></template
        >
        <p v-else>按文件内编号使用当前用户的账本和账户。解析后请核对目标。</p>
        <label v-if="!importing"
          >流水类型<select aria-label="流水类型" v-model="kind">
            <option value="">全部普通流水</option>
            <option
              v-for="k in ['expense', 'income', 'transfer', 'repayment']"
              :value="k"
            >
              {{ names[k] }}
            </option>
          </select></label
        >
      </fieldset>
      <fieldset v-if="!importing" :disabled="busy">
        <legend>下载格式</legend>
        <label
          >用途<select aria-label="用途" v-model="output">
            <option value="csv">表格分析 · CSV</option>
            <option value="json">原生流水交换 · JSON</option>
          </select></label
        >
        <p role="status">
          {{
            count === undefined
              ? error
                ? "请检查筛选条件"
                : "正在核对范围"
              : count
                ? "匹配 " + count + " 笔流水"
                : "所选范围内没有普通流水"
          }}
        </p>
        <small>收据图片请使用设置中的「备份与恢复」。</small>
      </fieldset>
      <section v-if="preview" class="bill-preview">
        <h3 ref="summary" tabindex="-1">解析预览</h3>
        <p role="status">{{ preview.count }} 笔有效流水 · 本次预览未写入</p>
        <p v-if="preview.replayed">
          其中 {{ preview.replayed }} 条操作已处理，确认时自动跳过。
        </p>
        <p v-for="m in preview.mappings">{{ m }}</p>
        <span v-for="(n, k) in preview.types">{{ names[k] }} {{ n }}　</span>
        <p v-for="(v, c) in preview.currencies as Record<string, Row>">
          {{ c }} · {{ v.count }} 笔 · 收入 {{ fmt(v.income) }} / 支出
          {{ fmt(v.expense) }}
        </p>
        <p v-for="(v, c) in preview.flows as Record<string, Row>">
          {{ c }} · 账户流入 {{ fmt(v.credit) }} / 流出 {{ fmt(v.debit) }}
        </p>
        <ul v-if="preview.issues.length" role="alert">
          <li v-for="i in preview.issues">
            第 {{ i.row }} 行：{{ i.message }}
          </li>
        </ul>
        <button
          v-if="preview.token"
          class="primary"
          :disabled="busy"
          @click="action(true)"
        >
          确认导入
        </button>
      </section>
      <p v-if="outcome" role="status">{{ outcome }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
    <dialog @keydown.esc.stop ref="help" aria-label="账单文件帮助">
      <h2>账单文件帮助</h2>
      <p>
        模板 CSV 接受 UTF-8（可带
        BOM），每行一笔收入或支出。保留表头，替换示例，选择与金额币种一致的目标账户。
      </p>
      <p>
        Excel 或第三方账单请先整理到模板并另存为 UTF-8 CSV。每次最多 1 MiB、500
        条操作。原生 JSON 支持 transactions-1 和 -2；第 1
        版仅提供编号，请仔细核对目标。
      </p>
      <p>
        分析 CSV 每笔一行，转账保留两侧账户变动，不适用于重新导入。原生 JSON
        可交换手工普通流水及更正。完整历史与图片请使用备份。
      </p>
      <button @click="help?.close()">关闭</button>
    </dialog>
  </div>
</template>
<style scoped>
.bill-workspace {
  max-width: 760px;
  margin: auto;
  color: var(--text);
  min-width: 0;
}
.bill-bar {
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--bg);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 4px;
  border-bottom: 1px solid var(--line);
}
.bill-bar h2 {
  flex: 1;
  font-size: 20px;
  margin: 0;
}
.bill-bar button {
  min-height: 44px;
}
.bill-body {
  padding: 20px 4px;
  display: grid;
  gap: 20px;
}
.bill-body fieldset,
.bill-preview {
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--card);
  padding: 16px;
  min-width: 0;
}
.bill-body legend {
  font-size: 15px;
  font-weight: 650;
  padding: 0 7px;
}
.bill-body label {
  display: grid;
  gap: 6px;
  margin: 8px 0 14px;
  font-size: 14px;
}
.bill-body select,
.bill-body input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 44px;
}
.file-box {
  padding: 12px;
  border: 1px dashed var(--muted);
  border-radius: 10px;
}
.bill-body small {
  color: var(--muted);
}
.dates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 0 16px;
}
.bill-body [role="alert"] {
  overflow-wrap: anywhere;
}
.bill-workspace dialog {
  max-width: min(440px, 88vw);
  padding: 24px;
  color: inherit;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 16px;
}
.bill-workspace dialog::backdrop {
  background: #0008;
}
.bill-preview h3 {
  scroll-margin-top: 80px;
}
.bill-bar h2:focus,
.bill-preview h3:focus {
  outline: none;
}
.bill-body legend {
  float: left;
  width: 100%;
  padding: 0;
  margin: 0 0 8px;
  font-size: 17px;
}
.bill-body legend + * {
  clear: both;
}
.bill-body fieldset {
  padding: 18px;
}
.bill-body [role="alert"] {
  color: var(--coral);
}
.bill-bar {
  padding-top: max(10px, env(safe-area-inset-top));
}
:global(main.page.billImport),
:global(main.page.billExport) {
  padding-top: 0;
}
</style>
