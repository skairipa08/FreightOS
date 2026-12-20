import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { requireAccepted } from '../src/trust-policies';
import type { ApiRequest } from '../src/http';

test('reviewed policy versions and distinct per-member consent evidence', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.LEGAL_POLICY_PUBLISH_ENABLED = 'false';
  const db = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => { await app.close(); await db.$disconnect(); });
  const http = supertest(app.getHttpServer());
  const base = '/api/v1/trust/policies';
  const admin = base + '/admin';
  const password = randomUUID();
  const passwordHash = await hashPassword(password);
  const org = await db.organization.create({data: {name:'Synthetic pilot'}});
  async function member(role: 'OWNER'|'ADMIN'|'VIEWER') {
    const email = randomUUID()+'@pilot.test';
    const user = await db.user.create({ data: { email, passwordHash, emailVerifiedAt:new Date(),
      memberships:{ create:{ organizationId:org.id, role } } } });
    const login = await http.post('/api/v1/auth/login').set('Origin',origin).send({email,password}).expect(200);
    const Cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    return {id:user.id,headers:{ Cookie, Origin:origin, 'X-Organization-Id':org.id }};
  }
  const a = await member('OWNER'), b = await member('ADMIN'), c = await member('VIEWER');
  process.env.BILLING_ADMIN_USER_IDS = a.id+','+b.id;
  await http.get(admin).set(a.headers).expect(403);
  for (const userId of [a.id,b.id]) {
    const session = await db.session.findFirstOrThrow({where:{userId}});
    await db.securityElevation.create({data:{sessionId:session.id,expiresAt:new Date(Date.now()+600000)}});
  }
  const request = {scope:{organizationId:org.id,userId:c.id,role:'VIEWER'}} as ApiRequest;
  const gate = () => requireAccepted(db,request);
  await assert.rejects(gate);
  const content = 'Sürüm testi\nİkinci satır.\n';
  const hash = createHash('sha256').update(content).digest('hex');
  const publish = async (kind:string, reaccept=true) => {
    const id = randomUUID();
    const draft = {action:'DRAFT', document:kind.toLowerCase(), kind, title:'Synthetic',
      effectiveAt:new Date().toISOString(), content, reaccept, id};
    await http.post(admin).set(a.headers).send(draft).expect(201);
    const review = {action:'REVIEW',id,hash,reviewRef:'Synthetic reference'};
    const issue = {action:'PUBLISH',id,hash};
    await http.post(admin).set(a.headers).send(issue).expect(403);
    await http.post(admin).set(a.headers).send(review).expect(403);
    await http.post(admin).set(b.headers).send(review).expect(201);
    await http.post(admin).set(b.headers).send(issue).expect(403);
    process.env.LEGAL_POLICY_PUBLISH_ENABLED = 'false';
    await http.post(admin).set(a.headers).send(issue).expect(403);
    process.env.LEGAL_POLICY_PUBLISH_ENABLED = 'true';
    await http.post(admin).set(a.headers).send(issue).expect(201);
    return id;
  };
  const agreement = await publish('REQUIRED');
  const summary = (await http.get(admin).set(a.headers).expect(200)).body;
  assert.equal(summary.rows[0].affected,3);
  assert.equal(summary.rows[0].canArchive,false);
  const privacy = await publish('NOTICE');
  const advertising = await publish('MARKETING');
  await assert.rejects(db.trustPolicy.update({where:{id:agreement},data:{title:'Modified'}}));
  await assert.rejects(db.trustPolicy.delete({where:{id:agreement}}));
  const act = (id:string, action:string, previous=0) =>
    http.post(base).set(c.headers).send({id,hash,action,previous});
  assert.deepEqual((await http.get(base).set(c.headers).expect(200)).body.events,[]);
  await act(privacy,'ACCEPTED').expect(409);
  await act(privacy,'NOTICE_DELIVERED').expect(201);
  await act(agreement,'ACCEPTED').expect(409);
  const seen = (await act(advertising,'PRESENTED').expect(201)).body;
  const grant = (await act(advertising,'CONSENTED',seen.sequence).expect(201)).body;
  await act(advertising,'REVOKED',grant.sequence).expect(201);
  await act(advertising,'CONSENTED',seen.sequence).expect(409);
  await assert.rejects(gate);
  const shown = (await act(agreement,'PRESENTED').expect(201)).body;
  const accepted = (await act(agreement,'ACCEPTED',shown.sequence).expect(201)).body;
  assert.equal((await act(agreement,'ACCEPTED',shown.sequence).expect(201)).body.id,accepted.id);
  await assert.rejects(db.trustPolicyEvent.delete({where:{id:accepted.id}}));
  await gate();
  const counts = (await http.get(admin).set(a.headers).expect(200)).body.rows;
  assert.equal(counts.find((p:{id:string})=>p.id===agreement).affected,2);
  await publish('REQUIRED',false);
  await gate();
  await publish('REQUIRED');
  await assert.rejects(gate);
  await http.post(admin).set(b.headers).send({action:'ARCHIVE',id:agreement,hash}).expect(201);
  const archive = (await http.get(base).set(c.headers).expect(200)).body.history;
  assert.equal(archive.find((row:{id:string})=>row.id===agreement).content,content);
  assert.deepEqual((await http.get(base).set(a.headers).expect(200)).body.events,[]);
  const other = await db.organization.create({data:{name:'Other pilot',memberships:{create:{userId:c.id,role:'VIEWER'}}}});
  const headers = {...c.headers,'X-Organization-Id':other.id};
  assert.deepEqual((await http.get(base).set(headers).expect(200)).body.history,[]);
  await http.post(base).set(headers).send({id:agreement,hash,action:'PRESENTED',previous:0}).expect(404);
});
