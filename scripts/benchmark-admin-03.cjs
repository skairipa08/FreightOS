const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');

(async () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });
  const tag = randomUUID().slice(0, 8);
  const org = await db.organization.create({ data: { name: `Bench-${tag}` } });
  const pub = new Date('2026-01-15T10:00:00Z');
  try {
    const t0 = performance.now();
    await db.marketplaceListing.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({
        id: randomUUID(),
        organizationId: org.id,
        publishedAt: new Date(pub.getTime() + (i % 20) * 86400000),
        originCountry: 'TR',
        originCity: i % 2 === 0 ? 'Bursa' : 'İstanbul',
        destinationCountry: 'TR',
        destinationCity: 'Ankara',
        title: i % 3 === 0 ? 'Natürel Sızma Zeytinyağı' : 'Fren Balatası',
        category: i % 3 === 0 ? 'Gıda' : 'Otomotiv',
        weightKg: 10000 + (i % 5) * 1000,
        mode: 'FTL',
        currency: 'TRY',
        price: String(12000 + i * 25),
        pickupStart: pub,
        deadline: pub,
        terms: {},
        status: 'PUBLISHED',
      })),
    });
    const ingestMs = Math.round(performance.now() - t0);

    const t1 = performance.now();
    const jobs = await db.$queryRaw`
      SELECT id, to_char(event_day, 'YYYY-MM-DD') AS d FROM fie_rollup_outbox_v2
      WHERE tenant = ${org.id}::uuid AND status = 'PENDING'
    `;
    for (const j of jobs) {
      await db.$executeRaw`SELECT fie_refresh_bucket_v3(${org.id}::uuid, ${j.d}::date)`;
      await db.$executeRaw`UPDATE fie_rollup_outbox_v2 SET status = 'DONE', processed_at = now() WHERE id = ${j.id}::uuid`;
    }
    const outboxMs = Math.round(performance.now() - t1);

    const t2 = performance.now();
    const plan = await db.$queryRaw`
      EXPLAIN (FORMAT JSON) SELECT event_day, sum(distinct_listings) FROM fie_bucket_rollup_v3
      WHERE tenant = ${org.id}::uuid AND event_day >= '2026-01-01'::date GROUP BY 1
    `;
    const queryMs = Math.round(performance.now() - t2);

    console.log(JSON.stringify({
      benchmark: 'ADMIN-03-BOUNDED-200',
      listings: 200,
      pendingBucketsDrained: jobs.length,
      ingestMs,
      outboxRefreshMs: outboxMs,
      rollupQueryMs: queryMs,
      planNodeType: plan[0]['QUERY PLAN'][0].Plan['Node Type'],
    }, null, 2));
  } finally {
    await db.marketplaceListing.deleteMany({ where: { organizationId: org.id } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
    await db.$disconnect();
  }
})();
