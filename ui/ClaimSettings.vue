<script setup lang="ts">
import Icon from "./Icon.vue";
import { ref } from "vue";
import { s, write } from "./store";
const props = defineProps<{owner:number}>();
defineEmits<{manage:[];back:[]}>();
const groups = [[["claims","开启报销"],["showReceipts","显示报销入账"]],[["allClaims","待报销统计全部账单"]]];
const busy = ref(false), error = ref(""), help = ref<HTMLDialogElement>();
async function toggle(key:string) {
  if (busy.value) return;
  busy.value=true; error.value="";
  try { await write("settings",{owner:props.owner,[key]:!s.settings[key]}); }
  catch(e) {error.value=String(e);}
  finally {busy.value=false;}
}
</script>
<template>
  <div class="reimb-settings">
    <header class="topline"><button class="round" aria-label="返回" @click="$emit('back')"><Icon name="back"/></button>
      <div class="heading"><h2>报销设置</h2><button class="help heading-help-target" aria-label="报销帮助" @click="help?.showModal()">?</button></div>
    </header>
    <section v-for="group in groups" :key="group[0][0]">
      <label v-for="[key,title] in group" :key="key">
        <span>{{ title }}<small v-if="key==='claims'">开启后，可以标记以及报销账单</small></span>
        <input role="switch" type="checkbox" :aria-label="title" :checked="s.settings[key]" :disabled="busy" @click.prevent="toggle(key)">
      </label>
    </section>
    <button class="manage" @click="$emit('manage')">报销管理 <span aria-hidden="true">›</span></button>
    <p role="alert" v-if="error">{{ error }}</p>
    <dialog ref="help"><h2>报销帮助</h2><p>记支出时可标记待报销。在报销管理中选择原单，确认到账账户、金额和日期。关闭报销后仍可查看历史。</p><p>显示报销入账控制账单行。待报销统计全部账单包含当前账本、当前币种的所有时段。</p><button @click="help?.close()">关闭</button></dialog>
  </div>
</template>
<style scoped>
.reimb-settings section,.manage{background:var(--card);border-radius:16px;margin:14px 0;padding:0 16px}
.reimb-settings label,.manage{display:flex;align-items:center;justify-content:space-between;min-height:54px}
.reimb-settings section label{margin:0}.reimb-settings section:first-of-type label:first-child{min-height:66px}label+label{border-top:1px solid var(--line)}.manage{width:100%}.heading{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:4px}.help{background:var(--blue);color:var(--bg);border-radius:50%;padding:0;width:18px;min-height:18px;font-size:13px;font-weight:bold}
input[role=switch]{appearance:none;width:42px;min-height:25px;height:25px;border-radius:20px;background:var(--muted);padding:3px;cursor:pointer}
input:checked{background:var(--switch)}input:before{display:block;content:'';background:white;width:19px;height:19px;border-radius:50%}input:checked:before{transform:translateX(17px)}
</style>
