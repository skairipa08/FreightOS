import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';


test('requests isolate exports and require human review, retention clearance and two admins', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.TRUST_RETENTION_APPROVED = 'false';
  const db = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => { await app.close(); await db.$disconnect(); });
  const http = supertest(app.getHttpServer());
  const base = '/api/v1/trust/requests';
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
  const profile = { name:'Updated carrier', legalName:'Synthetic carrier', country:'TR', city:'Bursa', currency:'EUR',
    timeZone:'Europe/Istanbul', locale:'tr', activities:['CARRIER'], registrationNumber:'TEST-07' };
  const update = (extra = {}) => http.patch('/api/v1/organization-management/profile').set(a.headers).send({...profile,...extra});
  await db.organization.update({ where:{id:org.id}, data:{ businessVerifiedAt:new Date(), marketplacePilot:true } });
  await update().expect(403);
  for (const userId of [a.id,b.id]) {
    const session = await db.session.findFirstOrThrow({where:{userId}});
    await db.securityElevation.create({data:{sessionId:session.id,expiresAt:new Date(Date.now()+600000)}});
  }

  const other = await db.organization.create({data:{name:'Other synthetic tenant'}});
  await db.organizationMembership.create({data:{userId:c.id, organizationId:other.id, role:'VIEWER'}});
  const elsewhere = {...c.headers,'X-Organization-Id':other.id};
  const submit = (kind:string,id=randomUUID())=>http.post(base).set(c.headers).send({id,kind,summary:'Synthetic review request'});
  const id = randomUUID();
  await submit('EXPORT',id).expect(201);
  await submit('EXPORT',id).expect(201);
  const download = base+'/'+id+'/export';
  await http.get(download).set(c.headers).expect(404);
  await http.get(admin).set(c.headers).expect(403);
  assert.deepEqual((await http.get(base).set(elsewhere)).body,[]);
  assert.deepEqual((await http.get(base).set(b.headers)).body,[]);
  assert.equal((await http.get(admin).set(a.headers).expect(200)).body.length,1);
  const decide = (id:string,revision:number,status:string)=>http.post(admin).set(a.headers).send({id,revision,status,response:'Reviewed by test operator'});
  await decide(id,1,'COMPLETED').expect(409);
  await decide(id,1,'REVIEW').expect(201);
  await decide(id,2,'COMPLETED').expect(201);
  await http.get(download).set(elsewhere).expect(404);
  await http.get(download).set(a.headers).expect(404);
  const exported=(await http.get(download).set(c.headers).expect(200)).body;
  assert.equal(exported.profile.id,c.id);
  assert.equal(exported.requests.length,1);
  assert.equal(JSON.stringify(exported).includes('password'),false);
  const feedback = (await submit('PILOT_FEEDBACK').expect(201)).body;
  assert.equal(feedback.kind, 'PILOT_FEEDBACK');
  assert.deepEqual((await http.get(base).set(elsewhere).expect(200)).body, []);
  await http.post(admin).set(elsewhere).send({ id: feedback.id, revision: 1, status: 'REVIEW', response: 'Kurgusal' }).expect(403);
  await decide(feedback.id,1,'REVIEW').expect(201);
  await decide(feedback.id,2,'COMPLETED').expect(201);
  await submit('MARKET_SIGNAL').expect(400);
  await update({iban:'SYNTHETIC'}).expect(400);
  await update().expect(200);
  await update().expect(200);
  const signals = await db.trustRequest.findMany({where:{organizationId:org.id,kind:'MARKET_SIGNAL'}});
  assert.equal(signals.length, 1);
  const signalId = signals[0].id;
  await decide(signalId,1,'REVIEW').expect(403);
  const review = (revision:number,status:string) => http.post(admin).set(b.headers)
    .send({id:signalId,revision,status,response:'Human test review'});
  await review(1,'REVIEW').expect(201);
  await review(2,'COMPLETED').expect(201);
  assert.equal((await db.organization.findUniqueOrThrow({where:{id:org.id}})).businessVerifiedAt,null);
  const close=(await submit('CLOSURE').expect(201)).body.id;
  await submit('CLOSURE').expect(409);
  await decide(close,1,'REVIEW').expect(201);
  const finish=()=>decide(close,2,'COMPLETED');
  await finish().expect(409);
  process.env.TRUST_RETENTION_APPROVED='true';
  await finish().expect(409);
  await db.organizationMembership.deleteMany({where:{userId:c.id,organizationId:other.id}});
  const access=(await submit('ACCESS').expect(201)).body.id;
  await decide(access,1,'REVIEW').expect(201);
  await decide(access,2,'HOLD').expect(201);
  await finish().expect(409);
  await decide(access,3,'REVIEW').expect(201);
  await decide(access,4,'COMPLETED').expect(201);
  await finish().expect(403);
  const proposal={kind:'account-closure',payload:{requestId:close,revision:2}};
  const ticket=await http.post('/api/v1/security/propose').set(a.headers).send(proposal).expect(201);
  await http.post('/api/v1/security/decide').set(b.headers).send({id:ticket.body.id,approve:true}).expect(201);
  await finish().expect(201);
  await http.get(base).set(c.headers).expect(401);
  assert.ok((await db.user.findUniqueOrThrow({where:{id:c.id}})).disabledAt);
});
