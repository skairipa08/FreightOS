import { existsSync } from 'node:fs';
import type { LiveDataSnapshot } from '@freightos/contracts';
import type { Config } from './config';

/**
 * Secret-free operations readiness snapshot for platform admins.
 * Never returns API keys, passwords, tokens, filesystem secrets or fake green states.
 */
export function buildOperationsReadinessSnapshot(
  config: Config,
  databaseReady: boolean,
  env: NodeJS.ProcessEnv = process.env,
  liveData?: LiveDataSnapshot,
) {
  const s3Configured = Boolean(
    config.documents.s3.endpoint
    && config.documents.s3.bucket
    && config.documents.s3.accessKeyId
    && config.documents.s3.secretAccessKey,
  );
  const localStorageExists = existsSync(config.documents.storageRoot);
  const storageConfigured = s3Configured || localStorageExists;

  const routingMissing: string[] = [];
  if (!config.routing.hereApiKey) routingMissing.push('HERE_API_KEY');
  if (!config.routing.ptvApiKey) routingMissing.push('PTV_API_KEY');
  if (!config.routing.customBaseUrl) routingMissing.push('CUSTOM_ROUTING_BASE_URL');

  const emailMissing: string[] = [];
  if (config.messaging.email.provider === 'RESEND' && !config.messaging.email.resendApiKey) {
    emailMissing.push('RESEND_API_KEY');
  }
  if (config.messaging.email.provider === 'RESEND' && !config.messaging.email.fromAddress) {
    emailMissing.push('EMAIL_FROM_ADDRESS');
  }
  if (config.messaging.email.provider === 'WEBHOOK' && !config.messaging.email.webhookUrl) {
    emailMissing.push('EMAIL_WEBHOOK_URL');
  }
  if (config.messaging.email.provider === 'WEBHOOK') {
    if (!config.messaging.email.webhookSigningKey) emailMissing.push('EMAIL_WEBHOOK_SIGNING_KEY');
    if (!config.messaging.email.fromAddress) emailMissing.push('EMAIL_FROM_ADDRESS');
  }
  if (config.messaging.email.provider === 'UNCONFIGURED') {
    emailMissing.push('EMAIL_PROVIDER', 'RESEND_API_KEY', 'EMAIL_FROM_ADDRESS');
  }

  const smsMissing: string[] = [];
  if (config.messaging.sms.provider === 'NETGSM') {
    if (!config.messaging.sms.netgsmUsercode) smsMissing.push('NETGSM_USERCODE');
    if (!config.messaging.sms.netgsmPassword) smsMissing.push('NETGSM_PASSWORD');
    if (!config.messaging.sms.netgsmMsgheader) smsMissing.push('NETGSM_MSGHEADER');
  } else if (config.messaging.sms.provider === 'TWILIO') {
    if (!config.messaging.sms.twilioAccountSid) smsMissing.push('TWILIO_ACCOUNT_SID');
    if (!config.messaging.sms.twilioAuthToken) smsMissing.push('TWILIO_AUTH_TOKEN');
    if (!config.messaging.sms.twilioFromNumber) smsMissing.push('TWILIO_FROM_NUMBER');
  } else if (config.messaging.sms.provider === 'UNCONFIGURED') {
    smsMissing.push('SMS_PROVIDER', 'NETGSM_USERCODE', 'NETGSM_PASSWORD', 'NETGSM_MSGHEADER');
  }

  const emailConfigured =
    (config.messaging.email.provider === 'RESEND' && Boolean(config.messaging.email.resendApiKey && config.messaging.email.fromAddress))
    || (config.messaging.email.provider === 'WEBHOOK' && Boolean(config.messaging.email.webhookSigningKey && config.messaging.email.webhookUrl && config.messaging.email.fromAddress))
    || (config.messaging.email.provider === 'LOCAL_MAILBOX' && Boolean(config.localMailbox));

  const smsConfigured =
    (config.messaging.sms.provider === 'NETGSM' && Boolean(config.messaging.sms.netgsmUsercode && config.messaging.sms.netgsmPassword && config.messaging.sms.netgsmMsgheader))
    || (config.messaging.sms.provider === 'TWILIO' && Boolean(config.messaging.sms.twilioAccountSid && config.messaging.sms.twilioAuthToken && config.messaging.sms.twilioFromNumber))
    || config.messaging.sms.provider === 'SANDBOX';

  const legalGate = (envName: string, labelTr: string, labelEn: string) => {
    const open = env[envName] === 'true';
    return {
      id: envName,
      labelTr,
      labelEn,
      status: open ? ('OPEN' as const) : ('CLOSED' as const),
      detailTr: open ? 'Sunucu yetki bayrağı etkin' : 'Hukuki onay ve sunucu bayrağı bekleniyor',
      detailEn: open ? 'Server authorization flag enabled' : 'Awaiting legal approval and server flag',
    };
  };

  return {
    checkedAtUtc: new Date().toISOString(),
    databaseReady,
    storageConfigured,
    storageMode: s3Configured ? ('S3_COMPATIBLE' as const) : ('LOCAL_PRIVATE' as const),
    malwareScannerMode: config.documents.malwareScannerMode,
    operationalDocumentsEnabled: config.documents.operationalDocumentsEnabled,
    backupStatus: 'CONFIGURED_SCRIPT_ONLY' as const,
    unitCostsConfigured: {
      routing: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.routingMinor !== null),
      traffic: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.trafficMinor !== null),
      weather: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.weatherMinor !== null),
      sms: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.smsMinor !== null),
      email: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.emailMinor !== null),
      storage: Boolean(config.providerUnitCosts.currency && config.providerUnitCosts.storageMinor !== null),
    },
    providers: [
      {
        id: 'ROUTING',
        category: 'routing' as const,
        configured: Boolean(config.routing.hereApiKey || config.routing.ptvApiKey || config.routing.customBaseUrl),
        mode: config.routing.primaryProvider ?? 'UNCONFIGURED',
        missingKeys: routingMissing,
        liveVerified: false,
      },
      {
        id: 'WEATHER',
        category: 'weather' as const,
        configured: Boolean(config.routing.metNorwayContact || (config.routing.weatherOpenMeteoCommercialConfirmed && config.routing.weatherOpenMeteoApiKey)),
        mode: config.routing.metNorwayContact ? 'MET_NORWAY' : config.routing.weatherOpenMeteoCommercialConfirmed ? 'OPEN_METEO' : 'UNCONFIGURED',
        missingKeys: config.routing.metNorwayContact ? [] : ['MET_NORWAY_CONTACT'],
        liveVerified: false,
      },
      {
        id: 'EMAIL',
        category: 'email' as const,
        configured: emailConfigured,
        mode: config.messaging.email.provider,
        missingKeys: emailMissing,
        liveVerified: false,
      },
      {
        id: 'SMS',
        category: 'sms' as const,
        configured: smsConfigured,
        mode: config.messaging.sms.provider,
        missingKeys: smsMissing,
        liveVerified: false,
      },
      {
        id: 'STORAGE',
        category: 'storage' as const,
        configured: storageConfigured,
        mode: s3Configured ? 'S3_COMPATIBLE' : 'LOCAL_PRIVATE',
        missingKeys: s3Configured ? [] : ['S3_STORAGE_ENDPOINT', 'S3_STORAGE_BUCKET'],
        liveVerified: false,
      },
      {
        id: 'MALWARE_SCANNER',
        category: 'malware' as const,
        configured: config.documents.malwareScannerMode !== 'UNCONFIGURED',
        mode: config.documents.malwareScannerMode,
        missingKeys: config.documents.malwareScannerMode === 'UNCONFIGURED' ? ['MALWARE_SCANNER_MODE', 'CLAMD_HOST'] : [],
        liveVerified: false,
      },
    ],
    releaseGates: [
      {
        id: 'COMMERCIAL_RELEASE',
        labelTr: 'Ticari yayın kapısı',
        labelEn: 'Commercial release gate',
        status: 'CLOSED' as const,
        detailTr: 'Canlı sağlayıcı kanıtı, hukuki imza ve kurucu onayı olmadan kapalı tutulur.',
        detailEn: 'Kept closed pending live provider evidence, legal sign-off and founder approval.',
      },
      {
        id: 'TR_HGS_LIVE',
        labelTr: 'Türkiye HGS / köprü canlı doğrulama',
        labelEn: 'Türkiye HGS / bridge live verification',
        status: 'BLOCKED' as const,
        detailTr: 'Ticari HERE/PTV anahtarı ve resmi tarife karşılaştırması bekleniyor.',
        detailEn: 'Awaiting commercial HERE/PTV key and official tariff cross-check.',
      },
      {
        id: 'STAGING_DOCKER',
        labelTr: 'Staging Docker / TLS canlı doğrulama',
        labelEn: 'Staging Docker / TLS live verification',
        status: 'BLOCKED' as const,
        detailTr: 'Docker daemon ve hedef alan adı/dış yedek deposu doğrulanmalıdır.',
        detailEn: 'Docker daemon, domain TLS and encrypted offsite backup target must be verified.',
      },
      legalGate('LEGAL_APPROVAL_MARKETPLACE', 'Hukuk: Açık pazaryeri', 'Legal: Open marketplace'),
      legalGate('LEGAL_APPROVAL_RFQ', 'Hukuk: RFQ / ihale', 'Legal: RFQ / tender'),
      legalGate('LEGAL_APPROVAL_FREIGHTPAYMENTS', 'Hukuk: Navlun ödeme aracılığı', 'Legal: Freight payment intermediation'),
      legalGate('LEGAL_APPROVAL_REGULATED', 'Hukuk: Düzenlemeye tabi hizmetler', 'Legal: Regulated services'),
    ],
    ...(liveData ? { liveData } : {}),
  };
}
