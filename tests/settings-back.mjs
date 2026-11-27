import { chromium, expect } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const dist = resolve(process.argv[2] || 'dist');
const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
let failures = 0;
const state = { books: [{id:1,name:'测试账本'}], accounts: [], events: [], settings: {templatesEnabled:true, savingsEnabled:true}, rules: [], transactionTemplates: [] };
async function check(name, scenario, viewport = {width:393,height:852}) {
  const page = await browser.newPage({locale:"zh-CN",viewport, hasTouch:true, serviceWorkers:'block'});
  const errors = [];
  const writes = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const {hostname,pathname} = new URL(route.request().url());
    assert.equal(hostname,'fixture.test');
    const path = pathname.replace(/^\/ibookkeeping\//,'/');
    if (!path.startsWith('/api/')) return route.fulfill({path:resolve(dist, path.slice(1) || 'index.html')});
    if (route.request().method() !== 'GET' && !['/api/v1/assetSummary', '/api/v1/credit', '/api/v1/report'].includes(path)) writes.push(path);
    const data = {session:{user:'demo',profileId:7},state,'state-version':{version:'1'},month:{rows:[],days:{},after:null}};
    return route.fulfill({json:data[path.split('/').at(-1)] ?? {}});
  });
  const origin = 'http://fixture.test/ibookkeeping/';
  const tap = name => page.getByRole('button',{name, exact:true}).tap({timeout:2000});
  const hash = name => expect(page).toHaveURL(origin+'#'+name, {timeout:1550});
  const back = () => tap('返回');
  const title = name => expect(page.getByRole('heading',{name,exact:true})).toBeVisible({timeout:1500});
  try {await scenario({page, origin, tap, hash, back, title});assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);console.log('PASS',name);}
  catch(e){failures++; console.error('FAIL',name,page.url(),e.message);}
  finally {await page.close();}
}
const plus = page => page.getByRole('button',{name:'记一笔',exact:true});
async function holdPlus(page, mode = 'stay') {
  await expect(plus(page)).toBeVisible();
  const r=await plus(page).boundingBox(), x=r.x+r.width/2, y=r.y+r.height/2;
  const cdp=await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    if(mode==='move') await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-38,y:y-45}]});
    if(mode==='cancel') await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await page.waitForTimeout(720);
    if(mode!=='cancel') await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } finally {await cdp.detach();}
}

try {
  await check('从设置直达、进模板管理后，连续返回逐级退到首页',async ({page, origin, tap, hash, back, title})=>{
    await page.goto(origin+'#settings');await title('设置');
    await tap('模板设置');await hash('accountTemplates');await tap('模板管理');await hash('templateList');
    await back();await hash('accountTemplates');await back();await hash('settings');
    await back();await hash('books');await title('账本');
  });
  await check('从账本进设置，模板和个人信息各自退回设置',async ({page, origin, tap, hash, back, title})=>{
    await page.goto(origin+'#books');await tap('打开设置');await tap('模板设置');await tap('模板管理');
    await back();await hash('accountTemplates');await back();await hash('settings');
    await tap('头像选项');await tap('查看个人信息');await title('个人信息');await back();await hash('settings');await title('设置');await back();await hash('books');
  });
  await check('直接打开个人信息，返回设置，再退到首页且不循环',async ({page, origin, hash, back, title})=>{
    await page.goto(origin+'#profile');await title('个人信息');await back();await hash('settings');await title('设置');await back();await hash('books');
  });
  await check('直接打开模板设置，返回设置再回首页',async ({page, origin, hash, back, title})=>{
    await page.goto(origin+'#accountTemplates');await title('模板设置');await back();await hash('settings');await title('设置');await back();await hash('books');
  });
  await check('从资产页点头像，回退保留来源页面',async ({page, origin, tap, hash, back})=>{
    await page.goto(origin+'#assets');await tap('打开设置');await hash('settings');
    await tap('头像选项');await tap('查看个人信息');await hash('profile');await back();await hash('settings');await back();await hash('assets');
  });
  await check('直达模板管理逐级替换当前条目',async ({page, origin, tap, hash, back})=>{
    await page.goto(origin+'#templateList');
    const length = await page.evaluate(()=>history.length);
    for (const parent of ['accountTemplates','settings','books']) {
      await back();await hash(parent);
    }
    assert.equal(await page.evaluate(()=>history.length),length);
    await holdPlus(page);await hash('templateList');
    await page.reload();await back();await hash('books');
    await page.goForward();await hash('templateList');await page.goBack();await hash('books');
  });
  for(const [label, viewport] of [['手机',{width:393,height:852}],['iPad',{width:1194,height:834}]]) {
    await check(label+'：长按加号只打开选择模板，返回后短按是普通记账',async ({page, origin, hash, back, title})=>{
      await page.goto(origin+'#books');
      await holdPlus(page);await hash('templateList');await title('选择模板');
      await expect(page.locator('.entry-sheet')).toHaveCount(0);
      await expect(page.getByRole('button',{name:'快捷模板',exact:true})).toHaveCount(0);
      await back();await hash('books');
      await expect(page.getByRole('button',{name:'快捷模板',exact:true})).toHaveCount(0);
      await plus(page).tap();await expect(page.locator('.entry-sheet')).toBeVisible();await hash('books');
    }, viewport);
  }
  await check('滑动或取消手势不打开选择模板或记账',async ({page, origin, hash})=>{
    await page.goto(origin+'#books');
    for (const gesture of ['move','cancel']) {
      await holdPlus(page,gesture);await hash('books');await expect(page.locator('.entry-sheet')).toHaveCount(0);
    }
  });
  await check('iPad 规则分栏恢复头像入口，重复点设置头像不叠历史',async ({page, origin, tap, hash, back})=>{
    await page.goto(origin+'#rules');
    await tap('头像选项');await tap('查看个人信息');await hash('profile');
    await back();await hash('rules');
    await expect(page.getByRole('button',{name:'头像选项'})).toBeVisible();
    await tap('打开设置');await hash('settings');await tap('打开设置');
    await back();await hash('rules');
  },{width:1194,height:834});
} finally {await browser.close();}
process.exitCode = failures ? 1 : 0;
