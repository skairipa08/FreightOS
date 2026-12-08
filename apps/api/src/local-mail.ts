import { Inject, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Locale } from '@freightos/contracts';
import { CONFIG, ConfigModule, type Config } from './config';

type MailKind = 'verify' | 'reset' | 'invite';
const translations = {
  tr: { verify: 'E-posta adresinizi doğrulayın', reset: 'Parolanızı yenileyin', invite: 'FreightOS ekip daveti' },
  en: { verify: 'Verify your email address', reset: 'Reset your password', invite: 'FreightOS team invitation' },
  de: { verify: 'E-Mail-Adresse bestätigen', reset: 'Passwort zurücksetzen', invite: 'FreightOS-Teameinladung' },
};
const routes: Record<MailKind, string> = { verify: '/verify-email', reset: '/reset-password', invite: '/accept-invitation' };

@Injectable()
export class LocalMail {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async ready() {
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
    const dir = await this.ready();
    const subject = translations[locale][kind];
    const link = new URL(routes[kind], this.config.origins[0]);
    link.hash = new URLSearchParams({ token }).toString();
    try {
      await writeFile(resolve(dir, randomUUID() + '.json'), JSON.stringify({
        to, kind, subject, text: subject + '\n\n' + link.href,
      }), { mode: 0o600, flag: 'wx' });
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}

@Module({ imports: [ConfigModule], providers: [LocalMail], exports: [LocalMail] })
export class LocalMailModule {}
