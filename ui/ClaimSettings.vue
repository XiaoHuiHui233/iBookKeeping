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
    <button class="manage" @click="$emit('manage')">报销管理 <Icon name="right" :size="18"/></button>
    <p role="alert" v-if="error">{{ error }}</p>
    <dialog ref="help"><h2>报销帮助</h2><p>记支出时可标记待报销。在报销管理中选择原单，确认到账账户、金额和日期。关闭报销后仍可查看历史。</p><p>显示报销入账控制账单行。待报销统计全部账单包含当前账本、当前币种的所有时段。</p><button @click="help?.close()">关闭</button></dialog>
  </div>
</template>
<style scoped>
:global(main.page.claimSettings) { background: var(--bg); }
.reimb-settings section, .manage { background: var(--card); border-radius: 26px; margin: 22px 0 0; padding: 0 0 0 20px; }
.reimb-settings label, .manage { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; padding-right: 18px; font-size: 16px; }
.reimb-settings section label { margin: 0; cursor: pointer; }
.reimb-settings section:first-of-type label:first-child { min-height: 65px; }
.reimb-settings small { font-size: 11px; }
label + label { border-top: 1px solid var(--line); }
.manage { width: 100%; padding-right: 12px; }
.manage svg { color: #666; stroke-width: 2.5; }
.heading { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 3px; }
.heading h2 { font-size: 17px; font-weight: 500; }
.help { background: #4778ff; color: var(--bg); border-radius: 50%; padding: 0; width: 16px; min-height: 16px; font: bold 12px/16px sans-serif; }
input[role=switch] { appearance: none; flex: none; width: 63px; min-height: 28px; height: 28px; border-radius: 20px; background: light-dark(#d3d3d7, #59585d); margin: 0; padding: 2px; cursor: pointer; }
input[role=switch]:checked { background: #2fd159; }
input::before { display: block; content: ''; background: white; width: 37px; height: 24px; border-radius: 16px; box-shadow: 0 1px 3px #0002; }
input:checked::before { transform: translateX(22px); }
@media (max-width: 959px), (orientation: portrait) {
  .reimb-settings .topline { height: 44px; }
  .reimb-settings .round { width: 44px; height: 44px; background: light-dark(var(--card), #202020); box-shadow: inset 0 0 0 1px #9993; }
  .reimb-settings .round svg { width: 25px; height: 25px; stroke-width: 2.2; }
  .reimb-settings section:first-of-type { margin-top: 27px; }
}
</style>
