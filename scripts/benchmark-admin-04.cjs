const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');

(async () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });
  const tag = randomUUID().slice(0, 8);
  const orgIds = [];
  const pub = new Date('2026-01-01T10:00:00Z');
  try {
    for (let t = 0; t < 5; t++) {
      const o = await db.organization.create({ data: { name: `A04Bench-${tag}-${t}` } });
      orgIds.push(o.id);
    }

    const t0 = performance.now();
    await db.marketplaceListing.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        id: randomUUID(),
        organizationId: orgIds[i % 5],
        publishedAt: new Date(pub.getTime() + (i % 30) * 86400000),
        originCountry: 'TR',
        originCity: ['İstanbul', 'Bursa', 'İzmir', 'Ankara', 'Balıkesir'][i % 5],
        destinationCountry: 'TR',
        destinationCity: ['Ankara', 'İzmir', 'İstanbul', 'Konya', 'Antalya'][i % 5],
        title: i % 3 === 0 ? 'Natürel Sızma Zeytinyağı' : i % 3 === 1 ? 'Fren Balatası' : 'Çelik Sac',
        category: i % 3 === 0 ? 'Gıda' : i % 3 === 1 ? 'Otomotiv' : 'Metal',
        weightKg: 8000 + (i % 6) * 2000,
        mode: i % 4 === 0 ? 'LTL' : 'FTL',
        currency: 'TRY',
        price: String(11000 + (i % 20) * 450),
        pickupStart: pub,
        deadline: pub,
        terms: {},
        status: 'PUBLISHED',
      })),
    });
    const ingestMs = Math.round(performance.now() - t0);

    const t1 = performance.now();
    const jobs = await db.$queryRaw`
      SELECT id, tenant, to_char(event_day, 'YYYY-MM-DD') AS d FROM fie_rollup_outbox_v2
      WHERE tenant = ANY(${orgIds}::uuid[]) AND status = 'PENDING'
    `;
    for (const j of jobs) {
      await db.$executeRaw`SELECT fie_refresh_bucket_v3(${j.tenant}::uuid, ${j.d}::date)`;
      await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE', processed_at = now() WHERE id = ${j.id}::uuid`;
    }
    const outboxMs = Math.round(performance.now() - t1);

    const latencies = [];
    for (let r = 0; r < 10; r++) {
      const s = performance.now();
      await db.$queryRaw`
        SELECT origin_geo_id, destination_geo_id, sum(distinct_listings)::int AS n
        FROM fie_bucket_rollup_v3
        WHERE tenant = ANY(${orgIds}::uuid[]) AND event_day >= '2026-01-01'::date
        GROUP BY 1, 2
      `;
      latencies.push(performance.now() - s);
    }
    latencies.sort((a, b) => a - b);

    console.log(JSON.stringify({
      benchmark: 'ADMIN-04-MULTITENANT-1000',
      tenants: 5,
      listings: 1000,
      bucketsDrained: jobs.length,
      ingestMs,
      outboxRefreshMs: outboxMs,
      queryP50Ms: Math.round(latencies[4] * 100) / 100,
      queryP95Ms: Math.round(latencies[9] * 100) / 100,
    }, null, 2));
  } finally {
    await db.marketplaceListing.deleteMany({ where: { organizationId: { in: orgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
    await db.$disconnect();
  }
})();
