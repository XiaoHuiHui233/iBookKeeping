<script setup lang="ts">
import {computed, ref} from "vue";
import {s, book, acct, names, write, type Row} from "./store";
import {catalog} from "./categoryCatalog";
import {randomUUID} from "./uuid";
import Icon from "./Icon.vue";
import RuleSwipe from "./RuleSwipe.vue";

const {owner}=defineProps<{owner:number}>();
const emit=defineEmits<{open:[string,Row]}>();
const rows=computed(()=>s.transactionTemplates.filter(row=>row.book===book.value));
const collapsed=ref<Record<string,boolean>>({});
const revealed=ref<number>();
const dialog=ref<HTMLDialogElement>();
const deleting=ref<Row>();
const busy=ref(false), message=ref("");
let deleteKey="";
function open(action:string,row:Row){
  revealed.value=undefined;
  if(action==="postTemplate" && !s.settings.templatesEnabled){
    message.value="模板功能已关闭";
    return;
  }
  emit("open", action, {...row.fields,id:row.id,version:row.version,book:row.book,name:row.name});
}
function confirm(row:Row){
  deleting.value=row;
  deleteKey=randomUUID();
  message.value="";
  dialog.value?.showModal();
}
async function remove(){
  if(busy.value || !deleting.value)return;
  busy.value=true;
  const {book,id,version}=deleting.value;
  try {
    await write("deleteTemplate",{owner,book,id,version},deleteKey);
    dialog.value?.close();
    revealed.value=undefined;
  } catch(e){message.value=String(e)}
  finally{busy.value=false}
}
</script>
<template>
  <section v-for="op in ['expense','income','transfer']" :key="op" class="template-group">
    <button :aria-expanded="!collapsed[op]" @click="collapsed[op]=!collapsed[op]">{{names[op]}}</button>
    <template v-if="!collapsed[op]">
      <RuleSwipe v-for="row in rows.filter(t=>t.fields.operation===op)" :key="row.id" compact
        :active="revealed===row.id" :paused="false" :pending="busy" @reveal="revealed=$event?row.id:undefined"
        @select="open('postTemplate',row)" @edit="open('saveTemplate',row)" @remove="confirm(row)">
        <Icon :name="op==='transfer'?'transfer':op==='income'?'coins':'wallet'"/>
        <span class="template-copy"><strong>{{row.name}}</strong>
          <small>{{catalog(book,op)[row.fields.category]?.name || row.fields.category}} {{row.fields.account?acct(row.fields.account):'无账户'}} {{row.fields.to?'→ '+acct(row.fields.to):''}}</small>
          <small>{{row.fields.note}} · {{s.books.find(b=>b.id===book)?.name}}</small>
        </span>
        <b>{{row.fields.amount}} {{row.fields.currency}}</b><Icon name="right" :size="14"/>
      </RuleSwipe>
    </template>
  </section>
  <p v-if="message && !dialog?.open" role="alert">{{message}}</p>
  <dialog ref="dialog"><p>删除「{{deleting?.name}}」？</p><p v-if="message" role="alert">{{message}}</p>
    <button :disabled="busy" @click="dialog?.close()">取消</button><button :disabled="busy" @click="remove">确认删除</button>
  </dialog>
</template>
<style scoped>
.template-group{margin:12px 16px}
.template-group>button{font-weight:600;margin:4px 0}
.template-copy{display:grid;gap:4px;flex:1;min-width:0;overflow-wrap:anywhere}
.template-copy small{color:var(--muted)}
</style>
