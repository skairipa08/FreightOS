import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { kgmTariffEntryImportSchema, type KgmTariffEntryImport, type LiveDataFuelCategory } from '@freightos/contracts';
import { OpenMeteoWeatherAdapter } from '@freightos/routing';
import { classifyEpdkFuelCategory, LIVE_DATA_PROVIDER_POLICIES } from './freshness';
import { ResilientHttpClient, sanitizeErrorMessage, sha256Hex } from './http-client';

export interface ParsedFxRate {
  bulletinNo: string | null;
  rateDate: string; // YYYY-MM-DD
  currencyCode: string;
  unit: number;
  forexBuying: string | null;
  forexSelling: string | null;
  banknoteBuying: string | null;
  banknoteSelling: string | null;
}

export interface ParsedFuelPrice {
  effectiveDate: string; // YYYY-MM-DD
  provincePlateCode: number;
  provinceName: string | null;
  brand: string;
  fuelTypeRaw: string;
  fuelCategory: LiveDataFuelCategory;
  unit: string;
  taxBasis: 'INCLUSIVE' | 'EXCLUSIVE' | 'UNKNOWN';
  priceTry: string;
}

export interface ParsedOsmSnapshot {
  region: string;
  artifactName: string;
  downloadUrl: string;
  checksumMd5: string | null;
  sizeBytes: bigint | null;
  lastModifiedAt: Date | null;
  engineVersion: string | null;
  localTilesReady: boolean;
}

export interface ParsedWeatherPoint {
  gridLat: string;
  gridLon: string;
  forecastIssuedAt: Date | null;
  validAt: Date;
  temperatureC: string | null;
  precipitationMm: string | null;
  windSpeedKmh: string | null;
  windDirectionDeg: string | null;
  elevationM: string | null;
  isNonCommercialDev: boolean;
}

function parseDdMmYyyyToIso(value: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function formatDateToDdMmYyyy(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getUTCFullYear());
  return `${dd}.${mm}.${yyyy}`;
}

function decimalOrNull(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n.toFixed(6);
}

/**
 * Pure parser for TCMB official XML (`today.xml`).
 * Strict validation: refuses malformed XML, missing date, or non-positive FX rates.
 */
export function parseTcmbXml(xml: string): {
  bulletinNo: string | null;
  rateDate: string;
  rates: ParsedFxRate[];
  rejected: number;
} {
  const rootMatch = /<Tarih_Date\b([^>]*)>/.exec(xml);
  if (!rootMatch) {
    throw new Error('TCMB_INVALID_XML_MISSING_ROOT');
  }
  const attrs = rootMatch[1] ?? '';
  const tarihRaw = /Tarih="([^"]+)"/.exec(attrs)?.[1];
  const bulletinNo = /Bulten_No="([^"]+)"/.exec(attrs)?.[1]?.trim() ?? null;
  const rateDate = tarihRaw ? parseDdMmYyyyToIso(tarihRaw) : null;
  if (!rateDate) {
    throw new Error('TCMB_INVALID_XML_MISSING_DATE');
  }

  const rates: ParsedFxRate[] = [];
  let rejected = 0;
  const blockRe = /<Currency\b([^>]*)>([\s\S]*?)<\/Currency>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(xml)) !== null) {
    const cAttrs = match[1] ?? '';
    const body = match[2] ?? '';
    const currencyCode = (/CurrencyCode="([A-Z]{3})"/.exec(cAttrs)?.[1] ?? /Kod="([A-Z]{3})"/.exec(cAttrs)?.[1] ?? '').trim();
    if (!/^[A-Z]{3}$/.test(currencyCode)) {
      rejected++;
      continue;
    }
    const unitRaw = Number(/<Unit>\s*([^<]+?)\s*<\/Unit>/.exec(body)?.[1] ?? '1');
    const unit = Number.isInteger(unitRaw) && unitRaw > 0 ? unitRaw : 0;
    const forexBuying = decimalOrNull(/<ForexBuying>\s*([^<]*?)\s*<\/ForexBuying>/.exec(body)?.[1]);
    const forexSelling = decimalOrNull(/<ForexSelling>\s*([^<]*?)\s*<\/ForexSelling>/.exec(body)?.[1]);
    const banknoteBuying = decimalOrNull(/<BanknoteBuying>\s*([^<]*?)\s*<\/BanknoteBuying>/.exec(body)?.[1]);
    const banknoteSelling = decimalOrNull(/<BanknoteSelling>\s*([^<]*?)\s*<\/BanknoteSelling>/.exec(body)?.[1]);
    if (!unit || (!forexBuying && !forexSelling)) {
      rejected++;
      continue;
    }
    rates.push({
      bulletinNo,
      rateDate,
      currencyCode,
      unit,
      forexBuying,
      forexSelling,
      banknoteBuying,
      banknoteSelling,
    });
  }
  if (rates.length === 0) {
    throw new Error('TCMB_EMPTY_RATE_SET');
  }
  return { bulletinNo, rateDate, rates, rejected };
}

export async function fetchTcmbFxRates(client: ResilientHttpClient, timeoutMs: number, maxRetries: number) {
  const url = LIVE_DATA_PROVIDER_POLICIES.TCMB_FX.sourceUrl;
  const res = await client.request({ url, method: 'GET', timeoutMs, maxRetries });
  if (res.status !== 200) {
    throw new Error(`TCMB_HTTP_${res.status}`);
  }
  const parsed = parseTcmbXml(res.body.toString('utf-8'));
  return {
    sourceUrl: url,
    httpStatus: res.status,
    sha256: res.sha256,
    durationMs: res.durationMs,
    sourcePublishedAt: new Date(`${parsed.rateDate}T12:30:00Z`),
    ...parsed,
  };
}

const epdkEnvelopeSchema = z.object({
  statusCode: z.number(),
  statusDescription: z.string().nullable().optional(),
  numRows: z.number().int().nonnegative().optional(),
  data: z.array(z.record(z.string(), z.unknown())).nullable(),
  errors: z.array(z.unknown()).optional(),
});

export function isValidFuelUnitForCategory(category: LiveDataFuelCategory, unit: string): boolean {
  const u = unit.trim().toLocaleLowerCase('tr-TR');
  const isLitre = u === 'litre' || u === 'lt' || u === 'l';
  const isKg = u === 'kilogram' || u === 'kg';
  if (category === 'DIESEL' || category === 'GASOLINE_95' || category === 'LPG_AUTOGAS') {
    return isLitre;
  }
  if (category === 'LPG_BULK' || category === 'LPG_CYLINDER') {
    return isKg;
  }
  return u.length > 0;
}

export function parseEpdkLpgResponse(
  payload: unknown,
  options: { nowMs?: number; maxArchiveAgeDays?: number } = {},
): {
  effectiveDate: string | null;
  prices: ParsedFuelPrice[];
  rejected: number;
} {
  const envelope = epdkEnvelopeSchema.parse(payload);
  const rows = envelope.data ?? [];
  const prices: ParsedFuelPrice[] = [];
  let rejected = 0;
  let latestDate: string | null = null;
  const nowMs = options.nowMs ?? Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const maxArchiveAgeDays = options.maxArchiveAgeDays ?? 365;

  for (const row of rows) {
    const rawDate = typeof row['Tarih'] === 'string' ? row['Tarih'].slice(0, 10) : '';
    const fuelTypeRaw = typeof row['Yakıt'] === 'string' ? row['Yakıt'].trim() : '';
    const unit = typeof row['Ölçü Birimi'] === 'string' ? row['Ölçü Birimi'].trim() : 'Bilinmiyor';
    const priceNum = typeof row['Fiyat'] === 'number' ? row['Fiyat'] : Number(row['Fiyat']);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !fuelTypeRaw || !Number.isFinite(priceNum) || priceNum <= 0) {
      rejected++;
      continue;
    }
    // AUD-06: Reject future-dated or archaic archive fuel observations.
    const rowMs = Date.parse(`${rawDate}T00:00:00Z`);
    if (!Number.isFinite(rowMs) || rawDate > todayIso || (nowMs - rowMs) / 86_400_000 > maxArchiveAgeDays) {
      rejected++;
      continue;
    }
    // AUD-18: Enforce exact fuel grade + unit compatibility (never mix kg bulk LPG into litre autogas).
    const fuelCategory = classifyEpdkFuelCategory(fuelTypeRaw);
    if (!isValidFuelUnitForCategory(fuelCategory, unit)) {
      rejected++;
      continue;
    }
    if (!latestDate || rawDate > latestDate) latestDate = rawDate;
    prices.push({
      effectiveDate: rawDate,
      provincePlateCode: 0,
      provinceName: 'TÜRKİYE (Bülten)',
      brand: '',
      fuelTypeRaw,
      fuelCategory,
      unit,
      // EPDK daily LPG bulletin publishes retail pump/consumer prices (KDV+ÖTV inclusive).
      taxBasis: 'INCLUSIVE',
      priceTry: priceNum.toFixed(6),
    });
  }
  return { effectiveDate: latestDate, prices, rejected };
}

export async function fetchEpdkLpgPrices(
  client: ResilientHttpClient,
  timeoutMs: number,
  maxRetries: number,
  targetDate: Date = new Date(),
) {
  const url = LIVE_DATA_PROVIDER_POLICIES.EPDK_FUEL_LPG.sourceUrl;
  let lastHttpStatus = 0;
  let totalDuration = 0;
  let lastSha = '';

  // Walk back up to 5 days to hit the latest published weekday bulletin.
  for (let offset = 0; offset <= 5; offset++) {
    const d = new Date(targetDate.getTime() - offset * 86_400_000);
    const raporTarihi = formatDateToDdMmYyyy(d);
    const res = await client.request({
      url,
      method: 'GET',
      body: JSON.stringify({ raporTarihi }),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      timeoutMs,
      maxRetries,
      minIntervalMs: 1200,
    });
    lastHttpStatus = res.status;
    totalDuration += res.durationMs;
    lastSha = res.sha256;
    if (res.status === 429) {
      throw new Error('EPDK_RATE_LIMITED_429');
    }
    if (res.status !== 200) continue;
    const text = res.body.toString('utf-8').trim();
    if (!text || text === 'null') continue;
    const parsed = parseEpdkLpgResponse(JSON.parse(text));
    if (parsed.prices.length > 0) {
      return {
        sourceUrl: url,
        httpStatus: lastHttpStatus,
        sha256: lastSha,
        durationMs: totalDuration,
        queriedDate: raporTarihi,
        sourcePublishedAt: parsed.effectiveDate ? new Date(`${parsed.effectiveDate}T00:00:00Z`) : null,
        ...parsed,
      };
    }
  }

  return {
    sourceUrl: url,
    httpStatus: lastHttpStatus,
    sha256: lastSha,
    durationMs: totalDuration,
    queriedDate: formatDateToDdMmYyyy(targetDate),
    sourcePublishedAt: null,
    effectiveDate: null,
    prices: [] as ParsedFuelPrice[],
    rejected: 0,
  };
}

export function parseEpdkPetrolResponse(
  payload: unknown,
  fallbackPlateCode: number,
  options: { nowMs?: number; maxArchiveAgeDays?: number } = {},
): {
  effectiveDate: string | null;
  prices: ParsedFuelPrice[];
  rejected: number;
  staleArchiveCount: number;
} {
  // Real EPDK gateway returns EITHER `{ statusCode, data: [...] }` envelope OR a bare JSON array `[...]`.
  const rows: Record<string, unknown>[] = Array.isArray(payload)
    ? payload.filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
    : (epdkEnvelopeSchema.parse(payload).data ?? []);
  const prices: ParsedFuelPrice[] = [];
  let rejected = 0;
  let staleArchiveCount = 0;
  let latestDate: string | null = null;
  const nowMs = options.nowMs ?? Date.now();
  const maxArchiveAgeDays = options.maxArchiveAgeDays ?? 365;

  for (const row of rows) {
    const rawDate = typeof row['GecerlilikTarihi'] === 'string' ? row['GecerlilikTarihi'].slice(0, 10) : '';
    const fuelTypeRaw = typeof row['YakitTipi'] === 'string' ? row['YakitTipi'].trim() : '';
    const provinceName = typeof row['Il'] === 'string' ? row['Il'].trim() : null;
    const brand = typeof row['Marka'] === 'string' ? row['Marka'].trim() : '';
    const priceNum = typeof row['OrtalamaFiyat'] === 'number' ? row['OrtalamaFiyat'] : Number(row['OrtalamaFiyat']);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !fuelTypeRaw || !Number.isFinite(priceNum) || priceNum <= 0) {
      rejected++;
      continue;
    }
    const rowMs = Date.parse(`${rawDate}T00:00:00Z`);
    const todayIso = new Date(nowMs).toISOString().slice(0, 10);
    const ageDays = Number.isFinite(rowMs) ? (nowMs - rowMs) / 86_400_000 : Infinity;
    if (!Number.isFinite(rowMs) || rawDate > todayIso || ageDays > maxArchiveAgeDays) {
      // Never ingest archaic archive snapshots or future-dated prices into live fuel feed.
      if (ageDays > maxArchiveAgeDays) staleArchiveCount++;
      rejected++;
      continue;
    }
    const fuelCategory = classifyEpdkFuelCategory(fuelTypeRaw);
    const unit = typeof row['OlcuBirimi'] === 'string' ? row['OlcuBirimi'].trim() : 'Litre';
    if (
      (fuelCategory !== 'DIESEL' && fuelCategory !== 'GASOLINE_95' && fuelCategory !== 'LPG_AUTOGAS')
      || !isValidFuelUnitForCategory(fuelCategory, unit)
    ) {
      rejected++;
      continue;
    }
    if (!latestDate || rawDate > latestDate) latestDate = rawDate;
    prices.push({
      effectiveDate: rawDate,
      provincePlateCode: fallbackPlateCode,
      provinceName,
      brand,
      fuelTypeRaw,
      fuelCategory,
      unit,
      // EPDK provincial retail petrol prices include KDV+ÖTV (pump price).
      taxBasis: 'INCLUSIVE',
      priceTry: priceNum.toFixed(6),
    });
  }
  return { effectiveDate: latestDate, prices, rejected, staleArchiveCount };
}

export async function fetchEpdkPetrolPrices(
  client: ResilientHttpClient,
  provinces: readonly number[],
  timeoutMs: number,
  maxRetries: number,
) {
  const url = LIVE_DATA_PROVIDER_POLICIES.EPDK_FUEL_PETROL.sourceUrl;
  const allPrices: ParsedFuelPrice[] = [];
  let rejected = 0;
  let staleArchiveCount = 0;
  let lastHttpStatus = 0;
  let totalDuration = 0;
  let nullResponses = 0;
  let rateLimited = false;
  let retryAfterMs: number | null = null;
  let latestDate: string | null = null;
  let provincesAttempted = 0;

  for (const plate of provinces) {
    provincesAttempted++;
    try {
      // Polite spacing >= 5s to respect EPDK API Gateway ERR-224 throttling window.
      const res = await client.request({
        url,
        method: 'GET',
        body: JSON.stringify({ ilPlakaKodu: plate }),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        timeoutMs,
        maxRetries: Math.min(1, maxRetries),
        minIntervalMs: 5000,
      });
      lastHttpStatus = res.status;
      totalDuration += res.durationMs;
      if (res.status === 429) {
        rateLimited = true;
        break;
      }
      if (res.status !== 200) continue;
      const text = res.body.toString('utf-8').trim();
      if (!text || text === 'null') {
        nullResponses++;
        continue;
      }
      const parsed = parseEpdkPetrolResponse(JSON.parse(text), plate);
      allPrices.push(...parsed.prices);
      rejected += parsed.rejected;
      staleArchiveCount += parsed.staleArchiveCount;
      if (parsed.effectiveDate && (!latestDate || parsed.effectiveDate > latestDate)) {
        latestDate = parsed.effectiveDate;
      }
    } catch (err) {
      rateLimited = true;
      if (err && typeof err === 'object' && 'retryAfterMs' in err && typeof err.retryAfterMs === 'number') {
        retryAfterMs = err.retryAfterMs;
      }
      break;
    }
  }

  return {
    sourceUrl: url,
    httpStatus: lastHttpStatus,
    sha256: sha256Hex(JSON.stringify({ count: allPrices.length, latestDate, nullResponses, staleArchiveCount, rateLimited })),
    durationMs: totalDuration,
    sourcePublishedAt: latestDate ? new Date(`${latestDate}T00:00:00Z`) : null,
    prices: allPrices,
    rejected,
    staleArchiveCount,
    nullResponses,
    rateLimited,
    retryAfterMs,
    provincesQueried: provincesAttempted,
  };
}

export type { KgmTariffEntryImport } from '@freightos/contracts';

export async function fetchKgmTariffCatalog(
  client: ResilientHttpClient,
  timeoutMs: number,
  maxRetries: number,
  tariffsJsonPath: string | null,
) {
  const indexUrl = LIVE_DATA_PROVIDER_POLICIES.KGM_TOLLS.sourceUrl;
  const res = await client.request({ url: indexUrl, method: 'GET', timeoutMs, maxRetries });
  if (res.status !== 200) {
    throw new Error(`KGM_HTTP_${res.status}`);
  }
  const html = res.body.toString('utf-8');
  const pdfUrls = Array.from(
    new Set(
      Array.from(html.matchAll(/href="([^"]*OtoyolKopruUcret\/[^"]+\.pdf)"/gi))
        .map((m) => (m[1].startsWith('http') ? m[1] : `https://www.kgm.gov.tr${m[1]}`)),
    ),
  ).sort();

  const lastModRaw = res.headers['last-modified'] ?? null;
  const lastModParsed = lastModRaw ? new Date(lastModRaw) : null;
  const sourcePublishedAt =
    lastModParsed && Number.isFinite(lastModParsed.getTime()) ? lastModParsed : null;

  const entries: KgmTariffEntryImport[] = [];
  const rejectedSamples: Array<{ index: number; reason: string; detail: string }> = [];
  let rejected = 0;
  let sourceSha256 = res.sha256;
  if (tariffsJsonPath) {
    const filePaths = tariffsJsonPath
      .split(';')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (filePaths.length > 0) {
      const fileHashes: string[] = [];
      let globalIndex = 0;
      for (const filePath of filePaths) {
        const rawText = await readFile(filePath, 'utf-8');
        fileHashes.push(sha256Hex(rawText));
        const rawArray = JSON.parse(rawText);
        if (!Array.isArray(rawArray)) {
          throw new Error('KGM_TARIFFS_JSON_NOT_ARRAY');
        }
        for (let i = 0; i < rawArray.length; i++) {
          const item = rawArray[i];
          const parsed = kgmTariffEntryImportSchema.safeParse(item);
          if (parsed.success && parsed.data.amountTry > 0) {
            entries.push(parsed.data);
          } else {
            rejected++;
            rejectedSamples.push({
              index: globalIndex,
              reason: 'SCHEMA_VALIDATION_FAILED',
              detail: parsed.success
                ? `Non-positive amountTry=${String(parsed.data.amountTry)}`
                : parsed.error.issues.map(iss => `${iss.path.join('.')}:${iss.message}`).join('; '),
            });
          }
          globalIndex++;
        }
      }
      sourceSha256 = fileHashes.length === 1 ? fileHashes[0]! : sha256Hex(fileHashes.join(':'));
    }
  }

  return {
    sourceUrl: indexUrl,
    httpStatus: res.status,
    sha256: sourceSha256,
    durationMs: res.durationMs,
    sourcePublishedAt,
    pdfCount: pdfUrls.length,
    pdfUrls,
    entries,
    rejected,
    rejectedSamples,
  };
}

export async function fetchGeofabrikTurkeySnapshot(
  client: ResilientHttpClient,
  timeoutMs: number,
  maxRetries: number,
) {
  const pbfUrl = 'https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf';
  const md5Url = `${pbfUrl}.md5`;
  const [headRes, md5Res] = await Promise.all([
    client.request({ url: pbfUrl, method: 'HEAD', timeoutMs, maxRetries, allowedRedirectHosts: ['.geofabrik.de'] }),
    client.request({ url: md5Url, method: 'GET', timeoutMs, maxRetries, allowedRedirectHosts: ['.geofabrik.de'] }),
  ]);
  if (headRes.status !== 200) {
    throw new Error(`GEOFABRIK_HEAD_HTTP_${headRes.status}`);
  }
  const md5Text = md5Res.status === 200 ? md5Res.body.toString('utf-8').trim() : '';
  const md5Match = /^([a-f0-9]{32})\s+(\S+)/i.exec(md5Text);
  const sizeHeader = headRes.headers['content-length'];
  const sizeBytes = sizeHeader && /^\d+$/.test(sizeHeader) ? BigInt(sizeHeader) : null;
  const lastModifiedHeader = headRes.headers['last-modified'];
  const lastModifiedAt = lastModifiedHeader && Number.isFinite(Date.parse(lastModifiedHeader))
    ? new Date(lastModifiedHeader)
    : null;

  const snapshot: ParsedOsmSnapshot = {
    region: 'europe/turkey',
    artifactName: md5Match?.[2] ?? 'turkey-latest.osm.pbf',
    downloadUrl: pbfUrl,
    checksumMd5: md5Match?.[1]?.toLowerCase() ?? null,
    sizeBytes,
    lastModifiedAt,
    engineVersion: null,
    localTilesReady: false,
  };
  return {
    sourceUrl: pbfUrl,
    httpStatus: headRes.status,
    sha256: sha256Hex(`${snapshot.checksumMd5 ?? ''}:${snapshot.sizeBytes?.toString() ?? ''}:${lastModifiedHeader ?? ''}`),
    durationMs: headRes.durationMs + md5Res.durationMs,
    snapshot,
  };
}

export async function fetchValhallaReleaseSnapshot(
  client: ResilientHttpClient,
  customRoutingBaseUrl: string | undefined,
  timeoutMs: number,
  maxRetries: number,
) {
  const releaseUrl = 'https://api.github.com/repos/valhalla/valhalla/releases/latest';
  const res = await client.request({
    url: releaseUrl,
    method: 'GET',
    headers: { Accept: 'application/vnd.github+json' },
    timeoutMs,
    maxRetries,
  });
  if (res.status !== 200) {
    throw new Error(`VALHALLA_GH_HTTP_${res.status}`);
  }
  const body = JSON.parse(res.body.toString('utf-8')) as {
    tag_name?: string;
    published_at?: string;
    html_url?: string;
  };
  const tag = typeof body.tag_name === 'string' ? body.tag_name : null;
  const publishedAt = body.published_at && Number.isFinite(Date.parse(body.published_at))
    ? new Date(body.published_at)
    : null;

  let localTilesReady = false;
  let gatewayProbeStatus: number | null = null;
  let gatewayHealth: {
    datasetId?: string;
    datasetVersion?: string;
    artifactSha256?: string;
    region?: string;
    engineVersion?: string;
    tileCount?: number;
    osmMd5?: string;
    osmSha256?: string;
    osmMd5Verified?: boolean;
    tollArchiveAttached?: boolean;
    odblAttribution?: string;
  } | null = null;
  if (customRoutingBaseUrl) {
    try {
      const probe = await client.request({
        url: `${customRoutingBaseUrl.replace(/\/$/, '')}/health`,
        method: 'GET',
        timeoutMs: 3000,
        maxRetries: 0,
      });
      gatewayProbeStatus = probe.status;
      if (probe.status === 200) {
        try {
          const healthJson = JSON.parse(probe.body.toString('utf-8')) as Record<string, unknown>;
          localTilesReady = healthJson.localTilesReady === true || healthJson.status === 'ok';
          gatewayHealth = {
            datasetId: typeof healthJson.datasetId === 'string' ? healthJson.datasetId : undefined,
            datasetVersion: typeof healthJson.datasetVersion === 'string' ? healthJson.datasetVersion : undefined,
            artifactSha256: typeof healthJson.artifactSha256 === 'string' ? healthJson.artifactSha256 : undefined,
            region: typeof healthJson.region === 'string' ? healthJson.region : undefined,
            engineVersion: typeof healthJson.engineVersion === 'string' ? healthJson.engineVersion : undefined,
            tileCount: typeof healthJson.tileCount === 'number' ? healthJson.tileCount : undefined,
            osmMd5: typeof healthJson.osmMd5 === 'string' ? healthJson.osmMd5 : undefined,
            osmSha256: typeof healthJson.osmSha256 === 'string' ? healthJson.osmSha256 : undefined,
            osmMd5Verified: typeof healthJson.osmMd5Verified === 'boolean' ? healthJson.osmMd5Verified : undefined,
            tollArchiveAttached: typeof healthJson.tollArchiveAttached === 'boolean' ? healthJson.tollArchiveAttached : undefined,
            odblAttribution: typeof healthJson.odblAttribution === 'string' ? healthJson.odblAttribution : undefined,
          };
        } catch {
          localTilesReady = false;
        }
      }
    } catch {
      gatewayProbeStatus = null;
      localTilesReady = false;
    }
  }

  return {
    sourceUrl: body.html_url ?? LIVE_DATA_PROVIDER_POLICIES.VALHALLA_ROUTING.sourceUrl,
    httpStatus: res.status,
    sha256: res.sha256,
    durationMs: res.durationMs,
    gatewayProbeStatus,
    gatewayHealth,
    snapshot: {
      region: gatewayHealth?.region ? `europe/turkey:${gatewayHealth.region}` : 'europe/turkey',
      artifactName: gatewayHealth?.datasetId ?? 'valhalla-engine-release',
      downloadUrl: body.html_url ?? 'https://github.com/valhalla/valhalla',
      checksumMd5: gatewayHealth?.osmMd5 ?? null,
      sizeBytes: null,
      lastModifiedAt: publishedAt,
      engineVersion: gatewayHealth?.engineVersion ?? tag,
      localTilesReady,
    } satisfies ParsedOsmSnapshot,
  };
}

/**
 * Major Turkish road-freight corridor hubs (coarse coordinates only — zero tenant/vehicle PII).
 */
export const TURKEY_CORRIDOR_GRIDS: ReadonlyArray<{ name: string; lat: number; lon: number }> = [
  { name: 'Istanbul-Anadolu', lat: 41.01, lon: 28.98 },
  { name: 'Kocaeli-Gebze', lat: 40.80, lon: 29.43 },
  { name: 'Bursa', lat: 40.19, lon: 29.06 },
  { name: 'Ankara', lat: 39.93, lon: 32.86 },
  { name: 'Izmir', lat: 38.42, lon: 27.14 },
  { name: 'Mersin', lat: 36.81, lon: 34.64 },
  { name: 'Gaziantep', lat: 37.07, lon: 37.38 },
];

export async function fetchOpenMeteoCorridorSnapshots(params: {
  commercialConfirmed: boolean;
  allowNonCommercialDev: boolean;
  baseUrl?: string;
  apiKey?: string;
  timeoutMs: number;
  maxRetries: number;
}) {
  const adapter = new OpenMeteoWeatherAdapter({
    commercialLicenseConfirmed: params.commercialConfirmed,
    allowNonCommercialDev: params.allowNonCommercialDev,
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    timeoutMs: params.timeoutMs,
    maxRetries: params.maxRetries,
  });

  if (!adapter.configured) {
    return {
      configured: false,
      isNonCommercialDev: false,
      sourceUrl: LIVE_DATA_PROVIDER_POLICIES.OPEN_METEO.sourceUrl,
      durationMs: 0,
      points: [] as ParsedWeatherPoint[],
      errorCode: 'LICENSE_GATE_CLOSED',
      errorMessage: 'Open-Meteo commercial license/endpoint not configured (production gate closed).',
    };
  }

  const started = Date.now();
  const now = new Date();
  const etaHours = [0, 6, 12, 24];
  const specs = TURKEY_CORRIDOR_GRIDS.flatMap((hub, idx) =>
    etaHours.map((h) => ({
      sampleId: `corridor-${idx}-${h}`,
      legId: `corridor-${hub.name.toLowerCase()}`,
      segmentId: `grid-${idx}-${h}`,
      lat: hub.lat,
      lng: hub.lon,
      etaUtc: new Date(now.getTime() + h * 3_600_000).toISOString(),
      reason: 'PERIODIC_STEP' as const,
    })),
  );

  try {
    const result = await adapter.getBatchForecast(specs, { nowUtc: now.toISOString() });
    const points: ParsedWeatherPoint[] = [];
    for (const s of result.samples) {
      if (!s.forecastValidAt) continue;
      if (s.temperatureC === null && s.windSpeedKmh === null && s.rainMmPerHr === null) continue;
      points.push({
        gridLat: s.lat.toFixed(2),
        gridLon: s.lng.toFixed(2),
        forecastIssuedAt: s.forecastIssuedAt ? new Date(s.forecastIssuedAt) : now,
        validAt: new Date(s.forecastValidAt),
        temperatureC: s.temperatureC !== null ? s.temperatureC.toFixed(2) : null,
        precipitationMm: s.rainMmPerHr !== null ? s.rainMmPerHr.toFixed(2) : null,
        windSpeedKmh: s.windSpeedKmh !== null ? s.windSpeedKmh.toFixed(2) : null,
        windDirectionDeg: s.windFromDeg !== null ? s.windFromDeg.toFixed(2) : null,
        elevationM: null,
        isNonCommercialDev: adapter.isNonCommercialDev,
      });
    }
    return {
      configured: true,
      isNonCommercialDev: adapter.isNonCommercialDev,
      sourceUrl: params.baseUrl ?? 'https://api.open-meteo.com/v1/forecast',
      durationMs: Date.now() - started,
      points,
      errorCode: points.length === 0 ? 'NO_WEATHER_ROWS' : null,
      errorMessage: points.length === 0 ? result.provenance.assumption : null,
    };
  } catch (err) {
    return {
      configured: true,
      isNonCommercialDev: adapter.isNonCommercialDev,
      sourceUrl: params.baseUrl ?? 'https://api.open-meteo.com/v1/forecast',
      durationMs: Date.now() - started,
      points: [] as ParsedWeatherPoint[],
      errorCode: 'OPEN_METEO_FETCH_ERROR',
      errorMessage: sanitizeErrorMessage(err),
    };
  }
}
