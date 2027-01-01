/*
 * ZARVEKT-DEEP-HARDENING-01 (WP6) — Synthetic Fleet Benchmark (1, 10, 50, 250 vehicles).
 * Measures API p50/p95 latency, DB call counts, payload bytes, RSS/heap memory, and CPU time
 * in an isolated temporary PostgreSQL schema (freightos_test), dropped cleanly on exit.
 *
 * Respects DEFERRED_LOCAL_BENCHMARK: no 10k/50k stress tests and no public/prod load testing.
 */
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const supertest = require('../apps/api/node_modules/supertest');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');
const { createApp } = require('../apps/api/dist/src/app');
const { hashPassword } = require('../apps/api/dist/src/auth');
const { Database } = require('../apps/api/dist/src/database');
const { canonical } = require('../apps/api/dist/src/finance-estimates');

const FLEET_SIZES = [1, 10, 50, 250];
const WARMUP_REQS = 1;
const TIMED_REQS = 10;

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarize(times) {
  return {
    p50: percentile(times, 50),
    p95: percentile(times, 95),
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

const sha256Canonical = (value) => createHash('sha256').update(canonical(value)).digest('hex');

const COUNTED_METHODS = new Set([
  'findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow',
  'create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert',
  'delete', 'deleteMany', 'count', 'aggregate', 'groupBy',
]);

function instrumentDatabase(db) {
  const counter = { calls: 0 };
  const origTx = db.$transaction.bind(db);
  db.$transaction = function wrappedTx(arg, options) {
    if (Array.isArray(arg)) {
      return origTx(arg, options);
    }
    return origTx(arg, options);
  };
  for (const key of Object.keys(db)) {
    if (key.startsWith('$') || key.startsWith('_')) continue;
    const delegate = db[key];
    if (!delegate || typeof delegate !== 'object') continue;
    for (const method of COUNTED_METHODS) {
      if (typeof delegate[method] !== 'function') continue;
      const orig = delegate[method].bind(delegate);
      delegate[method] = (...args) => {
        counter.calls += 1;
        return orig(...args);
      };
    }
  }
  for (const rawMethod of ['$queryRaw', '$queryRawUnsafe', '$executeRaw', '$executeRawUnsafe']) {
    if (typeof db[rawMethod] !== 'function') continue;
    const orig = db[rawMethod].bind(db);
    db[rawMethod] = (...args) => {
      counter.calls += 1;
      return orig(...args);
    };
  }
  return counter;
}

async function seedFleet(prisma, size, passwordHash) {
  const tag = `f${size}-${randomUUID().slice(0, 6)}`;
  const email = `bench-${tag}@bench.local`;
  const userId = randomUUID();
  const org = await prisma.organization.create({
    data: {
      name: `Bench Fleet ${size}`,
      activities: ['CARRIER'],
      memberships: {
        create: {
          role: 'OWNER',
          user: { create: { id: userId, email, passwordHash, emailVerifiedAt: new Date() } },
        },
      },
    },
  });

  const tripCount = size === 1 ? 2 : size === 10 ? 20 : size === 50 ? 100 : 300;
  const docCount = Math.min(size === 1 ? 2 : size * 2, 250);

  const tractors = [];
  const trailers = [];
  const drivers = [];
  for (let i = 0; i < size; i++) {
    const num = String(i + 1).padStart(3, '0');
    tractors.push({
      id: randomUUID(),
      organizationId: org.id,
      plate: `34 B${size} ${num}`,
      plateKey: `34B${size}${num}`,
      plateCountry: 'TR',
      make: 'MAN',
      model: 'TGX 18.510',
      type: 'TRACTOR',
      payloadKg: 24000,
      status: 'AVAILABLE',
      lastKnownCity: 'Istanbul',
      lastKnownCountry: 'TR',
    });
    trailers.push({
      id: randomUUID(),
      organizationId: org.id,
      plate: `34 T${size} ${num}`,
      plateKey: `34T${size}${num}`,
      plateCountry: 'TR',
      make: 'Schmitz',
      model: 'S.CS',
      type: 'TRAILER',
      equipment: 'Curtainsider',
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      status: 'AVAILABLE',
    });
    drivers.push({
      id: randomUUID(),
      organizationId: org.id,
      firstName: 'Driver',
      lastName: `${size}-${num}`,
      licenseClass: 'CE',
      licenseExpires: new Date('2029-01-01'),
      status: 'AVAILABLE',
    });
  }

  await prisma.vehicle.createMany({ data: [...tractors, ...trailers] });
  await prisma.driver.createMany({ data: drivers });

  const now = new Date('2027-01-01T08:00:00Z');
  const freights = [];
  const trips = [];
  const estimates = [];
  const financeEntries = [];
  const reconciliations = [];

  for (let i = 0; i < tripCount; i++) {
    const tractor = tractors[i % size];
    const trailer = trailers[i % size];
    const driver = drivers[i % size];
    const freightId = randomUUID();
    const tripId = randomUUID();
    const estimateId = randomUUID();
    const costEntryId = randomUUID();
    const revEntryId = randomUUID();
    const pickup = new Date(now.getTime() - (i + 2) * 86400000);
    const delivery = new Date(pickup.getTime() + 28800000);

    freights.push({
      id: freightId,
      organizationId: org.id,
      originCity: 'Istanbul',
      originCountry: 'TR',
      destinationCity: i % 2 === 0 ? 'Ankara' : 'Izmir',
      destinationCountry: 'TR',
      cargo: `Synthetic Load ${i}`,
      pickupDate: pickup,
      weightKg: 18000,
      distanceKm: 450,
      rateAmount: 1850.0,
      currency: 'EUR',
      status: 'ACTIVE',
    });

    trips.push({
      id: tripId,
      organizationId: org.id,
      reference: `B${String(size).padStart(3, '0')}-${String(i + 1).padStart(5, '0')}`,
      freightId,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      snapshot: {
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: i % 2 === 0 ? 'Ankara' : 'Izmir',
        destinationCountry: 'TR',
        cargo: `Synthetic Load ${i}`,
        weightKg: 18000,
        pickupDate: pickup.toISOString().slice(0, 10),
      },
      vehiclePlate: tractor.plate,
      trailerPlate: trailer.plate,
      driverName: `${driver.firstName} ${driver.lastName}`,
      warnings: [],
      plannedPickup: pickup,
      plannedDelivery: delivery,
      startedAt: pickup,
      deliveredAt: delivery,
      startKm: 100000 + i * 500,
      endKm: 100450 + i * 500,
      status: 'COMPLETED',
    });

    estimates.push({
      id: estimateId,
      organizationId: org.id,
      freightId,
      tripId,
      actorId: userId,
      engineVersion: 'bench-1',
      currency: 'EUR',
      revenue: '1850.0000',
      knownCost: '1120.0000',
      totalCost: '1120.0000',
      profit: '730.0000',
      input: {},
      snapshot: { taxBasis: 'NET' },
      result: {},
    });

    const entryDetailsBase = {
      id: costEntryId,
      category: 'FUEL',
      currency: 'EUR',
      quantity: '400',
      unitPrice: '2.80',
      unit: 'L',
      description: 'Bench Fuel',
      transactionOn: '2026-12-20',
      tax: '20',
      taxBasis: 'NET',
      externalRef: `F-${tag}-${i}`,
      classification: 'ECONOMIC',
      source: { label: 'Bench Fuel', evidence: 'C' },
    };
    const revDetails = {
      id: revEntryId,
      category: 'FREIGHT',
      currency: 'EUR',
      quantity: '1',
      unitPrice: '1850.00',
      unit: 'TRIP',
      description: 'Bench Invoice',
      transactionOn: '2026-12-20',
      tax: '20',
      taxBasis: 'NET',
      externalRef: `R-${tag}-${i}`,
      classification: 'ECONOMIC',
      source: { label: 'Bench Invoice', evidence: 'C' },
      collection: 'PAID',
      agreed: '1850.00',
    };

    financeEntries.push(
      {
        id: costEntryId,
        organizationId: org.id,
        tripId,
        kind: 'COST',
        category: 'FUEL',
        currency: 'EUR',
        amount: '1120.0000',
        transactionOn: pickup,
        externalRef: `F-${tag}-${i}`,
        actorId: userId,
        details: entryDetailsBase,
      },
      {
        id: revEntryId,
        organizationId: org.id,
        tripId,
        kind: 'REVENUE',
        category: 'FREIGHT',
        currency: 'EUR',
        amount: '1850.0000',
        transactionOn: pickup,
        externalRef: `R-${tag}-${i}`,
        actorId: userId,
        details: revDetails,
      },
    );

    const sortedEntryIds = [costEntryId, revEntryId].sort();
    reconciliations.push({
      id: randomUUID(),
      organizationId: org.id,
      tripId,
      estimateId,
      actorId: userId,
      fingerprint: sha256Canonical({ tripId, i }),
      details: {
        signature: sha256Canonical(sortedEntryIds),
        revenue: '1850.00',
        cost: '1120.00',
        basis: 'NET',
        waiting: [],
        input: {
          currency: 'EUR',
          estimateId,
          exchange: [],
          reason: 'Bench closure',
          customer: `Cust ${i % 10}`,
        },
      },
    });
  }

  await prisma.freightListing.createMany({ data: freights });
  await prisma.trip.createMany({ data: trips });
  await prisma.financialEstimate.createMany({ data: estimates });
  await prisma.financeEntry.createMany({ data: financeEntries });
  await prisma.financeReconciliation.createMany({ data: reconciliations });

  const docs = [];
  for (let i = 0; i < docCount; i++) {
    docs.push({
      id: randomUUID(),
      organizationId: org.id,
      category: i % 2 === 0 ? 'CMR' : 'INVOICE',
      title: `Bench Doc ${i + 1}`,
      documentNumber: `BD-${size}-${i + 1}`,
      status: 'ACTIVE',
      verificationStatus: 'UNVERIFIED',
      validUntil: new Date('2027-01-15'),
      createdById: userId,
    });
  }
  await prisma.document.createMany({ data: docs });

  return { orgId: org.id, userId, email, tripCount, docCount };
}

async function cleanupFleet(prisma, orgId, userId) {
  await prisma.document.deleteMany({ where: { organizationId: orgId } });
  await prisma.financeReconciliation.deleteMany({ where: { organizationId: orgId } });
  await prisma.financeEntry.deleteMany({ where: { organizationId: orgId } });
  await prisma.financialEstimate.deleteMany({ where: { organizationId: orgId } });
  await prisma.trip.deleteMany({ where: { organizationId: orgId } });
  await prisma.freightListing.deleteMany({ where: { organizationId: orgId } });
  await prisma.driver.deleteMany({ where: { organizationId: orgId } });
  await prisma.vehicle.deleteMany({ where: { organizationId: orgId } });
  await prisma.serviceMeterEvent.deleteMany({ where: { organizationId: orgId } });
  await prisma.billingUsage.deleteMany({ where: { organizationId: orgId } });
  await prisma.auditLog.deleteMany({ where: { organizationId: orgId } });
  await prisma.session.deleteMany({ where: { userId } });
  await prisma.organizationMembership.deleteMany({ where: { organizationId: orgId } });
  await prisma.organization.delete({ where: { id: orgId } });
  await prisma.user.delete({ where: { id: userId } });
}

async function main() {
  const label = process.argv[2] || 'run';
  const base = new URL(process.env.TEST_DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(base.protocol) || base.pathname !== '/freightos_test') {
    throw new Error('Benchmark requires TEST_DATABASE_URL pointing to freightos_test.');
  }
  const urlStr = base.toString();

  const prev = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    WEB_ORIGINS: process.env.WEB_ORIGINS,
  };
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = urlStr;
  process.env.WEB_ORIGINS = 'http://127.0.0.1:3419';

  const prisma = new PrismaClient({ datasourceUrl: urlStr });
  let app = null;
  const created = [];
  try {
    const leftover = await prisma.$queryRawUnsafe(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'hardening_wp6_%'`,
    );
    for (const row of leftover) {
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`);
    }

    const password = randomBytes(16).toString('base64url');
    const passwordHash = await hashPassword(password);
    const fleets = [];
    for (const size of FLEET_SIZES) {
      const f = await seedFleet(prisma, size, passwordHash);
      created.push(f);
      fleets.push({ size, ...f });
    }

    app = await createApp({ logger: false });
    await app.init();
    const db = app.get(Database);
    const queryCounter = instrumentDatabase(db);
    const server = app.getHttpServer();

    const endpoints = [
      { name: 'vehicles', path: '/api/v1/vehicles?limit=25' },
      { name: 'drivers', path: '/api/v1/drivers?limit=25' },
      { name: 'trips', path: '/api/v1/trips?limit=25' },
      { name: 'trips_overview', path: '/api/v1/trips/overview' },
      { name: 'finance_overview', path: '/api/v1/finance/overview' },
      { name: 'documents', path: '/api/v1/documents?limit=25' },
    ];

    const results = [];
    for (const fleet of fleets) {
      const agent = supertest.agent(server);
      const login = await agent
        .post('/api/v1/auth/login')
        .set('Origin', 'http://127.0.0.1:3419')
        .send({ email: fleet.email, password });
      if (login.status !== 200) {
        throw new Error(`Login failed for fleet ${fleet.size}: ${login.status} ${JSON.stringify(login.body)}`);
      }
      const metrics = {};
      for (const ep of endpoints) {
        for (let i = 0; i < WARMUP_REQS; i++) {
          const r = await agent.get(ep.path).set('X-Organization-Id', fleet.orgId);
          if (r.status !== 200) {
            throw new Error(`Warmup failed ${ep.name} fleet=${fleet.size}: ${r.status} ${JSON.stringify(r.body)}`);
          }
        }
        const times = [];
        const cpuStart = process.cpuUsage();
        let bytes = 0;
        queryCounter.calls = 0;
        for (let i = 0; i < TIMED_REQS; i++) {
          const t0 = performance.now();
          const r = await agent.get(ep.path).set('X-Organization-Id', fleet.orgId);
          const dt = performance.now() - t0;
          if (r.status !== 200) throw new Error(`Request failed ${ep.name}: ${r.status}`);
          times.push(dt);
          bytes = Buffer.byteLength(r.text || JSON.stringify(r.body), 'utf8');
        }
        const cpuDiff = process.cpuUsage(cpuStart);
        metrics[ep.name] = {
          ...summarize(times),
          dbCallsPerReq: Number((queryCounter.calls / TIMED_REQS).toFixed(1)),
          bytes,
          cpuMsPerReq: Number(((cpuDiff.user + cpuDiff.system) / 1000 / TIMED_REQS).toFixed(2)),
        };
      }
      results.push({
        fleetVehicles: fleet.size,
        trips: fleet.tripCount,
        docs: fleet.docCount,
        mem: memMb(),
        endpoints: metrics,
      });
    }

    console.log(JSON.stringify({ label, timestamp: new Date().toISOString(), results }, null, 2));
  } finally {
    if (app) await app.close().catch(() => {});
    for (const f of created) {
      await cleanupFleet(prisma, f.orgId, f.userId).catch((e) => console.error('cleanup error:', e.message));
    }
    await prisma.$disconnect().catch(() => {});
    process.env.NODE_ENV = prev.NODE_ENV;
    process.env.DATABASE_URL = prev.DATABASE_URL;
    process.env.WEB_ORIGINS = prev.WEB_ORIGINS;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
