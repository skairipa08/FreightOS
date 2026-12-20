import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type {
  LiveDataFreshness,
  LiveDataProviderHealth,
  LiveDataProviderId,
  LiveDataSnapshot,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { CONFIG, type Config } from '../config';
import { Database } from '../database';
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
} from './providers';

const ALL_SYNCABLE_PROVIDERS: LiveDataProviderId[] = [
  'TCMB_FX',
  'EPDK_FUEL_LPG',
  'EPDK_FUEL_PETROL',
  'KGM_TOLLS',
  'GEOFABRIK_OSM',
  'VALHALLA_ROUTING',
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
                provider_effectiveDate_provincePlateCode_brand_fuelTypeRaw: {
                  provider: 'EPDK_FUEL_LPG',
                  effectiveDate: effDate,
                  provincePlateCode: p.provincePlateCode,
                  brand: p.brand,
                  fuelTypeRaw: p.fuelTypeRaw,
                },
              },
              create: {
                provider: 'EPDK_FUEL_LPG',
                effectiveDate: effDate,
                provincePlateCode: p.provincePlateCode,
                provinceName: p.provinceName,
                brand: p.brand,
                fuelTypeRaw: p.fuelTypeRaw,
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                priceTry: p.priceTry,
                currency: 'TRY',
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                provinceName: p.provinceName,
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                priceTry: p.priceTry,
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
          const data = await fetchEpdkPetrolPrices(this.http, epdkProvinces, httpTimeoutMs, maxRetries);
          if (data.prices.length === 0) {
            return recordRun({
              status: 'FAILED',
              freshnessStatus: data.rateLimited ? 'DEGRADED' : 'UNAVAILABLE',
              sourceUrl: data.sourceUrl,
              httpStatus: data.httpStatus || null,
              durationMs: data.durationMs,
              checksumSha256: data.sha256,
              errorCode: data.rateLimited ? 'EPDK_THROTTLED_429' : 'EPDK_PETROL_EMPTY_NULL',
              errorMessage: data.rateLimited
                ? `EPDK API gateway rate-limited request (HTTP 429 ERR-224). Queried=${data.provincesQueried}.`
                : `EPDK petrol API returned empty/null for ${data.nullResponses}/${data.provincesQueried} provinces.`,
              metadata: {
                provincesQueried: data.provincesQueried,
                nullResponses: data.nullResponses,
                rateLimited: data.rateLimited,
              },
            });
          }
          const finishedAt = new Date();
          const partial = data.rateLimited || data.nullResponses > 0 || data.rejected > 0;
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
                provincesQueried: data.provincesQueried,
                nullResponses: data.nullResponses,
                rateLimited: data.rateLimited,
              },
            },
          });
          for (const p of data.prices) {
            const effDate = new Date(`${p.effectiveDate}T00:00:00Z`);
            await this.db.fuelPriceRecord.upsert({
              where: {
                provider_effectiveDate_provincePlateCode_brand_fuelTypeRaw: {
                  provider: 'EPDK_FUEL_PETROL',
                  effectiveDate: effDate,
                  provincePlateCode: p.provincePlateCode,
                  brand: p.brand,
                  fuelTypeRaw: p.fuelTypeRaw,
                },
              },
              create: {
                provider: 'EPDK_FUEL_PETROL',
                effectiveDate: effDate,
                provincePlateCode: p.provincePlateCode,
                provinceName: p.provinceName,
                brand: p.brand,
                fuelTypeRaw: p.fuelTypeRaw,
                fuelCategory: p.fuelCategory,
                unit: p.unit,
                priceTry: p.priceTry,
                currency: 'TRY',
                sourceUrl: data.sourceUrl,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                provinceName: p.provinceName,
                fuelCategory: p.fuelCategory,
                priceTry: p.priceTry,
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
          const hasEntries = data.entries.length > 0;
          const status: 'SUCCEEDED' | 'PARTIAL' = hasEntries && data.rejected === 0 ? 'SUCCEEDED' : 'PARTIAL';
          const freshness: LiveDataFreshness = hasEntries && data.rejected === 0 ? 'LIVE' : 'PARTIAL';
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
              recordsFetched: data.entries.length + data.rejected,
              recordsPersisted: data.entries.length,
              recordsRejected: data.rejected,
              checksumSha256: data.sha256,
              sourcePublishedAt: hasEntries ? new Date('2026-11-02T13:14:00Z') : null,
              validUntil: new Date(finishedAt.getTime() + policy.freshWindowHours * 3_600_000),
              licenseTag: policy.licenseTag,
              errorCode: hasEntries ? null : 'PDF_EXTRACTION_PENDING',
              errorMessage: hasEntries
                ? null
                : `Catalogued ${data.pdfCount} official 2026 KGM PDFs; structured tariff JSON import path not configured.`,
              metadata: { pdfCount: data.pdfCount, pdfUrls: data.pdfUrls },
            },
          });

          for (const e of data.entries) {
            await this.db.tollTariffRecord.upsert({
              where: {
                provider_effectiveYear_corridorName_entryPlaza_exitPlaza_vehicleClass: {
                  provider: 'KGM_TOLLS',
                  effectiveYear: e.effectiveYear,
                  corridorName: e.corridorName,
                  entryPlaza: e.entryPlaza,
                  exitPlaza: e.exitPlaza,
                  vehicleClass: e.vehicleClass,
                },
              },
              create: {
                provider: 'KGM_TOLLS',
                sourceDocument: e.sourceDocument,
                sourceUrl: e.sourceUrl,
                sourceLastModified: e.sourceLastModified ? new Date(e.sourceLastModified) : null,
                sourceSha256: e.sourceSha256,
                corridorName: e.corridorName,
                entryPlaza: e.entryPlaza,
                exitPlaza: e.exitPlaza,
                vehicleClass: e.vehicleClass,
                vehicleClassLabel: e.vehicleClassLabel,
                amountTry: e.amountTry.toFixed(2),
                currency: 'TRY',
                effectiveYear: e.effectiveYear,
                effectiveFrom: e.effectiveFrom ? new Date(`${e.effectiveFrom}T00:00:00Z`) : null,
                isBotConcession: e.isBotConcession,
                verificationLevel: e.verificationLevel,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
              update: {
                sourceDocument: e.sourceDocument,
                sourceUrl: e.sourceUrl,
                sourceLastModified: e.sourceLastModified ? new Date(e.sourceLastModified) : null,
                sourceSha256: e.sourceSha256,
                vehicleClassLabel: e.vehicleClassLabel,
                amountTry: e.amountTry.toFixed(2),
                effectiveFrom: e.effectiveFrom ? new Date(`${e.effectiveFrom}T00:00:00Z`) : null,
                isBotConcession: e.isBotConcession,
                verificationLevel: e.verificationLevel,
                fetchedAt: finishedAt,
                syncRunId: run.id,
              },
            });
          }

          await this.upsertCache({
            providerId,
            cacheKey: 'catalog_2026',
            payload: { pdfCount: data.pdfCount, importedEntries: data.entries.length },
            licenseTag: policy.licenseTag,
            sourcePublishedAt: hasEntries ? new Date('2026-11-02T13:14:00Z') : null,
            freshHours: policy.freshWindowHours,
            staleHours: policy.staleWindowHours,
          });
          return {
            providerId,
            status,
            freshness,
            recordsFetched: data.entries.length + data.rejected,
            recordsPersisted: data.entries.length,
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
      'KGM_TOLLS',
      'GEOFABRIK_OSM',
      'VALHALLA_ROUTING',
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
      tollCount,
      osmCount,
      valhallaCount,
      weatherCount,
    ] = await Promise.all([
      this.db.liveDataSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 200 }),
      this.db.fxRateRecord.count({ where: { provider: 'TCMB_FX' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'EPDK_FUEL_LPG' } }),
      this.db.fuelPriceRecord.count({ where: { provider: 'EPDK_FUEL_PETROL' } }),
      this.db.tollTariffRecord.count({ where: { provider: 'KGM_TOLLS' } }),
      this.db.osmDatasetSnapshot.count({ where: { provider: 'GEOFABRIK_OSM' } }),
      this.db.osmDatasetSnapshot.count({ where: { provider: 'VALHALLA_ROUTING' } }),
      this.db.weatherForecastSnapshot.count({ where: { provider: 'OPEN_METEO' } }),
    ]);

    const recordCounts: Record<LiveDataProviderId, number> = {
      TCMB_FX: fxCount,
      EPDK_FUEL_LPG: lpgCount,
      EPDK_FUEL_PETROL: petrolCount,
      KGM_TOLLS: tollCount,
      GEOFABRIK_OSM: osmCount,
      VALHALLA_ROUTING: valhallaCount,
      OPEN_METEO: weatherCount,
      MET_NORWAY: 0,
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
        || providerId === 'KGM_TOLLS'
        || providerId === 'GEOFABRIK_OSM'
        || providerId === 'VALHALLA_ROUTING'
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
        || providerId === 'KGM_TOLLS'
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
        blockersTr.push('2026 KGM PDF tarifeleri kataloglandı; yapılandırılmış JSON aktarım dosyası bekleniyor.');
        blockersEn.push('2026 KGM PDFs catalogued; structured tariff JSON import is pending.');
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
    const rows = await this.db.fuelPriceRecord.findMany({
      where: provincePlateCode !== undefined ? { provincePlateCode } : undefined,
      orderBy: [{ effectiveDate: 'desc' }, { provider: 'asc' }, { fuelTypeRaw: 'asc' }],
      take: 200,
    });
    return rows.map((r) => ({
      provider: r.provider,
      effectiveDate: r.effectiveDate.toISOString().slice(0, 10),
      provincePlateCode: r.provincePlateCode || null,
      provinceName: r.provinceName,
      brand: r.brand || null,
      fuelTypeRaw: r.fuelTypeRaw,
      fuelCategory: r.fuelCategory,
      unit: r.unit,
      priceTry: r.priceTry.toFixed(6),
      currency: r.currency,
      sourceUrl: r.sourceUrl,
      fetchedAt: r.fetchedAt.toISOString(),
    }));
  }

  async getTollTariffs(vehicleClass?: number, corridorSearch?: string) {
    const rows = await this.db.tollTariffRecord.findMany({
      where: {
        ...(vehicleClass ? { vehicleClass } : {}),
        ...(corridorSearch ? { corridorName: { contains: corridorSearch, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ corridorName: 'asc' }, { entryPlaza: 'asc' }, { exitPlaza: 'asc' }, { vehicleClass: 'asc' }],
      take: 500,
    });
    return rows.map((r) => ({
      provider: r.provider,
      sourceDocument: r.sourceDocument,
      sourceUrl: r.sourceUrl,
      corridorName: r.corridorName,
      entryPlaza: r.entryPlaza,
      exitPlaza: r.exitPlaza,
      vehicleClass: r.vehicleClass,
      vehicleClassLabel: r.vehicleClassLabel,
      amountTry: r.amountTry.toFixed(2),
      currency: r.currency,
      effectiveYear: r.effectiveYear,
      isBotConcession: r.isBotConcession,
      verificationLevel: r.verificationLevel,
      sourceSha256: r.sourceSha256,
      fetchedAt: r.fetchedAt.toISOString(),
    }));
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
}
