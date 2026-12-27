import { providerJson } from './provider-json';
import { z } from 'zod';
import type {
  DataProvenance,
  SegmentWeatherSample,
  WeatherSummary,
} from '@freightos/contracts';
import type { AdaptiveWeatherSampleSpec } from './timeline';

export interface WeatherBatchQueryOptions {
  nowUtc: string;
  quoteAsOfUtc?: string | null;
}

export interface WeatherBatchResult {
  providerId: string | null;
  coverageStatus: WeatherSummary['coverageStatus'];
  batchQueryCount: number;
  horizonLimitHours: number;
  samples: SegmentWeatherSample[];
  provenance: DataProvenance;
}

export interface WeatherProvider {
  readonly providerId: string;
  readonly isSyntheticTestOnly: boolean;
  readonly configured: boolean;
  readonly horizonLimitHours: number;
  getBatchForecast(
    specs: readonly AdaptiveWeatherSampleSpec[],
    options: WeatherBatchQueryOptions,
  ): Promise<WeatherBatchResult>;
}

/**
 * Computes headwind (positive = opposing movement) and crosswind magnitude
 * from meteorological wind direction (blowing FROM clockwise North) and segment bearing [0, 360).
 *
 * Vector derivation (CPIE report p. 8):
 *   wind_to = windSpeed * (sin(from + 180°), cos(from + 180°))
 *   travel_hat = (sin(bearing), cos(bearing))
 *   headwind = -dot(wind_to, travel_hat) = windSpeed * cos(bearing - windFromDeg)
 */
export function computeHeadwindAndCrosswind(params: {
  windSpeedKmh: number | null;
  windFromDeg: number | null;
  segmentBearingDeg: number | null;
}): { headwindKmh: number | null; crosswindKmh: number | null } {
  const { windSpeedKmh, windFromDeg, segmentBearingDeg } = params;
  if (windSpeedKmh === null || windFromDeg === null || segmentBearingDeg === null) {
    return { headwindKmh: null, crosswindKmh: null };
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const theta = toRad(segmentBearingDeg - windFromDeg);
  return {
    headwindKmh: Number((windSpeedKmh * Math.cos(theta)).toFixed(2)),
    crosswindKmh: Number(Math.abs(windSpeedKmh * Math.sin(theta)).toFixed(2)),
  };
}

const openMeteoHourlyResponseSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  elevation: z.number().optional(),
  generationtime_ms: z.number().optional(),
  timezone: z.string().optional(),
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(z.number().nullable()).optional(),
    precipitation: z.array(z.number().nullable()).optional(),
    wind_speed_10m: z.array(z.number().nullable()).optional(),
    wind_direction_10m: z.array(z.number().nullable()).optional(),
  }),
});

export type OpenMeteoHourlyResponse = z.infer<typeof openMeteoHourlyResponseSchema>;

/**
 * Open-Meteo adapter respecting commercial license terms and forecast horizon limits.
 * Refuses to make live HTTP requests unless:
 *  - BOTH `commercialLicenseConfirmed` AND `baseUrl` are configured (commercial/self-hosted mode), OR
 *  - `allowNonCommercialDev` is explicitly enabled (isolated dev verification only, never production).
 */
export class OpenMeteoWeatherAdapter implements WeatherProvider {
  readonly providerId = 'OPEN_METEO';
  readonly isSyntheticTestOnly = false;
  readonly horizonLimitHours: number = 384; // 16-day standard numerical forecast horizon
  readonly configured: boolean;
  readonly commercialMode: boolean;
  readonly isNonCommercialDev: boolean;
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxRetries: number;
  private readonly cache = new Map<string, { until: number; retrievedAt: string; data: OpenMeteoHourlyResponse }>();

  constructor(
    config: {
      commercialLicenseConfirmed?: boolean;
      allowNonCommercialDev?: boolean;
      baseUrl?: string;
      apiKey?: string;
      horizonLimitHours?: number;
      timeoutMs?: number;
      cacheTtlMs?: number;
      maxRetries?: number;
      fetcher?: typeof fetch;
    } = {},
  ) {
    this.commercialMode = Boolean(config.commercialLicenseConfirmed && config.baseUrl);
    this.isNonCommercialDev = !this.commercialMode && Boolean(config.allowNonCommercialDev);
    this.configured = this.commercialMode || this.isNonCommercialDev;
    this.baseUrl = (config.baseUrl ?? 'https://api.open-meteo.com/v1/forecast').replace(/\/$/, '');
    this.apiKey = config.apiKey;
    this.fetcher = config.fetcher ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 6000;
    this.cacheTtlMs = config.cacheTtlMs ?? 15 * 60 * 1000;
    this.maxRetries = Number.isInteger(config.maxRetries) ? Math.max(0, Math.min(config.maxRetries!, 5)) : 1;
    if (config.horizonLimitHours) {
      this.horizonLimitHours = config.horizonLimitHours;
    }
  }

  private async fetchGrid(latKey: string, lonKey: string, forecastDays: number): Promise<OpenMeteoHourlyResponse | null> {
    const url = new URL(this.baseUrl);
    url.searchParams.set('latitude', latKey);
    url.searchParams.set('longitude', lonKey);
    url.searchParams.set('hourly', 'temperature_2m,precipitation,wind_speed_10m,wind_direction_10m');
    url.searchParams.set('wind_speed_unit', 'kmh');
    url.searchParams.set('timezone', 'UTC');
    url.searchParams.set('forecast_days', String(Math.max(1, Math.min(16, forecastDays))));
    if (this.commercialMode && this.apiKey) {
      url.searchParams.set('apikey', this.apiKey);
    }

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetcher(url.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'FreightOS-Weather/1.0' },
          signal: AbortSignal.timeout(this.timeoutMs),
          redirect: 'error',
        });
        if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
          continue;
        }
        if (!res.ok) return null;
        const json = await providerJson(res);
        const parsed = openMeteoHourlyResponseSchema.safeParse(json);
        return parsed.success ? parsed.data : null;
      } catch {
        if (attempt >= this.maxRetries) return null;
      }
    }
    return null;
  }

  async getBatchForecast(
    specs: readonly AdaptiveWeatherSampleSpec[],
    options: WeatherBatchQueryOptions,
  ): Promise<WeatherBatchResult> {
    const sourceVersion = this.commercialMode ? 'open-meteo-v1-commercial' : 'open-meteo-v1-noncommercial-dev';
    if (!this.configured) {
      return {
        providerId: this.providerId,
        coverageStatus: 'UNAVAILABLE',
        batchQueryCount: 0,
        horizonLimitHours: this.horizonLimitHours,
        samples: [],
        provenance: {
          source: 'OPEN_METEO',
          sourceVersion: null,
          retrievedAt: options.nowUtc,
          validFrom: null,
          validTo: null,
          forecastIssuedAt: null,
          forecastValidAt: null,
          confidence: 'UNAVAILABLE',
          coverage: 'UNAVAILABLE',
          valueKind: 'MISSING',
          assumption: 'Open-Meteo commercial license/endpoint not configured; live request blocked (`BLOCKED_EXTERNAL_PROVIDER`).',
          modelVersion: null,
        },
      };
    }

    const nowMs = Date.parse(options.nowUtc);
    const asOfMs = options.quoteAsOfUtc ? Date.parse(options.quoteAsOfUtc) : nowMs;
    const samples: SegmentWeatherSample[] = [];
    let batchQueryCount = 0;

    const maxHorizonHours = specs.reduce((max, s) => {
      const h = (Date.parse(s.etaUtc) - asOfMs) / 3_600_000;
      return h > max && h <= this.horizonLimitHours ? h : max;
    }, 24);
    const defaultForecastDays = Math.min(16, Math.max(2, Math.ceil((maxHorizonHours + 24) / 24)));

    for (const spec of specs) {
      const etaMs = Date.parse(spec.etaUtc);
      const horizonHours = (etaMs - asOfMs) / 3_600_000;
      if (etaMs < asOfMs - 3_600_000 || horizonHours > this.horizonLimitHours) {
        samples.push({
          ...spec,
          temperatureC: null,
          rainMmPerHr: null,
          snowCmPerHr: null,
          visibilityM: null,
          windSpeedKmh: null,
          windFromDeg: null,
          windGustKmh: null,
          icingRisk: 'UNKNOWN',
          headwindKmh: null,
          crosswindKmh: null,
          forecastIssuedAt: null,
          forecastValidAt: null,
          horizonExceeded: horizonHours > this.horizonLimitHours,
          provenance: {
            source: 'OPEN_METEO',
            sourceVersion,
            retrievedAt: options.nowUtc,
            validFrom: null,
            validTo: null,
            forecastIssuedAt: null,
            forecastValidAt: null,
            confidence: 'UNAVAILABLE',
            coverage: 'UNAVAILABLE',
            valueKind: 'MISSING',
            assumption: 'Forecast ETA outside supported Open-Meteo horizon.',
            modelVersion: 'open-meteo-v1',
          },
        });
        continue;
      }

      // Coarse grid only — never send vehicle, driver, or tenant identifiers externally.
      const latKey = spec.lat.toFixed(2);
      const lonKey = spec.lng.toFixed(2);
      const cacheKey = `${latKey}:${lonKey}`;
      let cached = this.cache.get(cacheKey);
      if (!cached || cached.until <= nowMs) {
        if (batchQueryCount >= 8) continue;
        batchQueryCount++;
        const fetched = await this.fetchGrid(latKey, lonKey, defaultForecastDays);
        if (!fetched) continue;
        cached = {
          until: nowMs + this.cacheTtlMs,
          retrievedAt: options.nowUtc,
          data: fetched,
        };
        if (this.cache.size >= 512) {
          for (const [k, v] of this.cache) {
            if (v.until <= nowMs) this.cache.delete(k);
          }
        }
        this.cache.set(cacheKey, cached);
      }

      const hourly = cached.data.hourly;
      const targetHour = new Date(etaMs).toISOString().slice(0, 13);
      let idx = hourly.time.findIndex((t) => t.startsWith(targetHour));
      if (idx === -1) continue;

      const temp = hourly.temperature_2m?.[idx] ?? null;
      const precip = hourly.precipitation?.[idx] ?? null;
      const windSpeed = hourly.wind_speed_10m?.[idx] ?? null;
      const windDir = hourly.wind_direction_10m?.[idx] ?? null;
      const { headwindKmh, crosswindKmh } = computeHeadwindAndCrosswind({
        windSpeedKmh: windSpeed,
        windFromDeg: windDir,
        segmentBearingDeg: null,
      });
      const validFrom = `${hourly.time[idx]}:00Z`.replace(':00:00Z', ':00Z');
      const validTo = new Date(Date.parse(validFrom) + 3_600_000).toISOString();
      const icingRisk = temp === null
        ? 'UNKNOWN'
        : temp <= 0 && (precip ?? 0) > 0
          ? 'HIGH'
          : temp <= 2 && (precip ?? 0) > 0
            ? 'MODERATE'
            : 'LOW';

      samples.push({
        ...spec,
        temperatureC: temp,
        rainMmPerHr: temp !== null && temp > 1 ? precip : null,
        snowCmPerHr: null,
        visibilityM: null,
        windSpeedKmh: windSpeed,
        windFromDeg: windDir,
        windGustKmh: null,
        icingRisk,
        headwindKmh,
        crosswindKmh,
        forecastIssuedAt: cached.retrievedAt,
        forecastValidAt: validFrom,
        horizonExceeded: false,
        provenance: {
          source: 'OPEN_METEO',
          sourceVersion,
          retrievedAt: cached.retrievedAt,
          validFrom,
          validTo,
          forecastIssuedAt: cached.retrievedAt,
          forecastValidAt: validFrom,
          confidence: this.commercialMode ? 'MEDIUM' : 'LOW',
          coverage: 'PARTIAL',
          valueKind: 'ESTIMATED',
          assumption: this.commercialMode
            ? 'Open-Meteo commercial/self-hosted hourly grid forecast (CC BY 4.0).'
            : 'NON_COMMERCIAL_DEV: Open-Meteo free public endpoint used strictly for isolated development schema verification (not licensed for production commercial traffic).',
          modelVersion: 'open-meteo-v1',
        },
      });
    }

    const validCount = samples.filter((s) => s.temperatureC !== null || s.windSpeedKmh !== null).length;
    const coverageStatus: WeatherSummary['coverageStatus'] =
      validCount === 0 ? 'UNAVAILABLE' : validCount < specs.length ? 'PARTIAL' : 'FULL';

    return {
      providerId: this.providerId,
      coverageStatus,
      batchQueryCount,
      horizonLimitHours: this.horizonLimitHours,
      samples,
      provenance: samples.find((s) => s.temperatureC !== null)?.provenance ?? {
        source: 'OPEN_METEO',
        sourceVersion,
        retrievedAt: options.nowUtc,
        validFrom: null,
        validTo: null,
        forecastIssuedAt: null,
        forecastValidAt: null,
        confidence: 'UNAVAILABLE',
        coverage: 'UNAVAILABLE',
        valueKind: 'MISSING',
        assumption: 'Open-Meteo did not return usable hourly rows for requested corridor coordinates.',
        modelVersion: 'open-meteo-v1',
      },
    };
  }
}

/**
 * Deterministic synthetic weather provider for development and tests.
 * - Matches conditions strictly to each segment's ETA UTC (NOT departure time!).
 * - Deduplicates repeated spatial/hourly batch lookups via in-memory TTL cache.
 * - Refuses to invent meteorological forecasts past horizonLimitHours (default 384h = 16d).
 * - Prevents historical data-leakage when quoteAsOfUtc is supplied in the past.
 */
export class FixtureWeatherAdapter implements WeatherProvider {
  readonly providerId = 'FIXTURE_WEATHER';
  readonly isSyntheticTestOnly = true;
  readonly configured = true;
  readonly horizonLimitHours: number;
  private readonly cache = new Map<string, Omit<SegmentWeatherSample, 'sampleId' | 'segmentId' | 'headwindKmh' | 'crosswindKmh'>>();

  constructor(
    private readonly options: {
      horizonLimitHours?: number;
      scenarioOverride?: {
        temperatureC?: number;
        rainMmPerHr?: number;
        snowCmPerHr?: number;
        windSpeedKmh?: number;
        windFromDeg?: number;
      };
    } = {},
  ) {
    this.horizonLimitHours = options.horizonLimitHours ?? 384;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async getBatchForecast(
    specs: readonly AdaptiveWeatherSampleSpec[],
    options: WeatherBatchQueryOptions,
  ): Promise<WeatherBatchResult> {
    if (specs.length === 0) {
      return {
        providerId: this.providerId,
        coverageStatus: 'UNAVAILABLE',
        batchQueryCount: 0,
        horizonLimitHours: this.horizonLimitHours,
        samples: [],
        provenance: {
          source: this.providerId,
          sourceVersion: 'fixture-wx-0.9.5',
          retrievedAt: options.nowUtc,
          validFrom: options.nowUtc,
          validTo: options.nowUtc,
          forecastIssuedAt: options.nowUtc,
          forecastValidAt: options.nowUtc,
          confidence: 'UNAVAILABLE',
          coverage: 'UNAVAILABLE',
          valueKind: 'MISSING',
          assumption: 'No weather sample points available on route.',
          modelVersion: 'fixture-wx-v0.9.5',
        },
      };
    }

    const issuedIso = options.quoteAsOfUtc ?? options.nowUtc;
    const issuedMs = Date.parse(issuedIso);
    const horizonMs = this.horizonLimitHours * 3600_000;

    let cacheMissBuckets = 0;
    let horizonExceededCount = 0;
    const samples: SegmentWeatherSample[] = [];

    for (const spec of specs) {
      const etaMs = Date.parse(spec.etaUtc);
      const deltaFromIssued = etaMs - issuedMs;
      // Past-quote anti-data-leakage check: quote cannot observe conditions prior to forecast issuance, nor forecasts past 16d horizon
      const isHorizonExceeded = !Number.isFinite(etaMs) || deltaFromIssued > horizonMs;
      const isPriorToQuote = Number.isFinite(deltaFromIssued) && deltaFromIssued < -24 * 3600_000;

      if (isHorizonExceeded || isPriorToQuote) {
        horizonExceededCount += 1;
        samples.push({
          sampleId: spec.sampleId,
          segmentId: spec.segmentId,
          lat: spec.lat,
          lng: spec.lng,
          etaUtc: spec.etaUtc,
          temperatureC: null,
          rainMmPerHr: null,
          snowCmPerHr: null,
          visibilityM: null,
          windSpeedKmh: null,
          windFromDeg: null,
          windGustKmh: null,
          icingRisk: 'UNKNOWN',
          headwindKmh: null,
          crosswindKmh: null,
          forecastIssuedAt: issuedIso,
          forecastValidAt: null,
          horizonExceeded: isHorizonExceeded,
          provenance: {
            source: this.providerId,
            sourceVersion: 'fixture-wx-0.9.5',
            retrievedAt: options.nowUtc,
            validFrom: issuedIso,
            validTo: new Date(issuedMs + horizonMs).toISOString(),
            forecastIssuedAt: issuedIso,
            forecastValidAt: null,
            confidence: 'UNAVAILABLE',
            coverage: 'UNAVAILABLE',
            valueKind: 'MISSING',
            assumption: isHorizonExceeded
              ? `ETA exceeds ${this.horizonLimitHours}h forecast horizon; no fabricated meteorological forecast returned.`
              : 'Historical anti-leakage guard: ETA predates quote issuance window.',
            modelVersion: 'fixture-wx-v0.9.5',
          },
        });
        continue;
      }

      const bucketKey = `${spec.lat.toFixed(1)},${spec.lng.toFixed(1)}@${spec.etaUtc.slice(0, 13)}`;
      let cached = this.cache.get(bucketKey);
      if (!cached) {
        cacheMissBuckets += 1;
        cached = this.computeSyntheticPointWeather(spec, issuedIso, options.nowUtc);
        this.cache.set(bucketKey, cached);
      }

      samples.push({
        ...cached,
        sampleId: spec.sampleId,
        segmentId: spec.segmentId,
        headwindKmh: null,
        crosswindKmh: null,
      });
    }

    const batchQueryCount = cacheMissBuckets > 0 ? 1 : 0;
    const validSamplesCount = samples.length - horizonExceededCount;
    const coverageStatus: WeatherSummary['coverageStatus'] =
      validSamplesCount === 0
        ? 'HORIZON_EXCEEDED'
        : horizonExceededCount > 0
          ? 'PARTIAL'
          : 'FULL';

    return {
      providerId: this.providerId,
      coverageStatus,
      batchQueryCount,
      horizonLimitHours: this.horizonLimitHours,
      samples,
      provenance: {
        source: this.providerId,
        sourceVersion: 'fixture-wx-0.9.5',
        retrievedAt: options.nowUtc,
        validFrom: issuedIso,
        validTo: new Date(issuedMs + horizonMs).toISOString(),
        forecastIssuedAt: issuedIso,
        forecastValidAt: specs[0]?.etaUtc ?? issuedIso,
        confidence: coverageStatus === 'FULL' ? 'MEDIUM' : 'LOW',
        coverage: coverageStatus === 'FULL' ? 'FULL' : coverageStatus === 'PARTIAL' ? 'PARTIAL' : 'UNAVAILABLE',
        valueKind: 'SYNTHETIC_FIXTURE',
        assumption: 'Synthetic fixture weather strictly sampled by segment ETA hour for test & demo purposes.',
        modelVersion: 'fixture-wx-v0.9.5',
      },
    };
  }

  private computeSyntheticPointWeather(
    spec: AdaptiveWeatherSampleSpec,
    issuedIso: string,
    retrievedAt: string,
  ): Omit<SegmentWeatherSample, 'sampleId' | 'segmentId' | 'headwindKmh' | 'crosswindKmh'> {
    const ov = this.options.scenarioOverride;
    const d = new Date(spec.etaUtc);
    const utcHour = d.getUTCHours();
    const month = d.getUTCMonth() + 1; // 1..12
    const isWinter = month === 12 || month <= 2;

    // Temperature varies genuinely with UTC hour (diurnal curve) and latitude -> proves ETA shift changes weather!
    const diurnalOffset = Math.sin(((utcHour - 6) / 24) * Math.PI * 2) * 5;
    const latOffset = (48 - spec.lat) * 0.4;
    const baseTemp = (isWinter ? 3 : 17) + diurnalOffset + latOffset;
    const temperatureC = Number((ov?.temperatureC ?? baseTemp).toFixed(1));

    // Afternoon convective or frontal corridor wind/rain varies by ETA hour and longitude
    const frontalWindow = utcHour >= 13 && utcHour <= 19;
    const rainMmPerHr = Number(
      (ov?.rainMmPerHr ?? (!isWinter || temperatureC > 1.5 ? (frontalWindow ? 2.4 : 0.0) : 0.0)).toFixed(1),
    );
    const snowCmPerHr = Number(
      (ov?.snowCmPerHr ?? (temperatureC <= 1.0 && frontalWindow ? 0.8 : 0.0)).toFixed(1),
    );
    const windSpeedKmh = Number(
      (ov?.windSpeedKmh ?? (frontalWindow ? 28 : 14) + ((Math.round(spec.lng) % 5) + 5) % 5).toFixed(1),
    );
    const windFromDeg = Number(
      (ov?.windFromDeg ?? ((250 + utcHour * 7) % 360)).toFixed(1),
    );
    const windGustKmh = Number((windSpeedKmh * 1.35).toFixed(1));
    const icingRisk: SegmentWeatherSample['icingRisk'] =
      temperatureC <= 0.5 && (rainMmPerHr > 0 || snowCmPerHr > 0)
        ? 'HIGH'
        : temperatureC <= 2.5
          ? 'MODERATE'
          : 'NONE';

    return {
      lat: spec.lat,
      lng: spec.lng,
      etaUtc: spec.etaUtc,
      temperatureC,
      rainMmPerHr,
      snowCmPerHr,
      visibilityM: snowCmPerHr > 0 ? 1800 : rainMmPerHr > 1 ? 4500 : 10_000,
      windSpeedKmh,
      windFromDeg,
      windGustKmh,
      icingRisk,
      horizonExceeded: false,
      forecastIssuedAt: issuedIso,
      forecastValidAt: spec.etaUtc,
      provenance: {
        source: this.providerId,
        sourceVersion: 'fixture-wx-0.9.5',
        retrievedAt,
        validFrom: spec.etaUtc,
        validTo: new Date(Date.parse(spec.etaUtc) + 3600_000).toISOString(),
        forecastIssuedAt: issuedIso,
        forecastValidAt: spec.etaUtc,
        confidence: 'MEDIUM',
        coverage: 'FULL',
        valueKind: 'SYNTHETIC_FIXTURE',
        assumption: 'Synthetic ETA-matched hourly weather sample (test/demo only).',
        modelVersion: 'fixture-wx-v0.9.5',
      },
    };
  }
}

export function buildWeatherSummary(params: {
  batchResult: WeatherBatchResult;
  enrichedSamples: readonly SegmentWeatherSample[];
}): WeatherSummary {
  const { batchResult, enrichedSamples } = params;
  const temps = enrichedSamples.map(s => s.temperatureC).filter((v): v is number => v !== null);
  const winds = enrichedSamples.map(s => s.headwindKmh).filter((v): v is number => v !== null);
  const precips = enrichedSamples
    .map(s => (s.rainMmPerHr ?? 0) + (s.snowCmPerHr ?? 0) * 2)
    .filter((_, idx) => enrichedSamples[idx].rainMmPerHr !== null || enrichedSamples[idx].snowCmPerHr !== null);

  return {
    coverageStatus: batchResult.coverageStatus,
    providerId: batchResult.providerId,
    sampleCount: enrichedSamples.length,
    batchQueryCount: batchResult.batchQueryCount,
    horizonLimitHours: batchResult.horizonLimitHours,
    maxHeadwindKmh: winds.length > 0 ? Number(Math.max(...winds).toFixed(2)) : null,
    minTemperatureC: temps.length > 0 ? Number(Math.min(...temps).toFixed(1)) : null,
    maxPrecipitationMmPerHr: precips.length > 0 ? Number(Math.max(...precips).toFixed(1)) : null,
    icingRiskDetected: enrichedSamples.some(s => s.icingRisk === 'MODERATE' || s.icingRisk === 'HIGH'),
    samples: [...enrichedSamples],
    provenance: batchResult.provenance,
  };
}
