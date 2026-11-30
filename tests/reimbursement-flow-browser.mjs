import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { metricTotal, reportMetrics } from "../ui/reportMetrics.ts";

const browser = await chromium.launch({ chromiumSandbox:true, executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({locale:"zh-CN",hasTouch:true,viewport:{width:393,height:852}, serviceWorkers:"block"});
  page.on("pageerror",err=>console.error(err.message));
  await page.clock.install({time:new Date("2026-02-05T05:27:00Z")});
  page.setDefaultTimeout(7000);
  const writes=[];
  const receipt={id:30,book:1,kind:"receipt",date:"2026-02-05",time:"13:27",currency:"CNY",
    category:"交通",note:"合成报销",expense:-8000,income:0,allocated:8000,postings:[],tags:[],
    isReimbursementReceipt:true,canDelete:true};
  const metrics=reportMetrics([receipt],[]);
  assert.equal(metricTotal("已报销",metrics["已报销"]),8000);
  assert.equal(metricTotal("报销入账",metrics["报销入账"]),0);
  const accounts=[{id:3,name:"合成钱包",kind:"现金",visible:true,currency:"CNY",included:true,balance:0}];
  const rows=["测试车费","另一原单"].map((note,i)=>({id:10+i,event:20+i,note,
    category:"交通",date:"2026-01-28",remaining:10000,displayMinor:10000,
    expense:10000,original:10000,sourceAccounts:accounts,destinationAccounts:[],
    receiptEvents:[],canSettle:true}));
  await page.route("**/*", async route=>{
    const {pathname,origin}=new URL(route.request().url());
    assert.equal(origin,"https://synthetic.test");
    if(pathname.startsWith("/api/")){
      const name=pathname.split("/").pop();
      if(name==="write") writes.push(route.request().postDataJSON());
      const responses={session:{user:"synthetic",profileId:7},"state-version":{version:"1"},
        state:{books:[{id:1,name:"测试账本"}],accounts,rules:[],claims:[],events:[receipt],installments:[],savings:[],settings:{claims:true,tags:[]}},
        month:{rows:[receipt],days:{}},reimbursements:{rows},assetSummary:{balances:{}}};
      return route.fulfill({json:responses[name]??{}});
    }
    if(!/^\/(assets\/[\w.-]+)?$/.test(pathname))return route.abort();
    return route.fulfill({body:await readFile("dist"+(pathname==="/"?"/index.html":pathname)),
      contentType:pathname.endsWith(".js")?"application/javascript":pathname.endsWith(".css")?"text/css":"text/html"});
  });
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.goto("https://synthetic.test/#claimSettings");
  await button("报销管理").click();
  await expect(page).toHaveURL(/#claims$/);
  await page.getByLabel("全选",{exact:true}).check();
  await page.getByLabel("搜索报销账单").fill("测试车费");
  await expect(button("报销")).toBeDisabled();
  await page.getByLabel("选择2026-01").check();
  await button("修改报销").click();
  await button("调整报销时间").click();
  await page.getByLabel("实际到账时间").fill("2026-02-05T13:27");
  await button("确定").click();
  await button("修改报销").click();
  await button("修改金额").click();
  await page.getByLabel("报销金额",{exact:true}).fill("80");
  await button("确定").click();
  for(const [index,dest] of ["合成钱包","不选择账户","不选择账户"].entries()){
    await button("报销").click();
    await expect(page.getByLabel("搜索账户")).toBeFocused();
    if(dest==="合成钱包")await page.getByLabel("搜索账户").fill("钱包");
    await page.getByRole("dialog").getByRole("button",{name:new RegExp(dest)}).click();
    await expect(page.getByRole("dialog")).toContainText("20");
    await button("留在待报销").click();
    await expect(button("取消")).toBeFocused();
    if(dest==="合成钱包")await page.keyboard.press("Escape");
    else if(index===1)await button("取消").click();
    else {await button("确定").click();break;}
    assert.deepEqual(writes,[]);
  }
  await expect.poll(()=>writes.length).toBe(1);
  assert.equal(writes[0].action,"settleBatch");
  assert.deepEqual(writes[0].data,{owner:7,book:1,currency:"CNY",date:"2026-02-05",time:"13:27",account:null,
    items:[{id:10,remaining:10000,amount:"80",close:false}]});
  for(const [index,choice] of ["取消","直接报销","留在待报销"].entries()){
    await page.locator("button.bill").filter({hasText:"测试车费"}).click();
    await page.locator(".detail").getByRole("button",{name:"报销",exact:true}).click();
    await expect(page.getByRole("heading",{name:"报销",exact:true})).toBeVisible();
    const card=page.getByRole("article",{name:"原单"});
    for(const label of ["交通","100","2026-01-28","测试车费","合成钱包","待报销"])
      await expect(card).toContainText(label);
    await page.getByLabel("报销金额",{exact:true}).fill("80");
    await button("下一步").tap();
    await expect(page.getByRole("dialog")).toContainText("20");
    await button(choice).click();
    if(index===0){
      await button("返回").click();
      assert.equal(writes.length,1);
    }else{
      if(index===1){
        await button("添加账户").click();
        await page.locator(".editor-bar").getByRole("button",{name:"返回"}).click();
        await expect(page.getByLabel("搜索账户")).toBeVisible();
      }
      await button("不选择账户").click();
      await button("确定").click();
      await expect.poll(()=>writes.length).toBe(index+1);
      assert.deepEqual(writes[index].data,{...writes[0].data,items:[{...writes[0].data.items[0],close:index===1}]});
    }
  }
  await page.goto("https://synthetic.test/#books");
  const row=page.locator('.swipe-row[data-event-id="30"]');
  for(let attempt=0;attempt<3;attempt++){
    await row.locator(".row").press("ArrowLeft");
    await expect(row.locator(".swipe-actions button")).toHaveCount(1);
    await row.getByRole("button",{name:"删除",exact:true}).click();
    const confirm=page.getByRole("alertdialog");
    await expect(confirm).toContainText("该批次账单的报销状态会恢复为待报销");
    await expect(confirm.getByText("取消")).toBeFocused();
    if(attempt<2){
      await confirm.getByText("取消").click();
      assert.equal(writes.length,3);
    }else{
      await confirm.getByRole("button",{name:"确定删除",exact:true}).click();
      await expect.poll(()=>writes.length).toBe(4);
      assert.equal(writes[3].action,"deleteEntry");
      assert.equal(writes[3].data.id,30);
    }
  }
} finally {await browser.close();}
