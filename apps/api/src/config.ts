import { Module } from '@nestjs/common';
import { resolve } from 'node:path';
import { z } from 'zod';

function remoteHttps(url: URL) {
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash
    && z.hostname().safeParse(url.hostname).success && url.hostname.includes('.')
    && !z.ipv4().safeParse(url.hostname).success;
}

const providerEnum = z.enum(['HERE', 'PTV_LOGISTICS', 'CUSTOM', 'FIXTURE']);

const PERMITTED_CUSTOM_LICENSES_SET = new Set(['ODBL-1.0', 'ODBL', 'CC-BY-4.0', 'CC-BY-SA-4.0']);
const LOOPBACK_HOSTS_SET = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', 'valhalla-gateway']);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url().refine(value => ['postgres:', 'postgresql:'].includes(new URL(value).protocol)),
  TRUSTED_INGRESS_IP: z.ipv4().optional(),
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
  MALWARE_SCANNER_MODE: z.enum(['UNCONFIGURED', 'CLAMAV_LOCAL', 'CLAMAV_DAEMON']).default('UNCONFIGURED'),
  CLAMSCAN_PATH: z.string().trim().min(1).optional(),
  CLAMD_HOST: z.string().trim().min(1).default('127.0.0.1'),
  CLAMD_PORT: z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().int().min(1).max(65535)).default(3310),
  CLAMD_TIMEOUT_MS: z.string().regex(/^\d{3,6}$/).transform(Number).pipe(z.number().int().min(500).max(60000)).default(15000),
  PILOT_OPERATIONAL_DOCUMENTS_ENABLED: z.enum(['true', 'false']).optional(),
  ROUTING_PRIMARY_PROVIDER: providerEnum.optional(),
  ROUTING_FALLBACK_PROVIDER: providerEnum.optional(),
  ROUTING_ALLOW_FIXTURE: z.enum(['true', 'false']).optional(),
  HERE_API_KEY: z.string().trim().min(1).optional(),
  PTV_API_KEY: z.string().trim().min(1).optional(),
  CUSTOM_ROUTING_BASE_URL: z.url().refine(value => {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    // Plain HTTP is limited to the documented local and Compose gateways.
    if (['127.0.0.1', 'localhost', '[::1]', 'valhalla-gateway'].includes(url.hostname)) {
      return url.protocol === 'https:' || (url.protocol === 'http:' && !!url.port);
    }
    return remoteHttps(url);
  }).optional(),
  CUSTOM_ROUTING_API_KEY: z.string().trim().min(1).optional(),
  CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY: z.string().trim().min(1).optional(),
  CUSTOM_ROUTING_EXPECTED_DATASET_ID: z.string().trim().min(1).optional(),
  CUSTOM_ROUTING_EXPECTED_DATASET_CHECKSUM: z.string().trim().regex(/^[a-f0-9]{64}$/i, 'SHA-256 hex (64 chars) required').optional(),
  CUSTOM_ROUTING_ALLOWED_LICENSES: z.preprocess(
    value => typeof value === 'string' && value.trim()
      ? value.split(',').map(s => s.trim()).filter(Boolean)
      : undefined,
    z.array(z.string().min(1)).optional(),
  ),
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
  LIVE_DATA_SCHEDULER_ENABLED: z.enum(['true', 'false']).optional(),
  LIVE_DATA_ALLOW_NON_COMMERCIAL_DEV: z.enum(['true', 'false']).optional(),
  LIVE_DATA_SYNC_INTERVAL_MINUTES: z.string().regex(/^\d{1,4}$/).transform(Number).pipe(z.number().int().min(15).max(1440)).default(360),
  LIVE_DATA_EPDK_PROVINCES: z.string().trim().optional(),
  LIVE_DATA_KGM_TARIFFS_JSON: z.string().trim().optional(),
  LIVE_DATA_HTTP_TIMEOUT_MS: z.string().regex(/^\d{3,6}$/).transform(Number).pipe(z.number().int().min(1000).max(60000)).default(15000),
  LIVE_DATA_MAX_RETRIES: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(0).max(5)).default(2),
  LIVE_DATA_PRODUCTION_GATE: z.enum(['true', 'false']).optional(),
  EMAIL_PROVIDER: z.enum(['LOCAL_MAILBOX', 'RESEND', 'WEBHOOK', 'UNCONFIGURED']).optional(),
  EMAIL_FROM_ADDRESS: z.string().trim().min(3).optional(),
  RESEND_API_KEY: z.string().trim().min(1).optional(),
  EMAIL_WEBHOOK_URL: z.url().refine(value => remoteHttps(new URL(value))).optional(),
  EMAIL_WEBHOOK_SIGNING_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  EMAIL_WEBHOOK_TOKEN: z.string().trim().min(1).optional(),
  SMS_PROVIDER: z.enum(['SANDBOX', 'NETGSM', 'TWILIO', 'UNCONFIGURED']).optional(),
  NETGSM_USERCODE: z.string().trim().min(1).optional(),
  NETGSM_PASSWORD: z.string().trim().min(1).optional(),
  NETGSM_MSGHEADER: z.string().trim().min(1).optional(),
  TWILIO_ACCOUNT_SID: z.string().trim().min(1).optional(),
  TWILIO_AUTH_TOKEN: z.string().trim().min(1).optional(),
  TWILIO_FROM_NUMBER: z.string().trim().min(3).optional(),
  PROVIDER_UNIT_COST_CURRENCY: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  PROVIDER_UNIT_COST_ROUTING_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  PROVIDER_UNIT_COST_TRAFFIC_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  PROVIDER_UNIT_COST_WEATHER_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  PROVIDER_UNIT_COST_SMS_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  PROVIDER_UNIT_COST_EMAIL_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  PROVIDER_UNIT_COST_STORAGE_MINOR: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().nonnegative()).optional(),
  OLLAMA_BASE_URL: z.string().trim().min(1).optional(),
  OLLAMA_APPROVED_MODEL: z.string().trim().min(1).optional(),
  OLLAMA_REMOTE_ENABLED: z.enum(['true', 'false']).default('false'),
  OLLAMA_REMOTE_SYNTHETIC_ONLY: z.enum(['true', 'false']).default('true'),
  OLLAMA_REMOTE_BASE_URL: z.string().trim().min(1).optional(),
  OLLAMA_REMOTE_AUTH_TOKEN: z.string().trim().min(1).optional(),
  OLLAMA_REMOTE_ALLOWED_HOSTS: z.string().trim().optional(),
  OLLAMA_REMOTE_APPROVED_MODEL: z.enum(['qwen3:14b', 'gpt-oss:20b']).optional(),
  OLLAMA_REMOTE_TIMEOUT_MS: z.string().regex(/^\d{4,5}$/).transform(Number).pipe(z.number().int().min(2000).max(60000)).default(25000),
  OLLAMA_REMOTE_MAX_CONCURRENCY: z.string().regex(/^[1-4]$/).transform(Number).pipe(z.number().int().min(1).max(4)).default(2),
  AI_REMOTE_PRODUCTION_GATE: z.enum(['true', 'false']).default('false'),
});

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error('Geçersiz ortam değişkenleri: ' + parsed.error.issues.map(issue => issue.path[0] === 'CUSTOM_ROUTING_BASE_URL' ? 'CUSTOM_ROUTING_BASE_URL (HTTPS or configured local gateway)' : issue.path.join('.')).join(', '));
  }
  const config = parsed.data;
  if (config.EMAIL_WEBHOOK_SIGNING_KEY && config.EMAIL_WEBHOOK_SIGNING_KEY === config.EMAIL_WEBHOOK_TOKEN)
    throw new Error('Webhook signing and transport credentials must be distinct');
  if (config.CUSTOM_ROUTING_BASE_URL) {
    const gateway = new URL(config.CUSTOM_ROUTING_BASE_URL);
    const expectedPort = gateway.hostname === 'valhalla-gateway' ? '8077' : (env.VALHALLA_PORT || '8077');
    if (gateway.protocol === 'http:' && gateway.port !== expectedPort) {
      throw new Error('CUSTOM_ROUTING_BASE_URL must use the configured gateway port');
    }
  }
  if (config.NODE_ENV === 'production' && (env.BILLING_ADMIN_USER_IDS || env.SECURITY_MFA_KEY)
    && !/^[a-f0-9]{64}$/i.test(env.SECURITY_MFA_KEY ?? '')) {
    throw new Error('A valid SECURITY_MFA_KEY is required for privileged authentication');
  }
  if (config.NODE_ENV === 'production' && (env.DEV_SEED_PASSWORD || env.FREIGHTOS_E2E_SHARED_ORIGIN === 'true')) {
    throw new Error('Development authentication settings are forbidden in production');
  }
  if (config.NODE_ENV === 'production' && config.WEB_ORIGINS.some(origin => !origin.startsWith('https://'))) {
    throw new Error('Üretimde WEB_ORIGINS HTTPS kullanmalıdır');
  }
  if (config.NODE_ENV === 'production' && config.LOCAL_MAILBOX) {
    throw new Error('Üretimde LOCAL_MAILBOX kullanılamaz');
  }
  // F23: Never allow CUSTOM_ROUTING_ALLOWED_LICENSES to expand beyond hardcoded registry
  if (config.CUSTOM_ROUTING_ALLOWED_LICENSES?.some(l => !PERMITTED_CUSTOM_LICENSES_SET.has(l.trim().toUpperCase()))) {
    throw new Error('CUSTOM_ROUTING_ALLOWED_LICENSES yalnızca izinli açık lisansları içerebilir (ODBL-1.0, ODBL, CC-BY-4.0, CC-BY-SA-4.0)');
  }
  // F27: Require HTTPS for non-loopback CUSTOM gateways; HTTP loopback permitted only in dev/test
  if (config.CUSTOM_ROUTING_BASE_URL) {
    const customUrl = new URL(config.CUSTOM_ROUTING_BASE_URL);
    if (!['http:', 'https:'].includes(customUrl.protocol)) {
      throw new Error('CUSTOM_ROUTING_BASE_URL yalnızca http veya https kullanmalıdır');
    }
    const isLoopback = LOOPBACK_HOSTS_SET.has(customUrl.hostname.toLowerCase());
    if (customUrl.protocol === 'http:' && (!isLoopback || config.NODE_ENV === 'production')) {
      throw new Error('Uzak veya üretim CUSTOM_ROUTING_BASE_URL HTTPS kullanmalıdır');
    }
  }
  if (config.NODE_ENV === 'production' && config.EMAIL_PROVIDER === 'LOCAL_MAILBOX') {
    throw new Error('Üretimde LOCAL_MAILBOX e-posta sağlayıcısı kullanılamaz');
  }
  if (config.NODE_ENV === 'production' && config.SMS_PROVIDER === 'SANDBOX') {
    throw new Error('Üretimde SANDBOX SMS sağlayıcısı kullanılamaz');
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
  if (config.NODE_ENV === 'production' && config.OLLAMA_REMOTE_ENABLED === 'true') {
    throw new Error('Üretimde deneysel uzak Colab Ollama adaptörü etkinleştirilemez');
  }
  if (config.OLLAMA_REMOTE_ENABLED === 'true' && config.OLLAMA_REMOTE_SYNTHETIC_ONLY !== 'true') {
    throw new Error('Uzak Colab Ollama adaptörü yalnızca OLLAMA_REMOTE_SYNTHETIC_ONLY=true ile etkinleştirilebilir');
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
  const allowUnscannedQuarantineRelease = false;
  const enforceMandatoryTripDocuments =
    config.NODE_ENV === 'production'
      ? config.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK !== 'false'
      : config.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true';
  const documentStorageRoot = resolve(config.DOCUMENT_STORAGE_ROOT ?? resolve(process.cwd(), '.data', 'private-documents'));

  return {
    nodeEnv: config.NODE_ENV,
    trustedIngress: config.TRUSTED_INGRESS_IP,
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
      clamdHost: config.CLAMD_HOST,
      clamdPort: config.CLAMD_PORT,
      clamdTimeoutMs: config.CLAMD_TIMEOUT_MS,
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
      customExpectedGatewayIdentity: config.CUSTOM_ROUTING_EXPECTED_GATEWAY_IDENTITY,
      customExpectedDatasetId: config.CUSTOM_ROUTING_EXPECTED_DATASET_ID,
      customExpectedDatasetChecksum: config.CUSTOM_ROUTING_EXPECTED_DATASET_CHECKSUM,
      customAllowedLicenses: config.CUSTOM_ROUTING_ALLOWED_LICENSES,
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
    liveData: {
      schedulerEnabled: config.LIVE_DATA_SCHEDULER_ENABLED === 'true',
      allowNonCommercialDev: config.NODE_ENV !== 'production' && config.LIVE_DATA_ALLOW_NON_COMMERCIAL_DEV === 'true',
      syncIntervalMinutes: config.LIVE_DATA_SYNC_INTERVAL_MINUTES,
      epdkProvinces: config.LIVE_DATA_EPDK_PROVINCES
        ? config.LIVE_DATA_EPDK_PROVINCES.split(',')
            .map(s => Number(s.trim()))
            .filter(n => Number.isInteger(n) && n >= 1 && n <= 81)
        : [34, 6, 35, 16, 41],
      kgmTariffsJsonPath: config.LIVE_DATA_KGM_TARIFFS_JSON ?? null,
      httpTimeoutMs: config.LIVE_DATA_HTTP_TIMEOUT_MS,
      maxRetries: config.LIVE_DATA_MAX_RETRIES,
      productionGateOpen: config.LIVE_DATA_PRODUCTION_GATE === 'true',
    },
    messaging: {
      email: {
        provider: config.EMAIL_PROVIDER ?? (config.LOCAL_MAILBOX ? 'LOCAL_MAILBOX' : 'UNCONFIGURED'),
        fromAddress: config.EMAIL_FROM_ADDRESS ?? null,
        resendApiKey: config.RESEND_API_KEY ?? null,
        webhookUrl: config.EMAIL_WEBHOOK_URL ?? null,
        webhookSigningKey: config.EMAIL_WEBHOOK_SIGNING_KEY ?? null,
        webhookToken: config.EMAIL_WEBHOOK_TOKEN ?? null,
      },
      sms: {
        provider: config.SMS_PROVIDER ?? (config.NODE_ENV === 'production' ? 'UNCONFIGURED' : 'SANDBOX'),
        netgsmUsercode: config.NETGSM_USERCODE ?? null,
        netgsmPassword: config.NETGSM_PASSWORD ?? null,
        netgsmMsgheader: config.NETGSM_MSGHEADER ?? null,
        twilioAccountSid: config.TWILIO_ACCOUNT_SID ?? null,
        twilioAuthToken: config.TWILIO_AUTH_TOKEN ?? null,
        twilioFromNumber: config.TWILIO_FROM_NUMBER ?? null,
      },
    },
    providerUnitCosts: {
      currency: config.PROVIDER_UNIT_COST_CURRENCY ?? null,
      routingMinor: config.PROVIDER_UNIT_COST_ROUTING_MINOR ?? null,
      trafficMinor: config.PROVIDER_UNIT_COST_TRAFFIC_MINOR ?? null,
      weatherMinor: config.PROVIDER_UNIT_COST_WEATHER_MINOR ?? null,
      smsMinor: config.PROVIDER_UNIT_COST_SMS_MINOR ?? null,
      emailMinor: config.PROVIDER_UNIT_COST_EMAIL_MINOR ?? null,
      storageMinor: config.PROVIDER_UNIT_COST_STORAGE_MINOR ?? null,
    },
    ai: {
      localBaseUrl: config.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434',
      localApprovedModel: config.OLLAMA_APPROVED_MODEL ?? null,
      remoteEnabled: config.NODE_ENV !== 'production' && config.OLLAMA_REMOTE_ENABLED === 'true',
      remoteSyntheticOnly: true as const,
      remoteBaseUrl: config.OLLAMA_REMOTE_BASE_URL ?? null,
      remoteAuthToken: config.OLLAMA_REMOTE_AUTH_TOKEN ?? null,
      remoteAllowedHosts: config.OLLAMA_REMOTE_ALLOWED_HOSTS ?? '',
      remoteApprovedModel: config.OLLAMA_REMOTE_APPROVED_MODEL ?? null,
      remoteTimeoutMs: config.OLLAMA_REMOTE_TIMEOUT_MS,
      remoteMaxConcurrency: config.OLLAMA_REMOTE_MAX_CONCURRENCY,
      remoteProductionGateOpen: false as const,
    },
  };
}

export type Config = ReturnType<typeof readConfig>;
export const CONFIG = Symbol('CONFIG');
@Module({ providers: [{ provide: CONFIG, useFactory: () => readConfig(process.env) }], exports: [CONFIG] })
export class ConfigModule {}
