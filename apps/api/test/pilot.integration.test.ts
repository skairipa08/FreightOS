import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import {
  cpieCalibrationProposalViewSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionRecordViewSchema,
  pilotMetricsSummarySchema,
  pilotSecurityReadinessSchema,
  tripActualComparisonSchema,
} from '@freightos/contracts';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { Database } from '../src/database';

const origin = 'http://127.0.0.1:3109';
const api = '/api/v1';

test('Sprint 11 · Pilot Decision, Telemetry, Security, CPIE Actuals & Calibration PostgreSQL Integration', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());

  t.after(async () => {
    await app.close();
  });

  const password = 'TestPassword-Sprint11-Only!';
  const passwordHash = await hashPassword(password);
  const suf = randomUUID().slice(0, 8);

  const ownerEmail = `pilot-owner-${suf}@example.test`;
  const viewerEmail = `pilot-viewer-${suf}@example.test`;
  const otherOwnerEmail = `pilot-other-${suf}@example.test`;

  const [ownerUser, viewerUser, otherUser] = await Promise.all([
    db.user.create({ data: { id: randomUUID(), email: ownerEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: viewerEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: otherOwnerEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
  ]);

  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  await db.organization.create({
    data: {
      id: orgId,
      name: `Pilot Org ${suf}`,
      country: 'TR',
      currency: 'EUR',
      timeZone: 'Europe/Istanbul',
      activities: ['CARRIER'],
      memberships: {
        create: [
          { userId: ownerUser.id, role: 'OWNER' },
          { userId: viewerUser.id, role: 'VIEWER' },
        ],
      },
    },
  });
  await db.organization.create({
    data: {
      id: otherOrgId,
      name: `Other Org ${suf}`,
      country: 'TR',
      currency: 'EUR',
      timeZone: 'Europe/Istanbul',
      activities: ['CARRIER'],
      memberships: { create: [{ userId: otherUser.id, role: 'OWNER' }] },
    },
  });

  async function loginCookie(email: string) {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password });
    assert.equal(res.status, 200);
    return res.headers['set-cookie'];
  }

  const ownerCookie = await loginCookie(ownerEmail);
  const viewerCookie = await loginCookie(viewerEmail);
  const otherCookie = await loginCookie(otherOwnerEmail);

  const tractor = await db.vehicle.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      plate: `34PLT${suf.slice(0, 3).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34PLT${suf.slice(0, 3).toUpperCase()}`,
      make: 'Ford',
      model: 'F-MAX',
      type: 'TRACTOR',
      equipment: 'CURTAINSIDER',
      payloadKg: 24000,
    },
  });
  const trailer = await db.vehicle.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      plate: `34TRL${suf.slice(0, 3).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34TRL${suf.slice(0, 3).toUpperCase()}`,
      make: 'Schmitz',
      model: 'S.CS',
      type: 'TRAILER',
      equipment: 'CURTAINSIDER',
      payloadKg: 26000,
    },
  });
  const driver = await db.driver.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      firstName: 'Ahmet',
      lastName: 'Demir',
      licenseClass: 'CE',
    },
  });

  // 1. Security readiness & initial honest pilot metrics (no real customer data yet)
  const secRes = await server.get(`${api}/pilot/security-readiness`).set('Cookie', ownerCookie).set('X-Organization-Id', orgId);
  assert.equal(secRes.status, 200);
  const secParsed = pilotSecurityReadinessSchema.parse(secRes.body);
  assert.equal(secParsed.economicPhaseReady, true);
  assert.equal(secParsed.operationalDocumentsReady, false);

  const emptyMetricsRes = await server.get(`${api}/pilot/metrics`).set('Cookie', ownerCookie).set('X-Organization-Id', orgId);
  assert.equal(emptyMetricsRes.status, 200);
  const emptyMetrics = pilotMetricsSummarySchema.parse(emptyMetricsRes.body);
  assert.equal(emptyMetrics.hasRealCustomerData, false);
  assert.ok(emptyMetrics.targets.every(tgt => tgt.status === 'NOT_ACHIEVED_NO_REAL_DATA'));

  // 2. Evaluate Pilot Decision Flow (without marketplace listings!)
  const evalPayload = {
    corridorPreset: 'GEMLIK_GEBZE',
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    startingCity: 'Gemlik',
    startingCountry: 'TR',
    finalDestinationCity: 'Gebze',
    finalDestinationCountry: 'TR',
    horizonStartAt: '2026-12-15T08:00:00Z',
    horizonEndAt: '2026-12-15T20:00:00Z',
    currency: 'EUR',
    taxBasis: 'NET',
    fuelPrice: '1.45',
    driverHourlyCost: '18.00',
    outboundTrip: {
      label: 'Gemlik -> Gebze',
      pickupCity: 'Gemlik',
      pickupCountry: 'TR',
      deliveryCity: 'Gebze',
      deliveryCountry: 'TR',
      payloadKg: 18000,
      revenue: '420.00',
      currency: 'EUR',
      pickupWindowStart: '2026-12-15T08:00:00Z',
      deliveryWindowEnd: '2026-12-15T11:00:00Z',
      approachRoadKm: '0',
      loadedRoadKm: '108',
      postDeliveryEmptyRoadKm: '0',
      driveHours: '1.8',
      waitHours: '0.5',
      tollAmount: '14.50',
      isConfirmedContract: true,
      adr: false,
    },
    emptyReturnRoadKm: '112',
    emptyReturnDriveHours: '1.9',
    emptyReturnTollAmount: '14.50',
    returnOffer: {
      label: 'Dilovası -> Orhangazi',
      pickupCity: 'Gebze',
      pickupCountry: 'TR',
      deliveryCity: 'Orhangazi',
      deliveryCountry: 'TR',
      payloadKg: 16000,
      revenue: '360.00',
      currency: 'EUR',
      pickupWindowStart: '2026-12-15T11:30:00Z',
      deliveryWindowEnd: '2026-12-15T15:00:00Z',
      approachRoadKm: '12',
      loadedRoadKm: '88',
      postDeliveryEmptyRoadKm: '16',
      driveHours: '1.8',
      waitHours: '0.5',
      tollAmount: '14.50',
      isConfirmedContract: false,
      adr: false,
    },
    driverHistoryKnown: true,
    userCorrectedFields: ['fuelPrice', 'emptyReturnToll'],
  };

  const evalRes = await server
    .post(`${api}/pilot/decision-evaluate`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send(evalPayload);
  assert.equal(evalRes.status, 200);
  const evalParsed = pilotDecisionEvaluateResponseSchema.parse(evalRes.body);
  assert.ok(evalParsed.decisionId);
  assert.equal(evalParsed.unbookedFutureRevenueExcluded, true);

  // Record decision outcome
  const outRes = await server
    .patch(`${api}/pilot/decisions/${evalParsed.decisionId}/outcome`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({ outcome: 'ACCEPTED_RETURN', reason: 'Ek katkı kârı pozitif' });
  assert.equal(outRes.status, 200);
  const outParsed = pilotDecisionRecordViewSchema.parse(outRes.body);
  assert.equal(outParsed.outcome, 'ACCEPTED_RETURN');

  // Cross-tenant isolation: otherOrg receives 404
  const crossOutcome = await server
    .patch(`${api}/pilot/decisions/${evalParsed.decisionId}/outcome`)
    .set('Origin', origin)
    .set('Cookie', otherCookie)
    .set('X-Organization-Id', otherOrgId)
    .send({ outcome: 'REJECTED_ALL', reason: 'Yetkisiz erişim denemesi' });
  assert.equal(crossOutcome.status, 404);

  const populatedMetrics = await server.get(`${api}/pilot/metrics`).set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId).expect(200);
  const measured = pilotMetricsSummarySchema.parse(populatedMetrics.body);
  assert.ok(measured.measured.totalDecisions > 0);
  assert.equal(measured.hasRealCustomerData, false);
  assert.ok(measured.targets.every(target => target.status === 'NOT_ACHIEVED_NO_REAL_DATA'));

  // VIEWER privacy on decision evaluate & metrics
  const viewerEval = await server
    .post(`${api}/pilot/decision-evaluate`)
    .set('Origin', origin)
    .set('Cookie', viewerCookie)
    .set('X-Organization-Id', orgId)
    .send(evalPayload);
  assert.equal(viewerEval.status, 200);
  assert.equal(viewerEval.body.redactedByRole, true);
  assert.equal(viewerEval.body.scenarios[0].totalTripProfit, null);

  // 3. Completed Trip Actuals & CPIE Calibration Guardrails
  const freight = await db.freightListing.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      originCity: 'Gemlik',
      originCountry: 'TR',
      destinationCity: 'Gebze',
      destinationCountry: 'TR',
      cargo: 'Palletized Metal',
      pickupDate: new Date('2026-12-15'),
      weightKg: 18000,
      distanceKm: 108,
      rateAmount: '420.00',
      currency: 'EUR',
    },
  });
  const trip = await db.trip.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      reference: `PLT-${suf}`,
      freightId: freight.id,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      snapshot: {
        cargo: 'Palletized Metal',
        originCity: 'Gemlik',
        originCountry: 'TR',
        destinationCity: 'Gebze',
        destinationCountry: 'TR',
        weightKg: 18000,
        pickupDate: '2026-12-15',
      },
      vehiclePlate: tractor.plate,
      trailerPlate: trailer.plate,
      driverName: 'Ahmet Demir',
      warnings: [],
      plannedPickup: new Date('2026-12-15T08:00:00Z'),
      plannedDelivery: new Date('2026-12-15T11:00:00Z'),
      startedAt: new Date('2026-12-15T08:00:00Z'),
      deliveredAt: new Date('2026-12-15T10:45:00Z'),
      startKm: 100000,
      endKm: 100112,
      status: 'COMPLETED',
    },
  });

  // Before reconciliation: calibration proposal is rejected honestly (NO_REAL_CALIBRATION_DATA)
  const noCalRes = await server
    .post(`${api}/pilot/calibration/proposals`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({ targetScope: 'TOLL_FACTOR', tripIds: [trip.id], rationale: 'Test without reconciliation' });
  assert.equal(noCalRes.status, 409);

  // Create consumption curve profile + immutable estimate + actual ledger entries (fuel purchase != consumption) + reconciliation
  const curveRes = await server
    .post(`${api}/finance/cost-profiles`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      kind: 'CONSUMPTION',
      name: `Pilot Curve ${suf}`,
      effectiveOn: '2026-12-15',
      vehicleId: tractor.id,
      configuration: {
        energy: 'DIESEL',
        unit: 'L_100KM',
        configuration: 'TRACTOR_TRAILER',
        basis: 'PAYLOAD_KG',
        includesAdBlue: false,
        includesIdle: false,
        includesAuxiliary: false,
        source: { label: 'EST', evidence: 'C' },
        points: [
          { kg: '0', consumption: '25' },
          { kg: '25000', consumption: '32' },
        ],
      },
    });
  assert.equal(curveRes.status, 201);

  const estId = randomUUID();
  const estCreate = await server
    .post(`${api}/finance/estimates`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      id: estId,
      tripId: trip.id,
      title: 'Pilot Gemlik Estimate',
      date: '2026-12-15',
      currency: 'EUR',
      curveProfileId: curveRes.body.id,
      fuelPrice: '1.45',
      commission: '0',
      loadedKm: '108',
      emptyKm: '0',
      driveHours: '1.8',
      waitHours: '0.5',
      vehicleDays: '1',
      revenue: '420.00',
      lines: [
        { category: 'TOLL', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '14.50', currency: 'EUR', source: { label: 'EST', evidence: 'C' } },
        ...['ADBLUE', 'DRIVER', 'MAINT', 'TYRE', 'OFFICE', 'INSURANCE', 'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION',
          'ALLOWANCE', 'CUSTOMS', 'BRIDGE_TUNNEL', 'FERRY_RAIL', 'REEFER_PTO'].map(category => ({
          category,
          status: 'NOT_APPLICABLE' as const,
          reason: 'TEST_MINIMAL_ESTIMATE',
        })),
      ],
    });
  assert.equal(estCreate.status, 201);
  assert.ok(estCreate.body.result.totalCost !== null);

  const addRev = await server
    .post(`${api}/finance/trips/${trip.id}/revenue`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      id: randomUUID(),
      category: 'FREIGHT',
      currency: 'EUR',
      quantity: '1',
      unitPrice: '420.00',
      unit: 'trip',
      description: 'Freight invoice',
      transactionOn: '2026-12-15',
      externalRef: `INV-${suf}`,
      collection: 'PAID',
      source: { label: 'INVOICE', evidence: 'A' },
    });
  assert.equal(addRev.status, 201);

  const addFuelPurchase = await server
    .post(`${api}/finance/trips/${trip.id}/costs`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      id: randomUUID(),
      category: 'FUEL',
      currency: 'EUR',
      quantity: '80',
      unitPrice: '1.45',
      unit: 'L',
      description: 'Fuel station fill-up (purchase, not consumption)',
      transactionOn: '2026-12-15',
      source: { label: 'FUEL_RECEIPT', evidence: 'A' },
    });
  assert.equal(addFuelPurchase.status, 201);

  const addToll = await server
    .post(`${api}/finance/trips/${trip.id}/costs`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      id: randomUUID(),
      category: 'TOLL',
      currency: 'EUR',
      quantity: '1',
      unitPrice: '16.00',
      unit: 'trip',
      description: 'HGS Toll Actual', externalRef:'HGS-'+suf, origin:'HGS',basis:'MEASURED',taxBasis:'NET',
      transactionOn: '2026-12-15',
      source: { label: 'HGS_RECEIPT', evidence: 'A' },
    });
  assert.equal(addToll.status, 201);

  const addBrokerZero = await server
    .post(`${api}/finance/trips/${trip.id}/costs`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({
      id: randomUUID(),
      category: 'BROKER',
      currency: 'EUR',
      quantity: '1',
      unitPrice: '0',
      unit: 'trip',
      description: 'Direct pilot freight (no broker commission)',
      transactionOn: '2026-12-15',
      source: { label: 'DIRECT_CONTRACT', evidence: 'A' },
    });
  assert.equal(addBrokerZero.status, 201);

  const reconRes = await server
    .post(`${api}/finance/trips/${trip.id}/reconcile`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({ currency: 'EUR', estimateId: estId, reason: 'Pilot sefer mutabakatı', pickupOdometer:100012, customer:'Test alıcı' });
  assert.equal(reconRes.status, 201);

  // VIEWER blocked from actuals & calibration
  const viewerActuals = await server.get(`${api}/pilot/trips/${trip.id}/actuals`).set('Cookie', viewerCookie).set('X-Organization-Id', orgId);
  assert.equal(viewerActuals.status, 403);

  const actualsRes = await server.get(`${api}/pilot/trips/${trip.id}/actuals`).set('Cookie', ownerCookie).set('X-Organization-Id', orgId);
  assert.equal(actualsRes.status, 200);
  const actuals = tripActualComparisonSchema.parse(actualsRes.body);
  assert.equal(actuals.consumption.fuelPurchaseIsNotConsumption, true);
  assert.equal(actuals.consumption.fuelPurchasedLitres, '80.00');
  assert.equal(actuals.consumption.measuredConsumptionLitres, null);
  assert.ok(actuals.errorCategories.includes('MISSING_MEASURED_CONSUMPTION'));
  assert.equal(actuals.snapshotMutated, false);

  // Consumption calibration refused without measured consumption (fuel purchase != consumption)
  const consCalFail = await server
    .post(`${api}/pilot/calibration/proposals`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({ targetScope: 'CONSUMPTION_MULTIPLIER', tripIds: [trip.id], rationale: 'Attempt from purchase only' });
  assert.equal(consCalFail.status, 409);

  const headers={Origin:origin,Cookie:ownerCookie,'X-Organization-Id':orgId};
  const costs=api+'/finance/trips/'+trip.id+'/costs';
  const tollEntry=addToll.body.details;
  await server.post(costs).set(headers).send(tollEntry).expect(201);
  await server.post(costs).set(headers).send({...tollEntry,id:randomUUID(),externalRef:'hgs-'+suf}).expect(409);
  const view=(await server.get(api+'/finance/trips/'+trip.id+'/variance').set(headers).expect(200)).body;
  assert.equal(view.approval.customer,'Test alıcı');
  assert.equal(view.economics.emptyKm,'12');
  assert.equal(view.economics.allocatedEmptyCost,'14.14');
  assert.equal(view.actual.profit,'288.00');
  assert.equal(estCreate.body.snapshot.route.originCity,'Gemlik');
  assert.match(estCreate.body.snapshot.versions.rates,/^[a-f0-9]{64}$/);
  const calibration=api+'/pilot/calibration/proposals';
  const request={targetScope:'TOLL_FACTOR',tripIds:[trip.id,trip.id],rationale:'HGS fiili geçiş farkı'};
  await server.post(calibration).set(headers).send(request).expect(409);
  const tripIds=[trip.id];
  for(const index of [1,2]){
    const job=await db.freightListing.create({data:{...freight,id:randomUUID()}});
    const next=await db.trip.create({data:{...trip,id:randomUUID(),freightId:job.id,reference:'PLT-'+suf+'-'+index,
      snapshot:JSON.parse(JSON.stringify(trip.snapshot))}});
    tripIds.push(next.id);
    const estimate=await server.post(api+'/finance/estimates').set(headers).send({...estCreate.body.snapshot.input,
      id:randomUUID(),tripId:next.id,freightId:job.id}).expect(201);
    const path=api+'/finance/trips/'+next.id;
    for(const entry of [addRev,addFuelPurchase,addToll,addBrokerZero]){
      const body={...entry.body.details,id:randomUUID(),externalRef:randomUUID()};
      await server.post(path+(entry===addRev?'/revenue':'/costs')).set(headers).send(body).expect(201);
    }
    await server.post(path+'/reconcile').set(headers).send({currency:'EUR',estimateId:estimate.body.id,reason:'Belgeler doğrulandı'}).expect(201);
  }
  await server.post(calibration).set(headers).send({...request,tripIds,vehicleId:randomUUID()}).expect(409);
  const company=(await server.post(calibration).set(headers).send({...request,tripIds}).expect(201)).body;
  assert.equal(company.vehicleId,null);
  const vehicleRequest={...request,tripIds,vehicleId:tractor.id};

  const tollCal = await server
    .post(`${api}/pilot/calibration/proposals`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send(vehicleRequest);
  assert.equal(tollCal.status, 201);
  const proposal = cpieCalibrationProposalViewSchema.parse(tollCal.body);
  assert.equal(proposal.status, 'PROPOSED');
  assert.equal(proposal.evidenceCount, 3);
  assert.deepEqual(proposal.evidenceTripIds, [...tripIds].sort());
  assert.equal(proposal.versionNumber, 2);
  assert.equal(proposal.vehicleId,tractor.id);
  assert.equal((await server.post(calibration).set(headers).send(vehicleRequest).expect(201)).body.id,proposal.id);

  const denied = { Origin: origin, Cookie: viewerCookie, 'X-Organization-Id': orgId };
  await server.post(calibration).set(denied).send(vehicleRequest).expect(403);
  await server.patch(calibration + '/' + proposal.id + '/review').set(denied)
    .send({ decision: 'APPROVED', reviewNote: 'Viewer test' }).expect(403);

  const reviewRes = await server
    .patch(`${api}/pilot/calibration/proposals/${proposal.id}/review`)
    .set('Origin', origin)
    .set('Cookie', ownerCookie)
    .set('X-Organization-Id', orgId)
    .send({ decision: 'APPROVED', reviewNote: 'OWNER onayı verildi' });
  assert.equal(reviewRes.status, 200);
  const reviewed = cpieCalibrationProposalViewSchema.parse(reviewRes.body);
  assert.equal(reviewed.status, 'APPROVED');

  const review=(id:string,decision:string)=>server.patch(calibration+'/'+id+'/review').set(headers).send({decision,reviewNote:'İnsan incelemesi'});
  const active=async()=>cpieCalibrationProposalViewSchema.array().parse((await server.get(calibration).set(headers).expect(200)).body).filter(p=>p.active);
  assert.equal((await active())[0]?.id,proposal.id);
  const second=(await server.post(calibration).set(headers).send({...vehicleRequest,rationale:'İkinci araç sürümü'}).expect(201)).body;
  await review(second.id,'APPROVED').expect(200);
  assert.equal((await active())[0]?.id,second.id);
  await review(second.id,'ROLLBACK').expect(200);
  assert.equal((await active())[0]?.id,proposal.id);
  const undone=await review(proposal.id,'ROLLBACK').expect(200);
  assert.equal(undone.body.status,'ROLLED_BACK');
  assert.equal(undone.body.reviewedById,reviewed.reviewedById);
  const cash={...tollEntry,id:randomUUID(),externalRef:randomUUID(),classification:'CASH_ONLY'};
  await server.post(costs).set(headers).send(cash).expect(201);
  const stale=await server.get(api+'/pilot/trips/'+trip.id+'/actuals').set(headers).expect(200);
  assert.equal(stale.body.totals.actualProfit,null);
  assert.equal((await active()).length,0);
  await review(company.id,'APPROVED').expect(409);
  const refreshed=await server.post(api+'/finance/trips/'+trip.id+'/reconcile').set(headers)
    .send({currency:'EUR',estimateId:estId,reason:'Nakit kontrolü'}).expect(201);
  assert.equal(refreshed.body.profit,'288.00');
  assert.equal((await server.get(api+'/pilot/trips/'+trip.id+'/actuals').set(headers)).body.totals.actualProfit,'288.00');
  const history=(await server.get(api+'/finance/trips/'+trip.id+'/variance').set(headers)).body.adjustments;
  assert.equal(history.length,2);
  // Verify old FinancialEstimate snapshot remained untouched
  const estCheck = await db.financialEstimate.findUniqueOrThrow({ where: { id: estId } });
  assert.equal(estCheck.totalCost?.toFixed(2), estCreate.body.result.totalCost);
});
