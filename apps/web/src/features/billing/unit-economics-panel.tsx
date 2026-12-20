'use client';

import { useState } from 'react';
import {
  BRAND_CONFIG,
  type BillingPolicy,
  type billingCenter,
} from '@freightos/contracts';
import type { z } from 'zod';

type UnitEconomics = NonNullable<z.infer<typeof billingCenter>['unitEconomics']>;
type OperationsStatus = NonNullable<z.infer<typeof billingCenter>['operationsStatus']>;

interface Props {
  data: UnitEconomics;
  operationsStatus?: OperationsStatus;
  policy: BillingPolicy;
  version: number;
  tr: boolean;
  onAction: (payload: object) => void;
}

const categoryLabels: Record<string, [string, string]> = {
  routing: ['Rota', 'Routing'],
  traffic: ['Trafik', 'Traffic'],
  sms: ['SMS', 'SMS'],
  storage: ['Depolama', 'Storage'],
  compute: ['İşlem', 'Compute'],
  support: ['Destek süresi', 'Support time'],
  other: ['Diğer', 'Other'],
};

const statusLabels: Record<string, [string, string]> = {
  PENDING: ['Bekliyor', 'Pending'],
  RECONCILED: ['Mutabık', 'Reconciled'],
  DISCREPANCY: ['Fark var', 'Discrepancy'],
};

export function UnitEconomicsPanel({ data, operationsStatus, policy, version, tr, onAction }: Props) {
  const t = (a: string, b: string) => (tr ? a : b);
  const locale = tr ? 'tr-TR' : 'en-GB';
  const money = (minor: number | null, currency = data.currency) =>
    minor === null
      ? t('Bilinmiyor', 'Unknown')
      : new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          maximumFractionDigits: 2,
        }).format(minor / 100);

  const [pauseReason, setPauseReason] = useState('');
  const [scenarios, setScenarios] = useState(policy.soloScenarios);
  const [alertInput, setAlertInput] = useState(
    policy.soloBudgetAlertMinor === null ? '' : String(policy.soloBudgetAlertMinor / 100),
  );

  const saveScenarios = () => {
    const parsedMinor = alertInput.trim() === '' ? null : Math.max(0, Math.round(Number(alertInput) * 100));
    onAction({
      action: 'catalog',
      version,
      policy: {
        ...policy,
        soloScenarios: scenarios,
        soloBudgetAlertMinor: parsedMinor,
      },
    });
  };

  return (
    <div className="bill-ue">
      <article>
        <div className="bill-line">
          <h3>
            {t('Birim ekonomi ve Solo sübvansiyon özeti', 'Unit economics & Solo subsidy summary')} · {data.period} UTC
          </h3>
          <span className="bill-badge">
            {BRAND_CONFIG.name} · {t(BRAND_CONFIG.commission.labelTr, BRAND_CONFIG.commission.labelEn)}
          </span>
        </div>

        <div className="bill-grid" style={{ marginTop: 12 }}>
          <article className="bill-kpi">
            <span>{t('Dönem geliri', 'Period revenue')}</span>
            <strong>{money(data.revenueMinor)}</strong>
          </article>
          <article className="bill-kpi">
            <span>{t('Bilinen hizmet maliyeti', 'Known service cost')}</span>
            <strong>{money(data.serviceCostMinor.knownTotal)}</strong>
            <small>
              {t('Ölçülen', 'Measured')}: {money(data.serviceCostMinor.measured)} ·{' '}
              {t('Dağıtılan', 'Allocated')}: {money(data.serviceCostMinor.allocated)} ·{' '}
              {t('Tahmini', 'Estimated')}: {money(data.serviceCostMinor.estimated)}
            </small>
          </article>
          <article className="bill-kpi">
            <span>{t('Ortak genel gider', 'Shared overhead')}</span>
            <strong>{money(data.serviceCostMinor.sharedOverhead)}</strong>
            <small>{t('Doğrudan', 'Direct')}: {money(data.serviceCostMinor.directTotal)}</small>
          </article>
          <article className="bill-kpi">
            <span>{t('Katkı (bilinen)', 'Contribution (known)')}</span>
            <strong>{money(data.contributionMinor)}</strong>
          </article>
          <article className="bill-kpi">
            <span>{t('Bilinmeyen maliyet kaydı', 'Unknown cost events')}</span>
            <strong>{data.unknownEventCount}</strong>
            <small>{t('Sıfır olarak sayılmaz', 'Never counted as zero')}</small>
          </article>
          <article className="bill-kpi">
            <span>{t('Ücretsiz gün (kalan / verilen)', 'Free days (remaining / granted)')}</span>
            <strong>
              {data.freeRights.totalFreeDaysRemaining} / {data.freeRights.totalFreeDaysGranted}
            </strong>
            <small>
              Solo: {data.freeRights.activeSoloOrgs} · Pilot: {data.freeRights.activePilotOrgs} ·{' '}
              {t('Deneme', 'Trial')}: {data.freeRights.activeTrialOrgs}
            </small>
          </article>
          <article className="bill-kpi">
            <span>{t('Tahmini kalan sübvansiyon', 'Forecast remaining subsidy')}</span>
            <strong>{money(data.freeRights.forecastRemainingSubsidyMinor)}</strong>
            <small>
              {data.freeRights.forecastBasis === 'unknown_no_rates'
                ? t('Birim tarife bilinmediği için hesaplanamadı', 'Unavailable without known unit rates')
                : data.freeRights.forecastBasis === 'no_active_free_orgs'
                  ? t('Aktif ücretsiz hak yok', 'No active free rights')
                  : t('Ölçülen aylık ortalamaya göre', 'Based on measured monthly average')}
            </small>
          </article>
        </div>

        {Object.keys(data.unknownUnitsByCategory).length > 0 && (
          <div className="bill-note" role="status">
            <strong>{t('Fiyatı bilinmeyen birimler', 'Unrated usage units')}:</strong>{' '}
            {Object.entries(data.unknownUnitsByCategory)
              .map(([cat, qty]) => `${categoryLabels[cat]?.[tr ? 0 : 1] ?? cat}: ${qty.toLocaleString(locale)}`)
              .join(' · ')}
          </div>
        )}
      </article>

      {data.alerts.length > 0 && (
        <article>
          <h3>{t('Kullanım ve bütçe uyarıları', 'Usage & budget alerts')}</h3>
          <ul className="bill-list">
            {data.alerts.map((a) => (
              <li key={a.code} data-severity={a.severity}>
                <strong>{a.code}</strong> · {a.messageTr}
              </li>
            ))}
          </ul>
        </article>
      )}

      <article>
        <div className="bill-line">
          <h3>{t('Solo kayıt kontrolü (denetimli)', 'Solo enrollment control (audited)')}</h3>
          <span className="bill-badge" data-paused={String(data.soloEnrollmentPaused)}>
            {data.soloEnrollmentPaused
              ? t('Yeni kayıtlar duraklatıldı', 'New enrollments paused')
              : t('Yeni kayıtlar açık', 'New enrollments open')}
          </span>
        </div>
        <p>
          {t(
            'Duraklatma yalnızca yeni Solo kayıtlarını etkiler. Mevcut 365 günlük kazanılmış haklar korunur; sessiz kota, geriye dönük ücret veya iptal uygulanmaz.',
            'Pausing only affects new Solo enrollments. Granted 365-day rights are protected with no silent quotas, retroactive charges, or cancellations.',
          )}
        </p>
        <form
          className="bill-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (pauseReason.trim().length < 3) return;
            onAction({
              action: 'soloEnrollment',
              paused: !data.soloEnrollmentPaused,
              reason: pauseReason.trim(),
            });
            setPauseReason('');
          }}
        >
          <label>
            {t('Denetim gerekçesi', 'Audit reason')}
            <input
              required
              minLength={3}
              maxLength={300}
              value={pauseReason}
              onChange={(e) => setPauseReason(e.target.value)}
              placeholder={t('Örn. Aylık sübvansiyon incelemesi', 'e.g. Monthly subsidy review')}
            />
          </label>
          <button className="bill-primary" type="submit">
            {data.soloEnrollmentPaused
              ? t('Solo kayıtlarını yeniden aç', 'Resume Solo enrollments')
              : t('Yeni Solo kayıtlarını duraklat', 'Pause new Solo enrollments')}
          </button>
        </form>
      </article>

      <article>
        <h3>{t('Düzenlenebilir Solo senaryoları (500 / 1.000 / 5.000)', 'Editable Solo scenarios (500 / 1,000 / 5,000)')}</h3>
        <p>
          {t(
            '25 TL ve 75 TL değerleri yalnızca örnek senaryodur; gerçek tedarikçi tarifesi değildir.',
            '25 TRY and 75 TRY values are illustrative examples only, not actual supplier rates.',
          )}
        </p>
        <div className="bill-scroll">
          <table className="bill-table">
            <thead>
              <tr>
                <th>{t('Senaryo', 'Scenario')}</th>
                <th>{t('Aktif kullanıcı', 'Active users')}</th>
                <th>{t('Aylık / kullanıcı (TL)', 'Monthly / user (TRY)')}</th>
                <th>{t('Aylık toplam', 'Monthly total')}</th>
                <th>{t('Yıllık toplam', 'Annual total')}</th>
                <th>{t('Durum', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map((s, i) => {
                const monthly = s.activeUsers * s.monthlyCostPerUserMinor;
                const exceeds =
                  alertInput.trim() !== '' && monthly > Math.round(Number(alertInput) * 100);
                return (
                  <tr key={i}>
                    <td>
                      {s.label}{' '}
                      {s.isExample && <span className="bill-tag">{t('Örnek', 'Example')}</span>}
                    </td>
                    <td>
                      <input
                        aria-label={`${s.label} ${t('aktif kullanıcı', 'active users')}`}
                        type="number"
                        min={1}
                        value={s.activeUsers}
                        onChange={(e) =>
                          setScenarios(
                            scenarios.map((x, j) => (j === i ? { ...x, activeUsers: Math.max(1, +e.target.value) } : x)),
                          )
                        }
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`${s.label} ${t('aylık maliyet', 'monthly cost')}`}
                        type="number"
                        min={0}
                        step="0.5"
                        value={s.monthlyCostPerUserMinor / 100}
                        onChange={(e) =>
                          setScenarios(
                            scenarios.map((x, j) =>
                              j === i
                                ? { ...x, monthlyCostPerUserMinor: Math.max(0, Math.round(+e.target.value * 100)), isExample: false }
                                : x,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>{money(monthly)}</td>
                    <td>{money(monthly * 12)}</td>
                    <td>{exceeds ? t('Eşik aşıldı', 'Over threshold') : t('Uygun', 'Within limit')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="bill-inline-form">
          <label>
            {t('Aylık bütçe uyarı eşiği (TL · boş = tanımsız)', 'Monthly budget alert threshold (TRY · blank = unset)')}
            <input
              type="number"
              min={0}
              value={alertInput}
              onChange={(e) => setAlertInput(e.target.value)}
              placeholder={t('Onay bekliyor', 'Pending approval')}
            />
          </label>
          <button type="button" className="bill-primary" onClick={saveScenarios}>
            {t('Senaryoları kaydet', 'Save scenarios')}
          </button>
        </div>
      </article>

      <article>
        <h3>{t('Hizmet kullanım ölçümü kaydet', 'Record service meter event')}</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const rawRate = String(f.get('rateMinor') ?? '').trim();
            const isShared = f.has('isSharedOverhead');
            const orgId = String(f.get('organizationId') ?? '').trim();
            onAction({
              action: 'meter',
              event: {
                idempotencyKey: String(f.get('idempotencyKey')).trim(),
                organizationId: isShared || !orgId ? null : orgId,
                category: String(f.get('category')),
                units: Number(f.get('units')),
                unitLabel: String(f.get('unitLabel')).trim(),
                rateMinor: rawRate === '' ? null : Number(rawRate),
                currency: rawRate === '' ? null : String(f.get('currency') || data.currency),
                basis: String(f.get('basis')),
                source: String(f.get('source')).trim(),
                sourceDate: new Date().toISOString(),
                isSharedOverhead: isShared,
                billReference: String(f.get('billReference') ?? '').trim() || null,
              },
            });
          }}
        >
          <div className="bill-grid">
            <label>
              {t('Kategori', 'Category')}
              <select name="category" defaultValue="routing">
                {(['routing', 'traffic', 'sms', 'storage', 'compute', 'support'] as const).map((c) => (
                  <option key={c} value={c}>
                    {categoryLabels[c][tr ? 0 : 1]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Ölçüm türü', 'Basis')}
              <select name="basis" defaultValue="measured">
                <option value="measured">{t('Ölçülen', 'Measured')}</option>
                <option value="allocated">{t('Dağıtılan', 'Allocated')}</option>
                <option value="estimated">{t('Tahmini', 'Estimated')}</option>
              </select>
            </label>
            <label>
              {t('Birim miktarı', 'Units')}
              <input name="units" type="number" step="0.01" min={0} required />
            </label>
            <label>
              {t('Birim adı', 'Unit label')}
              <input name="unitLabel" defaultValue="request" required maxLength={24} />
            </label>
            <label>
              {t('Birim fiyat (kuruş · boş = bilinmiyor)', 'Unit rate (minor · blank = unknown)')}
              <input name="rateMinor" type="number" min={0} />
            </label>
            <label>
              {t('Para birimi', 'Currency')}
              <input name="currency" defaultValue={data.currency} maxLength={3} />
            </label>
            <label>
              {t('Kaynak', 'Source')}
              <input name="source" defaultValue="manual-admin" required maxLength={80} />
            </label>
            <label>
              {t('Tekilleştirme anahtarı', 'Idempotency key')}
              <input name="idempotencyKey" required maxLength={160} placeholder="provider:period:ref" />
            </label>
            <label>
              {t('Şirket ID (ortak giderde boş)', 'Org ID (blank for shared)')}
              <input name="organizationId" />
            </label>
            <label>
              {t('Fatura referansı', 'Bill reference')}
              <input name="billReference" maxLength={64} />
            </label>
          </div>
          <label>
            <input name="isSharedOverhead" type="checkbox" />
            {t('Ortak genel gider olarak ayır', 'Mark as shared overhead')}
          </label>
          <button type="submit">{t('Ölçümü kaydet', 'Record meter event')}</button>
        </form>
      </article>

      <article>
        <h3>{t('Tedarikçi fatura mutabakatı', 'Supplier bill reconciliation')}</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            onAction({
              action: 'reconcileBill',
              bill: {
                reference: String(f.get('reference')).trim(),
                provider: String(f.get('provider')).trim(),
                category: String(f.get('category')),
                period: String(f.get('period')).trim(),
                currency: String(f.get('currency')).trim(),
                billedMinor: Number(f.get('billedMinor')),
                billDate: new Date().toISOString(),
                notes: String(f.get('notes') ?? '').trim(),
              },
            });
          }}
        >
          <div className="bill-grid">
            <label>
              {t('Referans', 'Reference')}
              <input name="reference" required maxLength={64} />
            </label>
            <label>
              {t('Sağlayıcı', 'Provider')}
              <input name="provider" required maxLength={80} />
            </label>
            <label>
              {t('Kategori', 'Category')}
              <select name="category" defaultValue="routing">
                {(['routing', 'traffic', 'sms', 'storage', 'compute', 'support', 'other'] as const).map((c) => (
                  <option key={c} value={c}>
                    {categoryLabels[c][tr ? 0 : 1]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Dönem (YYYY-AA)', 'Period (YYYY-MM)')}
              <input name="period" defaultValue={data.period} pattern="\d{4}-\d{2}" required />
            </label>
            <label>
              {t('Fatura tutarı (kuruş)', 'Billed amount (minor)')}
              <input name="billedMinor" type="number" min={0} required />
            </label>
            <label>
              {t('Para birimi', 'Currency')}
              <input name="currency" defaultValue={data.currency} maxLength={3} required />
            </label>
          </div>
          <label>
            {t('Not', 'Notes')}
            <input name="notes" maxLength={500} />
          </label>
          <button type="submit">{t('Faturayı uzlaştır', 'Reconcile bill')}</button>
        </form>

        {data.supplierBills.length > 0 && (
          <div className="bill-scroll" style={{ marginTop: 12 }}>
            <table className="bill-table">
              <thead>
                <tr>
                  <th>{t('Referans', 'Reference')}</th>
                  <th>{t('Sağlayıcı', 'Provider')}</th>
                  <th>{t('Dönem', 'Period')}</th>
                  <th>{t('Fatura', 'Billed')}</th>
                  <th>{t('Eşleşen', 'Matched')}</th>
                  <th>{t('Fark', 'Variance')}</th>
                  <th>{t('Durum', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {data.supplierBills.map((b) => (
                  <tr key={b.id}>
                    <td>{b.reference}</td>
                    <td>{b.provider}</td>
                    <td>{b.period}</td>
                    <td>{money(b.billedMinor, b.currency)}</td>
                    <td>{money(b.matchedMinor, b.currency)}</td>
                    <td>{money(b.varianceMinor, b.currency)}</td>
                    <td>{statusLabels[b.status]?.[tr ? 0 : 1] ?? b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <article>
        <h3>{t('Fiyat sınırları ve açık kararlar', 'Pricing boundaries & open decisions')}</h3>
        <ul className="bill-list">
          {data.boundaryFindings.map((f) => (
            <li key={f.code} data-severity={f.severity}>
              <strong>{f.code}</strong> · {tr ? f.messageTr : f.messageEn}
            </li>
          ))}
        </ul>
      </article>

      {operationsStatus && (
        <article>
          <div className="bill-line">
            <h3>{t('Operasyon, sağlayıcı ve yayın hazırlığı', 'Operations, provider & release readiness')}</h3>
            <span className="bill-badge">
              {t('Gizli anahtarlar gizlenir', 'Secrets redacted')} · {operationsStatus.checkedAtUtc.slice(0, 16).replace('T', ' ')} UTC
            </span>
          </div>

          <div className="bill-grid" style={{ marginTop: 12 }}>
            <article className="bill-kpi">
              <span>{t('Veritabanı', 'Database')}</span>
              <strong>{operationsStatus.databaseReady ? t('Hazır', 'Ready') : t('Erişilemiyor', 'Unavailable')}</strong>
            </article>
            <article className="bill-kpi">
              <span>{t('Belge deposu', 'Document storage')}</span>
              <strong>{operationsStatus.storageMode === 'S3_COMPATIBLE' ? 'S3' : t('Yerel özel', 'Local private')}</strong>
            </article>
            <article className="bill-kpi">
              <span>{t('Zararlı yazılım tarayıcı', 'Malware scanner')}</span>
              <strong>{operationsStatus.malwareScannerMode}</strong>
            </article>
            <article className="bill-kpi">
              <span>{t('Yedekleme doğrulaması', 'Backup verification')}</span>
              <strong>{t('Tatbikat gerekli', 'Drill required')}</strong>
              <small>{t('Otomatik betik hazır; dış hedef bekliyor', 'Scripts ready; offsite target pending')}</small>
            </article>
          </div>

          <h4 style={{ marginTop: 16, marginBottom: 8 }}>{t('Sağlayıcı yapılandırması ve eksik anahtarlar', 'Provider configuration & missing keys')}</h4>
          <div className="bill-scroll">
            <table className="bill-table">
              <thead>
                <tr>
                  <th>{t('Sağlayıcı', 'Provider')}</th>
                  <th>{t('Mod', 'Mode')}</th>
                  <th>{t('Yapılandırma', 'Configured')}</th>
                  <th>{t('Canlı doğrulama', 'Live verified')}</th>
                  <th>{t('Eksik ortam değişkenleri', 'Missing env vars')}</th>
                </tr>
              </thead>
              <tbody>
                {operationsStatus.providers.map((p) => (
                  <tr key={p.id}>
                    <td>{p.id}</td>
                    <td>{p.mode}</td>
                    <td>{p.configured ? t('Evet', 'Yes') : t('Hayır', 'No')}</td>
                    <td>{p.liveVerified ? t('Doğrulandı', 'Verified') : t('Bekliyor', 'Pending')}</td>
                    <td>{p.missingKeys.length > 0 ? p.missingKeys.join(', ') : t('Yok', 'None')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ marginTop: 16, marginBottom: 8 }}>{t('Yayın kapıları ve açık engeller', 'Release gates & blockers')}</h4>
          <ul className="bill-list">
            {operationsStatus.releaseGates.map((g) => (
              <li key={g.id} data-severity={g.status === 'BLOCKED' ? 'critical' : g.status === 'CLOSED' ? 'warning' : 'info'}>
                <strong>{tr ? g.labelTr : g.labelEn}</strong> ({g.status === 'OPEN' ? t('AÇIK', 'OPEN') : g.status === 'BLOCKED' ? t('ENGELLİ', 'BLOCKED') : t('KAPALI', 'CLOSED')}) · {tr ? g.detailTr : g.detailEn}
              </li>
            ))}
          </ul>

          {operationsStatus.liveData && (
            <>
              <div className="bill-line" style={{ marginTop: 20 }}>
                <h4>{t('Canlı veri sağlayıcı sağlığı ve kapsama (LD-01)', 'Live data provider health & coverage (LD-01)')}</h4>
                <span className="bill-badge">
                  {t(
                    `${operationsStatus.liveData.liveProviderCount} güncel · ${operationsStatus.liveData.degradedOrBlockedCount} eksik/engelli · ${operationsStatus.liveData.totalPersistedRecords} kayıt`,
                    `${operationsStatus.liveData.liveProviderCount} live/fresh · ${operationsStatus.liveData.degradedOrBlockedCount} degraded/blocked · ${operationsStatus.liveData.totalPersistedRecords} records`,
                  )}
                </span>
              </div>
              <div className="bill-scroll" style={{ marginTop: 8 }}>
                <table className="bill-table">
                  <thead>
                    <tr>
                      <th>{t('Sağlayıcı', 'Provider')}</th>
                      <th>{t('Durum', 'Freshness')}</th>
                      <th>{t('Kapsam', 'Coverage')}</th>
                      <th>{t('Son başarılı senk.', 'Last successful sync')}</th>
                      <th>{t('Lisans / Engel', 'License / Blockers')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operationsStatus.liveData.providers.map((lp) => (
                      <tr key={lp.providerId}>
                        <td>
                          <strong>{tr ? lp.labelTr : lp.labelEn}</strong>
                          <br />
                          <small>{lp.providerId}</small>
                        </td>
                        <td>
                          <span className="bill-badge">
                            {lp.freshness}
                            {lp.isNonCommercialDev ? ` (${t('Geliştirme', 'Dev')})` : ''}
                          </span>
                        </td>
                        <td>{tr ? lp.coverageSummaryTr : lp.coverageSummaryEn}</td>
                        <td>
                          {lp.lastSuccessfulSyncAt
                            ? lp.lastSuccessfulSyncAt.slice(0, 16).replace('T', ' ') + ' UTC'
                            : t('Yok', 'None')}
                        </td>
                        <td>
                          <small>{lp.licenseTag}</small>
                          {(tr ? lp.blockersTr : lp.blockersEn).length > 0 && (
                            <>
                              <br />
                              <small>{(tr ? lp.blockersTr : lp.blockersEn).join(' · ')}</small>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </article>
      )}
    </div>
  );
}
