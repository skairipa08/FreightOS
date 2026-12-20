import { useState } from 'react';
import type { z } from 'zod';
import type { fleetResult, varianceView } from '@freightos/contracts';
import { useFinanceCopy } from './finance-copy';
import { OperationTable } from './operations-ui';
import { FormField } from '@/components/ui/form-field';

type TripResult = z.infer<typeof fleetResult>;
const dimensions = { route: 'Rota', vehicle: 'Araç', customer: 'Müşteri', waiting: 'Bekleme yeri' };
type Dimension = keyof typeof dimensions;
export const evidenceLabels = { MEASURED: 'Ölçülen', ALLOCATED: 'Dağıtılan', ESTIMATED: 'Tahmini' };

export function FleetResults({ rows }: { rows: TripResult[] }) {
  const { money, rate } = useFinanceCopy();
  const [by, setBy] = useState<Dimension>('route');
  const [filter, setFilter] = useState('');
  const values = (row: TripResult) => (by === 'waiting' ? row.waiting.map((x) => x.location) : [row[by]]);
  const options = Array.from(new Set(rows.flatMap(values).filter((v): v is string => !!v))).sort();
  const results = rows.filter((row) => !filter || values(row).includes(filter));
  const missing = rows.filter((row) => !values(row).some(Boolean)).length;
  return (
    <section className="private-panel finance-content" lang="tr">
      <h2>Sefer bazında faaliyet kârı</h2>
      <div className="finance-fields">
        <FormField label="İnceleme ölçütü">
          <select
            value={by}
            onChange={(e) => {
              setBy(e.target.value as Dimension);
              setFilter('');
            }}
          >
            {Object.entries(dimensions).map(([id, title]) => (
              <option value={id} key={id}>
                {title}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={dimensions[by]}>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Tümü</option>
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </FormField>
      </div>
      <p className="finance-meta">
        {results.length} mutabakatlı sefer · {missing} seferde {dimensions[by].toLocaleLowerCase('tr')}{' '}
        bilgisi yok. Nakit hareketleri hariç.
      </p>
      <OperationTable
        title="Sefer sonuçları"
        items={results.map((r) => ({ ...r, id: r.tripId }))}
        fields={[
          {
            id: 'trip',
            label: 'Sefer',
            render: (r) => (
              <>
                {r.reference}
                <small>
                  {r.route ?? 'Rota bilinmiyor'} · {r.vehicle}
                </small>
              </>
            ),
          },
          { id: 'customer', label: 'Müşteri', render: (r) => r.customer ?? '—' },
          {
            id: 'profit',
            label: 'Kâr / marj',
            render: (r) => (
              <>
                {money(r.profit, r.currency)}
                <small>
                  {rate(r.economics.margin)} · {r.basis === 'NET' ? 'Net' : 'Brüt'}
                </small>
              </>
            ),
          },
          { id: 'distance', label: 'Kâr / km', render: (r) => money(r.economics.profitPerKm, r.currency) },
          {
            id: 'empty',
            label: 'Boş km payı',
            render: (r) => (
              <>
                {rate(r.economics.emptyShare)}
                <small>{money(r.economics.allocatedEmptyCost, r.currency)}</small>
              </>
            ),
          },
          {
            id: 'wait',
            label: 'Bekleme gideri',
            render: (r) =>
              r.waiting.length
                ? r.waiting.map((w, i) => (
                    <div key={i}>
                      {w.location ?? 'Yer bilinmiyor'} · {money(w.cost, r.currency)}
                    </div>
                  ))
                : '—',
          },
        ]}
      />
    </section>
  );
}

export function ProfitDetail({ data }: { data: z.infer<typeof varianceView> }) {
  const { money, rate } = useFinanceCopy();
  const { economics: metrics, approval, actual } = data;
  if (!metrics) return null;
  return (
    <section lang="tr">
      <h3>Faaliyet sonucu</h3>
      {data.quote && (
        <details>
          <summary>Teklif anındaki rota ve sürümler</summary>
          <p>
            {data.quote.route ?? 'Rota kaydı yok'} · Yüklü {data.quote.loadedKm ?? '—'} km · Boş{' '}
            {data.quote.emptyKm ?? '—'} km
          </p>
          <p style={{ overflowWrap: 'anywhere' }}>
            CPIE {data.quote.engine} · Fiyat özeti {data.quote.rates ?? 'Kayıt yok'}
          </p>
        </details>
      )}
      <p className="finance-meta">
        {approval
          ? 'Onaylandı · ' +
            new Date(approval.at).toLocaleString('tr-TR') +
            ' · ' +
            approval.basis +
            ' · ' +
            approval.reason
          : 'Eksik kapsam · Güncel mutabakat olmadan faaliyet kârı gösterilmez.'}
      </p>
      <dl className="finance-compact">
        <div>
          <dt>Kâr marjı</dt>
          <dd>{rate(metrics.margin)}</dd>
        </div>
        <div>
          <dt>Kâr / km</dt>
          <dd>{money(metrics.profitPerKm, actual.currency)}</dd>
        </div>
        <div>
          <dt>Boş kilometre</dt>
          <dd>
            {metrics.emptyKm ?? '—'} km · {rate(metrics.emptyShare)}
          </dd>
        </div>
        <div>
          <dt>Boş etaba dağıtılan</dt>
          <dd>{money(metrics.allocatedEmptyCost, actual.currency)}</dd>
        </div>
      </dl>
      <p className="finance-meta">
        Boş etap, sefer maliyetinin sayaç mesafesine göre dağıtılan payıdır. Toplam gidere tekrar eklenmez.
        Çizgi, veri eksikliğini veya tanımsız oranı gösterir.
      </p>
      {!!data.adjustments?.length && (
        <details>
          <summary>Mutabakat geçmişi ({data.adjustments.length})</summary>
          {data.adjustments.map((r) => (
            <p key={r.id} style={{ overflowWrap: 'anywhere' }}>
              {new Date(r.at).toLocaleString('tr-TR')} · {r.reason} · Onaylayan {r.approvedBy} · Tahmin{' '}
              {r.estimateId}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
