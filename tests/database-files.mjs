import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

const browser = await chromium.launch({executablePath:process.env.REPORT_CHROMIUM});
try {
  for (const base of ["/", "/ibookkeeping/"]) {
    const page = await browser.newPage({acceptDownloads:true,colorScheme:base === "/" ? "light" : "dark",viewport:{width:base === "/" ? 960 : 375,height:780}, serviceWorkers:"block"});
    const file = {format:"ibook-2", entries:[{action:"book",key:"sample",payload:{name:"sample"}}],
      attachments:[{event:3,name:"sample",data:"YWJj",sha256:"a".repeat(64)}]};
    let session = 7, restores = 0, reads = 0;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, "https://fixture.test");
      assert.ok(url.pathname.startsWith(base));
      const path = url.pathname.slice(base.length);
      if (!path || /^assets\/[\w.-]+\.(js|css)$/.test(path))
        return route.fulfill({body:await readFile("dist/"+(path || "index.html")),
          contentType:path.endsWith("js")?"application/javascript":path.endsWith("css")?"text/css":"text/html"});
      const endpoint = path.replace(/^api\/v1\//,"");
      if (["backup","restore"].includes(endpoint)) {
        assert.equal(url.searchParams.get("owner"), "7");
        if (session !== 7) return route.fulfill({status:400,json:{error:"登录账户已切换"}});
        if (endpoint === "backup") return route.fulfill({json:file});
        assert.deepEqual(route.request().postDataJSON(),file);
        restores++;
        return route.fulfill({json:{count:1}});
      }
      if (endpoint === "state") reads++;
      const json = {session:{user:"synthetic",profileId:7},"state-version":{version:String(restores)},
        state:{books:[{id:1,name:"fixture"}],events:[],accounts:[],savings:[],rules:[],installments:[],claims:[],settings:{}}}[endpoint];
      return json ? route.fulfill({json}) : route.abort();
    });
    await page.goto("https://fixture.test"+base+"#backup");
    const button = name => page.getByRole("button",{name,exact:true});
    const importing = button("导入数据库"), exporting = button("导出数据库");
    await expect(importing).toBeVisible({timeout:3000});
    await button("返回").click();
    await expect(page).toHaveURL("https://fixture.test"+base+"#settings");
    const backup = button("备份与恢复");
    await expect(backup).toHaveCount(1);
    await backup.click();
    await expect(page).toHaveURL("https://fixture.test"+base+"#backup");
    await expect(page.locator(".database-files").getByRole("button")).toHaveText(["导入数据库", "导出数据库"]);
    await expect(page.locator("body")).not.toContainText(/自动备份|iCloud/i);
    if (base !== "/") {
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.screenshot({path:"../backup-settings.png"});
    }
    const bounds = await importing.boundingBox(), next = await exporting.boundingBox();
    assert.equal(bounds.height,52);
    assert.equal(next.y,bounds.y+52);
    let downloads=0;
    page.on("download",()=>downloads++);
    const [download] = await Promise.all([page.waitForEvent("download"),exporting.click()]);
    assert.match(download.suggestedFilename(),/^iBookKeeping-ibook-2-\d{4}-\d{2}-\d{2}\.json$/);
    const path = await download.path();
    assert.deepEqual(JSON.parse(await readFile(path)),file);
    const select = async file => {
      const [picker] = await Promise.all([page.waitForEvent("filechooser"),importing.click()]);
      assert.equal(picker.isMultiple(),false);
      await picker.setFiles(file);
    };
    await select([]);
    for (const content of ["", "{", "{}", '{"format":"foreign","entries":[]}']) {
      await select({name:"bad.json",mimeType:"application/json",buffer:Buffer.from(content)});
      await expect(page.getByRole("alert")).toBeVisible();
      assert.equal(restores,0);
    }
    await Promise.all([page.waitForEvent("dialog").then(dialog=>dialog.dismiss()), select(path)]);
    assert.equal(restores,0);
    const before=reads;
    page.once("dialog", dialog=>{assert.match(dialog.message(),/不会覆盖/);return dialog.accept()});
    await select(path);
    await expect(page.getByRole("status")).toContainText("已导入");
    await expect(exporting).toBeEnabled();
    assert.ok(reads>before);
    // Hold the asynchronous disk read across a switch in the cookie-authenticated session.
    await page.evaluate(() => {
      const read = File.prototype.text;
      File.prototype.text = async function () {
        await new Promise(resolve => { window.finishRead = resolve; });
        return read.call(this);
      };
    });
    page.once("dialog", dialog=>dialog.accept());
    await select(path);
    await expect(importing).toBeDisabled();
    await expect(exporting).toBeDisabled();
    session=8;
    await page.evaluate(()=>window.finishRead());
    await expect(page.getByRole("alert")).toContainText("切换");
    await exporting.click();
    await expect(page.getByRole("alert")).toContainText("切换");
    assert.equal(restores,1);
    assert.equal(downloads,1);
    await page.close();
  }
} finally { await browser.close(); }
