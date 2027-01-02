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
    const review=await outbox('user1.trip','stop',send,'resume').catch(e=>e);
    const held=review.message;
    await outbox('user1.trip','stop',send,{reconciled:review.recordId});
    await outbox('user1.trip','stop',send,{enqueue:{id:'stop2'}});
    return {sent,before,conflict,held};
  });
  assert.deepEqual(results,{sent:['proof1','stop2'],before:0,conflict:'HELD',held:'HELD'});
  const expired=await page.evaluate(async()=>{
    const {outbox}=window.exports;
    const queue=(kind,action)=>outbox('expiry',kind,async()=>{throw {status:503};},action).catch(e=>e);
    await queue('proof',{enqueue:{id:'unsent'}});
    const now=Date.now();
    Date.now=()=>now+86400001;
    const first=await queue('proof','resume');
    const second=await queue('proof','resume');
    const foreign=await queue('stop',{reconciled:first.recordId});
    const stale=await queue('proof',{reconciled:'different-record'});
    const third=await queue('proof','resume');
    await queue('proof',{reconciled:first.recordId});
    return [first.message,!!first.recordId,second.recordId===first.recordId,foreign.message,stale.message,
      third.recordId===first.recordId,await queue('proof','resume')===undefined];
  });
  assert.deepEqual(expired,['EXPIRED',true,true,'CHANGED','CHANGED',true,true]);
});

test('actual API transport retries original command only under its account', async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  let actor='driver-a';
  const commands=[];
  await page.route('**/*',async route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    if(path==='/api/v1/auth/me')return route.fulfill({json:{id:actor}});
    if(path==='/api/v1/manifests/test/driver-stop'){
      commands.push([actor,request.method(),request.headers()['x-organization-id'],request.postDataJSON()]);
      return route.fulfill({status:commands.length===1?503:200,json:{status:'accepted'}});
    }
    return route.fulfill({body:'<html></html>',contentType:'text/html'});
  });
  await page.goto('https://driver.invalid/');
  // Use real request(), privateApi.me(), apiFetch and browser Fetch. Only
  // the React lifecycle, response schemas and remote service are fixtures.
  await page.evaluate(()=>{
    window.modules={
      react:{useState:()=>['',v=>window.notice=v],useEffect:f=>window.end=f()},
      'react/jsx-runtime':{},
      '@freightos/contracts':{
        identitySchema:{safeParse:data=>({success:true,data})},
        errorSchema:{safeParse:()=>({success:false})},
      },
    };
    window.require=id=>{
      if(!window.modules[id])throw Error('Unbound module '+id);
      return window.modules[id];
    };
  });
  const root='apps/web/src/features/private-workspace/';
  for(const [id,file] of [['@/lib/api-fetch','apps/web/src/lib/api-fetch.ts'],
    ['./api-client',root+'api-client.ts'],['./driver-outbox',root+'driver-outbox.ts'],
    ['./use-driver-command',root+'use-driver-command.tsx']]){
    const js=ts.transpile(readFileSync(file,'utf8'),{
      module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,
    });
    await page.evaluate(({id,js})=>{
      const mod={};
      new Function('exports','require',js)(mod,window.require);
      window.modules[id]=mod;
    },{id,js});
  }
  const command={version:4,event:{stop:'P-test'}};
  const submit=await page.evaluate(async body=>{
    const {useDriverCommand}=window.modules['./use-driver-command'];
    const {request}=window.modules['./api-client'];
    window.saved=0;
    const flow=useDriverCommand('driver-a','tenant-a','trip','stop',true,
      value=>request('/manifests/test/driver-stop',{safeParse:data=>({success:data.status==='accepted',data})},{method:'POST',organizationId:'tenant-a',body:value}),
      ()=>window.saved++);
    return flow.submit(body).catch(e=>e.message);
  },command);
  assert.equal(submit,'PENDING');
  actor='driver-b';
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>window.notice?.message==='ACCOUNT_CHANGED',null,{timeout:4000});
  assert.equal(commands.length,1);
  actor='driver-a';
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>window.saved===1,null,{timeout:4000});
  await page.evaluate(()=>window.end());
  const sent=['driver-a','POST','tenant-a',command];
  assert.deepEqual(commands,[sent,sent]);
});
