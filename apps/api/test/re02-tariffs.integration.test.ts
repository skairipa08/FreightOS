import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { LiveDataService } from '../src/live-data/service';
import type { Config } from '../src/config';
import { Database } from '../src/database';
import type { KgmTariffEntryImport } from '../src/live-data/providers';

function makeEntry(overrides: Partial<KgmTariffEntryImport> = {}): KgmTariffEntryImport {
  return {
    sourceDocument: 're02-test-osmangazi.pdf',
    sourceUrl: 'https://www.kgm.gov.tr/test/re02-test-osmangazi.pdf',
    sourceLastModified: '2026-01-01T00:00:00Z',
    sourceSha256: 'a'.repeat(64),
    corridorCode: 'TR_B_OSMANGAZI_RE02_TEST',
    corridorName: 'RE02 Test Osmangazi Corridor',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'TEST_V1',
    entryPlaza: 'DİLOVASI',
    exitPlaza: 'ALTINOVA',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 1,
    vehicleClassLabel: 'Sınıf 1',
    amountTry: 995,
    taxBasis: 'INCLUSIVE',
    effectiveYear: 2026,
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    isBotConcession: true,
    bridgeIncludedMode: 'STANDALONE',
    includedBridgeCode: null,
    isFullCorridor: true,
    isUTurnPenalty: false,
    verificationLevel: 'OFFICIAL_PDF_PARSED',
    ...overrides,
  };
}

test('RE-02 PostgreSQL: concurrency, rollback, overlapping versions, idempotency, quarantine persistence', async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');

  const db = new PrismaClient() as unknown as Database;
  const fakeConfig = {
    liveDataSyncEnabled: false,
    liveDataSyncIntervalMinutes: 60,
    liveDataHttpTimeoutMs: 5000,
    liveDataMaxRetries: 1,
    kgmTariffsJsonPath: null,
  } as unknown as Config;
  const service = new LiveDataService(db, fakeConfig);

  const corridor = 'RE02 Test Osmangazi Corridor';
  const cleanup = async () => {
    await db.tollTariffRecord.deleteMany({ where: { corridorName: corridor } });
    await db.liveDataSyncRun.deleteMany({
      where: { providerId: 'KGM_TOLLS', sourceUrl: { contains: 're02-test-osmangazi' } },
    });
  };
  await cleanup();

  try {
    const baseMeta = {
      sourceUrl: 'https://www.kgm.gov.tr/test/re02-test-osmangazi.pdf',
      httpStatus: 200,
      sha256: 'a'.repeat(64),
      startedAt: new Date('2026-01-01T23:59:59Z'),
      finishedAt: new Date('2026-01-02T00:00:00Z'), // exact 24h boundary (LIVE)
      durationMs: 10,
      sourcePublishedAt: new Date('2026-01-01T00:00:00Z'),
      freshWindowHours: 24,
      licenseTag: 'OFFICIAL_PUBLIC',
      pdfCount: 1,
      pdfUrls: ['https://www.kgm.gov.tr/test/re02-test-osmangazi.pdf'],
    };

    // 1. Concurrent identical imports serialize cleanly via pg_advisory_xact_lock
    const [r1, r2] = await Promise.all([
      service.publishKgmTariffBatchAtomic({ ...baseMeta, entries: [makeEntry()] }),
      service.publishKgmTariffBatchAtomic({ ...baseMeta, entries: [makeEntry()] }),
    ]);
    assert.equal(r1.recordsPersisted + r2.recordsPersisted, 1);
    assert.equal(r1.duplicatesSkipped + r2.duplicatesSkipped, 1);

    // 2. Identical refresh is idempotent with accurate counters and LIVE/SUCCEEDED status
    const refresh = await service.publishKgmTariffBatchAtomic({ ...baseMeta, entries: [makeEntry()] });
    assert.equal(refresh.status, 'SUCCEEDED');
    assert.equal(refresh.freshness, 'LIVE');
    assert.equal(refresh.idempotentNoop, true);
    assert.equal(refresh.recordsPersisted, 0);
    assert.equal(refresh.duplicatesSkipped, 1);
    assert.equal(refresh.recordsRejected, 0);

    // 3. Cross-source delta is quarantined with complete persisted evidence; historical row untouched
    const conflict = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      entries: [makeEntry({
        operatorCode: 'EXTERNAL_COMPARE',
        sourceDocument: 'external.html',
        tariffVersion: 'EXT_V1',
        amountTry: 1170,
        effectiveFrom: '2026-07-01',
        sourceSha256: 'c'.repeat(64),
      })],
    });
    assert.equal(conflict.status, 'PARTIAL');
    assert.equal(conflict.recordsPersisted, 0);
    assert.equal(conflict.recordsRejected, 1);
    assert.equal(conflict.reconciliationConflictsCount, 1);
    const conflictRun = await db.liveDataSyncRun.findUnique({ where: { id: conflict.runId } });
    const meta = conflictRun?.metadata as Record<string, unknown>;
    assert.ok(Array.isArray(meta.quarantinedEntries) && meta.quarantinedEntries.length === 1);
    assert.ok(Array.isArray(meta.reconciliationConflicts) && meta.reconciliationConflicts.length === 1);

    // 4. Supersession preserves historical row and closes effectiveTo atomically
    const sup = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      entries: [makeEntry({
        tariffVersion: 'TEST_V2',
        amountTry: 1170,
        effectiveFrom: '2026-07-01',
        sourceSha256: 'b'.repeat(64),
      })],
    });
    assert.equal(sup.status, 'SUCCEEDED');
    assert.equal(sup.recordsPersisted, 1);
    assert.equal(sup.supersededCount, 1);
    const rows = await db.tollTariffRecord.findMany({
      where: { corridorName: corridor },
      orderBy: { tariffVersion: 'asc' },
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0]!.tariffVersion, 'TEST_V1');
    assert.equal(rows[0]!.effectiveTo?.toISOString().slice(0, 10), '2026-06-30');
    assert.equal(rows[1]!.tariffVersion, 'TEST_V2');
    assert.equal(rows[1]!.effectiveTo, null);

    // 5. Cache revision matches committed publication atomically (RE-AUD-13)
    const cacheRow = await db.liveDataCacheEntry.findUniqueOrThrow({
      where: { providerId_cacheKey: { providerId: 'KGM_TOLLS', cacheKey: 'catalog_latest' } },
    });
    assert.equal((cacheRow.payload as Record<string, unknown>).syncRunId, sup.runId);

    // 6. Exact freshness boundary (+1s exceeds 24h) is STALE and NEVER overwrites active cache (RE-AUD-14/17)
    const staleRes = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      finishedAt: new Date('2026-01-02T00:00:01Z'), // 24h + 1s
      sourcePublishedAt: new Date('2026-01-01T00:00:00Z'),
      entries: [makeEntry({
        tariffVersion: 'TEST_V2',
        amountTry: 1170,
        effectiveFrom: '2026-07-01',
        sourceSha256: 'b'.repeat(64),
      })],
    });
    assert.equal(staleRes.freshness, 'STALE');
    assert.equal(staleRes.status, 'PARTIAL');
    const cacheAfterStale = await db.liveDataCacheEntry.findUniqueOrThrow({
      where: { providerId_cacheKey: { providerId: 'KGM_TOLLS', cacheKey: 'catalog_latest' } },
    });
    assert.equal((cacheAfterStale.payload as Record<string, unknown>).syncRunId, sup.runId);

    // 7. Unverified revision cannot supersede trusted historical row (RE-AUD-15/18)
    const unverifiedSup = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      entries: [makeEntry({
        tariffVersion: 'TEST_V3_UNVERIFIED',
        amountTry: 1250,
        effectiveFrom: '2026-09-01',
        verificationLevel: 'NEEDS_REVIEW',
        sourceSha256: 'f'.repeat(64),
      })],
    });
    assert.equal(unverifiedSup.recordsPersisted, 0);
    assert.equal(unverifiedSup.supersededCount, 0);
    assert.equal(unverifiedSup.recordsRejected, 1);
    const v2StillOpen = await db.tollTariffRecord.findFirstOrThrow({
      where: { corridorName: corridor, tariffVersion: 'TEST_V2' },
    });
    assert.equal(v2StillOpen.effectiveTo, null);

    // 7b. Stale or unverified revision on a brand-new corridor MUST NOT activate or update active cache
    const newCorridorName = 'RE02 Test New Unverified Corridor';
    await db.tollTariffRecord.deleteMany({ where: { corridorName: newCorridorName } });
    const staleNewCorridor = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      finishedAt: new Date('2026-01-02T00:00:01Z'), // 24h + 1s (stale)
      sourcePublishedAt: new Date('2026-01-01T00:00:00Z'),
      entries: [makeEntry({
        corridorCode: 'TR_NEW_CORRIDOR_RE02_TEST',
        corridorName: newCorridorName,
        tariffVersion: 'NEW_STALE_V1',
        amountTry: 400,
        effectiveFrom: '2026-01-01',
        sourceSha256: '1'.repeat(64),
      })],
    });
    assert.equal(staleNewCorridor.recordsPersisted, 0);
    assert.equal(staleNewCorridor.recordsRejected, 1);
    assert.equal(staleNewCorridor.freshness, 'STALE');
    assert.equal(await db.tollTariffRecord.count({ where: { corridorName: newCorridorName } }), 0);

    const unverifiedNewCorridor = await service.publishKgmTariffBatchAtomic({
      ...baseMeta,
      entries: [makeEntry({
        corridorCode: 'TR_NEW_CORRIDOR_RE02_TEST',
        corridorName: newCorridorName,
        tariffVersion: 'NEW_UNVER_V1',
        amountTry: 400,
        effectiveFrom: '2026-01-01',
        verificationLevel: 'NEEDS_REVIEW',
        sourceSha256: '2'.repeat(64),
      })],
    });
    assert.equal(unverifiedNewCorridor.recordsPersisted, 0);
    assert.equal(unverifiedNewCorridor.recordsRejected, 1);
    assert.equal(await db.tollTariffRecord.count({ where: { corridorName: newCorridorName } }), 0);
    const cacheStillSup = await db.liveDataCacheEntry.findUniqueOrThrow({
      where: { providerId_cacheKey: { providerId: 'KGM_TOLLS', cacheKey: 'catalog_latest' } },
    });
    assert.equal((cacheStillSup.payload as Record<string, unknown>).syncRunId, sup.runId);

    // 8. Rollback safety: if insert fails, historical row is NOT modified
    const beforeV2 = await db.tollTariffRecord.findFirstOrThrow({
      where: { corridorName: corridor, tariffVersion: 'TEST_V2' },
    });
    await assert.rejects(() =>
      service.publishKgmTariffBatchAtomic({
        ...baseMeta,
        entries: [makeEntry({
          tariffVersion: 'TEST_V3_TOO_LONG_'.repeat(5), // exceeds VarChar(40)
          amountTry: 1300,
          effectiveFrom: '2026-10-01',
          sourceSha256: 'd'.repeat(64),
        })],
      }),
    );
    const afterV2 = await db.tollTariffRecord.findUniqueOrThrow({ where: { id: beforeV2.id } });
    assert.equal(afterV2.effectiveTo, null);
  } finally {
    await cleanup();
    await db.$disconnect();
  }
});

test('Wave 1 · PostgreSQL + HTTP: 2027 atomic pre-2027 closure, >500 tolls query, effectiveDate/tariffVersion filter, 400 invalid date & /routing/tariffs/tr INGESTED', async (t) => {
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3192';
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const liveData = app.get(LiveDataService);
  const server = supertest(app.getHttpServer());

  const suf = randomUUID().slice(0, 8);
  const corridor = `Wave1 Test Anadolu ${suf}`;
  const corridorCode = `TR_O4_W1_${suf.toUpperCase()}`;
  const orgId = randomUUID();
  const userId = randomUUID();
  const email = `w1-tariffs-${suf}@example.test`;
  const password = process.env.DEV_SEED_PASSWORD ?? 'Wave1TestPassword!2027';

  // Preserve any pre-existing open pre-2027 KGM_TOLLS rows outside this test corridor
  const preExistingOpen = await db.tollTariffRecord.findMany({
    where: {
      provider: 'KGM_TOLLS',
      corridorName: { not: corridor },
      effectiveFrom: { lt: new Date('2027-01-01T00:00:00Z') },
      effectiveTo: null,
    },
    select: { id: true },
  });

  t.after(async () => {
    try {
      await db.tollTariffRecord.deleteMany({ where: { corridorName: corridor } });
      await db.liveDataSyncRun.deleteMany({
        where: { providerId: 'KGM_TOLLS', sourceUrl: { contains: `wave1-re02-${suf}` } },
      });
      if (preExistingOpen.length > 0) {
        await db.tollTariffRecord.updateMany({
          where: { id: { in: preExistingOpen.map((r) => r.id) } },
          data: { effectiveTo: null },
        });
      }
      await db.auditLog.deleteMany({ where: { organizationId: orgId } });
      await db.billingUsage.deleteMany({ where: { organizationId: orgId } });
      await db.serviceMeterEvent.deleteMany({ where: { organizationId: orgId } });
      await db.session.deleteMany({ where: { userId } });
      await db.organizationMembership.deleteMany({ where: { organizationId: orgId } });
      await db.organization.deleteMany({ where: { id: orgId } });
      await db.user.deleteMany({ where: { id: userId } });
    } finally {
      await app.close();
    }
  });

  const passwordHash = await hashPassword(password);
  await db.user.create({
    data: { id: userId, email, passwordHash, firstName: 'Wave1', lastName: 'Tester', emailVerifiedAt: new Date() },
  });
  await db.organization.create({
    data: { id: orgId, name: `Wave1 Org ${suf}`, currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
  });
  await db.organizationMembership.create({
    data: { userId, organizationId: orgId, role: 'OWNER' },
  });

  const loginRes = await server
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .send({ email, password })
    .expect(200);
  const cookie = (loginRes.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  const headers = { Origin: origin, Cookie: cookie, 'X-Organization-Id': orgId };

  const baseMeta = {
    sourceUrl: `https://www.kgm.gov.tr/test/wave1-re02-${suf}.pdf`,
    httpStatus: 200,
    sha256: '1'.repeat(64),
    startedAt: new Date('2026-12-31T23:55:00Z'),
    finishedAt: new Date('2027-01-01T00:00:00Z'),
    durationMs: 12,
    sourcePublishedAt: new Date('2026-12-31T20:00:00Z'),
    freshWindowHours: 24,
    licenseTag: 'OFFICIAL_PUBLIC',
    pdfCount: 1,
    pdfUrls: [`https://www.kgm.gov.tr/test/wave1-re02-${suf}.pdf`],
  };

  // 1. Seed 2026 open rows including a renamed/removed plaza NOT present in 2027 batch
  const pub2026 = await liveData.publishKgmTariffBatchAtomic({
    ...baseMeta,
    entries: [
      makeEntry({
        sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
        corridorCode,
        corridorName: corridor,
        operatorCode: 'KGM',
        tariffVersion: 'KGM_2026_01',
        entryPlaza: 'GEBZE',
        exitPlaza: 'KÖRFEZ',
        vehicleClass: 4,
        amountTry: 550,
        effectiveYear: 2026,
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        isBotConcession: false,
        sourceSha256: '1'.repeat(64),
      }),
      makeEntry({
        sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf',
        corridorCode,
        corridorName: corridor,
        operatorCode: 'KMO_ANADOLU',
        tariffVersion: 'BOT_2026_07',
        entryPlaza: 'ESKİ MERMECİLER',
        exitPlaza: 'AKYAZI',
        vehicleClass: 4,
        amountTry: 640,
        effectiveYear: 2026,
        effectiveFrom: '2026-07-01',
        effectiveTo: null,
        isBotConcession: true,
        sourceSha256: '3'.repeat(64),
      }),
    ],
  });
  assert.equal(pub2026.status, 'SUCCEEDED');
  assert.equal(pub2026.recordsPersisted, 2);

  // 2. Publish 2027 batch with 520 entries (> 500 to verify no silent truncation) without ESKİ MERMECİLER
  const entries2027: KgmTariffEntryImport[] = Array.from({ length: 520 }, (_, idx) => {
    const cls = ((idx % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
    const pairIdx = Math.floor(idx / 6);
    return makeEntry({
      sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
      corridorCode,
      corridorName: corridor,
      operatorCode: 'KGM',
      tariffVersion: 'KGM_2027_01',
      entryPlaza: pairIdx === 0 ? 'GEBZE' : `GİRİŞ-${pairIdx}`,
      exitPlaza: pairIdx === 0 ? 'KÖRFEZ' : `ÇIKIŞ-${pairIdx}`,
      vehicleClass: cls,
      vehicleClassLabel: `${cls}. Sınıf`,
      amountTry: 100 + cls * 50 + pairIdx,
      effectiveYear: 2027,
      effectiveFrom: '2027-01-01',
      effectiveTo: null,
      isBotConcession: false,
      sourceSha256: '2'.repeat(64),
    });
  });

  const pub2027 = await liveData.publishKgmTariffBatchAtomic({
    ...baseMeta,
    sha256: '2'.repeat(64),
    entries: entries2027,
  });
  assert.equal(pub2027.status, 'SUCCEEDED');
  assert.equal(pub2027.recordsPersisted, 520);

  // 3. Both open pre-2027 rows (including renamed/removed plaza) MUST now be closed at 2026-12-31
  const closed2026Rows = await db.tollTariffRecord.findMany({
    where: { corridorName: corridor, effectiveFrom: { lt: new Date('2027-01-01T00:00:00Z') } },
    orderBy: { entryPlaza: 'asc' },
  });
  assert.equal(closed2026Rows.length, 2);
  for (const r of closed2026Rows) {
    assert.equal(r.effectiveTo?.toISOString().slice(0, 10), '2026-12-31');
  }

  // 4. HTTP GET /api/v1/live-data/tolls filtering & >500 non-truncation & 400 invalid date
  const res2026 = await server
    .get('/api/v1/live-data/tolls')
    .query({ corridor, effectiveDate: '2026-12-31' })
    .set(headers)
    .expect(200);
  assert.equal(res2026.body.length, 2);
  assert.ok(res2026.body.every((r: { effectiveTo: string | null }) => r.effectiveTo === '2026-12-31'));

  const res2027 = await server
    .get('/api/v1/live-data/tolls')
    .query({ corridor, effectiveDate: '2027-01-01' })
    .set(headers)
    .expect(200);
  assert.equal(res2027.body.length, 520);
  assert.ok(res2027.body.every((r: { tariffVersion: string; effectiveTo: string | null }) => r.tariffVersion === 'KGM_2027_01' && r.effectiveTo === null));

  const resVersion = await server
    .get('/api/v1/live-data/tolls')
    .query({ corridor, tariffVersion: 'BOT_2026_07' })
    .set(headers)
    .expect(200);
  assert.equal(resVersion.body.length, 1);
  assert.equal(resVersion.body[0].entryPlaza, 'ESKİ MERMECİLER');

  const badDateRes = await server
    .get('/api/v1/live-data/tolls')
    .query({ effectiveDate: '2026-02-31' })
    .set(headers)
    .expect(400);
  assert.equal(badDateRes.body.code, 'INVALID_REQUEST');

  // 5. HTTP GET /api/v1/routing/tariffs/tr reports published2027Status === 'INGESTED'
  const trTariffs = await server
    .get('/api/v1/routing/tariffs/tr')
    .query({ date: '2027-01-01' })
    .set(headers)
    .expect(200);
  assert.equal(trTariffs.body.published2027Status, 'INGESTED');
  assert.equal(trTariffs.body.validity2027OnDate, 'VALID');
  assert.equal(trTariffs.body.validityOnDate, 'EXPIRED_AFTER_CHECKED_UNTIL');
  assert.equal(trTariffs.body.sources2027.length, 20);
});
