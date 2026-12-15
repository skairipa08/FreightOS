import { Module } from '@nestjs/common';
import { resolve } from 'node:path';
import { z } from 'zod';

const providerEnum = z.enum(['HERE', 'PTV_LOGISTICS', 'CUSTOM', 'FIXTURE']);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url().refine(value => ['postgres:', 'postgresql:'].includes(new URL(value).protocol)),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().int().min(1).max(65535)).default(3001),
  WEB_ORIGINS: z.string().default('http://localhost:3000').transform(value => value.split(',').map(part => part.trim()))
    .pipe(z.array(z.url().refine(value => {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    })).nonempty()),
  SWAGGER_ENABLED: z.enum(['true', 'false']).default('false'),
  LOCAL_MAILBOX: z.string().trim().min(1).optional(),
  DOCUMENT_STORAGE_ROOT: z.string().trim().min(1).optional(),
  S3_STORAGE_ENDPOINT: z.url().optional(),
  S3_STORAGE_BUCKET: z.string().trim().min(1).optional(),
  S3_STORAGE_REGION: z.string().trim().min(1).optional(),
  S3_STORAGE_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  S3_STORAGE_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
  OCR_ALLOW_FIXTURE: z.enum(['true', 'false']).optional(),
  DOCUMENTS_ALLOW_UNSCANNED_RELEASE: z.enum(['true', 'false']).optional(),
  DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK: z.enum(['true', 'false']).optional(),
  MALWARE_SCANNER_MODE: z.enum(['UNCONFIGURED', 'CLAMAV_LOCAL']).default('UNCONFIGURED'),
  CLAMSCAN_PATH: z.string().trim().min(1).optional(),
  PILOT_OPERATIONAL_DOCUMENTS_ENABLED: z.enum(['true', 'false']).optional(),
  ROUTING_PRIMARY_PROVIDER: providerEnum.optional(),
  ROUTING_FALLBACK_PROVIDER: providerEnum.optional(),
  ROUTING_ALLOW_FIXTURE: z.enum(['true', 'false']).optional(),
  HERE_API_KEY: z.string().trim().min(1).optional(),
  PTV_API_KEY: z.string().trim().min(1).optional(),
  CUSTOM_ROUTING_BASE_URL: z.url().optional(),
  CUSTOM_ROUTING_API_KEY: z.string().trim().min(1).optional(),
  ROUTING_TIMEOUT_MS: z.string().regex(/^\d{3,6}$/).transform(Number).pipe(z.number().int().min(500).max(60000)).default(8000),
  ROUTING_MAX_RETRIES: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(0).max(5)).default(2),
  ROUTING_TENANT_DAILY_BUDGET: z.string().regex(/^\d{1,6}$/).transform(Number).pipe(z.number().int().min(1).max(100000)).default(500),
  ROUTING_SEARCH_ROUTE_BUDGET: z.string().regex(/^\d{1,4}$/).transform(Number).pipe(z.number().int().min(1).max(200)).default(15),
  PILOT_COMBINATION_MM: z.preprocess(value => typeof value === 'string' && value
    ? value.split(',').map(item => item.split(':')) : [],
    z.array(z.tuple([z.uuid(), z.uuid(), z.uuid(), z.coerce.number().int().positive().max(50000),
      z.coerce.number().int().positive().max(10000), z.coerce.number().int().positive().max(10000)]))),
  MET_NORWAY_CONTACT: z.union([z.email(), z.literal('https://github.com/skairipa08/FreightOS')]).optional(),
  WEATHER_ALLOW_FIXTURE: z.enum(['true', 'false']).optional(),
  WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED: z.enum(['true', 'false']).optional(),
  WEATHER_OPEN_METEO_BASE_URL: z.url().optional(),
  WEATHER_OPEN_METEO_API_KEY: z.string().trim().min(1).optional(),
});

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error('Geçersiz ortam değişkenleri: ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', '));
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.WEB_ORIGINS.some(origin => !origin.startsWith('https://'))) {
    throw new Error('Üretimde WEB_ORIGINS HTTPS kullanmalıdır');
  }
  if (config.NODE_ENV === 'production' && config.LOCAL_MAILBOX) {
    throw new Error('Üretimde LOCAL_MAILBOX kullanılamaz');
  }
  if (
    config.NODE_ENV === 'production'
    && (
      config.ROUTING_ALLOW_FIXTURE === 'true'
      || config.ROUTING_PRIMARY_PROVIDER === 'FIXTURE'
      || config.ROUTING_FALLBACK_PROVIDER === 'FIXTURE'
      || config.WEATHER_ALLOW_FIXTURE === 'true'
    )
  ) {
    throw new Error('Üretimde FIXTURE routing/weather adaptörü etkinleştirilemez');
  }
  const allowFixture =
    config.NODE_ENV !== 'production' && config.ROUTING_ALLOW_FIXTURE === 'true';
  const allowWeatherFixture =
    config.NODE_ENV !== 'production' && (config.WEATHER_ALLOW_FIXTURE === 'true' || allowFixture);
  if (config.NODE_ENV === 'production' && config.OCR_ALLOW_FIXTURE === 'true') {
    throw new Error('Üretimde FIXTURE OCR adaptörü etkinleştirilemez');
  }
  if (config.NODE_ENV === 'production' && config.DOCUMENTS_ALLOW_UNSCANNED_RELEASE === 'true') {
    throw new Error('Üretimde taranmamış belge karantina istisnası etkinleştirilemez');
  }
  const allowOcrFixture =
    config.NODE_ENV !== 'production' && config.OCR_ALLOW_FIXTURE === 'true';
  const allowUnscannedQuarantineRelease =
    config.NODE_ENV !== 'production' && config.DOCUMENTS_ALLOW_UNSCANNED_RELEASE !== 'false';
  const enforceMandatoryTripDocuments =
    config.NODE_ENV === 'production'
      ? config.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK !== 'false'
      : config.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true';
  const documentStorageRoot = resolve(config.DOCUMENT_STORAGE_ROOT ?? resolve(process.cwd(), '.data', 'private-documents'));

  return {
    nodeEnv: config.NODE_ENV,
    databaseUrl: config.DATABASE_URL,
    host: config.API_HOST,
    port: config.API_PORT,
    origins: config.WEB_ORIGINS,
    secureCookies: config.NODE_ENV === 'production',
    localMailbox: config.LOCAL_MAILBOX,
    documents: {
      storageRoot: documentStorageRoot,
      allowOcrFixture,
      allowUnscannedQuarantineRelease,
      enforceMandatoryTripDocuments,
      malwareScannerMode: config.MALWARE_SCANNER_MODE,
      clamscanPath: config.CLAMSCAN_PATH ?? null,
      operationalDocumentsEnabled:
        config.NODE_ENV === 'production'
          ? config.PILOT_OPERATIONAL_DOCUMENTS_ENABLED === 'true' && config.MALWARE_SCANNER_MODE !== 'UNCONFIGURED'
          : config.PILOT_OPERATIONAL_DOCUMENTS_ENABLED !== 'false',
      s3: {
        endpoint: config.S3_STORAGE_ENDPOINT ?? null,
        bucket: config.S3_STORAGE_BUCKET ?? null,
        region: config.S3_STORAGE_REGION ?? null,
        accessKeyId: config.S3_STORAGE_ACCESS_KEY_ID ?? null,
        secretAccessKey: config.S3_STORAGE_SECRET_ACCESS_KEY ?? null,
      },
    },
    swagger: config.NODE_ENV !== 'production' && config.SWAGGER_ENABLED === 'true'
      && ['127.0.0.1', 'localhost', '::1'].includes(config.API_HOST),
    routing: {
      primaryProvider: config.ROUTING_PRIMARY_PROVIDER ?? (allowFixture ? 'FIXTURE' : null),
      fallbackProvider: config.ROUTING_FALLBACK_PROVIDER ?? null,
      allowFixture,
      hereApiKey: config.HERE_API_KEY,
      ptvApiKey: config.PTV_API_KEY,
      customBaseUrl: config.CUSTOM_ROUTING_BASE_URL,
      customApiKey: config.CUSTOM_ROUTING_API_KEY,
      timeoutMs: config.ROUTING_TIMEOUT_MS,
      maxRetries: config.ROUTING_MAX_RETRIES,
      tenantDailyBudget: config.ROUTING_TENANT_DAILY_BUDGET,
      searchRouteBudget: config.ROUTING_SEARCH_ROUTE_BUDGET,
      weatherAllowFixture: allowWeatherFixture,
      pilotCombinationMm: config.PILOT_COMBINATION_MM,
      metNorwayContact: config.MET_NORWAY_CONTACT,
      weatherOpenMeteoCommercialConfirmed: config.WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED === 'true',
      weatherOpenMeteoBaseUrl: config.WEATHER_OPEN_METEO_BASE_URL,
      weatherOpenMeteoApiKey: config.WEATHER_OPEN_METEO_API_KEY,
    },
  };
}

export type Config = ReturnType<typeof readConfig>;
export const CONFIG = Symbol('CONFIG');
@Module({ providers: [{ provide: CONFIG, useFactory: () => readConfig(process.env) }], exports: [CONFIG] })
export class ConfigModule {}
