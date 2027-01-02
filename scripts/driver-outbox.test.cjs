const { test } = require('node:test');
const { chromium } = require('@playwright/test');
const ts = require('../apps/web/node_modules/typescript');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

test('durable encrypted status / proof queue survives reload and holds conflicts',async t=>{
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage();
  await page.route('**/*',route=>route.fulfill({body:'<html></html>',contentType:'text/html'}));
  const script = ts.transpile(readFileSync('apps/web/src/features/private-workspace/driver-outbox.ts','utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
  const load = async()=>{
    await page.goto('https://driver.invalid/');
    await page.addScriptTag({content:'window.exports={};'+script});
  };
  await load();
  assert.equal(await page.evaluate(async()=>{
    try {
      await window.exports.outbox('user1.trip','proof',async()=>{throw {status:503};},{enqueue:{id:'proof1'}});
    } catch(e){return e.message;}
  }),'PENDING');
  await load();
  const results=await page.evaluate(async()=>{
    const {outbox}=window.exports;
    const sent=[];
    const send=async item=>{sent.push(item.id);return true;};
    await outbox('user2.trip','proof',send,'resume');
    await outbox('user1.trip','stop',send,'resume');
    const before=sent.length;
    await Promise.all([1,2].map(()=>outbox('user1.trip','proof',send,'resume')));
    const conflict=await outbox('user1.trip','stop',async()=>{throw {status:409};},
      {enqueue:{id:'stop1'}}).catch(e=>e.message);
    const held=await outbox('user1.trip','stop',send,'resume').catch(e=>e.message);
    await outbox('user1.trip','stop',send,'discard');
    await outbox('user1.trip','stop',send,{enqueue:{id:'stop2'}});
    return {sent,before,conflict,held};
  });
  assert.deepEqual(results,{sent:['proof1','stop2'],before:0,conflict:'HELD',held:'HELD'});
});
