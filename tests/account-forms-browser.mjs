// Offline account form parity and flow checks; this Django fixture uses :memory: only.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';

const [source = 'dist', output] = process.argv.slice(2);
if (output) await mkdir(output, {recursive:true});
const fixture = spawn('python3', ['tests/test_debit_account_form.py', '--browser'], {stdio:['pipe','pipe','inherit']});
const replies = createInterface({input:fixture.stdout})[Symbol.asyncIterator]();
let queue = Promise.resolve();
function query(path, body) {
  queue = queue.then(async () => {
    fixture.stdin.write(JSON.stringify({path:'/api/v1/'+path, body})+'\n');
    const result = JSON.parse((await replies.next()).value);
    assert.equal(result.status, 200, JSON.stringify(result));
    return result.body;
  });
  return queue;
}
const browser = await chromium.launch({executablePath:process.env.REPORT_CHROMIUM});
const captures = {}, assets = {}, problems = [], errors = [];
const check = (test, message) => { if (!test) problems.push(message); };
try {
  const state = await query('state');
  const book = state.books[0].id;
  const types = ['储蓄卡','其他信用','贷款','京东白条','美团月付'];
  const enabled = ['CNY','USD','JPY','TWD','HKD','KRW','EUR','GBP','MOP','CAD','AUD','NZD'];
  const order = [...enabled,...state.currencyPrefs.order.filter(code=>!enabled.includes(code))];
  await query('write', {action:'currencyPrefs',key:'prefs',data:{owner:1,base:'CNY',precision:8,enabled,order}});
  for (const [i,subtype] of types.entries()) {
    const fields = [
      {bank:'工商银行'},
      {statementMode:'monthEnd',statementIncludesDay:false, repaymentOffsetDays:8},
      {loanPrincipal:'2400',loanRate:'0',loanTotalPeriods:24,loanPaidPeriods:24,repaymentMethod:'等额本息',firstRepaymentDate:'2023-03-15'},
      {statementDay:6,statementIncludesDay:true,repaymentOffsetDays:10},
      {statementDay:16,statementIncludesDay:false,repaymentOffsetDays:7},
    ][i];
    const credit = i !== 0 && i !== 2;
    const data = {owner:1,book,kind:i?'信贷':'银行',subtype,name:'示例'+i,date:'2023-03-15',amount:'0',currency:'CNY',
      accountDisplay:{version:1,...fields,...(i?{reminderTime:i===3?'20:00':'08:00',repaymentReminder:i>=3}:{}),
        ...(credit?{repaymentMode:'afterStatement'}:{})},...(credit?{limit:'2500'}:{})};
    await query('write',{action:'account',key:'example'+i,data});
  }
  const entry = 'https://fixture.test/';
  for (const wide of [false,true]) {
    const viewport = wide ? {width:1194,height:830} : {width:393,height:852};
    const colorScheme = wide?'light':'dark', deviceScaleFactor = wide?2:3;
    const page = await browser.newPage({viewport,colorScheme,deviceScaleFactor,locale:'zh-CN',isMobile:true,hasTouch:true,serviceWorkers:'block'});
    page.setDefaultTimeout(5000);
    const context = page.context();
    await context.routeWebSocket('**/*', socket=>socket.close());
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', e=>{if (e.type()==='error') errors.push(e.text());});
    await context.route('**/*', async route=>{
      const req = route.request(), url = new URL(req.url()), path = decodeURIComponent(url.pathname.slice(1));
      if (url.origin!==new URL(entry).origin) return route.abort();
      if (path.startsWith('api/v1/')) {
        if (path.endsWith('/write')) throw Error('Unexpected form submission');
        return route.fulfill({json:await query(path.slice(7)+url.search,req.postDataJSON()??undefined)});
      }
      if (req.method()!=='GET'|| !/^(?:|manifest\.webmanifest|(?:[\w-]+\/)*[\w.\p{Script=Han}-]+\.(?:js|css|ico|svg|png|woff2?))$/u.test(path)) return route.abort();
      const file = resolve(source,path||'index.html');
      if (/\.(js|css|html)$/.test(file)) assets[path]=createHash('sha256').update(await readFile(file)).digest('hex');
      return route.fulfill({path:file});
    });
    const client = await context.newCDPSession(page);
    const insets = wide ? {top:0,bottom:0} : {top:59,bottom:34};
    await client.send('Emulation.setSafeAreaInsetsOverride',{insets});
    const editor = page.locator('.account-editor'), form = editor.locator('form.account-form');
    const button = name => page.getByRole('button',{name,exact:true}).first();
    const selectType = name => editor.locator(`[data-template="${name}"]`).tap();
    const snap = async key=>{
      key = (wide?'wide-':'') + key;
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(140);
      captures[key] = {viewport,deviceScaleFactor,colorScheme,insets,...await editor.evaluate(el=>{
        const rect = node=> {const {x,y,width,height}=node.getBoundingClientRect(); return [x,y,width,height];};
        return {scroll:el.scrollTop,heading:el.querySelector('h2').innerText,back:rect(el.querySelector('.circle')),
          cards:[...el.querySelectorAll('.account-form section')].map(rect),active:document.querySelector('dialog[open]')?.getAttribute('aria-label')};
      })};
      if (output) await page.screenshot({path:resolve(output,key+'.png'),animations:'disabled'});
      return captures[key];
    };
    const exerciseSchedule = async () => {
      const choice = label => form.locator('summary').filter({hasText:label});
      await choice('账单日').first().tap();
      await form.getByLabel('账单日',{exact:true}).selectOption('fixed');
      await form.getByLabel('每月出账日').selectOption('7');
      await choice('账单日').first().tap();
      await expect(choice('账单日').first()).toContainText('每月7日');
      await choice('还款日期').tap();
      await form.getByLabel('还款日期',{exact:true}).selectOption('afterStatement');
      const offset = form.getByLabel('账单后天数');
      await offset.fill('9');
      await choice('还款日期').tap();
      await expect(choice('还款日期')).toContainText('账单日后9天');
      await expect(choice('还款提醒')).toContainText('不发送通知', {timeout: 1200});
      await choice('还款提醒').tap();
      await expect(form.getByText('仅保存设置，不发送通知')).toBeVisible();
      await form.getByRole('switch',{name:'还款提醒'}).tap();
      await choice('还款提醒').tap();
      await expect(choice('还款提醒')).toContainText('提前三天');
      await expect(choice('还款提醒')).toContainText('不发送通知', {timeout: 1200});
      await form.getByLabel('提醒时间').fill('09:17');
      await expect(form.getByLabel('提醒时间')).toHaveValue('09:17');
    };
    await page.goto(entry+'#assets');
    await button('添加账户').tap();
    await editor.locator('[data-template]').first().waitFor();
    for(const [id,name,top] of [[13,'现金钱包',165],[14,'抖音钱包',105],[15,'PayPal',107],[16,'信用卡',110],[17,'备用金',116],[18,'澳门通',111],[19,'其他应付',0]]) {
      const row = editor.locator(`[data-template="${name}"]`);
      if(id!==13) await row.evaluate((el,y)=> {const root=el.closest('.account-editor'); root.scrollTop += y?el.getBoundingClientRect().y-y:root.scrollHeight;},top);
      const capture = await snap(id);
      if(!wide && id===13) {
        const box = await row.boundingBox();
        check(Math.abs(box.y-165)<2 && box.x===31, 'type list origin '+JSON.stringify(box));
        check(await row.evaluate(el=>getComputedStyle(el,'::after').content!=='none'),'missing type row chevron');
      }
      check(capture.back[1]===(wide?7:59) && capture.back[2]===44, 'picker header '+id);
      if(wide) break;
    }
    await editor.evaluate(el=>el.scrollTop=0);
    const toggle = editor.getByRole('button',{name:'资金账户',exact:true});
    if(await toggle.count()) {
      await toggle.tap(); await expect(editor.locator('[data-template="储蓄卡"]')).toBeHidden();
      await toggle.tap(); await expect(editor.locator('[data-template="储蓄卡"]')).toBeVisible();
    } else problems.push('group disclosure missing');
    for (const [name,id] of [['支付宝',20],['饭卡','stored'],['基金','fund'],['借出','lend'],['借入','borrow'],['贷款','loan'],['其他信用','credit'],['储蓄卡','debit']]) {
      await selectType(name);
      if(name==='储蓄卡') await button('中国银行').tap();
      await form.waitFor();
      const {cards} = await snap(id);
      check(cards[0][3]===(name==='贷款'?230:175), 'create basics '+name);
      if (name==='其他信用') await exerciseSchedule();
      if (name==='贷款') {
        const date=form.getByLabel('首次还款日');
        check(await date.evaluate(el=>getComputedStyle(el,'::-webkit-calendar-picker-indicator').display!=='none'),'native date picker hidden');
        await date.fill('2024-08-01'); await expect(date).toHaveValue('2024-08-01');
        await form.getByLabel('总期数').fill('5'); await form.getByLabel('已还期数').fill('2');
        await form.getByRole('button',{name:/贷款金额/}).tap();
        await expect(page.getByRole('dialog',{name:'本金',exact:true})).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(form.getByRole('button',{name:/当前欠款/})).toBeVisible();
      }
      if(name==='储蓄卡') {
        for(const [field,label,key] of [['账户余额','余额调整',142],['账户币种','选择货币',143]]) {
          const opener=form.getByRole('button',{name:new RegExp(field)});
          await opener.tap();
          const panel=page.getByRole('dialog',{name:label,exact:true});
          await panel.waitFor();
          if(key===143) await panel.locator('.currency-list button').first().waitFor();
          const shot=await snap(key); assert.equal(shot.active,label);
          if(key===142) await expect(panel.locator('input')).toHaveAttribute('placeholder','请输入金额');
          await page.goBack(); await panel.waitFor({state:'hidden'}); await expect(opener).toBeFocused();
        }
        await page.keyboard.press('Escape');
        await page.getByRole('searchbox').waitFor();
      }
      await page.keyboard.press('Escape');
      await editor.locator('[data-template]').first().waitFor();
    }
    await button('取消').tap();
    if (!wide) for(const i of [0,1,2,3,4]) {
      await button('示例'+i+'详情').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await button('示例'+i+'详情').tap();
      await button('更多').tap();
      await button('修改').tap();
      await form.waitFor();
      const n = i ? 166+i*2 : 167;
      const {cards} = await snap(n);
      const expected=i===0?[175,165,55]:i===2?[230,220,55,110,110]:[175,275,110,110,55];
      check(expected.every((h,index)=>cards[index]?.[3]===h),'edit '+n+' cards '+JSON.stringify(cards));
      check(await form.locator('[aria-label="账户币种"] .tail').evaluate(el=>el.clientHeight<30 && !!el.querySelector('svg')),'currency lock should occupy one line');
      if(i) {
        await editor.evaluate(el=>el.scrollTop=150);
        const shot=await snap(n+1);
        check(shot.scroll===150 && shot.back[1]===59,'fixed header or scroll '+n);
        check(await button('保存').evaluate(el=>{const {x,y}=el.getBoundingClientRect();return el.contains(document.elementFromPoint(x+20,y+20));}),'save blocked');
      }
      if(i===1) await exerciseSchedule();
      await editor.getByRole('button',{name:'返回',exact:true}).tap();
      await page.locator('.account-detail-header [aria-label=返回]').tap();
    }
    await page.close();
  }
} finally {
  if(output) await writeFile(resolve(output,'measurements.json'),JSON.stringify({captures,assets,errors,problems},null,2));
  await browser.close(); fixture.stdin.end();
}
assert.deepEqual(errors,[]);
assert.deepEqual(problems,[]);
console.log('Account forms: picker, creation, edit, sheets, scrolling and header geometry passed.');