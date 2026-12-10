import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
const {chromium} = createRequire(import.meta.url)('playwright');

test('personal journal UI and account migration work end to end on desktop and mobile', {timeout: 120000}, async t => {
  const server = spawn(process.execPath, ['tests/preview-server.mjs'], {cwd:new URL('../',import.meta.url),env:{...process.env,SOHAT_TEST_PORT:'3177'},stdio:['ignore','pipe','pipe']});
  t.after(()=>server.kill());
  await new Promise((resolve,reject)=>{server.stdout.on('data',data=>{if(String(data).includes('ready'))resolve();});server.on('error',reject);server.on('exit',code=>reject(new Error('Test server exited '+code)));});
  const browser = await chromium.launch({executablePath:process.env.SOHAT_CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : chromium.executablePath()),headless:true,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const context = await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
  const page = await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  // No browser requests may reach the production API or GitHub. Fonts can use browser fallbacks.
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='localhost'?route.continue():route.abort());
  const url = 'http://localhost:3177/';
  page.setDefaultTimeout(8000);
  const wait = selector => page.locator(selector).first().waitFor();

  await t.test('public browsing and accent-insensitive search',async()=>{
    await context.route('**/community/index.json?*',async route=>{await new Promise(resolve=>setTimeout(resolve,700));await route.continue();});
    const background=page.waitForResponse(response=>response.url().includes('/community/index.json?'));
    await page.goto(url);await wait('.bean');
    assert.equal(await page.locator('.bean').count(),32);
    await page.locator('#bean-search').fill('ca phe');
    await background;await page.waitForTimeout(50);
    assert.ok(await page.locator('.bean').count()>0);
    assert.equal(await page.locator('#bean-search').evaluate(el=>el===document.activeElement),true);
    await page.locator('#bean-search').fill('nonexistent-coffee');
    await wait('#book-results .empty');
    await page.locator('#book-results .empty [data-act="resetfilters"]').click();
    assert.equal(await page.locator('.bean').count(),32);
    assert.equal(await page.locator('[data-act="new"]').count(),0);
    await context.unroute('**/community/index.json?*');
  });

  await t.test('legacy key saved in browser forces account setup and preserves the old book',async()=>{
    await page.evaluate(()=>localStorage.setItem('sohat-keys',JSON.stringify({abcdefgh12:'legacy-edit-key-fixture-123456789'})));
    await page.goto(url+'#u/abcdefgh12');
    await page.reload();
    await wait('[data-account-form="claim"]');
    assert.equal(await page.locator('[data-act="edit"]').count(),0);
    await page.locator('#account-id').fill('coffee.owner');
    await page.locator('#account-password').fill('My coffee password!');
    await page.locator('#account-confirm').fill('My coffee password!');
    await page.locator('[data-account-form="claim"] [type="submit"]').click();
    await wait('#backup-code');
    assert.ok((await page.locator('#backup-code').inputValue()).length>=32);
    await page.locator('[data-account="backup-done"]').click();
    await wait('[data-act="edit"]');
    assert.equal(await page.locator('.bean').count(),1);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sohat-keys')).abcdefgh12),undefined);
    assert.equal(await page.locator('.keybox').count(),0);
  });

  await t.test('minimal add, unsuccessful save, editing hidden fields and public sharing',async()=>{
    await page.locator('.prof [data-act="new"]').click();await wait('#f-name');
    assert.equal(await page.locator('details.form-group[open]').count(),0);
    await page.locator('#f-name').fill('Hạt mới tối giản');
    await page.locator('#f [type="submit"]').click();
    await page.locator('#f').waitFor({state:'detached'});
    assert.equal(await page.locator('.bean').count(),2);
    await page.locator('.bean').filter({hasText:'Cà phê Cầu Đất'}).locator('[data-act="edit"]').click();
    await page.locator('#f-name').fill('Cà phê Cầu Đất đã sửa');
    await page.locator('details.form-group').evaluateAll(nodes=>nodes.forEach(node=>node.open=false));
    await context.route('**/api/profiles/abcdefgh12',async route=>{
      if(route.request().method()==='PUT')return route.fulfill({status:503,contentType:'application/json',body:'{"error":"server"}'});
      return route.continue();
    });
    await page.locator('#f [type="submit"]').click();
    await page.getByRole('status').filter({hasText:'Chưa hoàn tất'}).waitFor();
    assert.equal(await page.locator('#f-name').inputValue(),'Cà phê Cầu Đất đã sửa');
    await context.unroute('**/api/profiles/abcdefgh12');
    await page.locator('#f [type="submit"]').click();await page.locator('#f').waitFor({state:'detached'});
    const data=await page.evaluate(async()=>await (await fetch('/api/profiles/abcdefgh12',{headers:{Authorization:'Bearer '+sessionStorage.getItem('sohat-account-session')}})).json());
    const bean=data.profile.beans.find(bean=>bean.name.includes('đã sửa'));
    assert.deepEqual(bean.brew,['Phin']);assert.deepEqual(bean.flavors,['Socola']);assert.equal(bean.price,200000);
    await page.locator('[data-act="share"]').click();
    const link=await page.evaluate(()=>navigator.clipboard.readText());
    assert.equal(link,url+'#u/abcdefgh12');
    assert.ok(!link.includes('/k/'));
  });

  await t.test('discard confirmation, keyboard focus and mobile sizing',async()=>{
    await page.setViewportSize({width:390,height:844});
    await page.locator('.mobile-add [data-act="new"]').click();await wait('#f-name');
    await page.locator('#f-name').fill('Bản chưa lưu');await page.keyboard.press('Escape');
    await wait('#discard-prompt');await page.locator('[data-act="keepediting"]').click();
    assert.equal(await page.locator('#f-name').inputValue(),'Bản chưa lưu');
    assert.equal(await page.locator('#app').evaluate(el=>el.inert),true);
    await page.locator('#f .sheet-f [type="submit"]').focus();await page.keyboard.press('Tab');
    assert.equal(await page.locator('#f').evaluate(el=>el.contains(document.activeElement)),true);
    await page.keyboard.press('Escape');await page.locator('[data-act="discard"]').click();
    assert.equal(await page.locator('#app').evaluate(el=>el.inert),false);
    for (const width of [360,390,768,1280]) {
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow at '+width);
    }
  });

  await t.test('second device uses ID/password, old link cannot bypass a claimed account',async()=>{
    const second=await browser.newContext({viewport:{width:390,height:844}});
    await second.route('**/*',route=>new URL(route.request().url()).hostname==='localhost'?route.continue():route.abort());
    const another=await second.newPage();another.on('pageerror',error=>errors.push(error.message));
    await another.goto(url+'#u/abcdefgh12/k/legacy-edit-key-fixture-123456789');
    await another.getByText('Sổ này đã được gắn với một tài khoản.',{exact:false}).waitFor();
    assert.equal(await another.locator('[data-act="edit"]').count(),0);
    await another.getByRole('link',{name:'Đăng nhập',exact:true}).click();
    await another.locator('#account-id').fill('coffee.owner');await another.locator('#account-password').fill('My coffee password!');
    await another.locator('[type="submit"]').click();await another.locator('[data-act="edit"]').first().waitFor();
    await another.goto(url+'#tai-khoan');await another.locator('[data-account="logout"]').click();
    await another.locator('a[href="#dang-nhap"]').first().waitFor();
    assert.equal(await another.evaluate(()=>sessionStorage.getItem('sohat-account-session')),null);
    await second.close();
  });

  await t.test('new accounts create a book and browser form survives asynchronous data loads',async()=>{
    await page.goto(url+'#dang-ky');
    await page.locator('#account-id').fill('new.owner');await page.locator('#account-password').fill('Another coffee password!');await page.locator('#account-confirm').fill('Another coffee password!');
    await page.locator('[type="submit"]').click();await wait('#backup-code');await page.locator('[data-account="backup-done"]').click();
    await wait('#c-name');await page.locator('#c-name').fill('Sổ của người mới');
    await page.locator('#createForm [type="submit"]').click();await page.locator('.prof h1').filter({hasText:'Sổ của người mới'}).waitFor();
    assert.equal(await page.locator('.bean').count(),0);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  });
  assert.deepEqual(errors,[]);
});
