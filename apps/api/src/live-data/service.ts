import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type {
  LiveDataFreshness,
  LiveDataProviderHealth,
  LiveDataProviderId,
  LiveDataReferenceBundle,
  LiveDataSnapshot,
  ManualFuelImportRequest,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import {
  computeFreshnessAtReadTime,
  deterministicMedianPrice,
  evaluateBorderWaitImpact,
  evaluateRouteRestAndParkingStops,
  rankVerifiedRefuelStops,
  reconcileAndValidateTariffImportBatch,
  selectEpdkProvinceBatch,
} from '@freightos/routing';
import { CONFIG, type Config } from '../config';
import { Database } from '../database';
import { istanbulDate } from '../istanbul-time';
import { resolveConfiguredUnitCost } from '../unit-economics';
import { evaluateProviderFreshness, LIVE_DATA_PROVIDER_POLICIES } from './freshness';
import { ResilientHttpClient, sanitizeErrorMessage, sha256Hex } from './http-client';
import {
  fetchEpdkLpgPrices,
  fetchEpdkPetrolPrices,
  fetchGeofabrikTurkeySnapshot,
  fetchKgmTariffCatalog,
  fetchOpenMeteoCorridorSnapshots,
  fetchTcmbFxRates,
  fetchValhallaReleaseSnapshot,
  isValidFuelUnitForCategory,
  type KgmTariffEntryImport,
} from './providers';
import {
  fetchIbbTrafficObservations,
  fetchKgmRoadClosures,
  fetchMetNorwayCorridorForecasts,
} from './traffic-weather-providers';

const ALL_SYNCABLE_PROVIDERS: LiveDataProviderId[] = [
  'TCMB_FX',
  'EPDK_FUEL_LPG',
  'EPDK_FUEL_PETROL',
  'KGM_TOLLS',
  'GEOFABRIK_OSM',
  'VALHALLA_ROUTING',
  'IBB_OPEN_DATA',
  'KGM_ROAD_CLOSURES',
  'MET_NORWAY',
  'OPEN_METEO',
];

const ADVISORY_LOCK_KEY = 'freightos:ld01:live-data-sync';

export interface SyncRunSummary {
  providerId: LiveDataProviderId;
  status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  freshness: LiveDataFreshness;
  recordsFetched: number;
  recordsPersisted: number;
  recordsRejected: number;
  durationMs: number;
  errorCode: string | null;
  errorMessage: string | null;
}

@Injectable()
export class LiveDataService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveDataService.name);
  private readonly http = new ResilientHttpClient();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  onModuleInit(): void {
    if (!this.config.liveData.schedulerEnabled) {
      return;
    }
    const intervalMs = this.config.liveData.syncIntervalMinutes * 60_000;
    this.logger.log(`LD-01 scheduler enabled: interval=${this.config.liveData.syncIntervalMinutes}m`);
    this.timer = setInterval(() => {
      void this.syncAll().catch((err) => {
        this.logger.warn(`Scheduled live-data sync failed: ${sanitizeErrorMessage(err)}`);
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async upsertCache(params: {
    providerId: LiveDataProviderId;
    cacheKey: string;
    payload: unknown;
    licenseTag: string;
    sourcePublishedAt: Date | null;
    freshHours: number;
    staleHours: number;
  }): Promise<void> {
    const now = new Date();
    const serialized = JSON.stringify(params.payload);
    const expiresAt = new Date(now.getTime() + params.freshHours * 3_600_000);
    const staleUntil = new Date(now.getTime() + params.staleHours * 3_600_000);
    await this.db.liveDataCacheEntry.upsert({
      where: {
        providerId_cacheKey: {
          providerId: params.providerId,
          cacheKey: params.cacheKey,
        },
      },
      create: {
        providerId: params.providerId,
        cacheKey: params.cacheKey,
        payloadSha256: sha256Hex(serialized),
        payload: params.payload as Prisma.InputJsonValue,
        licenseTag: params.licenseTag,
        sourcePublishedAt: params.sourcePublishedAt,
        fetchedAt: now,
        expiresAt,
        staleUntil,
      },
      update: {
        payloadSha256: sha256Hex(serialized),
        payload: params.payload as Prisma.InputJsonValue,
        licenseTag: params.licenseTag,
        sourcePublishedAt: params.sourcePublishedAt,
        fetchedAt: now,
        expiresAt,
        staleUntil,
      },
    });
  }

  /**
   * RE-02 atomic KGM tariff publisher:
   * - Serializes concurrent importers with a transaction-scoped advisory lock (`pg_advisory_xact_lock`).
   * - Reads existing rows INSIDE the transaction to avoid TOCTOU races.
   * - Inserts new tariff rows FIRST without silent `skipDuplicates` and asserts exact insert count.
   * - Supersedes historical open `effectiveTo` rows ONLY AFTER replacement inserts succeed.
   * - Preserves full quarantine evidence & makes identical refreshes idempotent.
   */
  async publishKgmTariffBatchAtomic(params: {
    sourceUrl: string;
    httpStatus: number;
    sha256: string;
    startedAt: Date;
    finishedAt: Date;
    durationMs: number;
    sourcePublishedAt: Date | null;
    freshWindowHours: number;
    licenseTag: string;
    pdfCount: number;
    pdfUrls: string[];
    entries: KgmTariffEntryImport[];
    schemaRejectedCount?: number;
    schemaRejectedSamples?: Array<{ index: number; reason: string; detail: string }>;
  }): Promise<{
    runId: string;
    status: 'SUCCEEDED' | 'PARTIAL';
    freshness: LiveDataFreshness;
    recordsFetched: number;
    recordsPersisted: number;
    recordsRejected: number;
    supersededCount: number;
    duplicatesSkipped: number;
    reconciliationConflictsCount: number;
    idempotentNoop: boolean;
    errorCode: string | null;
    errorMessage: string | null;
  }> {
    const schemaRejectedCount = params.schemaRejectedCount ?? 0;
    const schemaRejectedSamples = params.schemaRejectedSamples ?? [];

    const normalizedIncoming = params.entries.map((e) => ({
      ...e,
      corridorCode: e.corridorCode || '',
      operatorCode: e.operatorCode || 'KGM',
      tariffVersion: e.tariffVersion || '',
      direction: e.direction || 'BIDIRECTIONAL',
      taxBasis: e.taxBasis || 'INCLUSIVE',
      effectiveFrom: e.effectiveFrom ?? null,
      effectiveTo: e.effectiveTo ?? null,
    }));

    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('freightos:kgm-toll-tariff-publish'))`;

      const touchedCorridors = Array.from(new Set(normalizedIncoming.map((e) => e.corridorName)));
      const existingDbRows = await tx.tollTariffRecord.findMany({
        where: { provider: 'KGM_TOLLS', corridorName: { in: touchedCorridors } },
      });
      const existingMapped = existingDbRows.map((r) => ({
        id: r.id,
        corridorCode: r.corridorCode,
        corridorName: r.corridorName,
        operatorCode: r.operatorCode,
        tariffVersion: r.tariffVersion,
        entryPlaza: r.entryPlaza,
        exitPlaza: r.exitPlaza,
        direction: r.direction,
        vehicleClass: r.vehicleClass,
        amountTry: Number(r.amountTry.toFixed(2)),
        taxBasis: r.taxBasis,
        effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().slice(0, 10) : null,
        effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().slice(0, 10) : null,
        bridgeIncludedMode: r.bridgeIncludedMode,
        includedBridgeCode: r.includedBridgeCode,
        isUTurnPenalty: r.isUTurnPenalty,
        isFullCorridor: r.isFullCorridor,
        sourceDocument: r.sourceDocument,
        sourceSha256: r.sourceSha256,
      }));

      const batch = reconcileAndValidateTariffImportBatch({
        existing: existingMapped,
        incoming: normalizedIncoming,
      });

      // RE-AUD-10/15/18: Separate retrieval freshness from tariff validity.
      // Never mark stale/unverified revisions LIVE, and never allow them to supersede trusted tariffs.
      const sourceAgeMs = params.sourcePublishedAt
        ? params.finishedAt.getTime() - params.sourcePublishedAt.getTime()
        : Number.POSITIVE_INFINITY;
      const isSourceFresh = Number.isFinite(sourceAgeMs) && sourceAgeMs >= 0 && sourceAgeMs <= params.freshWindowHours * 3_600_000;
      const hasUnverifiedEntry = batch.toPublish.some(e => e.verificationLevel === 'NEEDS_REVIEW');

      const blockedActivation = (!isSourceFresh || hasUnverifiedEntry) && batch.toPublish.length > 0;
      const effectiveToPublish = blockedActivation ? [] : batch.toPublish;
      const effectiveToSupersede = blockedActivation ? [] : batch.toSupersede;
      const extraQuarantined = blockedActivation
        ? batch.toPublish.map(row => ({
            row,
            reason: batch.toSupersede.length > 0
              ? 'UNVERIFIED_OR_STALE_REVISION_CANNOT_SUPERSEDE'
              : 'UNVERIFIED_OR_STALE_REVISION_CANNOT_ACTIVATE',
            detail: !isSourceFresh
              ? 'Stale source revision cannot activate or supersede trusted tariffs'
              : 'NEEDS_REVIEW tariff cannot activate or supersede trusted tariffs',
          }))
        : [];

      const publishedCount = effectiveToPublish.length;
      const quarantinedCount = schemaRejectedCount + batch.quarantined.length + extraQuarantined.length;
      const supersededCount = effectiveToSupersede.length;
      const duplicatesSkipped = batch.duplicatesSkipped;
      const reconciliationConflictsCount = batch.reconciliationConflicts.length;
      const idempotentNoop =
        publishedCount === 0
        && quarantinedCount === 0
        && reconciliationConflictsCount === 0
        && duplicatesSkipped > 0;

      const status: 'SUCCEEDED' | 'PARTIAL' =
        quarantinedCount === 0
        && reconciliationConflictsCount === 0
        && (publishedCount > 0 || idempotentNoop)
        && isSourceFresh
        && !hasUnverifiedEntry
          ? 'SUCCEEDED'
          : 'PARTIAL';
      const freshness: LiveDataFreshness =
        !isSourceFresh && params.sourcePublishedAt !== null
          ? 'STALE'
          : status === 'SUCCEEDED'
            ? 'LIVE'
            : 'PARTIAL';

      const quarantinedEvidence = [
        ...schemaRejectedSamples.map((s) => ({
          reason: s.reason,
          detail: s.detail,
          index: s.index,
        })),
        ...[...batch.quarantined, ...extraQuarantined].map((q) => ({
          reason: q.reason,
          detail: q.detail,
          corridorCode: q.row.corridorCode,
          corridorName: q.row.corridorName,
          operatorCode: q.row.operatorCode,
          tariffVersion: q.row.tariffVersion,
          entryPlaza: q.row.entryPlaza,
          exitPlaza: q.row.exitPlaza,
          direction: q.row.direction,
          vehicleClass: q.row.vehicleClass,
          amountTry: q.row.amountTry,
          effectiveFrom: q.row.effectiveFrom,
          effectiveTo: q.row.effectiveTo ?? null,
          sourceDocument: q.row.sourceDocument,
          sourceSha256: q.row.sourceSha256,
        })),
      ];

      const errorCode =
        reconciliationConflictsCount > 0
          ? 'TARIFF_RECONCILIATION_CONFLICT'
          : quarantinedCount > 0
            ? 'TARIFF_ROWS_QUARANTINED'
            : null;
      const errorMessage =
        reconciliationConflictsCount > 0
          ? `${reconciliationConflictsCount} unresolved tariff delta(s) quarantined; prior versions retained.`
          : quarantinedCount > 0
            ? `${quarantinedCount} invalid or conflicting tariff row(s) quarantined.`
            : null;

      const createdRun = await tx.liveDataSyncRun.create({
        data: {
          providerId: 'KGM_TOLLS',
          sourceUrl: params.sourceUrl,
          status,
          freshnessStatus: freshness,
          httpStatus: params.httpStatus,
          startedAt: params.startedAt,
          finishedAt: params.finishedAt,
          durationMs: params.durationMs,
          recordsFetched: params.entries.length + schemaRejectedCount,
          recordsPersisted: publishedCount,
          recordsRejected: quarantinedCount,
          checksumSha256: params.sha256,
          sourcePublishedAt: params.sourcePublishedAt,
          validUntil: new Date(params.finishedAt.getTime() + params.freshWindowHours * 3_600_000),
          licenseTag: params.licenseTag,
          errorCode,
          errorMessage,
          metadata: {
            pdfCount: params.pdfCount,
            pdfUrls: params.pdfUrls,
            publishedCount,
            supersededCount,
            duplicatesSkipped,
            quarantinedCount,
            idempotentNoop,
            reconciliationConflictsCount,
            reconciliationConflicts: batch.reconciliationConflicts as unknown as Prisma.InputJsonValue,
            quarantinedEntries: quarantinedEvidence as unknown as Prisma.InputJsonValue,
          },
        },
      });

      // Insert replacement rows FIRST without silent skipDuplicates.
      // If any insert fails or drops, the entire transaction rolls back and NO historical row is touched.
      const CHUNK = 500;
      let totalInserted = 0;
      for (let i = 0; i < effectiveToPublish.length; i += CHUNK) {
        const slice = effectiveToPublish.slice(i, i + CHUNK);
        const res = await tx.tollTariffRecord.createMany({
          data: slice.map((e) => ({
            provider: 'KGM_TOLLS',
            sourceDocument: e.sourceDocument,
            sourceUrl: e.sourceUrl,
            sourceLastModified: e.sourceLastModified ? new Date(e.sourceLastModified) : null,
            sourceSha256: e.sourceSha256,
            corridorCode: e.corridorCode,
            corridorName: e.corridorName,
            operatorCode: e.operatorCode,
            tariffVersion: e.tariffVersion,
            entryPlaza: e.entryPlaza,
            exitPlaza: e.exitPlaza,
            direction: e.direction,
            vehicleClass: e.vehicleClass,
            vehicleClassLabel: e.vehicleClassLabel,
            amountTry: e.amountTry.toFixed(2),
            currency: 'TRY',
            taxBasis: e.taxBasis,
            effectiveYear: e.effectiveYear,
            effectiveFrom: e.effectiveFrom ? new Date(`${e.effectiveFrom}T00:00:00Z`) : null,
            effectiveTo: e.effectiveTo ? new Date(`${e.effectiveTo}T00:00:00Z`) : null,
            isBotConcession: e.isBotConcession,
            bridgeIncludedMode: e.bridgeIncludedMode || 'STANDALONE',
            includedBridgeCode: e.includedBridgeCode ?? null,
            isFullCorridor: Boolean(e.isFullCorridor),
            isUTurnPenalty: Boolean(e.isUTurnPenalty),
            verificationLevel: e.verificationLevel,
            fetchedAt: params.finishedAt,
            syncRunId: createdRun.id,
          })),
        });
        totalInserted += res.count;
      }

      if (totalInserted !== effectiveToPublish.length) {
        throw new Error(`TARIFF_ATOMIC_INSERT_MISMATCH:${totalInserted}/${effectiveToPublish.length}`);
      }

      // Only supersede historical open effectiveTo rows AFTER replacement persistence succeeded.
      for (const sup of effectiveToSupersede) {
        await tx.tollTariffRecord.update({
          where: { id: sup.existingId },
          data: { effectiveTo: new Date(`${sup.newEffectiveTo}T00:00:00Z`) },
        });
      }

      // When 2027 rows are cleanly published (or idempotently verified), atomically close any remaining
      // open pre-2027 KGM_TOLLS rows (e.g. renamed plazas or cross-corridor 2026 entries) at 2026-12-31.
      const hasPublished2027Rows = effectiveToPublish.some(
        (e) => typeof e.effectiveFrom === 'string' && e.effectiveFrom >= '2027-01-01',
      );
      const hasClean2027Batch =
        hasPublished2027Rows
        || (status === 'SUCCEEDED'
          && idempotentNoop
          && normalizedIncoming.some((e) => typeof e.effectiveFrom === 'string' && e.effectiveFrom >= '2027-01-01'));
      if (hasClean2027Batch) {
        await tx.tollTariffRecord.updateMany({
          where: {
            provider: 'KGM_TOLLS',
            effectiveFrom: { lt: new Date('2027-01-01T00:00:00Z') },
            effectiveTo: null,
          },
          data: { effectiveTo: new Date('2026-12-31T00:00:00Z') },
        });
      }

      // RE-AUD-13/17: Only advance active catalog_latest cache revision when rows were published or cleanly verified idempotent.
      if (publishedCount > 0 || (status === 'SUCCEEDED' && idempotentNoop)) {
        const cachePayload = {
          pdfCount: params.pdfCount,
          importedEntries: publishedCount,
          supersededCount,
          duplicatesSkipped,
          quarantinedCount,
          reconciliationConflictsCount,
          syncRunId: createdRun.id,
        };
        const serializedCache = JSON.stringify(cachePayload);
        const cacheExpiresAt = new Date(params.finishedAt.getTime() + params.freshWindowHours * 3_600_000);
        const cacheStaleUntil = new Date(params.finishedAt.getTime() + params.freshWindowHours * 7 * 3_600_000);
        await tx.liveDataCacheEntry.upsert({
          where: {
            providerId_cacheKey: {
              providerId: 'KGM_TOLLS',
              cacheKey: 'catalog_latest',
            },
          },
          create: {
            providerId: 'KGM_TOLLS',
            cacheKey: 'catalog_latest',
            payloadSha256: sha256Hex(serializedCache),
            payload: cachePayload as Prisma.InputJsonValue,
            licenseTag: params.licenseTag,
            sourcePublishedAt: params.sourcePublishedAt,
            fetchedAt: params.finishedAt,
            expiresAt: cacheExpiresAt,
            staleUntil: cacheStaleUntil,
          },
          update: {
            payloadSha256: sha256Hex(serializedCache),
            payload: cachePayload as Prisma.InputJsonValue,
            licenseTag: params.licenseTag,
            sourcePublishedAt: params.sourcePublishedAt,
            fetchedAt: params.finishedAt,
            expiresAt: cacheExpiresAt,
            staleUntil: cacheStaleUntil,
          },
        });
      }

      return {
        runId: createdRun.id,
        status,
        freshness,
        recordsFetched: params.entries.length + schemaRejectedCount,
        recordsPersisted: publishedCount,
        recordsRejected: quarantinedCount,
        supersededCount,
        duplicatesSkipped,
        reconciliationConflictsCount,
        idempotentNoop,
        errorCode,
        errorMessage,
      };
    });
  }

  async syncAll(providers: LiveDataProviderId[] = ALL_SYNCABLE_PROVIDERS): Promise<SyncRunSummary[]> {
    if (this.running) {
      return providers.map((providerId) => ({
        providerId,
        status: 'SKIPPED',
        freshness: 'DEGRADED',
        recordsFetched: 0,
        recordsPersisted: 0,
        recordsRejected: 0,
        durationMs: 0,
        errorCode: 'SYNC_ALREADY_RUNNING',
        errorMessage: 'Another live-data sync cycle is currently active in this process.',
      }));
    }

    this.running = true;
    const results: SyncRunSummary[] = [];
    try {
      // Acquire a non-blocking session-level check per provider run via transactional advisory lock guard.
      for (const providerId of providers) {
        const res = await this.syncProvider(providerId);
        results.push(res);
      }
      return results;
    } finally {
      this.running = false;
    }
  }

  async syncProvider(providerId: LiveDataProviderId): Promise<SyncRunSummary> {
    const policy = LIVE_DATA_PROVIDER_POLICIES[providerId];
    const startedAt = new Date();
    const { httpTimeoutMs, maxRetries, epdkProvinces, kgmTariffsJsonPath, allowNonCommercialDev } = this.config.liveData;

    const unitCostWeather = resolveConfiguredUnitCost(this.config.providerUnitCosts, 'weather');
    const unitCostRouting = resolveConfiguredUnitCost(this.config.providerUnitCosts, 'routing');

    const recordRun = async (input: {
      status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
      freshnessStatus: LiveDataFreshness;
      sourceUrl?: string;
      httpStatus?: number | null;
      durationMs?: number;
      recordsFetched?: number;
      recordsPersisted?: number;
      recordsRejected?: number;
      checksumSha256?: string | null;
      sourcePublishedAt?: Date | null;
      isNonCommercialDev?: boolean;
      errorCode?: string | null;
      errorMessage?: string | null;
      estimatedCostMinor?: number | null;
      costCurrency?: string | null;
      metadata?: Record<string, unknown>;
    }): Promise<SyncRunSummary> => {
      const finishedAt = new Date();
      const durationMs = input.durationMs ?? Math.max(0, finishedAt.getTime() - startedAt.getTime());
      const validUntil = input.sourcePublishedAt
        ? new Date(input.sourcePublishedAt.getTime() + policy.freshWindowHours * 3_600_000)
        : input.status === 'SUCCEEDED'
          ? new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000)
          : null;

      await this.db.liveDataSyncRun.create({
        data: {
          providerId,
          sourceUrl: input.sourceUrl ?? policy.sourceUrl,
          status: input.status,
          freshnessStatus: input.freshnessStatus,
          httpStatus: input.httpStatus ?? null,
          startedAt,
          finishedAt,
          durationMs,
          recordsFetched: input.recordsFetched ?? 0,
          recordsPersisted: input.recordsPersisted ?? 0,
          recordsRejected: input.recordsRejected ?? 0,
          checksumSha256: input.checksumSha256 ?? null,
          sourcePublishedAt: input.sourcePublishedAt ?? null,
          validUntil,
          licenseTag: policy.licenseTag,
          isNonCommercialDev: input.isNonCommercialDev ?? false,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          estimatedCostMinor: input.estimatedCostMinor ?? null,
          costCurrency: input.costCurrency ?? null,
          metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
        },
      });

      return {
        providerId,
        status: input.status,
        freshness: input.freshnessStatus,
        recordsFetched: input.recordsFetched ?? 0,
        recordsPersisted: input.recordsPersisted ?? 0,
        recordsRejected: input.recordsRejected ?? 0,
        durationMs,
        errorCode: input.errorCode ?? null,
        errorMessage: input.errorMessage ?? null,
      };
    };

    try {
      // Short advisory lock check so concurrent pods do not double-ingest the same provider.
      const lockCheck = await this.db.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_lock(hashtext(${`${ADVISORY_LOCK_KEY}:${providerId}`})) AS locked
      `;
      if (!lockCheck[0]?.locked) {
        return {
          providerId,
          status: 'SKIPPED',
          freshness: 'DEGRADED',
          recordsFetched: 0,
          recordsPersisted: 0,
          recordsRejected: 0,
          durationMs: 0,
          errorCode: 'LOCKED_BY_OTHER_INSTANCE',
          errorMessage: 'Another instance holds the ingestion lock for this provider.',
        };
      }
      try {
        if (providerId === 'TCMB_FX') {
          const data = await fetchTcmbFxRates(this.http, httpTimeoutMs, maxRetries);
          const finishedAt = new Date();
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: data.rejected > 0 ? 'PARTIAL' : 'SUCCEEDED',
              freshnessStatus: data.rejected > 0 ? 'PARTIAL' : 'LIVE',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.rates.length + data.rejected,
              recordsPersisted: data.rates.length,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.sourcePublishedAt,
              validUntil: new Date(data.sourcePublishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
              estimatedCostMinor: null,
              costCurrency: null,
              metadata: { bulletinNo: data.bulletinNo, rateDate: data.rateDate },
            },
          });
          for (const r of data.rates) {
            const rateDateObj = new Date(`${r.rateDate}T00:00:00Z`);
            await this.db.fxRateRecord.upsert({
              where: {
                provider_rateDate_currencyCode: {
                  provider: 'TCMB_FX',
                  rateDate: rateDateObj,
                  currencyCode: r.currencyCode,
                },
              },
              create: {
                provider: 'TCMB_FX',
                bulletinNo: r.bulletinNo,
                rateDate: rateDateObj,
                currencyCode: r.currencyCode,
                quoteCurrency: 'TRY',
                unit: r.unit,
                forexBuying: r.forexBuying,
                forexSelling: r.forexSelling,
                banknoteBuying: r.banknoteBuying,
                banknoteSelling: r.banknoteSelling,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                bulletinNo: r.bulletinNo,
                unit: r.unit,
                forexBuying: r.forexBuying,
                forexSelling: r.forexSelling,
                banknoteBuying: r.banknoteBuying,
                banknoteSelling: r.banknoteSelling,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          await this.upsertCache({
            providerId,
            cacheKey: 'latest',
            payload: { bulletinNo: data.bulletinNo, rateDate: data.rateDate, count: data.rates.length },
            licenseTag: policy.licenseTag,
            sourcePublishedAt: data.sourcePublishedAt,
            freshHours: policy.freshWindowHours,
            staleHours: policy.staleWindowHours,
          });
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.rates.length + data.rejected,
            recordsPersisted: data.rates.length,
            recordsRejected: data.rejected,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'EPDK_FUEL_LPG') {
          const data = await fetchEpdkLpgPrices(this.http, httpTimeoutMs, maxRetries);
          if (data.prices.length === 0) {
            return recordRun({
              status: 'FAILED',
              freshnessStatus: 'UNAVAILABLE',
              sourceUrl: data.sourceUrl,
              httpStatus: data.httpStatus,
              durationMs: data.durationMs,
              checksumSha256: data.sha256,
              errorCode: 'EPDK_LPG_EMPTY',
              errorMessage: `No LPG bulletin rows returned for last 5 days ending ${data.queriedDate}.`,
            });
          }
          const finishedAt = new Date();
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: data.rejected > 0 ? 'PARTIAL' : 'SUCCEEDED',
              freshnessStatus: data.rejected > 0 ? 'PARTIAL' : 'LIVE',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.prices.length + data.rejected,
              recordsPersisted: data.prices.length,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.sourcePublishedAt,
              validUntil: data.sourcePublishedAt
                ? new Date(data.sourcePublishedAt.getTime() + policy.freshWindowHours * 3_600_000)
                : null,
              licenseTag: policy.licenseTag,
              metadata: { queriedDate: data.queriedDate, effectiveDate: data.effectiveDate },
            },
          });
          for (const p of data.prices) {
            const effDate = new Date(`${p.effectiveDate}T00:00:00Z`);
            await this.db.fuelPriceRecord.upsert({
              where: {
                provider_effectiveDate_provincePlateCode_districtName_brand_fuelTypeRaw: {
                  provider: 'EPDK_FUEL_LPG',
                  effectiveDate: effDate,
                  provincePlateCode: p.provincePlateCode,
                  districtName: '',
                  brand: p.brand,
                  fuelTypeRaw: p.fuelTypeRaw,
                },
              },
              create: {
                provider: 'EPDK_FUEL_LPG',
                effectiveDate: effDate,
                provincePlateCode: p.provincePlateCode,
                provinceName: p.provinceName,
                districtName: '',
                granularity: 'NATIONAL',
                brand: p.brand,
                fuelTypeRaw: p.fuelTypeRaw,
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                taxBasis: 'INCLUSIVE',
                priceTry: p.priceTry,
                currency: 'TRY',
                freshnessStatus: 'LIVE',
                isAuthorizedCommercial: true,
                sourceSha256: data.sha256,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                provinceName: p.provinceName,
                granularity: 'NATIONAL',
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                taxBasis: 'INCLUSIVE',
                priceTry: p.priceTry,
                freshnessStatus: 'LIVE',
                sourceSha256: data.sha256,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          await this.upsertCache({
            providerId,
            cacheKey: 'latest',
            payload: { effectiveDate: data.effectiveDate, count: data.prices.length },
            licenseTag: policy.licenseTag,
            sourcePublishedAt: data.sourcePublishedAt,
            freshHours: policy.freshWindowHours,
            staleHours: policy.staleWindowHours,
          });
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.prices.length + data.rejected,
            recordsPersisted: data.prices.length,
            recordsRejected: data.rejected,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'EPDK_FUEL_PETROL') {
          // AUD-22: Load persisted 81-province rotation cursor & backoff state from LiveDataCacheEntry.
          const cursorEntry = await this.db.liveDataCacheEntry.findUnique({
            where: {
              providerId_cacheKey: { providerId: 'EPDK_FUEL_PETROL', cacheKey: 'epdk_province_cursor' },
            },
          });
          const cursorData = (cursorEntry?.payload ?? {}) as {
            slotIndex?: number;
            backoffUntilMs?: number;
            consecutive429s?: number;
            coveredProvinces?: number[];
          };
          const nowMs = Date.now();
          if (cursorData.backoffUntilMs && cursorData.backoffUntilMs > nowMs) {
            return recordRun({
              status: 'SKIPPED',
              freshnessStatus: 'DEGRADED',
              sourceUrl: policy.sourceUrl,
              errorCode: 'EPDK_BACKOFF_ACTIVE',
              errorMessage: `EPDK 81-province scheduler honoring backoff until ${new Date(cursorData.backoffUntilMs).toISOString()}.`,
              metadata: {
                backoffUntilIso: new Date(cursorData.backoffUntilMs).toISOString(),
                slotIndex: cursorData.slotIndex ?? 0,
                coveredProvinceCount: (cursorData.coveredProvinces ?? []).length,
              },
            });
          }

          const batchSize = Math.max(1, Math.min(9, epdkProvinces.length > 0 ? epdkProvinces.length : 5));
          const slotIndex = cursorData.slotIndex ?? 0;
          const dayOfYear = Math.floor((nowMs - Date.UTC(new Date(nowMs).getUTCFullYear(), 0, 0)) / 86_400_000);
          const batchPlates = selectEpdkProvinceBatch({
            priorityPlates: epdkProvinces,
            batchSize,
            dayOfYear,
            slotIndex,
          });

          const data = await fetchEpdkPetrolPrices(this.http, batchPlates, httpTimeoutMs, maxRetries);

          const prevCovered = new Set(cursorData.coveredProvinces ?? []);
          if (data.prices.length > 0) {
            for (const p of data.prices) {
              if (p.provincePlateCode >= 1 && p.provincePlateCode <= 81) prevCovered.add(p.provincePlateCode);
            }
          }
          const nextConsecutive429s = data.rateLimited ? (cursorData.consecutive429s ?? 0) + 1 : 0;
          const backoffMs = data.rateLimited
            ? Math.max(data.retryAfterMs ?? 0, Math.min(6 * 3_600_000, 15 * 60_000 * Math.pow(2, nextConsecutive429s - 1)))
            : 0;
          const nextSlotIndex = data.rateLimited ? slotIndex : (slotIndex + 1) % 81;

          await this.upsertCache({
            providerId: 'EPDK_FUEL_PETROL',
            cacheKey: 'epdk_province_cursor',
            payload: {
              slotIndex: nextSlotIndex,
              backoffUntilMs: backoffMs > 0 ? Date.now() + backoffMs : 0,
              consecutive429s: nextConsecutive429s,
              lastBatchPlates: batchPlates,
              coveredProvinces: Array.from(prevCovered).sort((a, b) => a - b),
              updatedAtIso: new Date().toISOString(),
            },
            licenseTag: policy.licenseTag,
            sourcePublishedAt: data.sourcePublishedAt,
            freshHours: 24,
            staleHours: 24 * 14,
          });

          if (data.prices.length === 0) {
            const archiveRejected = data.staleArchiveCount > 0;
            return recordRun({
              status: 'FAILED',
              freshnessStatus: data.rateLimited ? 'DEGRADED' : (archiveRejected ? 'STALE' : 'UNAVAILABLE'),
              sourceUrl: data.sourceUrl,
              httpStatus: data.httpStatus || null,
              durationMs: data.durationMs,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              errorCode: data.rateLimited
                ? 'EPDK_THROTTLED_429'
                : archiveRejected
                  ? 'EPDK_PETROL_ARCHIVE_STALE'
                  : 'EPDK_PETROL_EMPTY_NULL',
              errorMessage: data.rateLimited
                ? `EPDK API gateway rate-limited request (HTTP 429 ERR-224). Queried=${data.provincesQueried}. BackoffMs=${backoffMs}.`
                : archiveRejected
                  ? `EPDK petrol API returned ${data.staleArchiveCount} archaic archive rows (>365 days old); rejected from live fuel feed.`
                  : `EPDK petrol API returned empty/null for ${data.nullResponses}/${data.provincesQueried} provinces.`,
              metadata: {
                batchPlates,
                provincesQueried: data.provincesQueried,
                nullResponses: data.nullResponses,
                staleArchiveCount: data.staleArchiveCount,
                rateLimited: data.rateLimited,
                nextSlotIndex,
                backoffMs,
                coveredProvinceCount: prevCovered.size,
              },
            });
          }
          const finishedAt = new Date();
          const todayIso = finishedAt.toISOString().slice(0, 10);
          const partial = data.rateLimited || data.nullResponses > 0 || data.rejected > 0 || prevCovered.size < 81;
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: partial ? 'PARTIAL' : 'SUCCEEDED',
              freshnessStatus: partial ? 'PARTIAL' : 'LIVE',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.prices.length + data.rejected,
              recordsPersisted: data.prices.length,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.sourcePublishedAt,
              licenseTag: policy.licenseTag,
              metadata: {
                batchPlates,
                provincesQueried: data.provincesQueried,
                nullResponses: data.nullResponses,
                staleArchiveCount: data.staleArchiveCount,
                rateLimited: data.rateLimited,
                nextSlotIndex,
                backoffMs,
                coveredProvinceCount: prevCovered.size,
              },
            },
          });
          for (const p of data.prices) {
            const effDate = new Date(`${p.effectiveDate}T00:00:00Z`);
            const readFresh = computeFreshnessAtReadTime(p.effectiveDate, todayIso);
            const rowFreshness: LiveDataFreshness = readFresh === 'UNAVAILABLE' ? 'STALE' : readFresh;
            await this.db.fuelPriceRecord.upsert({
              where: {
                provider_effectiveDate_provincePlateCode_districtName_brand_fuelTypeRaw: {
                  provider: 'EPDK_FUEL_PETROL',
                  effectiveDate: effDate,
                  provincePlateCode: p.provincePlateCode,
                  districtName: '',
                  brand: p.brand,
                  fuelTypeRaw: p.fuelTypeRaw,
                },
              },
              create: {
                provider: 'EPDK_FUEL_PETROL',
                effectiveDate: effDate,
                provincePlateCode: p.provincePlateCode,
                provinceName: p.provinceName,
                districtName: '',
                granularity: 'PROVINCE',
                brand: p.brand,
                fuelTypeRaw: p.fuelTypeRaw,
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                taxBasis: 'INCLUSIVE',
                priceTry: p.priceTry,
                currency: 'TRY',
                freshnessStatus: rowFreshness,
                isAuthorizedCommercial: true,
                sourceSha256: data.sha256,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                provinceName: p.provinceName,
                granularity: 'PROVINCE',
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                taxBasis: 'INCLUSIVE',
                priceTry: p.priceTry,
                freshnessStatus: rowFreshness,
                sourceSha256: data.sha256,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.prices.length + data.rejected,
            recordsPersisted: data.prices.length,
            recordsRejected: data.rejected,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'KGM_TOLLS') {
          const data = await fetchKgmTariffCatalog(this.http, httpTimeoutMs, maxRetries, kgmTariffsJsonPath);
          const finishedAt = new Date();
          const derivedPublishedAt = data.entries
            .map(e => (e.sourceLastModified ? new Date(e.sourceLastModified) : null))
            .filter((d): d is Date => d !== null && Number.isFinite(d.getTime()))
            .sort((a, b) => b.getTime() - a.getTime())[0] ?? data.sourcePublishedAt ?? null;

          if (data.entries.length > 0) {
            const result = await this.publishKgmTariffBatchAtomic({
              sourceUrl: data.sourceUrl,
              httpStatus: data.httpStatus,
              sha256: data.sha256,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              sourcePublishedAt: derivedPublishedAt,
              freshWindowHours: policy.freshWindowHours,
              licenseTag: policy.licenseTag,
              pdfCount: data.pdfCount,
              pdfUrls: data.pdfUrls,
              entries: data.entries,
              schemaRejectedCount: data.rejected,
              schemaRejectedSamples: data.rejectedSamples,
            });

            return {
              providerId,
              status: result.status,
              freshness: result.freshness,
              recordsFetched: result.recordsFetched,
              recordsPersisted: result.recordsPersisted,
              recordsRejected: result.recordsRejected,
              durationMs: data.durationMs,
              errorCode: result.errorCode,
              errorMessage: result.errorMessage,
            };
          }

          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: 'PARTIAL',
              freshnessStatus: 'PARTIAL',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.rejected,
              recordsPersisted: 0,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: derivedPublishedAt,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
              errorCode: 'PDF_EXTRACTION_PENDING',
              errorMessage: `Catalogued ${data.pdfCount} official KGM tariff PDFs; structured tariff JSON import path not configured.`,
              metadata: {
                pdfCount: data.pdfCount,
                pdfUrls: data.pdfUrls,
                schemaRejectedSamples: data.rejectedSamples as Prisma.InputJsonValue,
              },
            },
          });

          await this.upsertCache({
            providerId,
            cacheKey: 'catalog_index_only',
            payload: { pdfCount: data.pdfCount, importedEntries: 0 },
            licenseTag: policy.licenseTag,
            sourcePublishedAt: derivedPublishedAt,
            freshHours: policy.freshWindowHours,
            staleHours: policy.staleWindowHours,
          });
          return {
            providerId,
            status: 'PARTIAL',
            freshness: 'PARTIAL',
            recordsFetched: data.rejected,
            recordsPersisted: 0,
            recordsRejected: data.rejected,
            durationMs: data.durationMs,
            errorCode: run.errorCode,
            errorMessage: run.errorMessage,
          };
        }

        if (providerId === 'GEOFABRIK_OSM') {
          const data = await fetchGeofabrikTurkeySnapshot(this.http, httpTimeoutMs, maxRetries);
          const finishedAt = new Date();
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: 'SUCCEEDED',
              freshnessStatus: 'FRESH',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: 1,
              recordsPersisted: 1,
              recordsRejected: 0,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.snapshot.lastModifiedAt,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
              metadata: {
                region: data.snapshot.region,
                sizeBytes: data.snapshot.sizeBytes?.toString() ?? null,
                checksumMd5: data.snapshot.checksumMd5,
              },
            },
          });
          if (data.snapshot.checksumMd5) {
            await this.db.osmDatasetSnapshot.upsert({
              where: {
                provider_region_artifactName_checksumMd5: {
                  provider: 'GEOFABRIK_OSM',
                  region: data.snapshot.region,
                  artifactName: data.snapshot.artifactName,
                  checksumMd5: data.snapshot.checksumMd5,
                },
              },
              create: {
                provider: 'GEOFABRIK_OSM',
                region: data.snapshot.region,
                artifactName: data.snapshot.artifactName,
                downloadUrl: data.snapshot.downloadUrl,
                checksumMd5: data.snapshot.checksumMd5,
                sizeBytes: data.snapshot.sizeBytes,
                lastModifiedAt: data.snapshot.lastModifiedAt,
                engineVersion: null,
                licenseTag: policy.licenseTag,
                localTilesReady: false,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                sizeBytes: data.snapshot.sizeBytes,
                lastModifiedAt: data.snapshot.lastModifiedAt,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: 'SUCCEEDED',
            freshness: 'FRESH',
            recordsFetched: 1,
            recordsPersisted: 1,
            recordsRejected: 0,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'VALHALLA_ROUTING') {
          const data = await fetchValhallaReleaseSnapshot(
            this.http,
            this.config.routing.customBaseUrl,
            httpTimeoutMs,
            maxRetries,
          );
          const finishedAt = new Date();
          const status: 'SUCCEEDED' | 'PARTIAL' = data.snapshot.localTilesReady ? 'SUCCEEDED' : 'PARTIAL';
          const freshness: LiveDataFreshness = data.snapshot.localTilesReady ? 'FRESH' : 'PARTIAL';
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status,
              freshnessStatus: freshness,
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: 1,
              recordsPersisted: 1,
              recordsRejected: 0,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.snapshot.lastModifiedAt,
              licenseTag: policy.licenseTag,
              estimatedCostMinor: unitCostRouting.rateMinor,
              costCurrency: unitCostRouting.currency,
              errorCode: data.snapshot.localTilesReady ? null : 'VALHALLA_TILES_NOT_DEPLOYED',
              errorMessage: data.snapshot.localTilesReady
                ? null
                : 'Latest Valhalla release verified; local pyvalhalla/tiles gateway (CUSTOM_ROUTING_BASE_URL) is not running.',
              metadata: {
                engineVersion: data.snapshot.engineVersion,
                localTilesReady: data.snapshot.localTilesReady,
                gatewayProbeStatus: data.gatewayProbeStatus,
                datasetId: data.gatewayHealth?.datasetId ?? null,
                region: data.gatewayHealth?.region ?? null,
                tileCount: data.gatewayHealth?.tileCount ?? null,
                osmMd5: data.gatewayHealth?.osmMd5 ?? null,
                osmMd5Verified: data.gatewayHealth?.osmMd5Verified ?? null,
                tollArchiveAttached: data.gatewayHealth?.tollArchiveAttached ?? null,
                odblAttribution: data.gatewayHealth?.odblAttribution ?? null,
              },
            },
          });
          await this.db.osmDatasetSnapshot.upsert({
            where: {
              provider_region_artifactName_checksumMd5: {
                provider: 'VALHALLA_ROUTING',
                region: data.snapshot.region,
                artifactName: data.snapshot.artifactName,
                checksumMd5: data.snapshot.checksumMd5 ?? data.snapshot.engineVersion ?? 'unknown',
              },
            },
            create: {
              provider: 'VALHALLA_ROUTING',
              region: data.snapshot.region,
              artifactName: data.snapshot.artifactName,
              downloadUrl: data.snapshot.downloadUrl,
              checksumMd5: data.snapshot.checksumMd5 ?? data.snapshot.engineVersion ?? 'unknown',
              sizeBytes: null,
              lastModifiedAt: data.snapshot.lastModifiedAt,
              engineVersion: data.snapshot.engineVersion,
              licenseTag: policy.licenseTag,
              localTilesReady: data.snapshot.localTilesReady,
              fetchedAt: finishedAt,
              syncRunId: run.id,
            },
            update: {
              downloadUrl: data.snapshot.downloadUrl,
              lastModifiedAt: data.snapshot.lastModifiedAt,
              engineVersion: data.snapshot.engineVersion,
              localTilesReady: data.snapshot.localTilesReady,
              fetchedAt: finishedAt,
              syncRunId: run.id,
            },
          });
          return {
            providerId,
            status,
            freshness,
            recordsFetched: 1,
            recordsPersisted: 1,
            recordsRejected: 0,
            durationMs: data.durationMs,
            errorCode: run.errorCode,
            errorMessage: run.errorMessage,
          };
        }

        if (providerId === 'IBB_OPEN_DATA') {
          const data = await fetchIbbTrafficObservations(this.http, httpTimeoutMs, maxRetries);
          const finishedAt = new Date();
          const hasRows = data.observations.length > 0;
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: hasRows ? 'SUCCEEDED' : 'FAILED',
              freshnessStatus: hasRows ? 'LIVE' : 'UNAVAILABLE',
              httpStatus: data.httpStatus || null,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.observations.length,
              recordsPersisted: data.observations.length,
              recordsRejected: 0,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.observations[0]?.observedAt ?? null,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
            },
          });
          for (const o of data.observations) {
            await this.db.trafficObservationRecord.upsert({
              where: { provider_observationKey: { provider: 'IBB_OPEN_DATA', observationKey: o.observationKey } },
              create: {
                provider: 'IBB_OPEN_DATA',
                ...o,
                sourceUrl: o.sourceUrl,
                licenseTag: policy.licenseTag,
                checksumSha256: data.sha256,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                trafficIndex: o.trafficIndex,
                trafficIndexAnadolu: o.trafficIndexAnadolu,
                trafficIndexAvrupa: o.trafficIndexAvrupa,
                severity: o.severity,
                description: o.description,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.observations.length,
            recordsPersisted: data.observations.length,
            recordsRejected: 0,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'KGM_ROAD_CLOSURES') {
          const data = await fetchKgmRoadClosures(this.http, httpTimeoutMs, maxRetries);
          const finishedAt = new Date();
          const hasRows = data.observations.length > 0;
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: hasRows ? 'SUCCEEDED' : 'PARTIAL',
              freshnessStatus: hasRows ? 'LIVE' : 'PARTIAL',
              httpStatus: data.httpStatus,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.observations.length + data.rejected,
              recordsPersisted: data.observations.length,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: data.observations[0]?.observedAt ?? finishedAt,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
            },
          });
          for (const o of data.observations) {
            await this.db.trafficObservationRecord.upsert({
              where: { provider_observationKey: { provider: 'KGM_ROAD_CLOSURES', observationKey: o.observationKey } },
              create: {
                provider: 'KGM_ROAD_CLOSURES',
                ...o,
                licenseTag: policy.licenseTag,
                checksumSha256: data.sha256,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                severity: o.severity,
                reason: o.reason,
                description: o.description,
                observedAt: o.observedAt,
                validUntil: o.validUntil,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.observations.length + data.rejected,
            recordsPersisted: data.observations.length,
            recordsRejected: data.rejected,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (providerId === 'MET_NORWAY') {
          const data = await fetchMetNorwayCorridorForecasts({
            contact: this.config.routing.metNorwayContact,
            timeoutMs: httpTimeoutMs,
          });
          if (!data.configured) {
            return recordRun({
              status: 'SKIPPED',
              freshnessStatus: 'BLOCKED_CREDENTIALS',
              sourceUrl: data.sourceUrl,
              durationMs: 0,
              errorCode: data.errorCode,
              errorMessage: data.errorMessage,
            });
          }
          const finishedAt = new Date();
          const hasRows = data.points.length > 0;
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: hasRows ? 'SUCCEEDED' : 'FAILED',
              freshnessStatus: hasRows ? 'LIVE' : 'UNAVAILABLE',
              httpStatus: hasRows ? 200 : null,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.points.length,
              recordsPersisted: data.points.length,
              recordsRejected: 0,
              checksumSha256: sha256Hex(JSON.stringify(data.points.map((p) => [p.gridLat, p.gridLon, p.validAt]))),
              sourcePublishedAt: data.points[0]?.forecastIssuedAt ?? finishedAt,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
              isNonCommercialDev: false,
            },
          });
          for (const p of data.points) {
            await this.db.weatherForecastSnapshot.upsert({
              where: {
                provider_gridLat_gridLon_validAt: {
                  provider: 'MET_NORWAY',
                  gridLat: p.gridLat,
                  gridLon: p.gridLon,
                  validAt: p.validAt,
                },
              },
              create: {
                provider: 'MET_NORWAY',
                ...p,
                licenseTag: policy.licenseTag,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                temperatureC: p.temperatureC,
                precipitationMm: p.precipitationMm,
                snowCmPerHr: p.snowCmPerHr,
                visibilityM: p.visibilityM,
                windSpeedKmh: p.windSpeedKmh,
                windDirectionDeg: p.windDirectionDeg,
                icingRisk: p.icingRisk,
                headwindKmh: p.headwindKmh,
                roadRiskLevel: p.roadRiskLevel,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: run.status,
            freshness: run.freshnessStatus,
            recordsFetched: data.points.length,
            recordsPersisted: data.points.length,
            recordsRejected: 0,
            durationMs: data.durationMs,
            errorCode: data.errorCode,
            errorMessage: data.errorMessage,
          };
        }

        if (providerId === 'OPEN_METEO') {
          const data = await fetchOpenMeteoCorridorSnapshots({
            commercialConfirmed: this.config.routing.weatherOpenMeteoCommercialConfirmed,
            allowNonCommercialDev,
            baseUrl: this.config.routing.weatherOpenMeteoBaseUrl,
            apiKey: this.config.routing.weatherOpenMeteoApiKey,
            timeoutMs: httpTimeoutMs,
            maxRetries,
          });
          if (!data.configured) {
            return recordRun({
              status: 'SKIPPED',
              freshnessStatus: 'BLOCKED_LICENSE',
              sourceUrl: data.sourceUrl,
              errorCode: data.errorCode,
              errorMessage: data.errorMessage,
              estimatedCostMinor: unitCostWeather.rateMinor,
              costCurrency: unitCostWeather.currency,
            });
          }
          if (data.points.length === 0) {
            return recordRun({
              status: 'FAILED',
              freshnessStatus: 'UNAVAILABLE',
              sourceUrl: data.sourceUrl,
              durationMs: data.durationMs,
              isNonCommercialDev: data.isNonCommercialDev,
              errorCode: data.errorCode,
              errorMessage: data.errorMessage,
              estimatedCostMinor: unitCostWeather.rateMinor,
              costCurrency: unitCostWeather.currency,
            });
          }
          const finishedAt = new Date();
          const freshness: LiveDataFreshness = data.isNonCommercialDev ? 'DEMO_ONLY' : 'LIVE';
          const run = await this.db.liveDataSyncRun.create({
            data: {
              providerId,
              sourceUrl: data.sourceUrl,
              status: 'SUCCEEDED',
              freshnessStatus: freshness,
              httpStatus: 200,
              startedAt,
              finishedAt,
              durationMs: data.durationMs,
              recordsFetched: data.points.length,
              recordsPersisted: data.points.length,
              recordsRejected: 0,
              sourcePublishedAt: finishedAt,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: data.isNonCommercialDev
                ? 'CC BY 4.0 (NON_COMMERCIAL_DEV only — commercial license required for prod)'
                : policy.licenseTag,
              isNonCommercialDev: data.isNonCommercialDev,
              estimatedCostMinor: unitCostWeather.rateMinor,
              costCurrency: unitCostWeather.currency,
              metadata: { coarseGridOnly: true, nonCommercialDev: data.isNonCommercialDev },
            },
          });
          for (const pt of data.points) {
            await this.db.weatherForecastSnapshot.upsert({
              where: {
                provider_gridLat_gridLon_validAt: {
                  provider: 'OPEN_METEO',
                  gridLat: pt.gridLat,
                  gridLon: pt.gridLon,
                  validAt: pt.validAt,
                },
              },
              create: {
                provider: 'OPEN_METEO',
                gridLat: pt.gridLat,
                gridLon: pt.gridLon,
                forecastIssuedAt: pt.forecastIssuedAt,
                validAt: pt.validAt,
                temperatureC: pt.temperatureC,
                precipitationMm: pt.precipitationMm,
                windSpeedKmh: pt.windSpeedKmh,
                windDirectionDeg: pt.windDirectionDeg,
                elevationM: pt.elevationM,
                licenseTag: run.licenseTag,
                isNonCommercialDev: pt.isNonCommercialDev,
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                forecastIssuedAt: pt.forecastIssuedAt,
                temperatureC: pt.temperatureC,
                precipitationMm: pt.precipitationMm,
                windSpeedKmh: pt.windSpeedKmh,
                windDirectionDeg: pt.windDirectionDeg,
                licenseTag: run.licenseTag,
                isNonCommercialDev: pt.isNonCommercialDev,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }
          return {
            providerId,
            status: 'SUCCEEDED',
            freshness,
            recordsFetched: data.points.length,
            recordsPersisted: data.points.length,
            recordsRejected: 0,
            durationMs: data.durationMs,
            errorCode: null,
            errorMessage: null,
          };
        }

        return recordRun({
          status: 'SKIPPED',
          freshnessStatus: 'BLOCKED_CREDENTIALS',
          errorCode: 'PROVIDER_CREDENTIALS_MISSING',
          errorMessage: 'Provider requires commercial API credentials.',
        });
      } finally {
        await this.db.$queryRaw`
          SELECT pg_advisory_unlock(hashtext(${`${ADVISORY_LOCK_KEY}:${providerId}`}))
        `;
      }
    } catch (err) {
      return recordRun({
        status: 'FAILED',
        freshnessStatus: 'DEGRADED',
        errorCode: 'SYNC_ERROR',
        errorMessage: sanitizeErrorMessage(err),
      });
    }
  }

  async getSnapshot(): Promise<LiveDataSnapshot> {
    const now = Date.now();
    const allIds: LiveDataProviderId[] = [
      'TCMB_FX',
      'EPDK_FUEL_LPG',
      'EPDK_FUEL_PETROL',
      'MANUAL_OFFICIAL_IMPORT',
      'FUEL_OPERATOR_AUTHORIZED',
      'KGM_TOLLS',
      'GEOFABRIK_OSM',
      'VALHALLA_ROUTING',
      'IBB_OPEN_DATA',
      'KGM_ROAD_CLOSURES',
      'TOMTOM_TRAFFIC',
      'OPEN_METEO',
      'MET_NORWAY',
      'HERE_ROUTING',
      'PTV_ROUTING',
    ];

    const [
      runs,
      fxCount,
      lpgCount,
      petrolCount,
      manualFuelCount,
      operatorFuelCount,
      tollCount,
      osmCount,
      valhallaCount,
      ibbTrafficCount,
      kgmClosuresCount,
      weatherCount,
      metNorwayCount,
    ] = await Promise.all([
      this.db.liveDataSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 200 }),
      this.db.fxRateRecord.count({ where: { provider: 'TCMB_FX' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'EPDK_FUEL_LPG' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'EPDK_FUEL_PETROL' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'MANUAL_OFFICIAL_IMPORT' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'FUEL_OPERATOR_AUTHORIZED' } }),
      this.db.tollTariffRecord.count({ where: { provider: 'KGM_TOLLS' } }),
      this.db.osmDatasetSnapshot.count({ where: { provider: 'GEOFABRIK_OSM' } }),
      this.db.osmDatasetSnapshot.count({ where: { provider: 'VALHALLA_ROUTING' } }),
      this.db.trafficObservationRecord.count({ where: { provider: 'IBB_OPEN_DATA' } }),
      this.db.trafficObservationRecord.count({ where: { provider: 'KGM_ROAD_CLOSURES' } }),
      this.db.weatherForecastSnapshot.count({ where: { provider: 'OPEN_METEO' } }),
      this.db.weatherForecastSnapshot.count({ where: { provider: 'MET_NORWAY' } }),
    ]);

    const recordCounts: Record<LiveDataProviderId, number> = {
      TCMB_FX: fxCount,
      EPDK_FUEL_LPG: lpgCount,
      EPDK_FUEL_PETROL: petrolCount,
      MANUAL_OFFICIAL_IMPORT: manualFuelCount,
      FUEL_OPERATOR_AUTHORIZED: operatorFuelCount,
      KGM_TOLLS: tollCount,
      GEOFABRIK_OSM: osmCount,
      VALHALLA_ROUTING: valhallaCount,
      IBB_OPEN_DATA: ibbTrafficCount,
      KGM_ROAD_CLOSURES: kgmClosuresCount,
      TOMTOM_TRAFFIC: 0,
      OPEN_METEO: weatherCount,
      MET_NORWAY: metNorwayCount,
      HERE_ROUTING: 0,
      PTV_ROUTING: 0,
    };

    const providers: LiveDataProviderHealth[] = allIds.map((providerId) => {
      const policy = LIVE_DATA_PROVIDER_POLICIES[providerId];
      const latestRun = runs.find((r) => r.providerId === providerId) ?? null;
      const latestSuccess = runs.find(
        (r) => r.providerId === providerId && (r.status === 'SUCCEEDED' || r.status === 'PARTIAL'),
      ) ?? null;

      const configured =
        providerId === 'TCMB_FX'
        || providerId === 'EPDK_FUEL_LPG'
        || providerId === 'EPDK_FUEL_PETROL'
        || providerId === 'MANUAL_OFFICIAL_IMPORT'
        || providerId === 'KGM_TOLLS'
        || providerId === 'GEOFABRIK_OSM'
        || providerId === 'VALHALLA_ROUTING'
        || providerId === 'IBB_OPEN_DATA'
        || providerId === 'KGM_ROAD_CLOSURES'
        || (providerId === 'OPEN_METEO' && (
          (this.config.routing.weatherOpenMeteoCommercialConfirmed && Boolean(this.config.routing.weatherOpenMeteoBaseUrl))
          || this.config.liveData.allowNonCommercialDev
        ))
        || (providerId === 'MET_NORWAY' && Boolean(this.config.routing.metNorwayContact))
        || (providerId === 'HERE_ROUTING' && Boolean(this.config.routing.hereApiKey))
        || (providerId === 'PTV_ROUTING' && Boolean(this.config.routing.ptvApiKey));

      const commercialAllowed =
        providerId === 'TCMB_FX'
        || providerId === 'EPDK_FUEL_LPG'
        || providerId === 'EPDK_FUEL_PETROL'
        || providerId === 'MANUAL_OFFICIAL_IMPORT'
        || providerId === 'KGM_TOLLS'
        || providerId === 'IBB_OPEN_DATA'
        || providerId === 'KGM_ROAD_CLOSURES'
        || (providerId === 'OPEN_METEO' && this.config.routing.weatherOpenMeteoCommercialConfirmed && Boolean(this.config.routing.weatherOpenMeteoBaseUrl))
        || (providerId === 'MET_NORWAY' && Boolean(this.config.routing.metNorwayContact))
        || (providerId === 'HERE_ROUTING' && Boolean(this.config.routing.hereApiKey))
        || (providerId === 'PTV_ROUTING' && Boolean(this.config.routing.ptvApiKey));

      const isNonCommercialDev = Boolean(latestSuccess?.isNonCommercialDev);
      const count = recordCounts[providerId];
      const freshness = evaluateProviderFreshness({
        providerId,
        nowMs: now,
        lastSuccessfulSyncAt: latestSuccess?.finishedAt ?? null,
        latestSourcePublishedAt: latestSuccess?.sourcePublishedAt ?? null,
        lastRunStatus: latestRun?.status ?? null,
        lastRunFreshness: latestRun?.freshnessStatus ?? null,
        recordCount: count,
        isNonCommercialDev,
        commercialAllowed,
        configured,
      });

      const blockersTr: string[] = [];
      const blockersEn: string[] = [];
      if (providerId === 'EPDK_FUEL_PETROL' && count === 0) {
        blockersTr.push('EPDK API Gateway hız sınırı (HTTP 429) veya boş/null il cevabı nedeniyle motorin fiyatları henüz alınamadı.');
        blockersEn.push('EPDK API Gateway rate limit (HTTP 429) or empty/null province response prevented diesel ingestion.');
      }
      if (providerId === 'KGM_TOLLS' && count === 0) {
        blockersTr.push('KGM PDF tarifeleri kataloglandı; yapılandırılmış JSON aktarım dosyası bekleniyor.');
        blockersEn.push('KGM PDFs catalogued; structured tariff JSON import is pending.');
      }
      if (providerId === 'VALHALLA_ROUTING') {
        blockersTr.push('Yerel pyvalhalla/tiles sunucusu (CUSTOM_ROUTING_BASE_URL) çalışmıyor; HGS/köprü tarifesi ayrı katman gerektirir.');
        blockersEn.push('Local pyvalhalla/tiles gateway (CUSTOM_ROUTING_BASE_URL) is not running; HGS/bridge tolls require separate overlay.');
      }
      if (providerId === 'GEOFABRIK_OSM') {
        blockersTr.push('ODbL atıf ve share-alike hukuki onayı üretim öncesi zorunludur.');
        blockersEn.push('ODbL attribution and share-alike legal sign-off required before production.');
      }
      if (providerId === 'OPEN_METEO' && !commercialAllowed) {
        blockersTr.push(isNonCommercialDev
          ? 'Yalnız ticari olmayan geliştirme şema doğrulaması etkin; üretimde ticari API anahtarı veya self-hosted Open-Meteo zorunludur.'
          : 'Ticari lisans/endpoint onayı (WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED) kapalı.');
        blockersEn.push(isNonCommercialDev
          ? 'Non-commercial dev schema verification only; commercial API key or self-hosted Open-Meteo required for production.'
          : 'Commercial license/endpoint gate (WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED) is closed.');
      }
      if (providerId === 'MET_NORWAY' && !configured) {
        blockersTr.push('Gerçek iletişim bilgisi içeren MET_NORWAY_CONTACT tanımlı değil.');
        blockersEn.push('Real contact string MET_NORWAY_CONTACT is not configured.');
      }
      if (providerId === 'HERE_ROUTING' && !configured) {
        blockersTr.push('HERE_API_KEY eksik; canlı kamyon kısıtı/HGS doğrulaması kapalı.');
        blockersEn.push('HERE_API_KEY missing; live truck restriction/toll validation disabled.');
      }
      if (providerId === 'PTV_ROUTING' && !configured) {
        blockersTr.push('PTV_API_KEY eksik; yedek kamyon yönlendirme sağlayıcısı kapalı.');
        blockersEn.push('PTV_API_KEY missing; fallback truck routing provider disabled.');
      }

      const coverageSummaryTr =
        providerId === 'TCMB_FX'
          ? `${count} resmî döviz kuru (TRY bazlı)`
          : providerId === 'EPDK_FUEL_LPG'
            ? `${count} ulusal LPG bülten satırı`
            : providerId === 'EPDK_FUEL_PETROL'
              ? `${count} il/marka motorin-benzin satırı`
              : providerId === 'KGM_TOLLS'
                ? `${count} araç sınıfı/kesim tarife satırı (eksik ücretler sıfır sayılmaz)`
                : providerId === 'GEOFABRIK_OSM'
                  ? `${count} Türkiye PBF/MD5 meta kaydı`
                  : providerId === 'VALHALLA_ROUTING'
                    ? `${count} sürüm/sağlık kaydı`
                    : providerId === 'OPEN_METEO'
                      ? `${count} kaba grid saatlik koridor tahmini`
                      : `${count} kayıt`;

      const coverageSummaryEn =
        providerId === 'TCMB_FX'
          ? `${count} official FX rates (TRY quote)`
          : providerId === 'EPDK_FUEL_LPG'
            ? `${count} national LPG bulletin rows`
            : providerId === 'EPDK_FUEL_PETROL'
              ? `${count} provincial diesel/petrol rows`
              : providerId === 'KGM_TOLLS'
                ? `${count} class/segment tariff rows (missing tolls never zero)`
                : providerId === 'GEOFABRIK_OSM'
                  ? `${count} Turkey PBF/MD5 metadata records`
                  : providerId === 'VALHALLA_ROUTING'
                    ? `${count} release/health records`
                    : providerId === 'OPEN_METEO'
                      ? `${count} coarse-grid hourly corridor forecasts`
                      : `${count} records`;

      return {
        providerId,
        labelTr: policy.labelTr,
        labelEn: policy.labelEn,
        category: policy.category,
        sourceUrl: policy.sourceUrl,
        licenseTag: latestSuccess?.licenseTag ?? policy.licenseTag,
        isNonCommercialDev,
        configured,
        commercialAllowed,
        freshness,
        coverageSummaryTr,
        coverageSummaryEn,
        recordCount: count,
        lastAttemptAt: latestRun?.startedAt.toISOString() ?? null,
        lastSuccessfulSyncAt: latestSuccess?.finishedAt.toISOString() ?? null,
        latestSourcePublishedAt: latestSuccess?.sourcePublishedAt?.toISOString() ?? null,
        validUntil: latestSuccess?.validUntil?.toISOString() ?? null,
        latestDurationMs: latestRun?.durationMs ?? null,
        latestErrorCode: latestRun?.errorCode ?? null,
        estimatedCostMinor: latestRun?.estimatedCostMinor ?? null,
        costCurrency: latestRun?.costCurrency ?? null,
        blockersTr,
        blockersEn,
      };
    });

    const liveProviderCount = providers.filter((p) => p.freshness === 'LIVE' || p.freshness === 'FRESH').length;
    const totalPersistedRecords = Object.values(recordCounts).reduce((a, b) => a + b, 0);

    return {
      checkedAtUtc: new Date(now).toISOString(),
      productionGateOpen: this.config.liveData.productionGateOpen,
      schedulerEnabled: this.config.liveData.schedulerEnabled,
      liveProviderCount,
      degradedOrBlockedCount: providers.length - liveProviderCount,
      totalPersistedRecords,
      providers,
    };
  }

  async getLatestFxRates() {
    const latest = await this.db.fxRateRecord.findFirst({ orderBy: { rateDate: 'desc' } });
    if (!latest) return { rateDate: null, bulletinNo: null, items: [] };
    const rows = await this.db.fxRateRecord.findMany({
      where: { provider: latest.provider, rateDate: latest.rateDate },
      orderBy: { currencyCode: 'asc' },
    });
    return {
      rateDate: latest.rateDate.toISOString().slice(0, 10),
      bulletinNo: latest.bulletinNo,
      items: rows.map((r) => ({
        provider: r.provider,
        bulletinNo: r.bulletinNo,
        rateDate: r.rateDate.toISOString().slice(0, 10),
        currencyCode: r.currencyCode,
        quoteCurrency: r.quoteCurrency,
        unit: r.unit,
        forexBuying: r.forexBuying?.toFixed(6) ?? null,
        forexSelling: r.forexSelling?.toFixed(6) ?? null,
        banknoteBuying: r.banknoteBuying?.toFixed(6) ?? null,
        banknoteSelling: r.banknoteSelling?.toFixed(6) ?? null,
        sourceUrl: r.sourceUrl,
        fetchedAt: r.fetchedAt.toISOString(),
      })),
    };
  }

  async getLatestFuelPrices(provincePlateCode?: number) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rows = await this.db.fuelPriceRecord.findMany({
      where: provincePlateCode !== undefined ? { provincePlateCode } : undefined,
      orderBy: [{ effectiveDate: 'desc' }, { provider: 'asc' }, { fuelTypeRaw: 'asc' }],
      take: 200,
    });
    return rows.map((r) => {
      // AUD-06: Recalculate freshness dynamically at read time; never trust stale DB flag blindly.
      const effIso = r.effectiveDate.toISOString().slice(0, 10);
      const readFreshness = r.isAuthorizedCommercial
        ? computeFreshnessAtReadTime(effIso, todayIso)
        : 'DEMO_ONLY';
      return {
        provider: r.provider,
        effectiveDate: effIso,
        provincePlateCode: r.provincePlateCode || null,
        provinceName: r.provinceName,
        brand: r.brand || null,
        fuelTypeRaw: r.fuelTypeRaw,
        fuelCategory: r.fuelCategory,
        unit: r.unit,
        taxBasis: (r.taxBasis === 'INCLUSIVE' || r.taxBasis === 'EXCLUSIVE' ? r.taxBasis : 'UNKNOWN') as 'INCLUSIVE' | 'EXCLUSIVE' | 'UNKNOWN',
        priceTry: r.priceTry.toFixed(6),
        currency: r.currency,
        freshness: readFreshness,
        isAuthorizedCommercial: r.isAuthorizedCommercial,
        sourceUrl: r.sourceUrl,
        fetchedAt: r.fetchedAt.toISOString(),
      };
    });
  }

  async getTollTariffs(
    vehicleClass?: number,
    corridorSearch?: string,
    effectiveDate?: string,
    tariffVersion?: string,
  ) {
    const cleanVersion = tariffVersion?.trim() || undefined;
    const activeDateStr = effectiveDate ?? (!cleanVersion ? istanbulDate() : undefined);
    const activeDate = activeDateStr ? new Date(`${activeDateStr}T00:00:00Z`) : undefined;

    const rows = await this.db.tollTariffRecord.findMany({
      where: {
        ...(vehicleClass ? { vehicleClass } : {}),
        ...(corridorSearch ? { corridorName: { contains: corridorSearch, mode: 'insensitive' } } : {}),
        ...(cleanVersion ? { tariffVersion: cleanVersion } : {}),
        ...(activeDate
          ? {
              AND: [
                { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: activeDate } }] },
                { OR: [{ effectiveTo: null }, { effectiveTo: { gte: activeDate } }] },
              ],
            }
          : {}),
      },
      orderBy: [
        { corridorName: 'asc' },
        { entryPlaza: 'asc' },
        { exitPlaza: 'asc' },
        { vehicleClass: 'asc' },
        { effectiveFrom: 'asc' },
      ],
    });
    const allowedTaxBasis = new Set(['INCLUSIVE', 'EXCLUSIVE', 'KDV_INCLUSIVE', 'KDV_EXCLUSIVE', 'UNKNOWN']);
    return rows.map((r) => {
      const taxBasis = allowedTaxBasis.has(r.taxBasis)
        ? (r.taxBasis as 'INCLUSIVE' | 'EXCLUSIVE' | 'KDV_INCLUSIVE' | 'KDV_EXCLUSIVE' | 'UNKNOWN')
        : ('UNKNOWN' as const);
      const freshness: LiveDataFreshness = r.verificationLevel === 'NEEDS_REVIEW' ? 'PARTIAL' : 'LIVE';
      return {
        provider: r.provider,
        sourceDocument: r.sourceDocument,
        sourceUrl: r.sourceUrl,
        corridorCode: r.corridorCode,
        corridorName: r.corridorName,
        operatorCode: r.operatorCode,
        tariffVersion: r.tariffVersion,
        entryPlaza: r.entryPlaza,
        exitPlaza: r.exitPlaza,
        direction: r.direction,
        vehicleClass: r.vehicleClass,
        vehicleClassLabel: r.vehicleClassLabel,
        amountTry: r.amountTry.toFixed(2),
        currency: r.currency,
        taxBasis,
        effectiveYear: r.effectiveYear,
        effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().slice(0, 10) : `${r.effectiveYear}-01-01`,
        effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().slice(0, 10) : null,
        isBotConcession: r.isBotConcession,
        bridgeIncludedMode: r.bridgeIncludedMode,
        includedBridgeCode: r.includedBridgeCode,
        verificationLevel: r.verificationLevel,
        sourceSha256: r.sourceSha256,
        fetchedAt: r.fetchedAt.toISOString(),
        freshness,
      };
    });
  }

  async getDatasetSnapshots() {
    const rows = await this.db.osmDatasetSnapshot.findMany({
      orderBy: { fetchedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({
      provider: r.provider,
      region: r.region,
      artifactName: r.artifactName,
      downloadUrl: r.downloadUrl,
      checksumMd5: r.checksumMd5,
      sizeBytes: r.sizeBytes?.toString() ?? null,
      lastModifiedAt: r.lastModifiedAt?.toISOString() ?? null,
      engineVersion: r.engineVersion,
      licenseTag: r.licenseTag,
      localTilesReady: r.localTilesReady,
      fetchedAt: r.fetchedAt.toISOString(),
    }));
  }

  async importOfficialFuelPrices(input: ManualFuelImportRequest) {
    const startedAt = new Date();
    const todayIso = startedAt.toISOString().slice(0, 10);
    const policy = LIVE_DATA_PROVIDER_POLICIES[input.provider];
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');

    // AUD-06, AUD-13, AUD-18: Validate every row BEFORE opening the atomic transaction.
    for (let i = 0; i < input.rows.length; i++) {
      const r = input.rows[i]!;
      if (r.effectiveDate > todayIso) {
        throw new Error(`IMPORT_ROW_${i}_FUTURE_EFFECTIVE_DATE:${r.effectiveDate}`);
      }
      if (!isValidFuelUnitForCategory(r.fuelCategory, r.unit)) {
        throw new Error(`IMPORT_ROW_${i}_INVALID_UNIT_FOR_CATEGORY:${r.fuelCategory}:${r.unit}`);
      }
      if (r.isAuthorizedCommercial && (!r.provenanceNote || r.provenanceNote.trim().length < 5)) {
        throw new Error(`IMPORT_ROW_${i}_COMMERCIAL_AUTH_REQUIRES_PROVENANCE`);
      }
    }

    const allAuthorized = input.rows.every((r) => r.isAuthorizedCommercial === true);
    // AUD-08: Execute sync run + ALL upserts inside a single atomic DB transaction so partial failures roll back completely.
    const committed = await this.db.$transaction(async (tx) => {
      const run = await tx.liveDataSyncRun.create({
        data: {
          providerId: input.provider,
          sourceUrl: input.rows[0]?.sourceUrl ?? policy.sourceUrl,
          status: 'SUCCEEDED',
          freshnessStatus: allAuthorized ? 'LIVE' : 'DEMO_ONLY',
          httpStatus: null,
          startedAt,
          finishedAt: new Date(),
          durationMs: Math.max(0, Date.now() - startedAt.getTime()),
          recordsFetched: input.rows.length,
          recordsPersisted: input.rows.length,
          recordsRejected: 0,
          checksumSha256: hash,
          sourcePublishedAt: new Date(`${input.rows[0]!.effectiveDate}T00:00:00Z`),
          licenseTag: policy.licenseTag,
          isNonCommercialDev: !allAuthorized,
        },
      });
      let persisted = 0;
      for (const r of input.rows) {
        const effDate = new Date(`${r.effectiveDate}T00:00:00Z`);
        const readFresh = computeFreshnessAtReadTime(r.effectiveDate, todayIso);
        const authorized = r.isAuthorizedCommercial === true;
        const rowFreshness: LiveDataFreshness = authorized
          ? (readFresh === 'UNAVAILABLE' ? 'STALE' : readFresh)
          : 'DEMO_ONLY';
        await tx.fuelPriceRecord.upsert({
          where: {
            provider_effectiveDate_provincePlateCode_districtName_brand_fuelTypeRaw: {
              provider: input.provider,
              effectiveDate: effDate,
              provincePlateCode: r.provincePlateCode,
              districtName: r.districtName || '',
              brand: r.brand || '',
              fuelTypeRaw: r.fuelTypeRaw,
            },
          },
          create: {
            provider: input.provider,
            effectiveDate: effDate,
            provincePlateCode: r.provincePlateCode,
            provinceName: r.provinceName ?? null,
            districtName: r.districtName || '',
            granularity: r.granularity,
            brand: r.brand || '',
            fuelTypeRaw: r.fuelTypeRaw,
            fuelCategory: r.fuelCategory,
            unit: r.unit,
            taxBasis: r.taxBasis,
            priceTry: r.priceTry.toFixed(6),
            currency: 'TRY',
            freshnessStatus: rowFreshness,
            isAuthorizedCommercial: authorized,
            sourceSha256: hash,
            provenanceNote: r.provenanceNote ?? null,
            sourceUrl: r.sourceUrl,
            fetchedAt: new Date(),
            syncRunId: run.id,
          },
          update: {
            provinceName: r.provinceName ?? null,
            granularity: r.granularity,
            fuelCategory: r.fuelCategory,
            unit: r.unit,
            taxBasis: r.taxBasis,
            priceTry: r.priceTry.toFixed(6),
            freshnessStatus: rowFreshness,
            isAuthorizedCommercial: authorized,
            sourceSha256: hash,
            provenanceNote: r.provenanceNote ?? null,
            sourceUrl: r.sourceUrl,
            fetchedAt: new Date(),
            syncRunId: run.id,
          },
        });
        persisted++;
      }
      return { syncRunId: run.id, persisted, checksumSha256: hash };
    });

    // Success is reported ONLY after the DB transaction has committed cleanly.
    return committed;
  }

  async ingestTollAssetsAndGaps(params: { assetsPath: string; gapsPath: string }) {
    const assetsRaw = JSON.parse(await readFile(params.assetsPath, 'utf-8')) as Array<{
      assetCode: string;
      assetType: 'BRIDGE' | 'PLAZA' | 'BARRIER' | 'SEGMENT';
      operatorCode: string;
      corridorCode: string;
      corridorName: string;
      plazaName: string;
      direction: string;
      osmType: string;
      osmId: number;
      osmWayIds: number[];
      lat: number;
      lng: number;
      matchedDatasetId: string;
      matchConfidence: number;
      sourceProvenance: string;
    }>;

    let assetsPersisted = 0;
    for (const a of assetsRaw) {
      await this.db.$executeRaw`
        INSERT INTO "TollAssetLocation" (
          "id", "assetCode", "assetType", "operatorCode", "corridorCode", "corridorName",
          "plazaName", "direction", "osmType", "osmId", "osmWayIds", "lat", "lng", "geom",
          "matchedDatasetId", "matchConfidence", "sourceProvenance", "updatedAt"
        ) VALUES (
          gen_random_uuid(), ${a.assetCode}, ${a.assetType}::"TollAssetType", ${a.operatorCode},
          ${a.corridorCode}, ${a.corridorName}, ${a.plazaName}, ${a.direction},
          ${a.osmType}, ${BigInt(a.osmId)}, ${a.osmWayIds.map((x) => BigInt(x))}::bigint[],
          ${a.lat}, ${a.lng}, ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326),
          ${a.matchedDatasetId}, ${a.matchConfidence}, ${a.sourceProvenance}, NOW()
        )
        ON CONFLICT ("assetCode") DO UPDATE SET
          "lat" = EXCLUDED."lat",
          "lng" = EXCLUDED."lng",
          "geom" = EXCLUDED."geom",
          "matchedDatasetId" = EXCLUDED."matchedDatasetId",
          "matchConfidence" = EXCLUDED."matchConfidence",
          "sourceProvenance" = EXCLUDED."sourceProvenance",
          "updatedAt" = NOW()
      `;
      assetsPersisted++;
    }

    const gapsRaw = JSON.parse(await readFile(params.gapsPath, 'utf-8')) as {
      corridors: Array<{
        ref: string;
        corridorCode: string;
        corridorName: string;
        totalKm: number;
        tollYesKm: number;
        tollNoKm: number;
        tollMissingKm: number;
        missingTagPct: number;
        tollMissingWays: number;
        severity: string;
        sampleMissingWayIds: number[];
      }>;
    };
    const datasetId = assetsRaw[0]?.matchedDatasetId ?? 'turkey-probe-a1a01197';
    let gapsPersisted = 0;
    for (const g of gapsRaw.corridors) {
      await this.db.tollOsmGapFinding.upsert({
        where: { datasetId_corridorRef: { datasetId, corridorRef: g.ref } },
        create: {
          datasetId,
          corridorRef: g.ref,
          corridorCode: g.corridorCode,
          corridorName: g.corridorName,
          totalKm: g.totalKm,
          tollYesKm: g.tollYesKm,
          tollNoKm: g.tollNoKm,
          tollMissingKm: g.tollMissingKm,
          missingTagPct: g.missingTagPct,
          tollMissingWays: g.tollMissingWays,
          severity: g.severity,
          sampleMissingWayIds: g.sampleMissingWayIds.map((x) => BigInt(x)),
        },
        update: {
          totalKm: g.totalKm,
          tollYesKm: g.tollYesKm,
          tollNoKm: g.tollNoKm,
          tollMissingKm: g.tollMissingKm,
          missingTagPct: g.missingTagPct,
          tollMissingWays: g.tollMissingWays,
          severity: g.severity,
          sampleMissingWayIds: g.sampleMissingWayIds.map((x) => BigInt(x)),
          detectedAt: new Date(),
        },
      });
      gapsPersisted++;
    }
    return { assetsPersisted, gapsPersisted, datasetId };
  }

  async getTollAssets(corridorCode?: string) {
    const rows = await this.db.tollAssetLocation.findMany({
      where: corridorCode ? { corridorCode } : undefined,
      orderBy: [{ assetType: 'asc' }, { corridorCode: 'asc' }, { plazaName: 'asc' }],
      take: 500,
    });
    return rows.map((r) => ({
      assetCode: r.assetCode,
      assetType: r.assetType,
      operatorCode: r.operatorCode,
      corridorCode: r.corridorCode,
      corridorName: r.corridorName,
      plazaName: r.plazaName,
      direction: r.direction,
      osmType: r.osmType,
      osmId: r.osmId.toString(),
      osmWayIds: r.osmWayIds.map((w) => w.toString()),
      lat: r.lat,
      lng: r.lng,
      matchedDatasetId: r.matchedDatasetId,
      matchConfidence: r.matchConfidence,
      sourceProvenance: r.sourceProvenance,
    }));
  }

  async getTollOsmGaps() {
    const rows = await this.db.tollOsmGapFinding.findMany({
      orderBy: [{ missingTagPct: 'desc' }, { corridorRef: 'asc' }],
    });
    return rows.map((r) => ({
      datasetId: r.datasetId,
      corridorRef: r.corridorRef,
      corridorCode: r.corridorCode,
      corridorName: r.corridorName,
      totalKm: r.totalKm,
      tollYesKm: r.tollYesKm,
      tollNoKm: r.tollNoKm,
      tollMissingKm: r.tollMissingKm,
      missingTagPct: r.missingTagPct,
      tollMissingWays: r.tollMissingWays,
      severity: r.severity as 'LOW' | 'MEDIUM' | 'HIGH',
      sampleMissingWayIds: r.sampleMissingWayIds.map((w) => w.toString()),
      detectedAt: r.detectedAt.toISOString(),
    }));
  }

  async getReferenceBundle(params: {
    date: string;
    targetCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
    provincePlateCode?: number;
    provincePlateCodes?: readonly number[];
  }): Promise<LiveDataReferenceBundle> {
    const targetCurrency = params.targetCurrency ?? 'TRY';
    const day = params.date.slice(0, 10);
    const missingComponents: string[] = [];
    const requestedPlates = params.provincePlateCodes && params.provincePlateCodes.length > 0
      ? Array.from(new Set(params.provincePlateCodes.filter((p) => Number.isInteger(p) && p >= 1 && p <= 81)))
      : (params.provincePlateCode !== undefined ? [params.provincePlateCode] : []);

    const [latestFx, candidateFuelRows, tollCount, tollAssetsCount, osmGapCount, distinctVersions] = await Promise.all([
      this.db.fxRateRecord.findFirst({
        where: { provider: 'TCMB_FX', rateDate: { lte: new Date(`${day}T00:00:00Z`) } },
        orderBy: { rateDate: 'desc' },
      }),
      this.db.fuelPriceRecord.findMany({
        where: {
          isAuthorizedCommercial: true,
          taxBasis: { not: 'EXCLUSIVE' },
          effectiveDate: { lte: new Date(`${day}T00:00:00Z`) },
          ...(requestedPlates.length > 0 ? { provincePlateCode: { in: [0, ...requestedPlates] } } : {}),
        },
        orderBy: [{ effectiveDate: 'desc' }, { provincePlateCode: 'desc' }, { brand: 'asc' }],
        take: 400,
      }),
      this.db.tollTariffRecord.count({ where: { provider: 'KGM_TOLLS' } }),
      this.db.tollAssetLocation.count(),
      this.db.tollOsmGapFinding.count({ where: { tollMissingKm: { gt: 0 } } }),
      this.db.tollTariffRecord.findMany({
        where: { provider: 'KGM_TOLLS' },
        distinct: ['corridorCode', 'tariffVersion'],
        select: { corridorCode: true, tariffVersion: true },
      }),
    ]);

    const fxExchange: LiveDataReferenceBundle['fx']['exchange'] = [];
    let fxFreshness: LiveDataFreshness = 'UNAVAILABLE';
    if (latestFx) {
      const fxRows = await this.db.fxRateRecord.findMany({
        where: { provider: 'TCMB_FX', rateDate: latestFx.rateDate },
      });
      const rateDateStr = latestFx.rateDate.toISOString().slice(0, 10);
      const ageDays = Math.abs((Date.parse(`${day}T00:00:00Z`) - latestFx.rateDate.getTime()) / 86_400_000);
      fxFreshness = ageDays <= 5 ? 'LIVE' : 'STALE';
      for (const r of fxRows) {
        if (!['EUR', 'USD', 'GBP'].includes(r.currencyCode)) continue;
        const rawRate = r.forexSelling ?? r.forexBuying;
        if (!rawRate) continue;
        const perUnit = Number(rawRate) / Math.max(1, r.unit);
        if (!Number.isFinite(perUnit) || perUnit <= 0) continue;
        const src = { label: `TCMB_FX:${r.bulletinNo ?? rateDateStr}`, evidence: 'A' as const };
        fxExchange.push({
          date: rateDateStr,
          from: r.currencyCode,
          to: 'TRY',
          rate: perUnit.toFixed(6),
          source: src,
        });
        // Emit inverse TRY -> FX pair because @freightos/cpie convert() requires exact directional pair match.
        fxExchange.push({
          date: rateDateStr,
          from: 'TRY',
          to: r.currencyCode,
          rate: (1 / perUnit).toFixed(8),
          source: src,
        });
      }
      if (fxFreshness === 'STALE') missingComponents.push('FX_RATE_STALE');
    } else {
      missingComponents.push('FX_RATES_UNAVAILABLE');
    }

    // AUD-06, AUD-07, AUD-18: Recompute freshness at read time, exclude future/stale/non-litre rows,
    // prefer requested route province(s) in order, and deterministically aggregate brands by median.
    const pickFuel = (cat: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS') => {
      const validRows = candidateFuelRows
        .filter((r) => r.fuelCategory === cat && isValidFuelUnitForCategory(cat, r.unit))
        .map((r) => {
          const effIso = r.effectiveDate.toISOString().slice(0, 10);
          return { row: r, effIso, readFreshness: computeFreshnessAtReadTime(effIso, day) };
        })
        .filter((x) => x.readFreshness === 'LIVE' || x.readFreshness === 'FRESH');

      if (validRows.length === 0) return null;

      let pool = validRows;
      let aggMethod = 'PROVINCE_MEDIAN_LATEST_DATE';
      if (requestedPlates.length > 0) {
        const matchedPlate = requestedPlates.find((pl) => validRows.some((x) => x.row.provincePlateCode === pl));
        if (matchedPlate !== undefined) {
          pool = validRows.filter((x) => x.row.provincePlateCode === matchedPlate);
        } else {
          const nat = validRows.filter((x) => x.row.provincePlateCode === 0 || x.row.granularity === 'NATIONAL');
          if (nat.length > 0) {
            pool = nat;
            aggMethod = 'NATIONAL_LATEST_DATE';
          } else {
            return null;
          }
        }
      } else {
        const firstPlate = validRows.find((x) => x.row.provincePlateCode > 0)?.row.provincePlateCode;
        if (firstPlate !== undefined) {
          pool = validRows.filter((x) => x.row.provincePlateCode === firstPlate);
        } else {
          aggMethod = 'NATIONAL_LATEST_DATE';
        }
      }

      const latestDate = pool.reduce((m, x) => (x.effIso > m ? x.effIso : m), pool[0]!.effIso);
      const sameDate = pool
        .filter((x) => x.effIso === latestDate)
        .sort((a, b) => (a.row.brand ?? '').localeCompare(b.row.brand ?? '') || Number(a.row.priceTry) - Number(b.row.priceTry));
      const rep = sameDate[0]!;
      const priceTry = sameDate.length === 1
        ? rep.row.priceTry.toFixed(6)
        : deterministicMedianPrice(sameDate.map((x) => x.row.priceTry.toFixed(6)));

      return {
        priceTry,
        effectiveDate: rep.effIso,
        provider: rep.row.provider,
        freshness: rep.readFreshness as LiveDataFreshness,
        granularity: rep.row.granularity,
        provincePlateCode: rep.row.provincePlateCode || null,
        provinceName: rep.row.provinceName,
        isAuthorizedCommercial: rep.row.isAuthorizedCommercial,
        sampleCount: sameDate.length,
        aggregationMethod: sameDate.length === 1 ? 'SINGLE_OBSERVATION' : aggMethod,
      };
    };

    const diesel = pickFuel('DIESEL');
    const gasoline95 = pickFuel('GASOLINE_95');
    const lpgAutogas = pickFuel('LPG_AUTOGAS');
    const missingFuelCategories: string[] = [];
    if (!diesel) {
      missingFuelCategories.push('DIESEL');
      missingComponents.push('FUEL_DIESEL_UNAVAILABLE');
    }
    if (!gasoline95) missingFuelCategories.push('GASOLINE_95');
    if (!lpgAutogas) missingFuelCategories.push('LPG_AUTOGAS');

    if (tollCount === 0) missingComponents.push('KGM_TOLL_MATRIX_UNAVAILABLE');

    return {
      requestedDate: day,
      targetCurrency,
      fx: {
        source: 'TCMB_FX',
        freshness: fxFreshness,
        bulletinNo: latestFx?.bulletinNo ?? null,
        rateDate: latestFx ? latestFx.rateDate.toISOString().slice(0, 10) : null,
        pairCount: fxExchange.length,
        exchange: fxExchange,
      },
      fuel: {
        diesel,
        gasoline95,
        lpgAutogas,
        missingFuelCategories,
      },
      tolls: {
        provider: 'KGM_TOLLS',
        freshness: tollCount > 0 ? 'LIVE' : 'UNAVAILABLE',
        tariffVersionCount: new Set(distinctVersions.map((v) => v.tariffVersion)).size,
        corridorCount: new Set(distinctVersions.map((v) => v.corridorCode).filter(Boolean)).size,
        tariffRowCount: tollCount,
        mappedAssetCount: tollAssetsCount,
        osmGapCorridorCount: osmGapCount,
      },
      missingComponents,
    };
  }

  async getTrafficSummary(region?: string) {
    const [latestLive, history, closures] = await Promise.all([
      this.db.trafficObservationRecord.findFirst({
        where: { provider: 'IBB_OPEN_DATA', trafficIndexAnadolu: { not: null } },
        orderBy: { observedAt: 'desc' },
      }),
      this.db.trafficObservationRecord.findMany({
        where: { provider: 'IBB_OPEN_DATA', observationKind: 'INDEX' },
        orderBy: { observedAt: 'desc' },
        take: 48,
      }),
      this.db.trafficObservationRecord.findMany({
        where: {
          provider: 'KGM_ROAD_CLOSURES',
          ...(region ? { region: { contains: region, mode: 'insensitive' } } : {}),
        },
        orderBy: [{ severity: 'asc' }, { observedAt: 'desc' }],
        take: 100,
      }),
    ]);
    return {
      ibbLive: latestLive
        ? {
            trafficIndex: latestLive.trafficIndex,
            trafficIndexAnadolu: latestLive.trafficIndexAnadolu,
            trafficIndexAvrupa: latestLive.trafficIndexAvrupa,
            severity: latestLive.severity,
            observedAt: latestLive.observedAt.toISOString(),
            licenseTag: latestLive.licenseTag,
            sourceUrl: latestLive.sourceUrl,
          }
        : null,
      historyCount: history.length,
      closures: closures.map((c) => ({
        observationKey: c.observationKey,
        kind: c.observationKind,
        region: c.region,
        corridorRef: c.corridorRef,
        roadName: c.roadName,
        reason: c.reason,
        severity: c.severity,
        startKm: c.startKm,
        endKm: c.endKm,
        description: c.description,
        observedAt: c.observedAt.toISOString(),
      })),
    };
  }

  async getWeatherSummary() {
    const rows = await this.db.weatherForecastSnapshot.findMany({
      orderBy: [{ validAt: 'asc' }, { fetchedAt: 'desc' }],
      take: 80,
    });
    return rows.map((r) => ({
      provider: r.provider,
      gridLat: r.gridLat.toFixed(2),
      gridLon: r.gridLon.toFixed(2),
      validAt: r.validAt.toISOString(),
      temperatureC: r.temperatureC?.toFixed(2) ?? null,
      precipitationMm: r.precipitationMm?.toFixed(2) ?? null,
      snowCmPerHr: r.snowCmPerHr?.toFixed(2) ?? null,
      visibilityM: r.visibilityM,
      windSpeedKmh: r.windSpeedKmh?.toFixed(2) ?? null,
      icingRisk: r.icingRisk,
      roadRiskLevel: r.roadRiskLevel,
      licenseTag: r.licenseTag,
      isNonCommercialDev: r.isNonCommercialDev,
    }));
  }

  async getFuelCoverageSummary() {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rows = await this.db.fuelPriceRecord.groupBy({
      by: ['provincePlateCode', 'fuelCategory', 'isAuthorizedCommercial'],
      _count: { _all: true },
      _max: { effectiveDate: true },
    });
    const breakdown = rows.map((r) => {
      const latestIso = r._max.effectiveDate?.toISOString().slice(0, 10) ?? null;
      const freshnessStatus = !r.isAuthorizedCommercial
        ? 'DEMO_ONLY'
        : latestIso
          ? computeFreshnessAtReadTime(latestIso, todayIso)
          : 'UNAVAILABLE';
      return {
        provincePlateCode: r.provincePlateCode,
        fuelCategory: r.fuelCategory,
        freshnessStatus,
        rowCount: r._count._all,
        latestEffectiveDate: latestIso,
      };
    });
    const coveredProvinces = new Set(
      breakdown
        .filter((r) => r.provincePlateCode >= 1 && r.provincePlateCode <= 81 && (r.freshnessStatus === 'LIVE' || r.freshnessStatus === 'FRESH'))
        .map((r) => r.provincePlateCode),
    );
    return {
      totalProvinces: 81,
      freshCoveredProvinceCount: coveredProvinces.size,
      freshCoveredProvinces: Array.from(coveredProvinces).sort((a, b) => a - b),
      breakdown,
    };
  }

  /**
   * F5-02: Server-side verified fuel evaluation.
   * Reads ONLY stored PostgreSQL FuelPriceRecord rows — NEVER trusts client-supplied
   * authorization flags, granularity labels, prices, or observation dates.
   */
  async evaluateServerRefuelStops(params: {
    fuelCategory?: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
    provincePlateCodes?: readonly number[];
    litresPer100Km: number;
    tankCapacityLitres: number;
    remainingFuelLitres: number | null;
    driverCostPerHourTry: string | null;
  }) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const fuelCat = params.fuelCategory ?? 'DIESEL';
    const plates = params.provincePlateCodes?.filter(p => Number.isInteger(p) && p >= 1 && p <= 81) ?? [];

    const dbRows = await this.db.fuelPriceRecord.findMany({
      where: {
        fuelCategory: fuelCat,
        taxBasis: { not: 'EXCLUSIVE' },
        ...(plates.length > 0 ? { provincePlateCode: { in: plates } } : {}),
      },
      orderBy: [{ effectiveDate: 'desc' }, { fetchedAt: 'desc' }],
      take: 100,
    });

    const authorizedFresh = dbRows.filter(r => {
      if (!r.isAuthorizedCommercial) return false;
      const effIso = r.effectiveDate.toISOString().slice(0, 10);
      const fr = computeFreshnessAtReadTime(effIso, todayIso);
      return fr === 'LIVE' || fr === 'FRESH';
    });

    // Separate province/national references (NEVER promoted to station prices!) from verified STATION rows.
    const referencePrices = authorizedFresh
      .filter(r => r.granularity !== 'STATION')
      .slice(0, 20)
      .map(r => ({
        provider: r.provider,
        granularity: r.granularity,
        provincePlateCode: r.provincePlateCode || null,
        provinceName: r.provinceName ?? null,
        priceTryPerLitre: r.priceTry.toFixed(2),
        unit: r.unit,
        effectiveDate: r.effectiveDate.toISOString().slice(0, 10),
        freshness: computeFreshnessAtReadTime(r.effectiveDate.toISOString().slice(0, 10), todayIso),
        warning: 'PROVINCE_OR_NATIONAL_REFERENCE_NOT_STATION_PRICE' as const,
      }));

    // Baseline strictly derived from server-side verified reference median when available; else UNAVAILABLE (never fabricated).
    const baselinePriceTryPerLitre = referencePrices.length > 0
      ? deterministicMedianPrice(referencePrices.map(r => r.priceTryPerLitre))
      : null;

    // Only real DB STATION rows with verified authorization enter rankVerifiedRefuelStops.
    const stationRows = authorizedFresh.filter(r => r.granularity === 'STATION');
    const items = baselinePriceTryPerLitre && stationRows.length > 0
      ? rankVerifiedRefuelStops({
          baselinePriceTryPerLitre,
          litresPer100Km: params.litresPer100Km,
          tankCapacityLitres: params.tankCapacityLitres,
          remainingFuelLitres: params.remainingFuelLitres,
          driverCostPerHourTry: params.driverCostPerHourTry,
          nowDateIso: todayIso,
          candidates: stationRows.map(r => ({
            station: {
              stationId: r.id,
              brand: r.brand || 'UNKNOWN',
              stationName: r.districtName || r.provinceName || null,
              provincePlateCode: r.provincePlateCode,
              // Coordinates require a dedicated verified station directory; absent coords remain null -> REJECTED_INVALID.
              lat: null,
              lng: null,
              fuelCategory: r.fuelCategory as 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS',
              unit: r.unit.toUpperCase(),
              currency: r.currency,
              pricePerUnit: r.priceTry.toFixed(4),
              effectiveDate: r.effectiveDate.toISOString().slice(0, 10),
              granularity: 'STATION' as const,
              isAuthorizedCommercial: r.isAuthorizedCommercial,
              provenanceNote: r.provenanceNote ?? r.sourceUrl,
            },
            distanceToStopKm: null,
            detourKm: null,
            detourTollCostTry: null,
            detourTimeMinutes: null,
          })),
        })
      : [];

    const coverageStatus: 'PARTIAL' | 'UNAVAILABLE' =
      stationRows.length > 0 || referencePrices.length > 0 ? 'PARTIAL' : 'UNAVAILABLE';
    return {
      evaluatedAtDate: todayIso,
      fuelCategory: fuelCat,
      coverageStatus,
      liveStationFeedAvailable: false as const,
      sourceMode: stationRows.length > 0 ? 'STORED_MANUAL_OR_OPERATOR_STATIONS' : (referencePrices.length > 0 ? 'REFERENCE_ONLY' : 'UNAVAILABLE'),
      baselineSource: baselinePriceTryPerLitre ? 'SERVER_DB_MEDIAN_REFERENCE' : 'UNAVAILABLE',
      baselinePriceTryPerLitre: baselinePriceTryPerLitre ? Number(baselinePriceTryPerLitre).toFixed(2) : null,
      storedDbRowsScanned: dbRows.length,
      stationCount: stationRows.length,
      referencePrices,
      items,
      disclaimerTr:
        'Canlı ulusal istasyon fiyat API’si yoktur; sonuçlar yalnızca sunucudaki yetkili ve taze PostgreSQL kayıtlarından üretilir. İl ortalamaları istasyon fiyatı olarak sunulmaz.',
    };
  }

  /**
   * F5-02: Server-side parking & border wait evaluation.
   * Reads stored LocationReference (static parking only, availability ALWAYS UNAVAILABLE)
   * and stored TrafficObservationRecord (border wait observations, never trusting client claims).
   */
  async evaluateServerParkingAndBorder(params: {
    organizationId: string;
    maxDetourKm: number;
    hasVerifiedDriverHistory: boolean;
    gateCode?: string;
    direction?: 'EXIT_TR' | 'ENTRY_TR' | 'BOTH';
    borderAlreadyIncludedInRoute: boolean;
  }) {
    const nowIso = new Date().toISOString();
    const gate = params.gateCode?.trim().toUpperCase() || null;

    const [staticParkingRows, borderObsRows] = await Promise.all([
      this.db.locationReference.findMany({
        where: {
          organizationId: params.organizationId,
          kind: { in: ['TRUCK_PARKING', 'REST_AREA', 'PARKING'] },
          lat: { not: null },
          lng: { not: null },
        },
        orderBy: { recordedAt: 'desc' },
        take: 25,
      }),
      this.db.trafficObservationRecord.findMany({
        where: {
          observationKind: { in: ['BORDER_WAIT', 'BORDER'] },
          ...(gate ? { corridorRef: { contains: gate, mode: 'insensitive' } } : {}),
        },
        orderBy: { observedAt: 'desc' },
        take: 10,
      }),
    ]);

    const facilities = staticParkingRows.map(r => {
      const meta = (r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata))
        ? (r.metadata as Record<string, unknown>)
        : {};
      // Never assume stored generic parking references are HGV-suitable without explicit metadata verification.
      const hgvSuitable = meta.hgvSuitable === true;
      return {
        facilityId: r.id,
        name: r.normalizedAddress || r.originalAddress || r.city || 'Kayıtlı Park Alanı',
        lat: r.lat!,
        lng: r.lng!,
        countryCode: r.countryCode || 'TR',
        // Stored static entries NEVER assert live occupancy.
        sourceKind: 'STATIC_OSM' as const,
        hgvSuitable,
        totalSpaces: null,
        availableSpaces: null,
        availabilityStatus: 'UNAVAILABLE' as const,
        reservationSupported: false as const,
        detourKm: null,
        observedAtIso: r.recordedAt.toISOString(),
        sourceLabel: r.source || 'STATIC_LOCATION_REFERENCE',
        amenities: [],
      };
    });

    const obsRow = borderObsRows[0] ?? null;
    const borderObservation = obsRow
      ? {
          gateCode: obsRow.corridorRef || gate || 'UNKNOWN',
          gateName: obsRow.roadName || obsRow.region || 'Sınır Kapısı',
          direction: params.direction ?? 'BOTH',
          waitKind: 'UNAVAILABLE' as const,
          waitMinutes: null,
          sourceLabel: obsRow.provider,
          observedAtIso: obsRow.observedAt.toISOString(),
        }
      : null;

    // Never trust client-supplied hasVerifiedDriverHistory without a verified tachograph/driver-history feed.
    const verifiedDriverHistoryAvailable = false;
    return {
      evaluatedAtIso: nowIso,
      liveParkingFeedAvailable: false as const,
      liveBorderFeedAvailable: false as const,
      driverHistoryVerificationStatus: 'UNAVAILABLE_NO_TACHOGRAPH_FEED' as const,
      parkingCoverageStatus: staticParkingRows.length > 0 ? ('PARTIAL' as const) : ('UNAVAILABLE' as const),
      borderCoverageStatus: borderObsRows.length > 0 ? ('PARTIAL' as const) : ('UNAVAILABLE' as const),
      storedStaticParkingCount: staticParkingRows.length,
      storedBorderObservationCount: borderObsRows.length,
      parking: evaluateRouteRestAndParkingStops({
        facilities,
        maxDetourKm: params.maxDetourKm,
        nowIso,
        hasVerifiedDriverHistory: verifiedDriverHistoryAvailable,
      }),
      border: evaluateBorderWaitImpact({
        observation: borderObservation,
        alreadyIncludedInRouteMinutes: params.borderAlreadyIncludedInRoute,
        nowIso,
      }),
    };
  }
}
