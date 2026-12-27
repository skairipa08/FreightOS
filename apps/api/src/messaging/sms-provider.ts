import { providerJson } from '@freightos/routing';
import { ServiceUnavailableException } from '@nestjs/common';

export type SmsProviderId = 'SANDBOX' | 'NETGSM' | 'TWILIO' | 'UNCONFIGURED';

export interface SmsDispatchMessage {
  to: string;
  body: string;
  idempotencyKey?: string;
}

export interface SmsSendResult {
  providerId: SmsProviderId;
  providerRef: string | null;
  status: 'SENT' | 'SANDBOX_STORED';
}

export interface SmsProvider {
  readonly providerId: SmsProviderId;
  readonly configured: boolean;
  readonly isSandbox: boolean;
  send(message: SmsDispatchMessage): Promise<SmsSendResult>;
}

/**
 * Fail-closed SMS provider used when no real SMS gateway is configured in production.
 * Never claims delivery occurred.
 */
export class UnconfiguredSmsProvider implements SmsProvider {
  readonly providerId = 'UNCONFIGURED' as const;
  readonly configured = false;
  readonly isSandbox = false;

  async send(): Promise<SmsSendResult> {
    throw new ServiceUnavailableException('SMS sağlayıcısı yapılandırılmadı');
  }
}

/**
 * Development/test sandbox adapter. Forbidden in production.
 */
export class SandboxSmsProvider implements SmsProvider {
  readonly providerId = 'SANDBOX' as const;
  readonly configured = true;
  readonly isSandbox = true;

  async send(message: SmsDispatchMessage): Promise<SmsSendResult> {
    return {
      providerId: this.providerId,
      providerRef: message.idempotencyKey ? `sandbox:${message.idempotencyKey}` : null,
      status: 'SANDBOX_STORED',
    };
  }
}

/**
 * Netgsm REST v2 SMS adapter (prioritized for Türkiye / Marmara pilot).
 * Official contract: POST https://api.netgsm.com.tr/sms/rest/v2/send
 * Credentials are never logged or returned in error messages.
 */
export class NetgsmSmsProvider implements SmsProvider {
  readonly providerId = 'NETGSM' as const;
  readonly configured: boolean;
  readonly isSandbox = false;
  private readonly fetcher: typeof fetch;
  private readonly endpointUrl: string;

  constructor(
    private readonly options: {
      usercode?: string;
      password?: string;
      msgheader?: string;
      endpointUrl?: string;
      timeoutMs?: number;
      fetcher?: typeof fetch;
    },
  ) {
    this.configured = Boolean(options.usercode && options.password && options.msgheader);
    this.fetcher = options.fetcher ?? fetch;
    this.endpointUrl = options.endpointUrl ?? 'https://api.netgsm.com.tr/sms/rest/v2/send';
  }

  async send(message: SmsDispatchMessage): Promise<SmsSendResult> {
    if (!this.configured || !this.options.usercode || !this.options.password || !this.options.msgheader) {
      throw new ServiceUnavailableException('Netgsm SMS yapılandırması eksik');
    }
    const basicAuth = Buffer.from(`${this.options.usercode}:${this.options.password}`).toString('base64');
    const normalizedPhone = message.to.replace(/[^\d+]/g, '').replace(/^\+/, '');
    const res = await this.fetcher(this.endpointUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        msgheader: this.options.msgheader,
        messages: [{ msg: message.body, no: normalizedPhone }],
        encoding: 'TR',
        ...(message.idempotencyKey ? { iysfilter: '0' } : {}),
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
    });

    if (!res.ok) {
      throw new ServiceUnavailableException(`Netgsm SMS gönderimi başarısız (HTTP ${res.status})`);
    }
    const body = (await providerJson(res, 65536).catch(() => null)) as { code?: string; jobid?: string } | null;
    if (body?.code && body.code !== '00') {
      throw new ServiceUnavailableException(`Netgsm SMS reddedildi (kod: ${body.code})`);
    }
    return {
      providerId: this.providerId,
      providerRef: typeof body?.jobid === 'string' ? body.jobid : null,
      status: 'SENT',
    };
  }
}

/**
 * Twilio Programmable SMS adapter (international fallback for EU corridors).
 * Official contract: POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json
 */
export class TwilioSmsProvider implements SmsProvider {
  readonly providerId = 'TWILIO' as const;
  readonly configured: boolean;
  readonly isSandbox = false;
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;

  constructor(
    private readonly options: {
      accountSid?: string;
      authToken?: string;
      fromNumber?: string;
      baseUrl?: string;
      timeoutMs?: number;
      fetcher?: typeof fetch;
    },
  ) {
    this.configured = Boolean(options.accountSid && options.authToken && options.fromNumber);
    this.fetcher = options.fetcher ?? fetch;
    this.baseUrl = (options.baseUrl ?? 'https://api.twilio.com').replace(/\/$/, '');
  }

  async send(message: SmsDispatchMessage): Promise<SmsSendResult> {
    if (!this.configured || !this.options.accountSid || !this.options.authToken || !this.options.fromNumber) {
      throw new ServiceUnavailableException('Twilio SMS yapılandırması eksik');
    }
    const basicAuth = Buffer.from(`${this.options.accountSid}:${this.options.authToken}`).toString('base64');
    const form = new URLSearchParams({
      To: message.to,
      From: this.options.fromNumber,
      Body: message.body,
    });
    const res = await this.fetcher(
      `${this.baseUrl}/2010-04-01/Accounts/${encodeURIComponent(this.options.accountSid)}/Messages.json`,
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
      },
    );

    if (!res.ok) {
      throw new ServiceUnavailableException(`Twilio SMS gönderimi başarısız (HTTP ${res.status})`);
    }
    const body = (await providerJson(res, 65536).catch(() => null)) as { sid?: string } | null;
    return {
      providerId: this.providerId,
      providerRef: typeof body?.sid === 'string' ? body.sid : null,
      status: 'SENT',
    };
  }
}

export interface SmsFactoryConfig {
  provider: SmsProviderId;
  netgsmUsercode?: string | null;
  netgsmPassword?: string | null;
  netgsmMsgheader?: string | null;
  twilioAccountSid?: string | null;
  twilioAuthToken?: string | null;
  twilioFromNumber?: string | null;
}

export function createSmsProvider(cfg?: SmsFactoryConfig): SmsProvider {
  if (!cfg || cfg.provider === 'UNCONFIGURED') return new UnconfiguredSmsProvider();
  if (cfg.provider === 'SANDBOX') return new SandboxSmsProvider();
  if (cfg.provider === 'NETGSM') {
    return new NetgsmSmsProvider({
      usercode: cfg.netgsmUsercode ?? undefined,
      password: cfg.netgsmPassword ?? undefined,
      msgheader: cfg.netgsmMsgheader ?? undefined,
    });
  }
  if (cfg.provider === 'TWILIO') {
    return new TwilioSmsProvider({
      accountSid: cfg.twilioAccountSid ?? undefined,
      authToken: cfg.twilioAuthToken ?? undefined,
      fromNumber: cfg.twilioFromNumber ?? undefined,
    });
  }
  return new UnconfiguredSmsProvider();
}
