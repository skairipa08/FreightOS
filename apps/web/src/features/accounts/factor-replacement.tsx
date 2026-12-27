'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { request } from '../private-workspace/api-client';
import { useAccountLocale } from './i18n';

const setup = z.object({ secret: z.string(), issued: z.number(), ticket: z.string() });
const confirmed = z.object({ codes: z.array(z.string()) });

export function FactorReplacement() {
  const { locale, t } = useAccountLocale();
  const text = (tr: string, en: string, de: string) => locale === 'tr' ? tr : locale === 'de' ? de : en;
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [challenge, setChallenge] = useState<z.infer<typeof setup>>();
  const [codes, setCodes] = useState<string[]>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const credentials = { email: data.get('email'), password: data.get('password') };
    for (const field of form.querySelectorAll<HTMLInputElement>('input[type=password]')) field.value = '';
    setPending(true);
    setFailed(false);
    try {
      if (!challenge) {
        setChallenge(await request('/auth/factor/setup', setup, { method: 'POST', body: credentials }));
      } else {
        const { issued, ticket } = challenge;
        const result = await request('/auth/factor/replace', confirmed, {
          method: 'POST', body: { ...credentials, issued, ticket, code: data.get('code'), nextCode: data.get('nextCode') },
        });
        setChallenge(undefined);
        setCodes(result.codes);
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return <details onToggle={event => {
    if (!event.currentTarget.open) { setCodes(undefined); setChallenge(undefined); setFailed(false); }
  }}>
    <summary>{text('Doğrulayıcıyı değiştir', 'Replace a lost or existing authenticator', 'Authenticator ersetzen')}</summary>
    {codes ? <div role="status">
      <p>{text('Yeni kodları kaydedin. Tüm oturumlar kapatıldı.', 'Save these new recovery codes. All sessions ended. Sign in with the next code.', 'Neue Ersatzcodes speichern. Alle Sitzungen wurden beendet.')}</p>
      {codes.map(code => <p key={code}><code>{code}</code></p>)}
    </div> : <form className="private-panel private-login" onSubmit={submit}>
      <label>{t.email}<input type="email" name="email" required autoComplete="username" readOnly={!!challenge} /></label>
      <label>{t.password}<input type="password" name="password" required autoComplete="current-password" /></label>
      {challenge && <>
        <p>{text('Bu anahtarı yeni uygulamaya ekleyin. 10 dakika geçerlidir.', 'Add this key to your new authenticator within 10 minutes.', 'Diesen Schlüssel innerhalb von 10 Minuten hinzufügen.')}</p>
        <code>{challenge.secret}</code>
        <label>{text('Eski kod veya kurtarma kodu', 'Current or unused recovery code', 'Bisheriger Code oder Ersatzcode')}
          <input type="password" name="code" maxLength={32} required autoComplete="off" /></label>
        <label>{text('Yeni doğrulayıcı kodu', 'New authenticator code', 'Neuer Authenticator-Code')}
          <input type="password" name="nextCode" maxLength={6} required autoComplete="off" /></label>
      </>}
      {failed && <p role="alert">{t.bad}</p>}
      <Button type="submit" disabled={pending}>{challenge ? text('Değiştir ve oturumları kapat', 'Replace and sign out everywhere', 'Ersetzen und überall abmelden') : t.continue}</Button>
    </form>}
  </details>;
}
