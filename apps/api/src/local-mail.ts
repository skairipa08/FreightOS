import { Inject, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Locale } from '@freightos/contracts';
import { CONFIG, ConfigModule, type Config } from './config';
import {
  ResendEmailProvider,
  UnconfiguredEmailProvider,
  WebhookEmailProvider,
  type TransactionalEmailProvider,
} from './messaging/email-provider';

type MailKind = 'verify' | 'reset' | 'invite';
const translations = {
  tr: { verify: 'E-posta adresinizi doğrulayın', reset: 'Parolanızı yenileyin', invite: 'FreightOS ekip daveti' },
  en: { verify: 'Verify your email address', reset: 'Reset your password', invite: 'FreightOS team invitation' },
  de: { verify: 'E-Mail-Adresse bestätigen', reset: 'Passwort zurücksetzen', invite: 'FreightOS-Teameinladung' },
};
const routes: Record<MailKind, string> = { verify: '/verify-email', reset: '/reset-password', invite: '/accept-invitation' };

@Injectable()
export class LocalMail {
  private readonly remoteProvider: TransactionalEmailProvider | null;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    const emailCfg = config.messaging.email;
    if (emailCfg.provider === 'RESEND') {
      this.remoteProvider = new ResendEmailProvider({
        apiKey: emailCfg.resendApiKey ?? undefined,
        fromAddress: emailCfg.fromAddress ?? undefined,
      });
    } else if (emailCfg.provider === 'WEBHOOK') {
      this.remoteProvider = new WebhookEmailProvider({
        webhookUrl: emailCfg.webhookUrl ?? undefined,
        signingKey: emailCfg.webhookSigningKey ?? undefined,
        bearerToken: emailCfg.webhookToken ?? undefined,
        fromAddress: emailCfg.fromAddress ?? undefined,
      });
    } else if (config.nodeEnv === 'production' || emailCfg.provider === 'UNCONFIGURED') {
      this.remoteProvider = emailCfg.provider === 'UNCONFIGURED' && !config.localMailbox
        ? new UnconfiguredEmailProvider()
        : null;
    } else {
      this.remoteProvider = null;
    }
  }

  get providerId(): string {
    return this.remoteProvider?.providerId ?? 'LOCAL_MAILBOX';
  }

  async ready() {
    if (this.remoteProvider) {
      if (!this.remoteProvider.configured) throw new ServiceUnavailableException();
      return this.remoteProvider.providerId;
    }
    const dir = this.config.localMailbox;
    if (!dir || !isAbsolute(dir)) throw new ServiceUnavailableException();
    const workspace = resolve(__dirname, '../../../..');
    const location = relative(workspace, resolve(dir));
    if (!location || (!location.startsWith('..' + sep) && !isAbsolute(location))) {
      throw new ServiceUnavailableException();
    }
    try { await mkdir(dir, { recursive: true, mode: 0o700 }); }
    catch { throw new ServiceUnavailableException(); }
    return dir;
  }

  async send(kind: MailKind, to: string, locale: Locale, token: string) {
    const subject = translations[locale][kind];
    const link = new URL(routes[kind], this.config.origins[0]);
    link.hash = new URLSearchParams({ token }).toString();
    const text = subject + '\n\n' + link.href;
    if (this.remoteProvider) {
      await this.remoteProvider.send({ to, subject, text, kind });
      return;
    }
    const dir = await this.ready();
    try {
      await writeFile(resolve(dir, randomUUID() + '.json'), JSON.stringify({
        to, kind, subject, text,
      }), { mode: 0o600, flag: 'wx' });
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}

@Module({ imports: [ConfigModule], providers: [LocalMail], exports: [LocalMail] })
export class LocalMailModule {}
