import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { importCatalog } from '../src/catalog-import';
import { catalogReport } from '../src/catalog';
import { catalogCurve } from '@freightos/contracts';

const digest = (data: string) => createHash('sha256').update(data).digest('hex');
async function* stream(rows: string[]) { yield* rows; }

test('katalog içe aktarımı tekrar, karantina ve lisans koşullarını PostgreSQL üzerinde uygular', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const db = new PrismaClient();
  const key = 'catalog-test-' + randomUUID();
  t.after(async () => {
    try {
      const batch = { source: { sourceKey: key } };
      await db.catalogReviewEvent.deleteMany({ where: { batch } });
      await db.catalogRecord.deleteMany({ where: { batch } });
      await db.catalogImportBatch.deleteMany({ where: batch });
      await db.catalogSource.deleteMany({ where: { sourceKey: key } });
    } finally { await db.$disconnect(); }
  });
  const source = { key, publisher: 'Kurgusal test', version: '1', license: 'Sentetik test', permission: 'AUTHORIZED',
    retrievedOn: '2026-12-10', scope: 'Kurgusal katalog' };
  const candidate = { key: key + '-candidate', kind: 'CANDIDATE', name: 'Araştırma', evidence: 'U',
    sourceRef: 'Test', manufacturer: 'Kurgusal', family: 'Test', historic: true };
  const observation = { key: key + '-obs', kind: 'OBSERVATION', name: 'Karantina', evidence: 'U', sourceRef: 'Test',
    context: 'ROAD_TEST', energy: 'DIESEL', unit: 'L_100KM', consumption: '35', conditions: 'Doğrulanmamış koşul' };
  const rows = [JSON.stringify(candidate), JSON.stringify(candidate), JSON.stringify(observation), '{ invalid'];
  const fileHash = digest(rows.join('\n'));
  const dry = await importCatalog(null, source, fileHash, stream(rows));
  const first = await importCatalog(db, source, fileHash, stream(rows));
  const replay = await importCatalog(db, source, fileHash, stream(rows));
  assert.deepEqual(dry, { processed: 4, accepted: 1, quarantined: 2, duplicates: 1, dryRun: true, repeated: false });
  assert.deepEqual(first, { ...dry, dryRun: false });
  assert.deepEqual(replay, { ...first, repeated: true });
  const blocked = await importCatalog(db, { ...source, permission: 'UNCONFIRMED' }, fileHash, stream(rows.slice(0, 1)));
  assert.equal(blocked.accepted, 0);
  assert.equal(blocked.quarantined, 1);
  const reviews = await db.catalogReviewEvent.findMany({ where: { batch: { source: { sourceKey: key } } } });
  assert.deepEqual(reviews.map(row => row.reason).sort(), ['EVIDENCE_UNVERIFIED', 'INVALID_ROW', 'LICENSE_UNCONFIRMED']);
  assert.ok((await catalogReport(db)).quarantined >= 3);
});

test('kaynak P01–P05 eğrilerinin tüm noktaları PostgreSQL kataloğunda korunur', async t => {
  const db = new PrismaClient();
  t.after(() => db.$disconnect());
  const all = await db.catalogRecord.findMany({
    where: { kind: 'CURVE', batch: { source: { sourceKey: 'freightos-cpie', version: '0.2' } } }, orderBy: { key: 'asc' },
  });
  assert.deepEqual(all.map(row => {
    const curve = catalogCurve.parse(row.payload);
    assert.equal(curve.evidence, 'C');
    assert.deepEqual(curve.configuration.points.map(point => Number(point.kg)), [0, 5000, 10000, 15000, 20000, 25000]);
    return [curve.name, ...curve.configuration.points.map(point => Number(point.consumption))];
  }), [
    ['P01', 19, 21, 23, 25, 27, 29], ['P02', 21, 23.4, 25.8, 28.2, 30.6, 33], ['P03', 23, 25.6, 28.2, 30.8, 33.4, 36],
    ['P04', 25, 28, 31, 34, 37, 40], ['P05', 27, 30, 33, 36, 39, 42],
  ]);
});
