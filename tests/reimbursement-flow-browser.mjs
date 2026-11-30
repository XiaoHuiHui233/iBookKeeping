import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { metricTotal, reportMetrics } from "../ui/reportMetrics.ts";

const browser = await chromium.launch({ chromiumSandbox:true, executablePath: process.env.REPORT_CHROMIUM });
try {
  const page = await browser.newPage({locale:"zh-CN",colorScheme:"dark",hasTouch:true,viewport:{width:393,height:852}, serviceWorkers:"block"});
  page.on("pageerror",err=>console.error(err.message));
  await page.clock.install({time:new Date("2026-02-05T05:27:00Z")});
  page.setDefaultTimeout(7000);
  async function frame(locator,target){
    console.log(String(locator),await locator.boundingBox());
    await expect.poll(async()=>{
      const rect=await locator.boundingBox();
      return rect && Object.entries(target).every(([k,v])=>Math.abs(rect[k]-v)<=6);
    }).toBe(true);
  }
  async function shot(name){
    if(process.env.REIMBURSEMENT_EVIDENCE)await page.screenshot({path:process.env.REIMBURSEMENT_EVIDENCE+"/"+name+".png",animations:"disabled"});
  }
  const writes=[];
  let rejectNextWrite=false;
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
      if(name==="write"){
        writes.push(route.request().postDataJSON());
        if(rejectNextWrite){
          rejectNextWrite=false;
          return route.fulfill({status:503,json:{error:"合成请求失败"}});
        }
      }
      const responses={session:{user:"synthetic",profileId:7},"state-version":{version:"1"},
        state:{books:[{id:1,name:"测试账本"}],accounts,catalogs:{1:{expense:{"交通":{name:"交通",icon:"legacy:transit",color:"#315476"}}}},rules:[],claims:[],events:[receipt],installments:[],savings:[],settings:{claims:true,tags:[]}},
        month:{rows:[receipt],days:{},allocated:8000,received:0},reimbursements:{rows},assetSummary:{balances:{}}};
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
  await frame(page.locator(".search-field"),{x:20,y:111,width:353,height:44});
  await frame(page.locator(".line").first(),{x:16,y:195,width:361,height:65});
  await page.getByLabel("选择测试车费").check();
  await expect(page.locator(".bottom-tabs")).toHaveCount(0);
  await expect(page.locator(".bill strong").first()).toHaveCSS("font-weight","400");
  await frame(page.locator("footer label"),{x:30});
  await shot("03-management");
  for(const cancel of ["关闭","Escape","background"]){
    await button("报销").tap();
    await expect(page.locator("dialog.accounts")).toBeVisible();
    if(cancel==="Escape")await page.keyboard.press("Escape");
    else if(cancel==="background")await page.touchscreen.tap(18,120);
    else await button(cancel).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button("报销")).toBeFocused();
    assert.deepEqual(writes,[]);
  }
  await page.getByLabel("全选",{exact:true}).check();
  await page.getByLabel("搜索报销账单").fill("测试车费");
  await expect(button("报销")).toBeDisabled();
  await page.getByLabel("选择2026-01").check();
  await button("修改报销").click();
  await frame(page.getByRole("dialog"),{x:123,y:699,width:250,height:104});
  await shot("04-menu");
  await page.touchscreen.tap(16,245);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("修改报销").tap();
  await button("调整报销时间").click();
  await page.getByLabel("实际到账时间").fill("2026-02-05T13:27");
  await button("确定").click();
  await button("修改报销").click();
  await button("修改金额").click();
  await page.getByLabel("报销金额",{exact:true}).fill("80");
  await button("确定").click();
  await button("报销").tap();
  await button("不选择账户").tap();
  await button("取消").tap();
  assert.deepEqual(writes,[]);
  for(const [index,dest] of ["合成钱包","不选择账户","不选择账户"].entries()){
    await button("报销").click();
    await expect(page.getByRole("heading",{name:"报销到账户"})).toBeFocused();
    await expect(page.getByLabel("搜索账户")).not.toBeFocused();
    await frame(page.getByRole("heading",{name:"报销到账户"}),{y:171});
    await frame(page.locator(".account-search"),{y:214});
    await frame(page.locator(".account-row").first(),{y:275,height:58});
    await frame(page.getByRole("dialog"),{x:0,y:149,width:393});
    if(index===0)await shot("05-accounts");
    if(dest==="合成钱包"){
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(page.getByLabel("搜索账户")).toBeFocused();
      await expect(page.getByLabel("搜索账户")).toHaveCSS("outline-style","solid");
      await page.getByLabel("搜索账户").fill("钱包");
    }
    await page.getByRole("dialog").getByRole("button",{name:new RegExp(dest)}).tap();
    await expect(page.getByRole("dialog")).toContainText("20");
    await button("留在待报销").tap();
    await expect(button("取消")).toBeFocused();
    await frame(page.getByRole("dialog"),{width:320,height:148});
    if(index===0)await shot("06-confirm");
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
    await frame(card,{y:113,height:87});
    for(const label of ["交通","100","2026-01-28","测试车费","合成钱包","待报销"])
      await expect(card).toContainText(label);
    await page.getByLabel("报销金额",{exact:true}).fill("80");
    await button("下一步").tap();
    await expect(page.getByRole("dialog")).toContainText("20");
    await frame(page.getByRole("dialog"),{width:320,height:304});
    if(index===0)await shot("07-short");
    await button(choice).click();
    if(index===0){
      await button("返回").click();
      assert.equal(writes.length,1);
    }else{
      if(index===1){
        await button("添加账户").click();
        await page.locator(".editor-bar").getByRole("button",{name:"返回"}).click();
        await expect(page.getByRole("heading",{name:"报销到账户"})).toBeFocused();
      }
      await button("不选择账户").click();
      await button("确定").click();
      await expect.poll(()=>writes.length).toBe(index+1);
      assert.deepEqual(writes[index].data,{...writes[0].data,items:[{...writes[0].data.items[0],close:index===1}]});
    }
  }
  await page.goto("https://synthetic.test/#books");
  const hero=page.locator(".ledger-summary");
  await hero.press("ArrowRight");
  await expect(hero).toHaveAttribute("data-metric","报销");
  const card=hero.locator('[data-card="报销"]');
  await expect(card.locator(".submetrics span").first()).toHaveText("已报销80.00");
  await expect(card.locator(".submetrics span").last()).toHaveText("报销入账0.00");
  const row=page.locator('.swipe-row[data-event-id="30"]');
  await expect(row.locator(".grow")).toHaveText(/^报销入账/);
  await expect(row.locator(".grow small").first()).toContainText("交通 · 合成报销");
  for(let attempt=0;attempt<3;attempt++){
    if(attempt===0){
      await row.scrollIntoViewIfNeeded();
      const box=await row.boundingBox();
      const y=box.y+box.height/2;
      const touch=await page.context().newCDPSession(page);
      for(const [type,x] of [["touchStart",300],["touchMove",260],["touchMove",190],["touchEnd",0]])
        await touch.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:[{x,y}]});
      await touch.detach();
      await expect(row.locator(".row")).toHaveAttribute("aria-expanded","true");
      await expect.poll(()=>row.locator(".row").evaluate(el=>el.getBoundingClientRect().right<=el.parentElement.getBoundingClientRect().right-59)).toBe(true);
      await shot("01-swipe");
    }else await row.locator(".row").press("ArrowLeft");
    await expect(row.locator(".swipe-actions button")).toHaveCount(1);
    await row.getByRole("button",{name:"删除",exact:true}).click();
    const confirm=page.getByRole("alertdialog");
    await expect(confirm).toContainText("该批次账单的报销状态会恢复为待报销");
    await expect(confirm.getByText("取消")).toBeFocused();
    await frame(confirm,{x:37,y:352,width:320,height:173});
    const styles=await confirm.locator("button").evaluateAll(buttons=>{
      const ctx=document.createElement("canvas").getContext("2d");
      function luminance(color){
        ctx.fillStyle=color;
        ctx.fillRect(0,0,1,1);
        const channels=Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),n=>{
          const s=n/255;
          return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;
        });
        return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
      }
      return buttons.map(el=>{
        const {backgroundColor,color}=getComputedStyle(el);
        const a=luminance(backgroundColor),b=luminance(color);
        return {backgroundColor,color,contrast:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)};
      });
    });
    assert.equal(styles[0].backgroundColor,styles[1].backgroundColor);
    assert.notEqual(styles[0].color,styles[1].color);
    assert.ok(styles.every(s=>s.contrast>=4.5));
    if(attempt===0)await shot("02-delete");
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
  await card.locator("strong").tap();
  await expect(page).toHaveURL(/#claims$/);
  await page.emulateMedia({colorScheme:"light"});
  await page.setViewportSize({width:1024,height:768});
  await page.getByLabel("选择测试车费").check();
  await button("报销").click();
  await page.getByRole("dialog").getByRole("button",{name:/合成钱包/}).click();
  await expect(page.getByRole("dialog")).toContainText("确定将所选账单报销到「合成钱包」吗？");
  assert.equal(writes.length,4);
  rejectNextWrite=true;
  await button("确定").click();
  await expect(page.getByRole("alert")).toContainText("合成请求失败");
  await button("确定").evaluate(el=>{el.click();el.click();});
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.equal(writes.length,6);
  assert.deepEqual(writes[5],writes[4]);
  assert.equal(writes[5].data.account,3);
  assert.deepEqual(writes[5].data.items,[{id:10,remaining:10000,amount:"100.00",close:false}]);
  console.log("PASS reimbursement flow, geometry, touch, focus and write payloads");
} finally {await browser.close();}
