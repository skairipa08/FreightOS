const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');
const { evaluateEligibility, evaluateLocation, evaluateEconomics, rankCandidates } = require('../packages/matching/dist');
const { syntheticP02 } = require('../packages/cpie/dist');

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  const base = new URL(process.env.TEST_DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(base.protocol) || base.pathname !== '/freightos_test') {
    throw new Error('Benchmark requires TEST_DATABASE_URL pointing to freightos_test.');
  }
  const schema = 'sprint08_bench_' + randomUUID().replaceAll('-', '');
  base.searchParams.set('schema', schema);
  const urlStr = base.toString();
  const apiDir = resolve(__dirname, '../apps/api');

  const mig = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: urlStr },
    stdio: 'inherit',
  });
  if (mig.status !== 0) throw new Error('Benchmark migration failed.');

  const prisma = new PrismaClient({ datasourceUrl: urlStr });
  try {
    const shipper = await prisma.organization.create({
      data: { name: 'Benchmark Shipper', activities: ['SHIPPER'], marketplacePilot: true },
    });
    const carrier = await prisma.organization.create({
      data: { name: 'Benchmark Carrier', activities: ['CARRIER'], marketplacePilot: true },
    });

    const vehicle = await prisma.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: 'BCH 01',
        plateKey: 'BCH01',
        plateCountry: 'TR',
        make: 'Fictional',
        model: 'Bench',
        type: 'TRACTOR',
        payloadKg: 24000,
        status: 'AVAILABLE',
        lastKnownCity: 'Istanbul',
        lastKnownCountry: 'TR',
        lastKnownLat: 41.0082,
        lastKnownLng: 28.9784,
      },
    });
    const trailer = await prisma.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: 'BCH T1',
        plateKey: 'BCHT1',
        plateCountry: 'TR',
        make: 'Fictional',
        model: 'Bench Trailer',
        type: 'TRAILER',
        equipment: 'Curtainsider',
        payloadKg: 24000,
        volumeM3: 90,
        pallets: 33,
        status: 'AVAILABLE',
        registeredTechnical: { trailerKind: 'CURTAINSIDER' },
      },
    });
    const driver = await prisma.driver.create({
      data: {
        organizationId: carrier.id,
        firstName: 'Bench',
        lastName: 'Driver',
        licenseClass: 'CE',
        licenseExpires: new Date('2028-01-01'),
        status: 'AVAILABLE',
      },
    });

    // Seed 50,000 fictional listings in 10 batches of 5,000
    const countries = [
      ['TR', 'Istanbul', 'DE', 'Munich'],
      ['DE', 'Munich', 'FR', 'Lyon'],
      ['IT', 'Milan', 'NL', 'Rotterdam'],
      ['PL', 'Poznan', 'AT', 'Vienna'],
    ];
    const now = new Date();
    const pickupStart = new Date(now.getTime() + 3 * 86400000);
    const pickupEnd = new Date(pickupStart.getTime() + 4 * 3600000);
    const deliveryStart = new Date(pickupStart.getTime() + 2 * 86400000);
    const deliveryEnd = new Date(deliveryStart.getTime() + 6 * 3600000);
    const deadline = new Date(now.getTime() + 2 * 86400000);

    for (let batch = 0; batch < 10; batch++) {
      const rows = [];
      for (let i = 0; i < 5000; i++) {
        const idx = batch * 5000 + i;
        const [oc, oci, dc, dci] = countries[idx % countries.length];
        const weightKg = 10000 + (idx % 15) * 1000;
        const price = (2200 + (idx % 20) * 80).toFixed(2);
        const terms = {
          title: `Bench Load ${idx}`,
          originCountry: oc,
          originCity: oci,
          destinationCountry: dc,
          destinationCity: dci,
          pickup: { start: pickupStart.toISOString(), end: pickupEnd.toISOString() },
          delivery: { start: deliveryStart.toISOString(), end: deliveryEnd.toISOString() },
          category: 'Industrial',
          description: 'Fictional 50k benchmark row',
          weightKg,
          volumeM3: 65,
          pallets: 24,
          vehicleType: 'TRACTOR',
          trailerKind: idx % 5 === 0 ? 'REEFER' : 'CURTAINSIDER',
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
        };
        rows.push({
          id: randomUUID(),
          organizationId: shipper.id,
          recipientId: null,
          status: 'PUBLISHED',
          version: 1,
          title: terms.title,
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
          trailerKind: terms.trailerKind,
          currency: 'EUR',
          price,
          terms,
          publishedAt: now,
        });
      }
      await prisma.marketplaceListing.createMany({ data: rows });
    }

    const totalCount = await prisma.marketplaceListing.count();
    console.log(`Seeded ${totalCount} fictional listings in isolated schema ${schema}.`);

    const domainVehicle = {
      id: vehicle.id,
      organizationId: carrier.id,
      plate: vehicle.plate,
      type: 'TRACTOR',
      status: 'AVAILABLE',
      archivedAt: null,
      payloadKg: 24000,
      volumeM3: null,
      pallets: null,
      equipment: null,
      lastKnownCity: 'Istanbul',
      lastKnownCountry: 'TR',
      lastKnownLat: 41.0082,
      lastKnownLng: 28.9784,
      locationRecordedAt: now.toISOString(),
      locationSource: 'MANUAL',
    };
    const domainTrailer = {
      id: trailer.id,
      organizationId: carrier.id,
      plate: trailer.plate,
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
      id: driver.id,
      organizationId: carrier.id,
      firstName: driver.firstName,
      lastName: driver.lastName,
      status: 'AVAILABLE',
      archivedAt: null,
      licenseClass: 'CE',
      licenseExpires: '2028-01-01',
    };

    const src = { label: 'Bench C', evidence: 'C' };
    const financeCtx = {
      currency: 'EUR',
      date: now.toISOString().slice(0, 10),
      curve: syntheticP02,
      fuelPrice: '1.50',
      fuelPriceCurrency: 'EUR',
      fuelSource: src,
      commission: '0.05',
      commissionSource: src,
      targetMargin: '0.15',
      lines: [
        { category: 'TOLL', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.16', currency: 'EUR', source: src },
        { category: 'DRIVER', status: 'ESTIMATED', quantity: '3', unit: 'day', unitPrice: '150', currency: 'EUR', source: src },
        { category: 'MAINT', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: src },
        { category: 'TYRE', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: src },
        { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80', currency: 'EUR', source: src },
        { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: src },
      ],
      exchange: [],
    };

    const iterations = 30;
    const queryTimes = [];
    const eligibilityTimes = [];
    const cpieTimes = [];
    const totalTimes = [];
    const nowIso = now.toISOString();

    for (let r = 0; r < iterations; r++) {
      const t0 = performance.now();
      const candidateRows = await prisma.marketplaceListing.findMany({
        where: {
          status: 'PUBLISHED',
          organizationId: { not: carrier.id },
          deadline: { gt: now },
          OR: [{ recipientId: null }, { recipientId: carrier.id }],
          originCountry: 'TR',
          weightKg: { lte: 24000 },
        },
        orderBy: [{ deadline: 'asc' }, { publishedAt: 'desc' }, { id: 'asc' }],
        take: 200,
        include: {
          organization: { select: { id: true, name: true, businessVerifiedAt: true } },
        },
      });
      const t1 = performance.now();

      let eligAcc = 0;
      let cpieAcc = 0;
      const evaluated = [];
      for (const row of candidateRows) {
        const listing = {
          id: row.id,
          organizationId: row.organizationId,
          recipientId: row.recipientId,
          owner: { id: row.organization.id, name: row.organization.name, verified: false },
          status: row.status,
          version: row.version,
          publishedAt: row.publishedAt?.toISOString() ?? null,
          saved: false,
          terms: row.terms,
        };
        const opts = {
          nowIso,
          organizationId: carrier.id,
          manualLoadedKm: '1800',
          manualEmptyKm: '0',
          finance: financeCtx,
        };
        const te0 = performance.now();
        const elig = evaluateEligibility({ listing, vehicle: domainVehicle, trailer: domainTrailer, driver: domainDriver, openTrips: [], options: opts });
        const loc = evaluateLocation({ listing, vehicle: domainVehicle, options: opts });
        const te1 = performance.now();
        const econ = evaluateEconomics({ listing, vehicle: domainVehicle, trailer: domainTrailer, location: loc, options: opts });
        const te2 = performance.now();
        eligAcc += te1 - te0;
        cpieAcc += te2 - te1;
        evaluated.push({ listing, elig, loc, econ });
      }
      const t2 = performance.now();

      queryTimes.push(t1 - t0);
      eligibilityTimes.push(eligAcc);
      cpieTimes.push(cpieAcc);
      totalTimes.push(t2 - t0);
    }

    queryTimes.sort((a, b) => a - b);
    eligibilityTimes.sort((a, b) => a - b);
    cpieTimes.sort((a, b) => a - b);
    totalTimes.sort((a, b) => a - b);

    console.log(JSON.stringify({
      listingsCount: totalCount,
      candidateBatchLimit: 200,
      iterations,
      candidateQueryMs: { p50: percentile(queryTimes, 50), p95: percentile(queryTimes, 95) },
      eligibilityMs: { p50: percentile(eligibilityTimes, 50), p95: percentile(eligibilityTimes, 95) },
      cpieMs: { p50: percentile(cpieTimes, 50), p95: percentile(cpieTimes, 95) },
      totalMs: { p50: percentile(totalTimes, 50), p95: percentile(totalTimes, 95) },
    }, null, 2));
  } finally {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await prisma.$disconnect();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
