'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  type DataSourceKind,
  type RouteAlternative,
  type RouteEconomicsAlternativeInput,
  type RouteEconomicsRankingMode,
  type SmartRestPlanResponse,
} from '@freightos/contracts';
import { compareRouteEconomics, toTurkeyLocalDate } from '@freightos/routing';
import { AlertTriangle, BarChart3, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRoutingCopy } from './routing-copy';

const RANKING_LABELS: Record<RouteEconomicsRankingMode, { tr: string; en: string; de: string }> = {
  BALANCED: { tr: 'Dengeli', en: 'Balanced', de: 'Ausgewogen' },
  COST: { tr: 'Toplam Maliyet', en: 'Lowest Cost', de: 'Kosten' },
  PROFIT: { tr: 'Net Kâr', en: 'Highest Profit', de: 'Gewinn' },
  TIME: { tr: 'Süre', en: 'Fastest', de: 'Zeit' },
};

const EXCLUDED_FROM_VEHICLE_OP = [
  'FUEL',
  'TOLL',
  'VIGNETTE',
  'FERRY',
  'DRIVER',
  'WAGES',
  'SÜRÜCÜ',
  'WEATHER',
  'WAIT',
  'BORDER',
  'TRAFFIC',
] as const;

function sumStrictLines(
  alt: RouteAlternative,
  predicate: (categoryUpper: string) => boolean,
): { sum: string | null; hasMissing: boolean } {
  const lines = alt.economicSummary?.lines ?? [];
  let found = false;
  let hasMissing = false;
  let sum = 0;
  for (const line of lines) {
    const cat = line.category.toUpperCase();
    if (!predicate(cat)) continue;
    if (line.status === 'NOT_APPLICABLE') continue;
    if (line.status === 'MISSING' || line.amount === null || line.amount.trim() === '') {
      hasMissing = true;
      continue;
    }
    const n = Number(line.amount);
    if (!Number.isFinite(n)) {
      hasMissing = true;
      continue;
    }
    sum += n;
    found = true;
  }
  return { sum: found && !hasMissing ? sum.toFixed(2) : null, hasMissing };
}

export function RouteEconomicsPanel({
  alternatives,
  selectedAlternativeId,
  onSelectAlternative,
  departureAtIso,
  smartRestPlanByAlt,
  revenueTry,
  isViewer,
  demo,
  organizationId,
  parentDataSourceKind,
  provenanceVerified,
}: {
  alternatives: readonly RouteAlternative[];
  selectedAlternativeId: string | null;
  onSelectAlternative: (id: string) => void;
  departureAtIso?: string;
  smartRestPlanByAlt?: Record<string, SmartRestPlanResponse | null>;
  revenueTry?: string | null;
  isViewer?: boolean;
  demo?: boolean;
  organizationId?: string;
  parentDataSourceKind?: DataSourceKind;
  provenanceVerified?: boolean;
}) {
  const { tr } = useRoutingCopy();
  const [rankingMode, setRankingMode] = useState<RouteEconomicsRankingMode>('BALANCED');

  const inputs = useMemo<RouteEconomicsAlternativeInput[]>(
    () =>
      alternatives.map(alt => {
        const emptyKm = alt.legs.filter(l => !l.isLoaded).reduce((s, l) => s + l.distanceKm, 0);
        const loadedKm = alt.legs.filter(l => l.isLoaded).reduce((s, l) => s + l.distanceKm, 0);
        const smartRest = smartRestPlanByAlt?.[alt.alternativeId] ?? null;
        const restAndBreakMinutes = smartRest
          ? smartRest.economics.totalBreakMinutes
            + smartRest.economics.totalDailyRestMinutes
            + smartRest.economics.totalWeeklyRestMinutes
          : alt.driverCompliance
            ? alt.driverCompliance.totalBreakMinutes
              + alt.driverCompliance.totalDailyRestMinutes
              + alt.driverCompliance.totalWeeklyRestMinutes
            : 0;
        const detourMinutes = smartRest?.economics.totalVerifiedDetourMinutes ?? 0;
        const tollEvents = alt.tollSummary?.events ?? [];
        const hasVerifiedZeroToll =
          alt.tollSummary?.coverageStatus === 'VERIFIED_FREE_ROAD'
          && alt.tollSummary.unknownTollKm === 0
          && tollEvents.length === 0
          && Number(alt.tollSummary.completeTotalAmount ?? 0) === 0;
        const tollFreeEvidence: RouteEconomicsAlternativeInput['tollFreeEvidence'] =
          tollEvents.length > 0
            ? 'HAS_TOLL_EVENTS'
            : hasVerifiedZeroToll
              ? 'VERIFIED_ZERO_TOLL'
              : 'UNVERIFIED_MISSING_DATA';
        const isTollFree = hasVerifiedZeroToll;
        const hasFerry = Boolean(alt.legs.some(l => l.segments.some(s => s.roadClass === 'FERRY')));
        const curr = alt.economicSummary?.currency;
        const isTry = curr === 'TRY' || !curr;
        const baseIsFull =
          alt.economicSummary?.economicScope === 'FULL'
          && (alt.economicSummary?.missingCategories?.length ?? 0) === 0;
        const fuelCostTry = isTry && alt.economicSummary?.fuelCost !== undefined ? alt.economicSummary.fuelCost : null;
        const tollCostTry = isTry ? (alt.tollSummary?.completeTotalAmount ?? alt.economicSummary?.tollCost ?? null) : null;
        const driverRes = isTry
          ? sumStrictLines(alt, cat => cat.includes('DRIVER') || cat.includes('SÜRÜCÜ') || cat.includes('WAGES'))
          : { sum: null, hasMissing: true };
        // Sum ALL canonical non-fuel/toll/ferry/driver/delay CPIE lines (covers TYRE, TRACTOR_LEASE, TRAILER_LEASE, INSURANCE, CASCO, TAX, MAINT, etc.).
        const vehicleOpRes = isTry
          ? sumStrictLines(alt, cat => !EXCLUDED_FROM_VEHICLE_OP.some(ex => cat.includes(ex)))
          : { sum: null, hasMissing: true };
        const ferryRes = hasFerry && isTry
          ? sumStrictLines(alt, cat => cat.includes('FERRY') || cat.includes('FERİBOT'))
          : { sum: '0.00', hasMissing: false };
        const driverCostTry = driverRes.sum;
        const vehicleOpTry = baseIsFull && !vehicleOpRes.hasMissing ? vehicleOpRes.sum : null;
        const ferryCostTry = hasFerry ? ferryRes.sum : '0.00';

        // Reconcile smart-rest incremental cost cleanly without double-counting when base includes rest time.
        const baseIncludesRestTime = smartRest
          ? smartRest.economics.duplicateRestTimePrevented
          : Boolean(driverCostTry !== null && restAndBreakMinutes > 0);
        const restIncrementalCostTry = smartRest && !baseIncludesRestTime && smartRest.economics.totalKnownIncrementalTry !== null
          ? smartRest.economics.totalKnownIncrementalTry.toFixed(2)
          : null;
        const parkingFeeStatus: RouteEconomicsAlternativeInput['parkingFeeStatus'] = smartRest
          ? smartRest.economics.parkingFeeStatus
          : restAndBreakMinutes > 0
            ? 'UNKNOWN_NOT_ASSUMED_ZERO'
            : 'KNOWN';

        // Include traffic delays & operational waits so time comparison & cost-per-hour-saved match total calendar time.
        const trafficDelayMinutes = alt.durationBreakdown?.trafficDelayMinutes
          ?? alt.trafficSummary?.totalDelayMinutes
          ?? 0;
        const waitMinutes = alt.durationBreakdown?.waitMinutes
          ?? alt.driverCompliance?.totalWaitMinutes
          ?? 0;

        const tollCrossingTimesIso = tollEvents
          .map(e => e.crossingAt)
          .filter((t): t is string => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(t));
        const eventVersions = Array.from(
          new Set(tollEvents.map(e => e.tariffVersion).filter((v): v is string => typeof v === 'string' && v.trim().length > 0)),
        );

        return {
          alternativeId: alt.alternativeId,
          label: alt.label,
          isTollFree,
          tollFreeEvidence,
          hasFerry,
          objectivesMatched: [...alt.objectivesMatched],
          actualDistanceKm: alt.totalDistanceKm,
          emptyKm: Math.round(emptyKm * 10) / 10,
          loadedKm: Math.round(loadedKm * 10) / 10,
          drivingMinutes: alt.totalDrivingMinutes,
          trafficDelayMinutes,
          waitMinutes,
          restAndBreakMinutes,
          detourMinutes,
          fuelCostTry,
          tollCostTry,
          tollTariffValidity: 'UNKNOWN',
          tollCrossingTimesIso: tollCrossingTimesIso.length > 0 ? tollCrossingTimesIso : undefined,
          tollTaxBasis: 'KDV_INCLUSIVE',
          tollOsmGapCount:
            alt.tollSummary?.coverageStatus === 'PARTIAL'
              ? 1
              : alt.tollSummary && alt.tollSummary.unknownTollKm > 0
                ? 1
                : 0,
          ferryCostTry,
          driverCostTry,
          vehicleOperatingCostTry: vehicleOpTry,
          restIncrementalCostTry,
          baseIncludesRestTime,
          fuelDetourMinutes: 0,
          fuelDetourCostTry: null,
          baseIncludesFuelDetour: false,
          parkingFeeStatus,
          revenueTry: revenueTry && revenueTry.trim() ? revenueTry.trim() : null,
          legCount: Math.max(1, alt.legs.length),
          multiStop: alt.legs.length > 1,
          dataSourceKind:
            !demo && parentDataSourceKind === 'LIVE_PROVIDER' && provenanceVerified === true && alt.dataSourceKind === 'LIVE_PROVIDER'
              ? 'LIVE_PROVIDER'
              : alt.dataSourceKind === 'FIXTURE_SYNTHETIC'
                ? 'FIXTURE_SYNTHETIC'
                : 'UNAVAILABLE',
          tariffVersion: eventVersions.length === 1 ? eventVersions[0] : null,
          vatRate: '0.20',
        };
      }),
    [alternatives, revenueTry, smartRestPlanByAlt, demo, parentDataSourceKind, provenanceVerified],
  );

  const effectiveDateIso = useMemo(
    () => (departureAtIso ? toTurkeyLocalDate(departureAtIso) : toTurkeyLocalDate(new Date().toISOString())),
    [departureAtIso],
  );

  const trustedProvenanceByAltId = useMemo(() => {
    const trusted = new Set<string>();
    if (!demo && parentDataSourceKind === 'LIVE_PROVIDER' && provenanceVerified === true) {
      for (const alt of alternatives) {
        if (alt.dataSourceKind === 'LIVE_PROVIDER') trusted.add(alt.alternativeId);
      }
    }
    return trusted;
  }, [alternatives, demo, parentDataSourceKind, provenanceVerified]);

  const comparison = useMemo(() => {
    if (inputs.length === 0) return null;
    return compareRouteEconomics(
      {
        rankingMode,
        baselineAlternativeId: selectedAlternativeId ?? undefined,
        alternatives: inputs,
        effectiveDateIso,
        departureAtIso,
        redactFinancials: Boolean(isViewer),
      },
      { trustedProvenanceByAltId },
    );
  }, [inputs, rankingMode, selectedAlternativeId, effectiveDateIso, departureAtIso, isViewer, trustedProvenanceByAltId]);

  if (!comparison) return null;

  return (
    <section
      className="private-panel"
      data-testid="route-economics-panel"
      style={{ marginTop: '16px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BarChart3 size={18} aria-hidden="true" />
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {tr(
              'Rota Ekonomisi ve Yan Yana Karşılaştırma (ROUTE-ECONOMICS-01)',
              'Route Economics & Side-by-Side Comparison',
              'Routenökonomie & Vergleich',
            )}
          </h3>
        </div>
        <div className="private-actions" role="group" aria-label={tr('Sıralama ölçütü', 'Ranking mode', 'Sortiermodus')}>
          {(['BALANCED', 'COST', 'PROFIT', 'TIME'] as const).map(mode => (
            <Button
              key={mode}
              type="button"
              className={rankingMode === mode ? '' : 'secondary'}
              aria-pressed={rankingMode === mode}
              onClick={() => setRankingMode(mode)}
            >
              {tr(RANKING_LABELS[mode].tr, RANKING_LABELS[mode].en, RANKING_LABELS[mode].de)}
            </Button>
          ))}
        </div>
      </div>

      <p style={{ margin: '0 0 10px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
        {tr(
          `2026 KGM/YİD matrisi ${comparison.tariffSourcesVerifiedUntil} (Europe/Istanbul) tarihine kadar doğrulandı. 2027 resmî KGM/YİD PDF kaynakları (01.01.2027 00:00 TRT yürürlüklü) doğrulandı; tam gişe matrisi yeniden içe aktarılana kadar 2027 geçişleri fail-closed (kısmi) tutulur. Eksik maliyetler asla sıfır sayılmaz veya tam toplam olarak sunulmaz.`,
          `2026 KGM/BOT matrix verified through ${comparison.tariffSourcesVerifiedUntil} (Europe/Istanbul). Official 2027 KGM/BOT PDFs (effective 2027-01-01 00:00 TRT) are source-verified; fares remain fail-closed (partial) until the full plaza matrix is re-ingested. Partial costs are never promoted to complete totals.`,
          `KGM/BOT-Matrix 2026 geprüft bis ${comparison.tariffSourcesVerifiedUntil} (Europe/Istanbul). Offizielle KGM/BOT-PDFs 2027 (ab 01.01.2027 00:00 TRT) quellenverifiziert; bis zur Matrix-Übernahme fail-closed (teilweise).`,
        )}
      </p>

      {comparison.excludedUnverifiedCount > 0 && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            marginBottom: '10px',
            borderRadius: '6px',
            border: '1px solid #b45309',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <AlertTriangle size={14} color="#b45309" aria-hidden="true" />
          {tr(
            `${comparison.excludedUnverifiedCount} doğrulanmamış/sentetik rota önerilen ekonomik sıralamadan hariç tutuldu.`,
            `${comparison.excludedUnverifiedCount} unverified/synthetic route(s) excluded from verified economic recommendations.`,
            `${comparison.excludedUnverifiedCount} nicht verifizierte Route(n) ausgeschlossen.`,
          )}
        </div>
      )}

      {comparison.tollFreeMatchesCheapest === false && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            marginBottom: '10px',
            borderRadius: '6px',
            border: '1px solid #d97706',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <AlertTriangle size={14} color="#d97706" aria-hidden="true" />
          {tr(
            'Ücretsiz yol rotası (NO_TOLL) doğrulanmış en düşük toplam maliyetli rota DEĞİLDİR; yakıt ve süre artışı geçiş tasarrufunu aşabilir.',
            'The toll-avoiding route (NO_TOLL) is NOT the lowest verified total-cost route.',
            'Die mautfreie Route ist NICHT die günstigste verifizierte Gesamtroute.',
          )}
        </div>
      )}

      <div className="route-table-scroll">
        <table className="route-data-table" data-testid="route-economics-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{tr('Rota / Etiket', 'Route / Tags', 'Route / Tags')}</th>
              <th>{tr('Mesafe (Boş/Dolu)', 'Distance (E/L)', 'Distanz (L/B)')}</th>
              <th>{tr('Sürüş + Mola', 'Drive + Rest', 'Fahrt + Ruhe')}</th>
              <th>{tr('Yakıt', 'Fuel', 'Kraftstoff')}</th>
              <th>{tr('Geçiş (Brüt / Net)', 'Toll (Gross / Net)', 'Maut (Brutto / Netto)')}</th>
              <th>{tr('Sürücü / Araç', 'Driver / Vehicle', 'Fahrer / Fzg.')}</th>
              <th>{tr('Toplam Maliyet', 'Verified Total', 'Gesamtkosten')}</th>
              <th>{tr('Net Kâr', 'Net Profit', 'Nettogewinn')}</th>
              <th>{tr('Δ (TRY / km / dk)', 'Δ (TRY / km / min)', 'Δ (TRY / km / Min)')}</th>
              <th>{tr('TRY / Kazanılan Saat', 'Cost / Hr Saved', 'Kosten / Std.')}</th>
            </tr>
          </thead>
          <tbody>
            {comparison.rows.map(row => (
              <tr
                key={row.alternativeId}
                onClick={() => onSelectAlternative(row.alternativeId)}
                style={{
                  cursor: 'pointer',
                  background: row.alternativeId === selectedAlternativeId ? 'var(--surface-muted, rgba(109,40,217,0.06))' : undefined,
                }}
              >
                <td>{row.rank}</td>
                <td>
                  <strong>{row.label}</strong>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                    {row.tags.join(' · ') || '—'}
                    {row.multiStop ? ` · ${row.legCount} bacak` : ''}
                  </div>
                </td>
                <td>
                  {row.actualDistanceKm} km
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                    {row.emptyKm} / {row.loadedKm} km
                  </div>
                </td>
                <td>
                  {row.totalJourneyMinutes} dk
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                    {row.drivingMinutes} + {row.restAndBreakMinutes} dk
                  </div>
                </td>
                <td>{isViewer ? '—' : (row.costs.fuelCostTry ? `${row.costs.fuelCostTry} TRY` : 'Bilinmiyor')}</td>
                <td>
                  {isViewer ? '—' : row.isTollFree
                    ? '0,00 TRY (NO_TOLL)'
                    : row.costs.tollCostGrossTry
                      ? `${row.costs.tollCostGrossTry} / ${row.costs.tollCostNetExVatTry ?? '—'} TRY`
                      : 'Bilinmiyor'}
                </td>
                <td>
                  {isViewer ? '—' : `${row.costs.driverCostTry ?? '—'} / ${row.costs.vehicleOperatingCostTry ?? '—'}`}
                </td>
                <td>
                  {isViewer ? (
                    tr('Gizli', 'Restricted', 'Gesperrt')
                  ) : row.costs.economicScope === 'FULL' && row.costs.verifiedTotalCostTry ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                      <CheckCircle2 size={12} color="#0b7a58" aria-hidden="true" />
                      {row.costs.verifiedTotalCostTry} TRY
                    </span>
                  ) : (
                    <span>
                      <strong>{row.costs.economicScope}</strong>
                      {row.costs.knownSubtotalTry && (
                        <small style={{ display: 'block', color: 'var(--text-secondary)' }}>
                          alt top.: {row.costs.knownSubtotalTry} TRY
                        </small>
                      )}
                    </span>
                  )}
                </td>
                <td>
                  {isViewer ? '—' : row.costs.netProfitTry !== null
                    ? `${row.costs.netProfitTry} TRY (${row.costs.marginPct ?? '—'}%)`
                    : 'UNAVAILABLE'}
                </td>
                <td style={{ fontSize: '0.78rem' }}>
                  {row.deltasVsBaseline.costPerHourSavedReason === 'IS_BASELINE'
                    ? tr('Referans', 'Baseline', 'Basis')
                    : `${row.deltasVsBaseline.deltaTry ?? '—'} TRY / ${row.deltasVsBaseline.deltaKm} km / ${row.deltasVsBaseline.deltaMinutes} dk`}
                </td>
                <td style={{ fontSize: '0.78rem' }}>
                  {isViewer ? '—' : row.deltasVsBaseline.costPerHourSavedTry !== null
                    ? `${row.deltasVsBaseline.costPerHourSavedTry} TRY/s`
                    : row.deltasVsBaseline.costPerHourSavedReason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!isViewer && (
        <div className="private-actions" style={{ marginTop: '10px', flexWrap: 'wrap' }}>
          <Link
            href={demo ? '/app/cpie' : `/private-workspace?view=finance&organization=${encodeURIComponent(organizationId ?? '')}`}
            className="secondary button"
          >
            {tr('CPIE ve Finans Mutabakatı', 'CPIE & Finance Reconciliation', 'CPIE & Finanzen')}
          </Link>
          <Link
            href={demo ? '/app/trips' : `/private-workspace?view=trips&organization=${encodeURIComponent(organizationId ?? '')}`}
            className="secondary button"
          >
            {tr('Sefer / Dispatch', 'Trips / Dispatch', 'Fahrten / Disposition')}
          </Link>
          <Link
            href={demo ? '/app/marketplace' : `/private-workspace?view=market&organization=${encodeURIComponent(organizationId ?? '')}`}
            className="secondary button"
          >
            {tr('Akıllı Eşleştirme / Dönüş Yükü', 'Matching / Return Loads', 'Matching / Rückladung')}
          </Link>
        </div>
      )}
    </section>
  );
}
