import { createHmac } from 'node:crypto';
import { providerJson } from '@freightos/routing';
import { ServiceUnavailableException } from '@nestjs/common';

export type EmailProviderId = 'LOCAL_MAILBOX' | 'RESEND' | 'WEBHOOK' | 'UNCONFIGURED';

export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  text: string;
  kind: 'verify' | 'reset' | 'invite';
  idempotencyKey?: string;
}

export interface EmailSendResult {
  providerId: EmailProviderId;
  messageId: string | null;
  status: 'SENT' | 'SANDBOX_STORED';
}

export interface TransactionalEmailProvider {
  readonly providerId: EmailProviderId;
  readonly configured: boolean;
  readonly isSandbox: boolean;
  send(message: TransactionalEmailMessage): Promise<EmailSendResult>;
}

/**
 * Fail-closed email provider used when no real transactional email service is configured
 * in production. Never logs secrets or pretends messages were delivered.
 */
export class UnconfiguredEmailProvider implements TransactionalEmailProvider {
  readonly providerId = 'UNCONFIGURED' as const;
  readonly configured = false;
  readonly isSandbox = false;

  async send(): Promise<EmailSendResult> {
    throw new ServiceUnavailableException('E-posta sağlayıcısı yapılandırılmadı');
  }
}

/**
 * Resend REST API adapter (zero extra dependency; native fetch).
 * Official contract: POST https://api.resend.com/emails
 */
export class ResendEmailProvider implements TransactionalEmailProvider {
  readonly providerId = 'RESEND' as const;
  readonly configured: boolean;
  readonly isSandbox = false;
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;

  constructor(
    private readonly options: {
      apiKey?: string;
      fromAddress?: string;
      baseUrl?: string;
      timeoutMs?: number;
      fetcher?: typeof fetch;
    },
  ) {
    this.configured = Boolean(options.apiKey && options.fromAddress);
    this.fetcher = options.fetcher ?? fetch;
    this.baseUrl = (options.baseUrl ?? 'https://api.resend.com').replace(/\/$/, '');
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    if (!this.configured || !this.options.apiKey || !this.options.fromAddress) {
      throw new ServiceUnavailableException('Resend e-posta yapılandırması eksik');
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.options.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (message.idempotencyKey) {
      headers['Idempotency-Key'] = message.idempotencyKey;
    }

    const res = await this.fetcher(`${this.baseUrl}/emails`, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({
        from: this.options.fromAddress,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
    });

    if (!res.ok) {
      throw new ServiceUnavailableException(`E-posta gönderimi başarısız (HTTP ${res.status})`);
    }
    const body = (await providerJson(res, 65536).catch(() => null)) as { id?: string } | null;
    return {
      providerId: this.providerId,
      messageId: typeof body?.id === 'string' ? body.id : null,
      status: 'SENT',
    };
  }
}

/**
 * Provider-agnostic HTTPS webhook adapter for SMTP relays or corporate mail gateways.
 */
export class WebhookEmailProvider implements TransactionalEmailProvider {
  readonly providerId = 'WEBHOOK' as const;
  readonly configured: boolean;
  readonly isSandbox = false;
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly options: {
      webhookUrl?: string;
      signingKey?: string;
      bearerToken?: string;
      fromAddress?: string;
      timeoutMs?: number;
      fetcher?: typeof fetch;
    },
  ) {
    const url = options.webhookUrl ? new URL(options.webhookUrl) : null;
    this.configured = Boolean(url?.protocol === 'https:' && !url.username && !url.password && !url.hash &&
      options.fromAddress && options.signingKey && /^[a-fA-F0-9]{64}$/.test(options.signingKey) &&
      options.signingKey !== options.bearerToken);
    this.fetcher = options.fetcher ?? fetch;
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    if (!this.configured || !this.options.webhookUrl || !this.options.fromAddress) {
      throw new ServiceUnavailableException('Webhook e-posta yapılandırması eksik');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.options.bearerToken) {
      headers.Authorization = `Bearer ${this.options.bearerToken}`;
    }

    const key = Buffer.from(this.options.signingKey!, 'hex');
    const content = { from: this.options.fromAddress, to: message.to, subject: message.subject,
      text: message.text, kind: message.kind };
    const idempotencyKey = createHmac('sha256', key).update('delivery.' + JSON.stringify([content, message.idempotencyKey])).digest('hex');
    const payload = JSON.stringify({ ...content, idempotencyKey });
    const timestamp = String(Math.floor(Date.now() / 1000));
    headers['Idempotency-Key'] = idempotencyKey;
    headers['X-FreightOS-Timestamp'] = timestamp;
    headers['X-FreightOS-Signature'] = 'v1=' + createHmac('sha256', key).update(timestamp + '.' + payload).digest('hex');
    const res = await this.fetcher(this.options.webhookUrl, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: payload,
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
    });

    if (!res.ok) {
      throw new ServiceUnavailableException(`Webhook e-posta gönderimi başarısız (HTTP ${res.status})`);
    }
    const body = (await providerJson(res, 65536).catch(() => null)) as { id?: string; messageId?: string } | null;
    const messageId = typeof body?.id === 'string'
      ? body.id
      : typeof body?.messageId === 'string'
        ? body.messageId
        : null;
    return {
      providerId: this.providerId,
      messageId,
      status: 'SENT',
    };
  }
}
