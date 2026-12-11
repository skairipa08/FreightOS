/*
 * Sprint 09 Performance Benchmark — 50,000-Listing Routing, Toll, CPIE & Multi-Tenant Cache/Quota Benchmark.
 * NOTE: Runs with FIXTURE / controlled mock provider latency (never calls paid live commercial routing APIs).
 */
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const supertest = require('../apps/api/node_modules/supertest');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');
const { createApp } = require('../apps/api/dist/src/app');
const { hashPassword } = require('../apps/api/dist/src/auth');
const { evaluateEligibility, rankCandidates } = require('../packages/matching/dist');
const { syntheticP02 } = require('../packages/cpie/dist');
const {
  FixtureRoutingAdapter,
  InMemoryRouteCache,
  ProviderExecutor,
  QuotaTracker,
  TruckRoutingEngine,
  evaluateTolls,
  evaluateAlternativeEconomics,
  buildTruckRouteProfile,
  buildRouteCacheKey,
} = require('../packages/routing/dist');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const arr = [...sorted].sort((a, b) => a - b);
  const idx = Math.min(arr.length - 1, Math.max(0, Math.ceil((p / 100) * arr.length) - 1));
  return Number(arr[idx].toFixed(2));
}

function summarize(times) {
  return {
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    p99: percentile(times, 99),
    avg: Number((times.reduce((a, b) => a + b, 0) / Math.max(1, times.length)).toFixed(2)),
  };
}

function memMb() {
  const m = process.memoryUsage();
  return {
    rssMb: Number((m.rss / 1048576).toFixed(1)),
    heapUsedMb: Number((m.heapUsed / 1048576).toFixed(1)),
  };
}

async function seedTenantUser(prisma, name, email, passwordHash, city, country) {
  const org = await prisma.organization.create({
    data: {
      name,
      activities: ['CARRIER'],
      marketplacePilot: true,
      memberships: {
        create: {
          role: 'OWNER',
          user: { create: { email, passwordHash, emailVerifiedAt: new Date() } },
        },
      },
    },
  });
  const tractor = await prisma.vehicle.create({
    data: {
      organizationId: org.id,
      plate: `RT ${org.id.slice(0, 4).toUpperCase()}`,
      plateKey: `RT${org.id.slice(0, 4).toUpperCase()}`,
      plateCountry: country,
      make: 'MAN',
      model: 'TGX 18.510',
      type: 'TRACTOR',
      payloadKg: 24000,
      status: 'AVAILABLE',
      lastKnownCity: city,
      lastKnownCountry: country,
      registeredTechnical: { curbKg: 7800, maxGrossKg: 18000, maxCombinationKg: 40000, heightMm: 3950, energy: 'DIESEL' },
    },
  });
  const trailer = await prisma.vehicle.create({
    data: {
      organizationId: org.id,
      plate: `TL ${org.id.slice(0, 4).toUpperCase()}`,
      plateKey: `TL${org.id.slice(0, 4).toUpperCase()}`,
      plateCountry: country,
      make: 'Schmitz',
      model: 'S.CS',
      type: 'TRAILER',
      equipment: 'Curtainsider',
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      status: 'AVAILABLE',
      registeredTechnical: { trailerKind: 'CURTAINSIDER', curbKg: 6700, heightMm: 4000 },
    },
  });
  const driver = await prisma.driver.create({
    data: {
      organizationId: org.id,
      firstName: 'Route',
      lastName: 'Bench',
      licenseClass: 'CE',
      licenseExpires: new Date('2029-01-01'),
      status: 'AVAILABLE',
    },
  });
  const src = { label: 'Bench Policy', evidence: 'C' };
  await prisma.financeProfile.createMany({
    data: [
      {
        id: randomUUID(),
        organizationId: org.id,
        kind: 'COMPANY',
        name: 'Company Policy',
        version: 1,
        scopeKey: 'COMPANY',
        effectiveOn: new Date('2026-01-01'),
        actorId: org.id,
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
        organizationId: org.id,
        kind: 'CONSUMPTION',
        name: 'Consumption Curve',
        version: 1,
        scopeKey: `VEHICLE:${tractor.id}`,
        vehicleId: tractor.id,
        effectiveOn: new Date('2026-01-01'),
        actorId: org.id,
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
  return { org, tractor, trailer, driver };
}

async function runStageScenario(params) {
  const {
    name,
    prisma,
    shipperId,
    carrier,
    candidateLimit,
    routeBudget,
    useWarmCache = false,
    simulatedDelayMs = 0,
    failWithCode,
    maxRetries = 1,
    totalMarketPoolCount = candidateLimit,
  } = params;

  const adapter = new FixtureRoutingAdapter({
    simulatedDelayMs,
    failWithCode,
    failAttemptsRemaining: failWithCode === 'RATE_LIMITED' ? 1 : failWithCode ? 99 : undefined,
  });
  let providerCalls = 0;
  const origGeo = adapter.geocode.bind(adapter);
  const origLeg = adapter.calculateTruckLeg.bind(adapter);

  let geocodingMs = 0;
  let routingMs = 0;
  let tollMs = 0;
  let cpieMs = 0;

  adapter.geocode = async (...args) => {
    providerCalls += 1;
    const t0 = performance.now();
    try {
      return await origGeo(...args);
    } finally {
      geocodingMs += performance.now() - t0;
    }
  };
  adapter.calculateTruckLeg = async (...args) => {
    providerCalls += 1;
    const t0 = performance.now();
    try {
      return await origLeg(...args);
    } finally {
      routingMs += performance.now() - t0;
    }
  };

  const cache = new InMemoryRouteCache();
  const engine = new TruckRoutingEngine({
    adapters: [adapter],
    primaryProvider: 'FIXTURE',
    executor: new ProviderExecutor({ timeoutMs: failWithCode === 'TIMEOUT' ? 40 : 2000, maxRetries, baseBackoffMs: 5 }),
    quota: new QuotaTracker(5000),
    cache,
  });

  const now = new Date();
  const nowIso = now.toISOString();
  const src = { label: 'Bench C', evidence: 'C' };
  const financeCtx = {
    currency: 'EUR',
    date: nowIso.slice(0, 10),
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR',
    fuelSource: src,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source: src },
    commission: '0.05',
    commissionSource: src,
    targetMargin: '0.15',
    lines: [
      { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '150.00', currency: 'EUR', source: src },
      { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: src },
      { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: src },
      { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80.00', currency: 'EUR', source: src },
      { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100.00', currency: 'EUR', source: src },
    ],
    exchange: [],
  };
  const assetInput = {
    vehicleId: carrier.tractor.id,
    vehicleType: 'TRACTOR',
    trailerId: carrier.trailer.id,
    tractorCurbKg: 7800,
    trailerCurbKg: 6700,
    tractorMaxGrossKg: 18000,
    technicalMaxCombinationKg: 40000,
    totalLengthMm: 16500,
    totalWidthMm: 2550,
    totalHeightMm: 4000,
    axleCount: 5,
    axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
    euroClass: 'EURO_6',
    co2Class: 'CO2_1',
    fuelEnergyType: 'DIESEL',
    payloadKg: 18000,
    adrClass: null,
  };

  if (useWarmCache) {
    for (const [oc, oci, dc, dci] of [
      ['TR', 'İstanbul', 'DE', 'München'],
      ['DE', 'München', 'FR', 'Lyon'],
      ['BG', 'Sofia', 'BG', 'Plovdiv'],
      ['TR', 'İstanbul', 'IT', 'Milano'],
      ['DE', 'München', 'RO', 'București'],
    ]) {
      await engine.calculateRoutes(
        {
          pickupLocation: { kind: 'FULL_ADDRESS', city: oci, country: oc, addressLine: `${oci} Gate` },
          deliveryLocation: { kind: 'FULL_ADDRESS', city: dci, country: dc, addressLine: `${dci} Gate` },
          waypoints: [],
          departureAt: '2026-12-15T08:00:00Z',
          payloadKg: 18000,
          revenue: '2400.00',
          currency: 'EUR',
          objectives: ['LOWEST_ECONOMIC_COST'],
          avoidTolls: false,
          avoidFerry: false,
          avoidCountries: [],
          existingVignettes: [],
          allowFallbackProvider: true,
          exchange: [],
          variableOnly: false,
          persistSnapshot: false,
        },
        { tenantId: carrier.org.id, vehicleAsset: assetInput, finance: financeCtx },
      );
    }
    providerCalls = 0;
    geocodingMs = 0;
    routingMs = 0;
  }

  const tStart = performance.now();
  const q0 = performance.now();
  const rows = [];
  let cursorId;
  while (rows.length < candidateLimit) {
    const take = Math.min(500, candidateLimit - rows.length);
    const batch = await prisma.marketplaceListing.findMany({
      where: { status: 'PUBLISHED', organizationId: shipperId },
      orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
      take,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    rows.push(...batch);
    if (batch.length < take) break;
    cursorId = batch[batch.length - 1].id;
  }
  const candidateQueryMs = performance.now() - q0;

  const domainVehicle = {
    id: carrier.tractor.id,
    organizationId: carrier.org.id,
    plate: carrier.tractor.plate,
    type: 'TRACTOR',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: null,
    pallets: null,
    equipment: null,
    lastKnownCity: 'München',
    lastKnownCountry: 'DE',
    lastKnownLat: null,
    lastKnownLng: null,
    locationRecordedAt: nowIso,
    locationSource: 'MANUAL',
  };
  const domainTrailer = {
    id: carrier.trailer.id,
    organizationId: carrier.org.id,
    plate: carrier.trailer.plate,
    type: 'TRAILER',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: 90,
    pallets: 33,
    equipment: 'Curtainsider',
    trailerKind: 'CURTAINSIDER',
  };
  const domainDriver = {
    id: carrier.driver.id,
    organizationId: carrier.org.id,
    firstName: 'Route',
    lastName: 'Bench',
    status: 'AVAILABLE',
    archivedAt: null,
    licenseClass: 'CE',
    licenseExpires: '2029-01-01',
  };

  const e0 = performance.now();
  const eligibleRows = [];
  for (const row of rows) {
    const listing = {
      id: row.id,
      organizationId: row.organizationId,
      recipientId: row.recipientId,
      owner: { id: row.organizationId, name: 'Bench Shipper', verified: true },
      status: row.status,
      version: row.version,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      saved: false,
      terms: row.terms,
    };
    const res = evaluateEligibility({
      listing,
      vehicle: domainVehicle,
      trailer: domainTrailer,
      driver: domainDriver,
      openTrips: [],
      options: { nowIso, organizationId: carrier.org.id },
    });
    if (res.status === 'ELIGIBLE') {
      eligibleRows.push(row);
    }
  }
  const eligibilityMs = performance.now() - e0;

  // Stage 2 & 3 & 4: Unique corridor deduplication + strict routeBudget enforcement
  let budgetLeft = routeBudget;
  let cacheHits = 0;
  let cacheMisses = 0;
  let economicEvaluated = 0;
  let missingOrFailed = 0;
  const routeCandidates = eligibleRows.slice(0, Math.min(eligibleRows.length, routeBudget * 3));
  const routedResults = [];

  for (const row of routeCandidates) {
    const pickup = { kind: 'FULL_ADDRESS', city: row.originCity, country: row.originCountry, addressLine: `${row.originCity} Gate` };
    const delivery = { kind: 'FULL_ADDRESS', city: row.destinationCity, country: row.destinationCountry, addressLine: `${row.destinationCity} Gate` };
    const key = buildRouteCacheKey({
      origin: pickup,
      pickup,
      delivery,
      waypoints: [],
      vehicleProfileHash: buildTruckRouteProfile({ ...assetInput, payloadKg: 18000 }).profileVersionHash,
      payloadKg: 18000,
      departureBucketIso: '2026-12-15T08:00:00Z',
      objectives: ['LOWEST_ECONOMIC_COST'],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      providerId: 'FIXTURE',
      providerVersion: adapter.providerVersion,
    });
    const inCache = await cache.get(key, Date.now());
    if (!inCache) {
      if (budgetLeft <= 0) {
        missingOrFailed += 1;
        continue;
      }
      budgetLeft -= 1;
    }

    const rRes = await engine.calculateRoutes(
      {
        pickupLocation: pickup,
        deliveryLocation: delivery,
        waypoints: [],
        departureAt: '2026-12-15T08:00:00Z',
        payloadKg: 18000,
        revenue: String(row.price),
        currency: 'EUR',
        objectives: ['LOWEST_ECONOMIC_COST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
        existingVignettes: [],
        allowFallbackProvider: true,
        exchange: [],
        variableOnly: false,
        persistSnapshot: false,
      },
      { tenantId: carrier.org.id, vehicleAsset: assetInput, finance: financeCtx },
    );
    if (rRes.cacheHit) cacheHits += 1;
    else cacheMisses += 1;
    if (rRes.alternatives.length > 0 && rRes.alternatives[0].economicSummary) {
      const sel = rRes.alternatives[0];
      const tT0 = performance.now();
      evaluateTolls({
        rawEvents: sel.tollSummary.events,
        countryStats: sel.legs[0]?.countryBreakdown.map(c => ({ countryCode: c.countryCode, distanceKm: c.distanceKm, tollRoadKm: c.distanceKm, freeRoadKm: 0, unknownTollKm: 0 })) ?? [],
        targetCurrency: 'EUR',
        day: nowIso.slice(0, 10),
        exchange: [],
        existingVignettes: [],
        providerCapability: adapter.getCapability(),
      });
      tollMs += performance.now() - tT0;
      const tC0 = performance.now();
      evaluateAlternativeEconomics({
        legs: sel.legs,
        tollSummary: sel.tollSummary,
        revenue: String(row.price),
        revenueCurrency: 'EUR',
        finance: financeCtx,
        evaluatedAt: nowIso,
        providerLabel: 'FIXTURE',
        isFixture: true,
      });
      cpieMs += performance.now() - tC0;
      economicEvaluated += 1;
      routedResults.push({ id: row.id, profit: Number(sel.economicSummary.profit ?? 0) });
    } else {
      missingOrFailed += 1;
    }
  }

  const r0 = performance.now();
  routedResults.sort((a, b) => b.profit - a.profit);
  const rankingMs = performance.now() - r0;
  const totalMs = performance.now() - tStart;

  const evaluatedCount = cacheHits + cacheMisses;
  const budgetSkippedCount = Math.max(0, routeCandidates.length - evaluatedCount);
  return {
    scenario: name,
    totalMarketPoolCount,
    scannedCount: rows.length,
    eligibleCount: eligibleRows.length,
    routeCandidatesCount: routeCandidates.length,
    evaluatedCount,
    budgetSkippedCount,
    routeBudget,
    budgetExhausted: budgetLeft === 0 && routeCandidates.length > evaluatedCount,
    // End-to-end vs isolated micro-timers explicitly distinguished
    candidateQueryMs: Number(candidateQueryMs.toFixed(2)),
    eligibilityMs: Number(eligibilityMs.toFixed(2)),
    geocodingMs: Number(geocodingMs.toFixed(2)),
    routingMs: Number(routingMs.toFixed(2)),
    isolatedTollRecalcMs: Number(tollMs.toFixed(2)),
    isolatedCpieRecalcMs: Number(cpieMs.toFixed(2)),
    rankingMs: Number(rankingMs.toFixed(2)),
    endToEndRouteMs: Number(totalMs.toFixed(2)),
    providerRequestCount: providerCalls,
    cacheHits,
    cacheMisses,
    cacheHitRatio: Number((cacheHits / Math.max(1, evaluatedCount)).toFixed(3)),
    economicallyEvaluatedRatio: Number((economicEvaluated / Math.max(1, routeCandidates.length)).toFixed(3)),
    budgetSkippedRatio: Number((budgetSkippedCount / Math.max(1, routeCandidates.length)).toFixed(3)),
    failedRouteRatio: Number((missingOrFailed / Math.max(1, evaluatedCount)).toFixed(3)),
    metricDefinitions: {
      cacheHitRatio: 'cacheHits / evaluatedCount',
      economicallyEvaluatedRatio: 'economicEvaluated / routeCandidatesCount',
      budgetSkippedRatio: 'budgetSkippedCount / routeCandidatesCount',
      failedRouteRatio: 'providerFailedCount / evaluatedCount',
    },
    memory: memMb(),
  };
}

async function main() {
  const base = new URL(process.env.TEST_DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(base.protocol) || base.pathname !== '/freightos_test') {
    throw new Error('Benchmark requires TEST_DATABASE_URL pointing to freightos_test.');
  }
  const schema = 'sprint09_bench_' + randomUUID().replaceAll('-', '');
  base.searchParams.set('schema', schema);
  const urlStr = base.toString();
  const apiDir = resolve(__dirname, '../apps/api');

  const mig = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: urlStr },
    stdio: 'inherit',
  });
  if (mig.status !== 0) throw new Error('Benchmark migration failed.');

  const prevNodeEnv = process.env.NODE_ENV;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevOrigins = process.env.WEB_ORIGINS;
  const prevAllowFixture = process.env.ROUTING_ALLOW_FIXTURE;
  const prevPrimary = process.env.ROUTING_PRIMARY_PROVIDER;
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = urlStr;
  process.env.WEB_ORIGINS = 'http://127.0.0.1:3109';
  process.env.ROUTING_ALLOW_FIXTURE = 'true';
  process.env.ROUTING_PRIMARY_PROVIDER = 'FIXTURE';

  const prisma = new PrismaClient({ datasourceUrl: urlStr });
  let app = null;

  try {
    const pw = randomBytes(16).toString('base64url');
    const pwHash = await hashPassword(pw);
    const shipper = await prisma.organization.create({
      data: { name: 'Bench Shipper 09', activities: ['SHIPPER'], marketplacePilot: true },
    });
    const carrierA = await seedTenantUser(prisma, 'Bench Carrier A', `bench-a-${randomUUID().slice(0, 6)}@bench.local`, pwHash, 'Milano', 'IT');
    const carrierB = await seedTenantUser(prisma, 'Bench Carrier B', `bench-b-${randomUUID().slice(0, 6)}@bench.local`, pwHash, 'İstanbul', 'TR');

    const fullScale = process.argv.includes('--scale=50k') || process.env.BENCHMARK_SCALE === '50k';
    const seedBatches = fullScale ? 10 : 1;
    const batchSize = fullScale ? 5000 : 1000;

    // Seed 1,000 listings (default controlled mode) or 50,000 listings (explicit offline --scale=50k) across fixture corridors
    const lanes = [
      ['TR', 'İstanbul', 'DE', 'München'],
      ['DE', 'München', 'FR', 'Lyon'],
      ['BG', 'Sofia', 'BG', 'Plovdiv'],
      ['TR', 'İstanbul', 'IT', 'Milano'],
      ['DE', 'München', 'RO', 'București'],
    ];
    const now = new Date();
    const pickupStart = new Date(now.getTime() + 48 * 3600000);
    const pickupEnd = new Date(pickupStart.getTime() + 4 * 3600000);
    const deliveryStart = new Date(pickupStart.getTime() + 48 * 3600000);
    const deliveryEnd = new Date(deliveryStart.getTime() + 6 * 3600000);

    for (let batch = 0; batch < seedBatches; batch += 1) {
      const rows = [];
      for (let i = 0; i < batchSize; i += 1) {
        const idx = batch * batchSize + i;
        const [oc, oci, dc, dci] = lanes[idx % lanes.length];
        const weightKg = 10000 + (idx % 12) * 1000;
        const price = (2200 + (idx % 20) * 60).toFixed(2);
        const deadline = new Date(now.getTime() + (2 + (idx % 40)) * 3600000);
        rows.push({
          id: randomUUID(),
          organizationId: shipper.id,
          recipientId: null,
          status: 'PUBLISHED',
          version: 1,
          title: `Route Bench Load ${idx}`,
          originCountry: oc,
          originCity: oci,
          destinationCountry: dc,
          destinationCity: dci,
          pickupStart,
          deadline,
          weightKg,
          category: 'Industrial',
          mode: 'FTL',
          vehicleType: 'TRACTOR',
          trailerKind: 'CURTAINSIDER',
          currency: 'EUR',
          price,
          publishedAt: now,
          terms: {
            title: `Route Bench Load ${idx}`,
            originCountry: oc,
            originCity: oci,
            destinationCountry: dc,
            destinationCity: dci,
            pickup: { start: pickupStart.toISOString(), end: pickupEnd.toISOString() },
            delivery: { start: deliveryStart.toISOString(), end: deliveryEnd.toISOString() },
            category: 'Industrial',
            description: '50k routing benchmark row',
            weightKg,
            volumeM3: 65,
            pallets: 24,
            vehicleType: 'TRACTOR',
            trailerKind: 'CURTAINSIDER',
            mode: 'FTL',
            temperatureC: null,
            adr: false,
            equipment: 'Curtainsider',
            price,
            currency: 'EUR',
            taxBasis: 'NET',
            paymentDays: 30,
            deadline: deadline.toISOString(),
            conditions: null,
            originAddress: null,
            destinationAddress: null,
            contact: null,
            privateNote: null,
          },
        });
      }
      await prisma.marketplaceListing.createMany({ data: rows });
    }

    const totalSeeded = await prisma.marketplaceListing.count();
    console.log(`\n[SPRINT 09 ROUTING BENCHMARK] Seeded ${totalSeeded} fictional listings in ${schema} (scale=${fullScale ? '50k' : '1k'}).`);
    console.log('NOTE: FIXTURE / controlled mock provider only — NOT live commercial HERE/PTV performance.\n');

    const results = [];
    results.push(await runStageScenario({ name: 'Cold Cache (100 candidates, budget 15)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 100, routeBudget: 15, totalMarketPoolCount: totalSeeded }));
    results.push(await runStageScenario({ name: 'Warm Cache (100 candidates, budget 15)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 100, routeBudget: 15, useWarmCache: true, totalMarketPoolCount: totalSeeded }));
    results.push(await runStageScenario({ name: '1,000 Candidates (budget 15)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 1000, routeBudget: 15, totalMarketPoolCount: totalSeeded }));
    if (fullScale) {
      results.push(await runStageScenario({ name: '10,000 Candidates (budget 15, zero uncontrolled API)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 10000, routeBudget: 15, totalMarketPoolCount: totalSeeded }));
      results.push(await runStageScenario({ name: '50,000 Full Dataset Scan + Partial Route Budget (15)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 50000, routeBudget: 15, totalMarketPoolCount: totalSeeded }));
    }
    results.push(await runStageScenario({ name: 'Controlled Mock Provider Latency (25ms, 100 candidates)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 100, routeBudget: 10, simulatedDelayMs: 25, totalMarketPoolCount: totalSeeded }));
    results.push(await runStageScenario({ name: 'Simulated Provider Timeout (fail-safe UNAVAILABLE)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 100, routeBudget: 5, simulatedDelayMs: 60, failWithCode: 'TIMEOUT', maxRetries: 0, totalMarketPoolCount: totalSeeded }));
    results.push(await runStageScenario({ name: 'Simulated 429 Rate Limit (1 retry recovery)', prisma, shipperId: shipper.id, carrier: carrierA, candidateLimit: 100, routeBudget: 5, failWithCode: 'RATE_LIMITED', maxRetries: 2, totalMarketPoolCount: totalSeeded }));

    // Real NestJS HTTP API Benchmark: Cold vs Warm P50/P95/P99 + Concurrent Multi-Tenant + 50k Matching+Routing
    app = await createApp({ skipSeed: true, origin: 'http://127.0.0.1:3109' });
    await app.init();
    const server = supertest(app.getHttpServer());

    const loginEmailA = (await prisma.organizationMembership.findFirstOrThrow({
      where: { organizationId: carrierA.org.id },
      include: { user: true },
    })).user.email;
    const loginEmailB = (await prisma.organizationMembership.findFirstOrThrow({
      where: { organizationId: carrierB.org.id },
      include: { user: true },
    })).user.email;

    const login = async (email, orgId) => {
      const res = await server.post('/api/v1/auth/login').set('Origin', 'http://127.0.0.1:3109').send({ email, password: pw }).expect(200);
      const cookies = res.headers['set-cookie'] ?? [];
      return {
        Origin: 'http://127.0.0.1:3109',
        Cookie: cookies.map(c => c.split(';')[0]).join('; '),
        'X-Organization-Id': orgId,
      };
    };

    const hA = await login(loginEmailA, carrierA.org.id);
    const hB = await login(loginEmailB, carrierB.org.id);

    const apiRouteCold = [];
    const apiRouteWarm = [];
    const coldPayloads = [15000, 16000, 17000, 18000, 19000, 20000, 21000, 22000, 14000, 13000];
    for (const pKg of coldPayloads) {
      const t0 = performance.now();
      await server.post('/api/v1/routing/calculate').set(hA).send({
        vehicleId: carrierA.tractor.id,
        trailerId: carrierA.trailer.id,
        driverId: carrierA.driver.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: pKg,
        revenue: '2400.00',
        currency: 'EUR',
      }).expect(200);
      apiRouteCold.push(performance.now() - t0);
    }

    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      await server.post('/api/v1/routing/calculate').set(hA).send({
        vehicleId: carrierA.tractor.id,
        trailerId: carrierA.trailer.id,
        driverId: carrierA.driver.id,
        pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
        deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
        payloadKg: 18000,
        revenue: '2400.00',
        currency: 'EUR',
      }).expect(200);
      apiRouteWarm.push(performance.now() - t0);
    }

    // Concurrent multi-tenant stress requests (deferred unless --scale=50k / BENCHMARK_SCALE=50k)
    let concTotalMs = null;
    let concStatuses = [];
    if (fullScale) {
      const tConc0 = performance.now();
      const concResponses = await Promise.all([
        ...Array.from({ length: 5 }, () =>
          server.post('/api/v1/routing/calculate').set(hA).send({
            vehicleId: carrierA.tractor.id,
            trailerId: carrierA.trailer.id,
            pickupLocation: { kind: 'FULL_ADDRESS', city: 'İstanbul', country: 'TR', addressLine: 'Hadımköy' },
            deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Milano', country: 'IT', addressLine: 'Rho-Pero' },
            payloadKg: 18500,
            revenue: '3200.00',
            currency: 'EUR',
          }).expect(200),
        ),
        ...Array.from({ length: 5 }, () =>
          server.post('/api/v1/routing/calculate').set(hB).send({
            vehicleId: carrierB.tractor.id,
            trailerId: carrierB.trailer.id,
            pickupLocation: { kind: 'FULL_ADDRESS', city: 'Sofia', country: 'BG', addressLine: 'Sofia East' },
            deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Plovdiv', country: 'BG', addressLine: 'Plovdiv Terminal' },
            payloadKg: 14500,
            revenue: '850.00',
            currency: 'EUR',
          }).expect(200),
        ),
      ]);
      concTotalMs = Number((performance.now() - tConc0).toFixed(2));
      concStatuses = concResponses.map(r => r.body.status);
    }

    // HTTP /matching/search with useTruckRouting=true & strict routeBudget=10
    const matchApiTimes = [];
    let lastMatchScope = null;
    for (let i = 0; i < (fullScale ? 5 : 2); i += 1) {
      const t0 = performance.now();
      const mRes = await server.post('/api/v1/matching/search').set(hA).send({
        vehicleId: carrierA.tractor.id,
        trailerId: carrierA.trailer.id,
        driverId: carrierA.driver.id,
        originCountry: 'DE',
        useTruckRouting: true,
        routeBudget: 10,
        sortBy: 'total_profit',
        limit: 20,
      });
      if (mRes.status !== 200) {
        throw new Error(`matching/search failed status=${mRes.status} body=${JSON.stringify(mRes.body)}`);
      }
      matchApiTimes.push(performance.now() - t0);
      lastMatchScope = mRes.body.scanScope;
    }

    const report = {
      disclaimer: 'All routing calls executed against FIXTURE / controlled mock provider; zero external paid API calls made.',
      scaleMode: fullScale ? '50k' : '1k_CONTROLLED',
      deferredScenarios: fullScale ? [] : ['10k_CANDIDATES', '50k_DATASET_SCAN', 'HIGH_CONCURRENCY_STRESS'],
      totalSeededListings: totalSeeded,
      stageScenarios: results,
      httpApiLatency: {
        routeCalculateCold: summarize(apiRouteCold),
        routeCalculateWarm: summarize(apiRouteWarm),
        concurrentMultiTenantTotalMs: concTotalMs,
        concurrentStatuses: concStatuses,
        matchingSearchWithTruckRoutingBudget10: summarize(matchApiTimes),
        matchingLastScanScope: lastMatchScope,
      },
      processMemory: memMb(),
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (app) await app.close();
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await prisma.$disconnect();
    process.env.NODE_ENV = prevNodeEnv;
    process.env.DATABASE_URL = prevDbUrl;
    process.env.WEB_ORIGINS = prevOrigins;
    process.env.ROUTING_ALLOW_FIXTURE = prevAllowFixture;
    process.env.ROUTING_PRIMARY_PROVIDER = prevPrimary;
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
