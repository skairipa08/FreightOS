import { TenantRouteCache } from '../src/routing-cache';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import {
  routeCalculateResponseSchema,
  matchingSearchResponseSchema,
} from '@freightos/contracts';
import { createApp } from '../src/app';
import { Database } from '../src/database';
import { hashPassword } from '../src/auth';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';

test('Sprint 09 · PostgreSQL Routing, Toll Overrides, Security Privacy (VIEWER/Tenant) & Multi-Stage Matching Integration', async () => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  process.env.ROUTING_ALLOW_FIXTURE = 'true';
  process.env.ROUTING_PRIMARY_PROVIDER = 'FIXTURE';

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());

  try {
    const password = 'TestPassword-Sprint09-Only!';
    const passwordHash = await hashPassword(password);
    const suf = randomUUID().slice(0, 8);

    const ownerEmail = `route-owner-${suf}@example.test`;
    const viewerEmail = `route-viewer-${suf}@example.test`;
    const rivalEmail = `route-rival-${suf}@example.test`;

    const carrier = await db.organization.create({
      data: {
        name: `Routing Carrier ${suf}`,
        activities: ['CARRIER'],
        marketplacePilot: true,
        memberships: {
          create: [
            {
              role: 'OWNER',
              user: { create: { email: ownerEmail, passwordHash, emailVerifiedAt: new Date() } },
            },
            {
              role: 'VIEWER',
              user: { create: { email: viewerEmail, passwordHash, emailVerifiedAt: new Date() } },
            },
          ],
        },
      },
    });
    const rival = await db.organization.create({
      data: {
        name: `Routing Rival ${suf}`,
        activities: ['CARRIER', 'SHIPPER'],
        marketplacePilot: true,
        memberships: {
          create: {
            role: 'OWNER',
            user: { create: { email: rivalEmail, passwordHash, emailVerifiedAt: new Date() } },
          },
        },
      },
    });

    const loginCookie = async (email: string) => {
      const r = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password }).expect(200);
      return (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    };

    const ownerCookie = await loginCookie(ownerEmail);
    const viewerCookie = await loginCookie(viewerEmail);
    const rivalCookie = await loginCookie(rivalEmail);

    const ownerHeaders = { Origin: origin, Cookie: ownerCookie, 'X-Organization-Id': carrier.id };
    const viewerHeaders = { Origin: origin, Cookie: viewerCookie, 'X-Organization-Id': carrier.id };
    const rivalHeaders = { Origin: origin, Cookie: rivalCookie, 'X-Organization-Id': rival.id };

    const tractor = await db.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: `RT-${suf.slice(0, 5).toUpperCase()}`,
        plateKey: `RT${suf.slice(0, 5).toUpperCase()}`,
        plateCountry: 'DE',
        make: 'Fictional',
        model: 'R-450',
        type: 'TRACTOR',
        payloadKg: 24000,
        status: 'AVAILABLE',
        lastKnownCity: 'München',
        lastKnownCountry: 'DE',
        registeredTechnical: {
          energy: 'DIESEL',
          curbKg: 7800,
          maxGrossKg: 18000,
          maxCombinationKg: 40000,
          heightMm: 3950,
          axleConfiguration: '4x2',
          trailerKind: null,
        },
      },
    });
    const trailer = await db.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: `TR-${suf.slice(0, 5).toUpperCase()}`,
        plateKey: `TR${suf.slice(0, 5).toUpperCase()}`,
        plateCountry: 'DE',
        make: 'Fictional',
        model: 'Curtain',
        type: 'TRAILER',
        equipment: 'Curtainsider',
        payloadKg: 24000,
        volumeM3: 90,
        pallets: 33,
        status: 'AVAILABLE',
        registeredTechnical: { trailerKind: 'CURTAINSIDER', curbKg: 6700 },
      },
    });
    const driver = await db.driver.create({
      data: {
        organizationId: carrier.id,
        firstName: 'Route',
        lastName: 'Tester',
        licenseClass: 'CE',
        licenseExpires: new Date('2029-01-01'),
        status: 'AVAILABLE',
      },
    });

    const src = { label: 'Carrier Policy A', evidence: 'A' };
    await db.financeProfile.createMany({
      data: [
        {
          id: randomUUID(),
          organizationId: carrier.id,
          kind: 'COMPANY',
          name: 'Carrier Base Policy',
          version: 1,
          scopeKey: 'COMPANY',
          effectiveOn: new Date('2026-01-01'),
          actorId: carrier.id,
          configuration: {
            currency: 'EUR',
            source: src,
            fuelPrice: '1.50',
            adBluePrice: '0.60',
            adBlueRatio: '0.05',
            maintenancePerKm: '0.09',
            tyresPerKm: '0.04',
            driverPerHour: '28.00',
            commission: '0.05',
            targetMargin: '0.15',
            annualKm: '120000',
            fixedAllocation: 'KM',
            taxBasis: 'NET',
            fixed: [{ category: 'OFFICE', amount: '12000', period: 'YEAR' }],
          },
        },
        {
          id: randomUUID(),
          organizationId: carrier.id,
          kind: 'CONSUMPTION',
          name: 'Tractor Curve',
          version: 1,
          scopeKey: `VEHICLE:${tractor.id}`,
          vehicleId: tractor.id,
          effectiveOn: new Date('2026-01-01'),
          actorId: carrier.id,
          configuration: {
            energy: 'DIESEL',
            unit: 'L_100KM',
            configuration: 'TRACTOR_TRAILER',
            basis: 'PAYLOAD_KG',
            includesAdBlue: false,
            includesIdle: false,
            includesAuxiliary: false,
            source: src,
            points: [
              { kg: '0', consumption: '21.0' },
              { kg: '10000', consumption: '25.8' },
              { kg: '25000', consumption: '33.0' },
            ],
          },
        },
      ],
    });

    // 1. Provider capabilities & quota check
    const provRes = await server.get(`${api}/routing/providers`).set(ownerHeaders).expect(200);
    assert.equal(provRes.body.primaryProvider, 'FIXTURE');
    assert.ok(provRes.body.countryTollMatrix.some((c: { countryCode: string }) => c.countryCode === 'TR'));

    const comparison = { vehicleId: tractor.id, origin: 'Istanbul', destination: 'Bursa', payloadKg: 10000,
      departureAt: '2027-01-01T08:00:00Z', shortest: false, avoidTolls: true };
    const disabled = await server.post(`${api}/routing/tomtom-compare`).set(ownerHeaders).send(comparison).expect(200);
    assert.equal(disabled.body.error, 'DISABLED');
    await server.post(`${api}/routing/tomtom-compare`).set(viewerHeaders).send(comparison).expect(403);
    await server.post(`${api}/routing/tomtom-compare`).set(ownerHeaders)
      .send({ ...comparison, originPin: { lat: 0, lng: 0 } }).expect(400);

    // 2. Calculate & persist immutable RouteSnapshot (München -> Lyon)
    const calcRes = await server
      .post(`${api}/routing/calculate`)
      .set(ownerHeaders)
      .send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: 18000,
        revenue: '2400.00',
        currency: 'EUR',
        persistSnapshot: true,
      })
      .expect(200);
    const parsedCalc = routeCalculateResponseSchema.parse(calcRes.body);
    assert.ok(parsedCalc.snapshotId);
    assert.equal(parsedCalc.alternatives.length, 3);
    assert.equal(parsedCalc.alternatives[0].economicSummary?.comparable, true);

    const snapshotId = parsedCalc.snapshotId!;

    // 3. R28: VIEWER cannot see financial metrics OR indirect LOWEST_ECONOMIC_COST tagging, nor override tolls
    const viewerCalcRes = await server
      .post(`${api}/routing/calculate`)
      .set(viewerHeaders)
      .send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: 18000,
        revenue: '2400.00',
        currency: 'EUR',
      })
      .expect(200);
    for (const alt of viewerCalcRes.body.alternatives) {
      assert.equal(alt.economicSummary, null);
      assert.ok(!alt.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
    }

    const viewerSnapRes = await server.get(`${api}/routing/snapshots/${snapshotId}`).set(viewerHeaders).expect(200);
    assert.equal(viewerSnapRes.body.alternatives[0].economicSummary, null);
    assert.equal(viewerSnapRes.body.alternatives[0].tollSummary.completeTotalAmount, null);
    assert.equal(viewerSnapRes.body.alternatives[0].scenarios ?? null, null);
    const fastestCovered = viewerSnapRes.body.alternatives.find((a: typeof parsedCalc.alternatives[number]) =>
      a.restrictions.vehicleRestrictionsChecked && a.routeConfidence === 'VERIFIED_TRUCK_ROUTE'
      && ['VERIFIED_PRICED', 'VERIFIED_FREE_ROAD'].includes(a.tollSummary.coverageStatus));
    assert.equal(viewerSnapRes.body.selectedAlternativeId, fastestCovered?.alternativeId ?? null);
    assert.ok(
      viewerSnapRes.body.alternatives[0].totalDrivingMinutes <= viewerSnapRes.body.alternatives[1].totalDrivingMinutes,
    );

    await server
      .patch(`${api}/routing/snapshots/${snapshotId}/tolls/de-tc-1`)
      .set(viewerHeaders)
      .send({ amount: '99.00', currency: 'EUR', reason: 'Viewer unauthorized attempt', sourceLabel: 'Unauthorized' })
      .expect(403);

    // 4. R29: Cross-tenant access to snapshot & vehicle blocked with 404
    await server.get(`${api}/routing/snapshots/${snapshotId}`).set(rivalHeaders).expect(404);
    await server
      .post(`${api}/routing/calculate`)
      .set(rivalHeaders)
      .send({
        vehicleId: tractor.id,
        pickupLocation: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' },
        deliveryLocation: { kind: 'CITY_COUNTRY', city: 'Lyon', country: 'FR' },
        payloadKg: 10000,
      })
      .expect(404);

    // 5. Authorized manual toll override preserves original automatic snapshot + audit log
    const originalAutoEvent = parsedCalc.alternatives
      .flatMap(a => a.tollSummary.events)
      .find(e => e.chargeEventId === 'de-tc-1');
    assert.ok(originalAutoEvent);
    const overrideRes = await server
      .patch(`${api}/routing/snapshots/${snapshotId}/tolls/de-tc-1`)
      .set(ownerHeaders)
      .send({
        amount: '155.00',
        currency: 'EUR',
        reason: 'Verified invoice adjustment',
        sourceLabel: 'Toll Collect Invoice',
      })
      .expect(200);
    assert.equal(overrideRes.body.amount, '155.00');
    assert.equal(overrideRes.body.manualOverride.reason, 'Verified invoice adjustment');
    const dbEvent = await db.tollChargeEvent.findFirstOrThrow({
      where: { alternative: { snapshotId }, chargeEventId: 'de-tc-1' },
    });
    assert.ok(dbEvent.originalAutoSnapshot);
    assert.equal((dbEvent.originalAutoSnapshot as { amount: string }).amount, originalAutoEvent.amount);

    // Sprint 09.5 Audit 1.8: Original snapshot MUST remain immutable while revision snapshot holds recomputed CPIE economics
    assert.ok(overrideRes.body.revisionSnapshotId);
    assert.equal(overrideRes.body.parentSnapshotId, snapshotId);
    assert.equal(overrideRes.body.revisionNumber, 2);

    if (!parsedCalc.alternatives.some(a => a.restrictions.vehicleRestrictionsChecked)) {
      assert.equal(viewerSnapRes.body.selectedAlternativeId, null);
      assert.equal(parsedCalc.selectedAlternativeId, null);
    }
    const origSnapAfterOverride = await server.get(`${api}/routing/snapshots/${snapshotId}`).set(ownerHeaders).expect(200);
    const origEventAfter = origSnapAfterOverride.body.alternatives
      .flatMap((a: { tollSummary: { events: Array<{ chargeEventId: string; amount: string }> } }) => a.tollSummary.events)
      .find((e: { chargeEventId: string }) => e.chargeEventId === 'de-tc-1');
    assert.equal(origEventAfter.amount, originalAutoEvent.amount);

    const revSnapRes = await server
      .get(`${api}/routing/snapshots/${overrideRes.body.revisionSnapshotId}`)
      .set(ownerHeaders)
      .expect(200);
    const revEventAfter = revSnapRes.body.alternatives
      .flatMap((a: { tollSummary: { events: Array<{ chargeEventId: string; amount: string }> } }) => a.tollSummary.events)
      .find((e: { chargeEventId: string }) => e.chargeEventId === 'de-tc-1');
    assert.equal(revEventAfter.amount, '155.00');
    assert.notEqual(
      revSnapRes.body.alternatives[0].economicSummary.profit,
      origSnapAfterOverride.body.alternatives[0].economicSummary.profit,
    );

    // Sprint 09.5 DB persistence check for timeline & billing breakdown
    const dbSnap = await db.routeSnapshot.findUniqueOrThrow({ where: { id: snapshotId } });
    assert.equal(dbSnap.revisionNumber, 1);
    assert.ok(dbSnap.trafficCoverageStatus);
    assert.ok(dbSnap.weatherCoverageStatus);
    const dbSeg = await db.routeSegment.findFirstOrThrow({
      where: { leg: { alternative: { snapshotId } } },
    });
    assert.ok(dbSeg.entryAtUtc);
    assert.ok(dbSeg.localTimeZone);
    assert.ok(dbSeg.bearingDeg !== null);

    // 6. R21: Cache hit on identical payload vs cache miss when payload changes
    const cacheHitRes = await server
      .post(`${api}/routing/calculate`)
      .set(ownerHeaders)
      .send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: 18000,
        revenue: '2400.00',
        currency: 'EUR',
      })
      .expect(200);
    assert.equal(cacheHitRes.body.cacheHit, true);
    const cache = new TenantRouteCache(db);
    const key = randomUUID();
    const nowMs = Date.now();
    await cache.setForTenant(carrier.id,key,cacheHitRes.body,60,nowMs);
    assert.equal(await cache.getForTenant(rival.id,key,nowMs),null);
    cache.clear();
    assert.equal(await cache.getForTenant(rival.id,key,nowMs),null);
    assert.ok(await cache.getForTenant(carrier.id,key,nowMs));
    assert.equal(await cache.getForTenant(carrier.id,key,nowMs+60000),null);
    const where = { cacheKey: carrier.id + ':' + key };
    await db.routeCacheEntry.update({where,data:{providerVersion:'unrelated'}});
    assert.equal(await cache.getForTenant(carrier.id,key,nowMs),null);
    await db.routeCacheEntry.update({where,data:{payload:{}}});
    assert.equal(await cache.getForTenant(carrier.id,key,nowMs),null);

    const changedPayloadRes = await server
      .post(`${api}/routing/calculate`)
      .set(ownerHeaders)
      .send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: 21000,
        revenue: '2400.00',
        currency: 'EUR',
      })
      .expect(200);
    assert.equal(changedPayloadRes.body.cacheHit, false);

    // 7. Multi-stage Matching + Routing integration with routeBudget cap (R26, R27)
    const pickupAt = new Date(Date.now() + 48 * 3600_000).toISOString();
    const deliveryAt = new Date(Date.now() + 96 * 3600_000).toISOString();
    const deadlineAt = new Date(Date.now() + 24 * 3600_000).toISOString();

    for (const [idx, [oCountry, oCity, dCountry, dCity]] of [
      ['DE', 'München', 'FR', 'Lyon'],
      ['BG', 'Sofia', 'BG', 'Plovdiv'],
    ].entries()) {
      await db.marketplaceListing.create({
        data: {
          id: randomUUID(),
          organizationId: rival.id,
          status: 'PUBLISHED',
          version: 1,
          title: `Route Match Load ${idx} ${suf}`,
          originCountry: oCountry,
          originCity: oCity,
          destinationCountry: dCountry,
          destinationCity: dCity,
          pickupStart: new Date(pickupAt),
          deadline: new Date(deadlineAt),
          weightKg: 15000,
          category: 'Industrial',
          mode: 'FTL',
          vehicleType: 'TRACTOR',
          trailerKind: 'CURTAINSIDER',
          currency: 'EUR',
          price: '2100.00',
          publishedAt: new Date(),
          terms: {
            title: `Route Match Load ${idx} ${suf}`,
            originCountry: oCountry,
            originCity: oCity,
            destinationCountry: dCountry,
            destinationCity: dCity,
            pickup: { start: pickupAt, end: pickupAt },
            delivery: { start: deliveryAt, end: deliveryAt },
            category: 'Industrial',
            description: 'Integration test listing',
            weightKg: 15000,
            volumeM3: 65,
            pallets: 24,
            vehicleType: 'TRACTOR',
            trailerKind: 'CURTAINSIDER',
            mode: 'FTL',
            temperatureC: null,
            adr: false,
            equipment: 'Curtainsider',
            price: '2100.00',
            currency: 'EUR',
            taxBasis: 'NET',
            paymentDays: 30,
            deadline: deadlineAt,
            conditions: null,
            originAddress: null,
            destinationAddress: null,
            contact: null,
            privateNote: null,
          },
        },
      });
    }

    const matchRes = await server
      .post(`${api}/matching/search`)
      .set(ownerHeaders)
      .send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        useTruckRouting: true,
        routeBudget: 1,
        sortBy: 'total_profit',
        limit: 20,
      })
      .expect(200);
    const parsedMatch = matchingSearchResponseSchema.parse(matchRes.body);
    assert.equal(parsedMatch.scanScope.routeBudget, 1);
    assert.ok((parsedMatch.scanScope.routedCandidates ?? 0) <= 1);
    assert.equal(parsedMatch.scanScope.routeBudgetExhausted, true);
  } finally {
    await app.close();
  }
});
