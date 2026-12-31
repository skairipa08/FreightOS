'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { CustomerTrackingPublicView } from '@freightos/contracts';
import { BRAND_CONFIG } from '@freightos/contracts';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/feedback';
import { AccountLanguage, LanguageSelect } from '@/features/accounts/i18n';
import { fetchPublicTracking } from '@/features/private-workspace/documents-api';
import { useDocumentsCopy } from '@/features/private-workspace/documents-copy';

function subscribeToken(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

export function TrackingClient({ token: legacy }: { token?: string }) {
  const fragment = useSyncExternalStore(subscribeToken,
    () => new URLSearchParams(window.location.hash.slice(1)).get('token'), () => null);
  const token = legacy ?? fragment;
  const { t, d, tr, labelOrKey } = useDocumentsCopy();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [inputToken, setInputToken] = useState(token ?? '');
  const [result, setResult] = useState<{
    token: string;
    data: CustomerTrackingPublicView | null;
    notFound: boolean;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try { if (localStorage.getItem('freightos-theme') === 'light') setTheme('light'); } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    fetchPublicTracking(token, ctrl.signal)
      .then(res => {
        setResult({ token, data: res, notFound: false });
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setResult({ token, data: null, notFound: true });
      });
    return () => ctrl.abort();
  }, [token]);

  const loading = Boolean(token) && result?.token !== token;
  const data = result && result.token === token ? result.data : null;
  const notFoundError = result && result.token === token ? result.notFound : false;

  return (
    <div className={`workspace ${theme} s2-workspace private-workspace private-app docs-track-shell`} data-theme={theme}>
      <AccountLanguage />
      <header className="access-header">
        <Link className="side-brand" href="/" aria-label={BRAND_CONFIG.name}>
          <span aria-hidden="true">{BRAND_CONFIG.monogram}<span>{BRAND_CONFIG.monogramAccent}</span></span><b>{BRAND_CONFIG.wordmark}</b>
        </Link>
        <div className="private-actions">
          <Button
            className="secondary"
            type="button"
            aria-label={theme === 'dark' ? t.light : t.dark}
            onClick={() => {
              const next = theme === 'dark' ? 'light' : 'dark';
              setTheme(next);
              try { localStorage.setItem('freightos-theme', next); } catch {}
            }}
          >
            {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </Button>
          <LanguageSelect />
          <Link href="/login">{t.login}</Link>
        </div>
      </header>

      <main className="app-content" style={{ maxWidth: 880, width: '100%', paddingBlock: 24 }}>
        <div className="private-heading">
          <h1>{d('trackingPublicTitle')}</h1>
          <p>{d('trackingRedactionNotice')}</p>
        </div>

        {!token && (
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              if (inputToken.trim()) {
                window.location.hash = new URLSearchParams({ token: inputToken.trim() }).toString();
              }
            }}
          >
            <label>
              {tr('Takip Tokeni', 'Tracking Token', 'Tracking-Token')}
              <input value={inputToken} onChange={e => setInputToken(e.target.value)} required minLength={16} />
            </label>
            <Button type="submit">{tr('Sorgula', 'Track Shipment', 'Sendung verfolgen')}</Button>
          </form>
        )}

        {loading && (
          <div className="private-loading" role="status">
            <span className="sr-only">{t.loading}</span><span /><span /><span />
          </div>
        )}

        {notFoundError && (
          <section className="private-panel" role="alert" data-testid="tracking-error">
            <h2>{tr('Bağlantı Kullanılamıyor', 'Tracking Link Unavailable', 'Tracking-Link nicht verfügbar')}</h2>
            <p>{d('trackingInvalid')}</p>
          </section>
        )}

        {data && (
          <section className="private-panel operations-detail" data-testid="tracking-public-view">
            <div className="private-section-head">
              <div>
                <h2 translate="no">{data.tripReference}</h2>
                <p>{data.originCity} ({data.originCountry}) → {data.destinationCity} ({data.destinationCountry})</p>
              </div>
              <StatusBadge>{labelOrKey(data.tripStatus)}</StatusBadge>
            </div>

            <dl>
              <div><dt>{tr('Planlanan Yükleme', 'Planned Pickup', 'Geplante Abholung')}</dt><dd>{data.plannedPickup}</dd></div>
              <div><dt>{tr('Planlanan Teslimat', 'Planned Delivery', 'Geplante Zustellung')}</dt><dd>{data.plannedDelivery}</dd></div>
              <div><dt>{tr('Gerçek Teslimat', 'Actual Delivery', 'Tatsächliche Zustellung')}</dt><dd>{data.deliveredAt ?? '—'}</dd></div>
              <div>
                <dt>{d('cmrLifecycle')}</dt>
                <dd>{data.cmrStatus ? labelOrKey(data.cmrStatus) : tr('Gizlendi / Yok', 'Hidden / None', 'Ausgeblendet / Keine')}</dd>
              </div>
              <div>
                <dt>{d('ecmrLegalStatus')}</dt>
                <dd>{data.cmrLegalValidityStatus ? labelOrKey(data.cmrLegalValidityStatus) : '—'}</dd>
              </div>
            </dl>

            {data.epodSummary && (
              <div className="operations-history">
                <h3>{d('tabEpod')}</h3>
                {data.epodSummary.length === 0 ? (
                  <p className="finance-meta">{tr('Henüz ePOD kaydı yok.', 'No ePOD recorded yet.', 'Noch kein ePOD erfasst.')}</p>
                ) : (
                  <ul>
                    {data.epodSummary.map(item => (
                      <li key={item.stopSequence}>
                        <strong>#{item.stopSequence} · {d(item.deliveryStatus)}</strong> ({labelOrKey(item.verificationStatus)})
                        <time dateTime={item.deliveredAtUtc}>{item.deliveredAtUtc}</time>
                        {item.reservations && <p>{item.reservations}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="docs-compliance-box" style={{ marginTop: 14 }}>
              <p className="finance-meta">
                <ShieldCheck size={15} aria-hidden="true" /> {d('trackingRedactionNotice')}
              </p>
              <p className="finance-meta">
                {tr('Gizlenen alanlar:', 'Redacted fields:', 'Geschwärzte Felder:')} {data.redactedFieldsNotice.map(labelOrKey).join(', ')}
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
