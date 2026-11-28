import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const dist = resolve(process.argv[2] || 'dist');
const browser = await chromium.launch({ executablePath: process.env.REPORT_CHROMIUM });
const origin = 'http://fixture.test/ibookkeeping/';
const state = { books:[{id:1,name:'測試 Ledger 不翻译'}], accounts:[], events:[], settings:{savingsEnabled:true}, rules:[] };
const box = (el) => el.evaluate(x=>x.getBoundingClientRect().toJSON());
const near = (a,b,t=2) => assert.ok(Math.abs(a-b)<=t, `${a} not close to ${b}`);
const writes = [];
async function fixture(options = {}, base = '/ibookkeeping/', blockStorage = false) {
  const page = await browser.newPage({ viewport:{width:393,height:852}, locale:'zh-CN', hasTouch:true, colorScheme:'dark', serviceWorkers:'block', reducedMotion:'reduce', ...options });
  if (blockStorage) await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage unavailable', 'SecurityError'); } });
  });
  page.on('pageerror', e => writes.push(String(e)));
  await page.route('**/*', async r=>{
    const u = new URL(r.request().url());
    assert.equal(u.hostname,'fixture.test');
    const path = u.pathname.startsWith(base) ? u.pathname.slice(base.length) : u.pathname.slice(1);
    if (!path.startsWith('api/')) return r.fulfill({path:resolve(dist,path || 'index.html')});
    if (r.request().method()!=='GET' && !['api/v1/assetSummary','api/v1/credit','api/v1/report'].includes(path)) writes.push(path);
    return r.fulfill({json:({session:{user:'demo',profileId:7},state,'state-version':{version:'1'},month:{rows:[],days:{},after:null}})[path.split('/').pop()] ?? {}});
  });
  await page.goto(new URL(base+'#settings',origin).href);
  return page;
}
async function open(page, title = '语言设置') {
  const trigger = page.locator('.language-group > button');
  await expect(trigger).toHaveRole('button');
  await expect(trigger).toHaveAccessibleName(new RegExp('^'+title));
  await expect(trigger).toHaveAttribute('aria-haspopup','dialog');
  await trigger.tap({timeout:2200});
  const dialog = page.getByRole('dialog', { name:title, exact:true });
  await expect(dialog).toBeVisible();
  return { dialog, trigger };
}
try {
  const page = await fixture();
  try {
    const rowButton = page.locator('.language-group > button');
    await rowButton.scrollIntoViewIfNeeded();
    const scroll = await page.evaluate(()=>scrollY);
    const {dialog,trigger} = await open(page);
    const firstChoice = dialog.getByRole('button').first();
    await expect(firstChoice).toBeFocused();
    await trigger.evaluate(button => button.focus({preventScroll:true}));
    await expect(firstChoice).toBeFocused();
    const highlight = el => el.evaluate(node => getComputedStyle(node).webkitTapHighlightColor);
    assert.equal(await highlight(trigger), 'rgba(0, 0, 0, 0)');
    assert.equal(await highlight(dialog), 'rgba(0, 0, 0, 0)');
    for (const choice of await dialog.getByRole('button').all())
      assert.equal(await highlight(choice), 'rgba(0, 0, 0, 0)');
    await expect(dialog.getByRole('button')).toHaveText(['跟随系统','简体中文','繁體中文','English','取消']);
    await expect(dialog.getByRole('heading')).toHaveCount(0);
    const panel = await box(dialog), first = await box(dialog.getByRole('button').first());
    near(panel.width,320); near(panel.height,304); near(panel.x+panel.width/2,196.5); near(panel.y+panel.height/2,426);
    near(first.height,48); near(first.width,288); near(first.y-panel.y,16);
    await page.touchscreen.tap(Math.ceil(panel.x + panel.width / 2), Math.ceil(panel.y + 6));
    await expect(dialog).toBeVisible();
    const historyLength = await page.evaluate(()=>history.length);
    await dialog.getByRole('button',{name:'取消',exact:true}).tap();
    await expect(dialog).toBeHidden();
    await expect(trigger).toHaveText(/跟随系统/);
    await expect(trigger).toBeFocused();
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    assert.equal(await page.evaluate(()=>history.length),historyLength);
    await expect(page).toHaveURL(origin+'#settings');
    const row = await box(trigger);
    near(row.height,52);
    await page.keyboard.press('Enter');
    await expect(firstChoice).toBeFocused();
    await page.keyboard.press('Tab');
    const second = dialog.getByRole('button').nth(1);
    await expect(second).toBeFocused();
    assert.equal(await second.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'), true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await open(page); await page.touchscreen.tap(8,220); await expect(dialog).toBeHidden();
    await expect(trigger).toHaveText(/跟随系统/);
    await expect(trigger).toBeFocused();
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    await expect(page).toHaveURL(origin+'#settings');
    await open(page); await dialog.getByRole('button',{name:'English',exact:true}).tap();
    await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible();
    await page.reload();
    const en = await open(page,'Language Settings');
    await expect(en.trigger).toHaveText(/English/);
    await en.dialog.getByRole('button',{name:'繁體中文',exact:true}).tap();
    const zh = await open(page,'語言設定');
    await expect(zh.trigger).toHaveText(/繁體中文/);
    await expect(page.locator('html')).toHaveAttribute('lang','zh-Hant');
    await zh.dialog.getByRole('button',{name:'跟隨系統',exact:true}).tap();
    await expect(trigger).toHaveText(/跟随系统/);
    await expect(page.locator('html')).toHaveAttribute('lang','zh-Hans');
    console.log('PASS phone geometry, action order, dismissal, focus, history, immediate locale and refresh');
  } finally { await page.close(); }
  const tablet = await fixture({viewport:{width:1194,height:834},locale:'zh-TW',colorScheme:'light'});
  try {
    const {dialog,trigger} = await open(tablet,'語言設定');
    await expect(trigger).toHaveText(/跟隨系統/);
    await expect(tablet.locator('html')).toHaveAttribute('lang','zh-Hant');
    const r = await box(dialog);
    near(r.x+r.width/2,597); near(r.y+r.height/2,417);
    await dialog.getByRole('button',{name:'取消',exact:true}).tap();
    await expect(dialog).toBeHidden();
    console.log('PASS iPad split-screen, light mode and system zh-TW');
  } finally { await tablet.close(); }
  const short = await fixture({viewport:{width:667,height:280}}, '/', true);
  try {
    const {dialog,trigger} = await open(short);
    const panel = await box(dialog);
    assert.ok(panel.y >= 0 && panel.y + panel.height <= 280);
    assert.ok(await dialog.evaluate(el => el.scrollHeight > el.clientHeight));
    await dialog.getByRole('button',{name:'取消',exact:true}).tap();
    await expect(trigger).toBeFocused();
    await open(short);
    await dialog.getByRole('button',{name:'English',exact:true}).tap();
    await expect(trigger).toHaveAccessibleName(/Language Settings.*English/);
    await expect(short).toHaveURL('http://fixture.test/#settings');
    console.log('PASS root, short landscape, and current language with unavailable storage');
  } finally { await short.close(); }
  assert.deepEqual(writes,[]);
} finally { await browser.close(); }
