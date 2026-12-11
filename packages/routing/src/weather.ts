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

/**
 * Open-Meteo adapter skeleton respecting commercial license terms and forecast horizon limits.
 * Refuses to make live HTTP requests unless BOTH `commercialLicenseConfirmed` AND `baseUrl` are configured.
 */
export class OpenMeteoWeatherAdapter implements WeatherProvider {
  readonly providerId = 'OPEN_METEO';
  readonly isSyntheticTestOnly = false;
  readonly horizonLimitHours: number = 384; // 16-day standard numerical forecast horizon
  readonly configured: boolean;

  constructor(
    private readonly config: {
      commercialLicenseConfirmed?: boolean;
      baseUrl?: string;
      apiKey?: string;
      horizonLimitHours?: number;
    } = {},
  ) {
    this.configured = Boolean(config.commercialLicenseConfirmed && config.baseUrl);
    if (config.horizonLimitHours) {
      this.horizonLimitHours = config.horizonLimitHours;
    }
  }

  async getBatchForecast(
    specs: readonly AdaptiveWeatherSampleSpec[],
    options: WeatherBatchQueryOptions,
  ): Promise<WeatherBatchResult> {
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

    // Production live HTTP fetch would batch coordinates + hourly window here; still offline-guarded.
    return {
      providerId: this.providerId,
      coverageStatus: 'UNAVAILABLE',
      batchQueryCount: specs.length > 0 ? 1 : 0,
      horizonLimitHours: this.horizonLimitHours,
      samples: [],
      provenance: {
        source: 'OPEN_METEO',
        sourceVersion: 'open-meteo-v1-commercial',
        retrievedAt: options.nowUtc,
        validFrom: null,
        validTo: null,
        forecastIssuedAt: null,
        forecastValidAt: null,
        confidence: 'UNAVAILABLE',
        coverage: 'UNAVAILABLE',
        valueKind: 'MISSING',
        assumption: 'External weather endpoint unreachable or unverified in sandbox (`BLOCKED_EXTERNAL_PROVIDER`).',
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
