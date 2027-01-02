import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import prisma from '../apps/api/node_modules/@prisma/client/index.js';
import { telemetry, zoneEvents } from '../apps/api/src/private-telemetry.ts';

test('private signed telemetry and tenant isolation', async t=>{
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.equal(url.hostname,'127.0.0.1');
  assert.equal(url.pathname,'/freightos_test');
  const schema='lab_'+randomUUID().replaceAll('-','');
  url.searchParams.set('schema',schema);
  const db=new prisma.PrismaClient({datasourceUrl:url.href});
  await db.$executeRawUnsafe('CREATE SCHEMA '+schema);
  t.after(async()=>{
    await db.$executeRawUnsafe('DROP SCHEMA '+schema+' CASCADE');
    await db.$disconnect();
  });
  await db.$executeRaw`CREATE TABLE private_device(
    id text PRIMARY KEY,org text,trip text,public_key text UNIQUE NOT NULL,
    revoked boolean DEFAULT false, seq float8 DEFAULT 0,last_ms float8 DEFAULT 0, received timestamptz)`;
  await db.$executeRaw`CREATE TABLE private_fix(org text,device text,seq float8,body text,PRIMARY KEY(org,device,seq))`;
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const a=telemetry(db,randomUUID()), b=telemetry(db,randomUUID()),trip=randomUUID();
  const pem=publicKey.export({type:'spki',format:'pem'});
  await assert.rejects(a.enroll(trip,pem,async()=> 'invalid'));
  const device=await a.enroll(trip,pem,async challenge=>
    sign(null,Buffer.from(challenge),privateKey).toString('base64url'));
  const fix={protocol:'signed-fix-v1',device,trip,sequence:1,at:Date.now()-20000,lat:41,lon:29,accuracy:5};
  function send(client,changes={},key=privateKey){
    const body=JSON.stringify({...fix,...changes});
    return client.ingest(body,sign(null,Buffer.from(body),key).toString('base64url'));
  }
  await assert.rejects(send(b));
  await assert.rejects(send(a,{trip:randomUUID()}));
  await assert.rejects(send(a,{},generateKeyPairSync('ed25519').privateKey));
  await assert.rejects(send(a,{protocol:'osmand'}));
  await assert.rejects(send(a,{at:Date.now()-91000}));
  const attempts=await Promise.allSettled([send(a),send(a)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const next={sequence:2,at:fix.at+10000};
  await assert.rejects(send(a,next));
  await new Promise(r=>setTimeout(r,1050));
  await assert.rejects(send(a));
  await send(a,next);
  assert.equal((await a.history(device,trip)).length,2);
  assert.deepEqual(await b.history(device,trip),[]);
  const zone={version:'dock-v1',south:40.99,north:41.01,west:28.99,east:29.01};
  assert.deepEqual(zoneEvents(await a.history(device,trip),zone,Date.now()).map(x=>x.kind),[]);
  const now=Date.now();
  const positions=[42,42,41.00999,41,41,41,41,42,42].map((lat,i)=>({
    ...fix, sequence:i+1, lat, at:now-80000+[0,10,15,20,30,45,60,65,75][i]*1000,
  }));
  assert.deepEqual(zoneEvents(positions,zone,now).map(x=>x.kind),['ENTRY','ARRIVAL','DWELL','EXIT','DEPARTURE']);
  assert.deepEqual(zoneEvents(positions,zone,now+100000),[]);
  await b.revoke(device);
  assert.equal((await a.history(device,trip)).length,2);
  const gap = (lat) => [42,42,41,41,lat,lat,lat].map((value,i)=>({
    ...fix,sequence:i+1,lat:value,at:now-90000+[0,10,15,25,56,66,89][i]*1000,
  }));
  for (const lat of [41,42]) {
    assert.deepEqual(zoneEvents(gap(lat),zone,now).map(e=>e.kind),['ENTRY','ARRIVAL']);
    assert.deepEqual(zoneEvents(gap(lat).slice(4),zone,now),[]);
  }
  await a.revoke(device);
  assert.deepEqual(await a.history(device,trip),[]);
  await assert.rejects(send(a,{sequence:3,at:next.at+5000}));
});
