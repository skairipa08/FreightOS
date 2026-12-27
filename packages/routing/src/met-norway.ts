import { providerJson } from './provider-json';
import { z } from 'zod';
import type { DataProvenance, SegmentWeatherSample } from '@freightos/contracts';
import type { WeatherBatchQueryOptions, WeatherBatchResult, WeatherProvider } from './weather';
import type { AdaptiveWeatherSampleSpec } from './timeline';

const instant = z.iso.datetime({ offset: true });
const forecast = z.object({ properties: z.object({
  meta: z.object({ updated_at: instant }),
  timeseries: z.array(z.object({ time: instant, data: z.object({
    instant: z.object({ details: z.object({
      air_temperature: z.number(), wind_speed: z.number().nonnegative(),
      wind_from_direction: z.number().min(0).max(360),
    }) }),
    next_1_hours: z.object({ details: z.object({ precipitation_amount: z.number().nonnegative() }) }).optional(),
  }) })),
}) });
type Entry = { until: number; data?: z.infer<typeof forecast>['properties']; retrieved: string };

export class MetNorwayAdapter implements WeatherProvider {
  readonly providerId = 'MET_NORWAY';
  readonly isSyntheticTestOnly = false;
  readonly configured = true;
  readonly horizonLimitHours = 48;
  private readonly cache = new Map<string, Entry>();
  private nextRequest = 0;

  constructor(private readonly contact: string, private readonly fetcher = fetch) {}

  async getBatchForecast(specs: readonly AdaptiveWeatherSampleSpec[], options: WeatherBatchQueryOptions): Promise<WeatherBatchResult> {
    const asOf = Date.parse(options.quoteAsOfUtc ?? options.nowUtc);
    const samples: SegmentWeatherSample[] = [];
    let calls = 0;
    const provenance: DataProvenance = {
      source: this.providerId, sourceVersion: 'Locationforecast 2.0', retrievedAt: options.nowUtc,
      validFrom: null, validTo: null, forecastIssuedAt: null, forecastValidAt: null,
      confidence: 'UNAVAILABLE', coverage: 'UNAVAILABLE', valueKind: 'MISSING',
      assumption: 'MET Norway · CC BY 4.0 · approximate grid forecasts', modelVersion: null,
    };
    for (const spec of specs) {
      const eta = Date.parse(spec.etaUtc);
      if (eta < asOf || eta > asOf + this.horizonLimitHours * 3600000 || asOf < Date.now() - 3600000) continue;
      // Only a coarse grid goes to the external service. No vehicle, driver or trip identifiers.
      const key = 'lat=' + spec.lat.toFixed(2) + '&lon=' + spec.lng.toFixed(2);
      let entry = this.cache.get(key);
      if (!entry || entry.until <= Date.now()) {
        if (calls >= 4 || Date.now() < this.nextRequest) continue;
        for (const [k,v] of this.cache) if (v.until <= Date.now()) this.cache.delete(k);
        if (this.cache.size >= 512) continue;
        this.nextRequest = Date.now() + 200;
        entry = { until: Date.now() + 600000, retrieved: new Date().toISOString() };
        this.cache.set(key, entry);
        calls++;
        try {
          const response = await this.fetcher('https://api.met.no/weatherapi/locationforecast/2.0/compact?' + key, {
            headers: { 'User-Agent': 'FreightOS/0.1 ' + this.contact },
            signal: AbortSignal.timeout(2500), redirect: 'error',
          });
          entry.until = Math.max(entry.until, Date.parse(response.headers.get('expires') ?? '') || 0);
          if (response.status === 429 || response.status === 403) this.nextRequest = entry.until;
          if (response.ok) entry.data = forecast.parse(await providerJson(response)).properties;
        } catch { continue; }
      }
      const data = entry.data;
      if (!data || Date.parse(data.meta.updated_at) > asOf || asOf - Date.parse(data.meta.updated_at) > 6 * 3600000) continue;
      const hour = data.timeseries.find(h => Date.parse(h.time) <= eta && Date.parse(h.time) + 3600000 > eta);
      if (!hour) continue;
      const obs = hour.data.instant.details;
      const rain = hour.data.next_1_hours?.details.precipitation_amount;
      const validTo = new Date(Date.parse(hour.time) + 3600000).toISOString();
      samples.push({ ...spec, temperatureC: obs.air_temperature,
        rainMmPerHr: obs.air_temperature > 2 ? rain ?? null : null, snowCmPerHr: null,
        visibilityM: null, windSpeedKmh: obs.wind_speed * 3.6, windFromDeg: obs.wind_from_direction,
        windGustKmh: null, icingRisk: 'UNKNOWN', headwindKmh: null, crosswindKmh: null,
        forecastIssuedAt: data.meta.updated_at, forecastValidAt: hour.time, horizonExceeded: false,
        provenance: { ...provenance, retrievedAt: entry.retrieved, validFrom: hour.time, validTo,
          forecastIssuedAt: data.meta.updated_at, forecastValidAt: hour.time,
          confidence: 'MEDIUM', coverage: 'PARTIAL', valueKind: 'ESTIMATED' } });
    }
    return { providerId: this.providerId, coverageStatus: samples.length ? 'PARTIAL' : 'UNAVAILABLE',
      batchQueryCount: calls, horizonLimitHours: this.horizonLimitHours, samples,
      provenance: samples[0]?.provenance ?? provenance };
  }
}
