import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, GanttChart } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import type { z } from 'zod';
import type { driverListItemSchema, TripItem, Vehicle } from '@freightos/contracts';
import { ApiError } from './api-client';
import { useOperationsApi } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { formatOperationTime, organizationInstant, organizationLocalTime } from './operations-time';
import { operationKey, OperationPager, OperationResult, type OperationContext } from './operations-ui';
import { TripBadge, TripDialog } from './trips';

const DAY = 86_400_000;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const add = (date: string, days: number) => dateKey(new Date(Date.parse(date + 'T00:00:00Z') + days * DAY));

function startOfDate(date: string, timeZone: string) {
  const midnight = organizationInstant(date + 'T00:00', timeZone);
  if (midnight) return midnight;
  // A few time zones move their clocks at midnight.
  for (let hour = 1; hour <= 3; hour++) {
    const instant = organizationInstant(date + 'T0' + hour + ':00', timeZone);
    if (instant) return instant;
  }
  return null;
}

export function Planning(context: OperationContext) {
  const { tripContextOptions } = useOperationsApi();
  const { t, label } = useOperationsCopy();
  const company = useQuery(tripContextOptions(context));
  return <section>
    <PageHeader title={label('planning')} />
    <OperationResult pending={company.isPending} error={company.error}
      retry={() => company.error instanceof ApiError && company.error.status === 401 ? context.expire() : void company.refetch()} />
    {company.data && <Calendar context={context} timeZone={company.data.timeZone} />}
    {!company.data && !company.isPending && !company.error && <p role="alert">{t.offline}</p>}
  </section>;
}

function Calendar({ context, timeZone }: { context: OperationContext; timeZone: string }) {
  const { operationApi } = useOperationsApi();
  const { t, label, locale } = useOperationsCopy();
  const today = () => organizationLocalTime(new Date().toISOString(), timeZone).slice(0, 10);
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<'day' | 'week'>('week');
  const [layout, setLayout] = useState<'list' | 'timeline'>('list');
  const [page, setPage] = useState(1);
  const [trip, setTrip] = useState<string | null>(null);
  const length = period === 'day' ? 1 : 7;
  const weekday = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const first = period === 'week' ? add(date, -weekday) : date;
  const days = Array.from({ length }, (_, index) => add(first, index));
  const boundaries = [...days, add(first, length)].map(day => startOfDate(day, timeZone));
  const from = boundaries[0];
  const to = boundaries[length];
  const key = operationKey(context.userId, context.organization.id);
  const query = useQuery({
    queryKey: [...key, 'planning', from, to, page, layout], enabled: !!from && !!to,
    queryFn: ({ signal }) => operationApi.trips(context.organization.id,
      { after: from ?? undefined, before: to ?? undefined, page, limit: layout === 'timeline' ? 50 : 20, schedule: 'active', sort: 'pickup' }, signal),
  });
  const vehiclesQ = useQuery({
    queryKey: [...key, 'planning-vehicles'], enabled: layout === 'timeline',
    queryFn: ({ signal }) => operationApi.vehicles(context.organization.id, { limit: 50 }, signal),
  });
  const driversQ = useQuery({
    queryKey: [...key, 'planning-drivers'], enabled: layout === 'timeline',
    queryFn: ({ signal }) => operationApi.drivers(context.organization.id, { limit: 50 }, signal),
  });

  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const shortDayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  function navigate(value: string) {
    if (!value || !Number.isFinite(Date.parse(value))) return;
    setDate(value);
    setPage(1);
  }

  return <>
    <div className="private-filter-bar planning-controls">
      <div className="private-actions">
        <FormField label={label('planningDate')}><input type="date" value={date} min="1900-01-01" max="9998-12-31"
          onChange={event => navigate(event.target.value)} /></FormField>
        <Button className="secondary" onClick={() => navigate(add(date, -length))}>{t.previous}</Button>
        <Button className="secondary" onClick={() => navigate(today())}>{label('today')}</Button>
        <Button className="secondary" onClick={() => navigate(add(date, length))}>{t.next}</Button>
      </div>
      <div className="private-actions">
        {(['day', 'week'] as const).map(value => <Button key={value} className={period === value ? '' : 'secondary'} aria-pressed={period === value}
          onClick={() => { setPeriod(value); setPage(1); }}>{label(value)}</Button>)}
        <Button className={layout === 'list' ? '' : 'secondary'} aria-pressed={layout === 'list'}
          onClick={() => { setLayout('list'); setPage(1); }}>
          <CalendarDays size={15} aria-hidden="true" />{label('listView')}
        </Button>
        <Button className={layout === 'timeline' ? '' : 'secondary'} aria-pressed={layout === 'timeline'}
          onClick={() => { setLayout('timeline'); setPage(1); }}>
          <GanttChart size={15} aria-hidden="true" />{label('timelineView')}
        </Button>
        <span className="operations-timezone">{timeZone}</span>
      </div>
    </div>
    {!from || !to ? <p role="alert">{label('timeInvalid')}</p> :
      <OperationResult pending={query.isPending || (layout === 'timeline' && (vehiclesQ.isPending || driversQ.isPending))}
        error={query.error ?? (layout === 'timeline' ? (vehiclesQ.error ?? driversQ.error) : null)}
        retry={() => query.error instanceof ApiError && query.error.status === 401 ? context.expire() : void query.refetch()} />}
    {query.data && layout === 'list' && <>
      <div className="planning-days">
        {days.map((day, index) => {
          const start = boundaries[index];
          const end = boundaries[index + 1];
          const rows = query.data.items.filter(row => start && end && Date.parse(row.plannedPickup) < Date.parse(end)
            && Date.parse(row.plannedDelivery) > Date.parse(start));
          return <section key={day} className="planning-day">
            <h2><CalendarDays size={17} aria-hidden="true" /><time dateTime={day}>{dayFormat.format(new Date(day + 'T00:00:00Z'))}</time></h2>
            {rows.length ? <ul>{rows.map(row => <li key={row.id}>
              <div className="planning-trip-time">
                <time dateTime={row.plannedPickup}>{formatOperationTime(row.plannedPickup, locale, timeZone)}</time>
                <time dateTime={row.plannedDelivery}>{formatOperationTime(row.plannedDelivery, locale, timeZone)}</time>
              </div>
              <div className="planning-trip-name"><strong>{row.snapshot.originCity} → {row.snapshot.destinationCity}</strong>
                <span>{row.vehiclePlate}{row.trailerPlate && ' / ' + row.trailerPlate} · {row.driverName}</span></div>
              <TripBadge trip={row} />
              <Button className="secondary" onClick={() => setTrip(row.id)}>{label('details')}</Button>
            </li>)}</ul> : <p>{label('noPlannedDay')}</p>}
          </section>;
        })}
      </div>
      <OperationPager {...query.data} change={setPage} />
    </>}
    {query.data && layout === 'timeline' && from && to && vehiclesQ.data && driversQ.data && (
      <ResourceTimeline
        days={days}
        dayFormat={shortDayFormat}
        fromIso={from}
        toIso={to}
        trips={query.data.items}
        vehicles={vehiclesQ.data.items}
        drivers={driversQ.data.items}
        timeZone={timeZone}
        locale={locale}
        label={label}
        openTrip={setTrip}
      />
    )}
    {trip && <TripDialog key={trip} context={context} id={trip} timeZone={timeZone} close={() => setTrip(null)} saved={() => {}} />}
    <div className="private-panel" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: '0.84rem' }}>
        <strong>Akıllı Mola &amp; Yakıt Planlama (TR):</strong> Gerçek karayolu rotası, statik OSM park alanları (canlı doluluk: UNAVAILABLE) ve OSM akaryakıt istasyonlarıyla (pompa fiyatı: UNAVAILABLE) plan oluşturun.
      </span>
      <Link
        href={context.demo ? '/app/routes' : `/private-workspace?view=routes&organization=${encodeURIComponent(context.organization.id)}`}
        className="secondary button"
        data-testid="planning-open-smart-rest"
      >
        Rota &amp; Mola Planlayıcıyı Aç
      </Link>
    </div>
  </>;
}

function ResourceTimeline({
  days,
  dayFormat,
  fromIso,
  toIso,
  trips,
  vehicles,
  drivers,
  timeZone,
  locale,
  label,
  openTrip,
}: {
  days: string[];
  dayFormat: Intl.DateTimeFormat;
  fromIso: string;
  toIso: string;
  trips: TripItem[];
  vehicles: Vehicle[];
  drivers: z.infer<typeof driverListItemSchema>[];
  timeZone: string;
  locale: 'tr' | 'en' | 'de';
  label: ReturnType<typeof useOperationsCopy>['label'];
  openTrip: (id: string) => void;
}) {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  const spanMs = Math.max(1, toMs - fromMs);

  const motorVehicles = vehicles.filter(v => v.type !== 'TRAILER' && !v.archivedAt);
  const trailers = vehicles.filter(v => v.type === 'TRAILER' && !v.archivedAt);
  const activeDrivers = drivers.filter(d => !d.archivedAt);

  function renderLane(
    resourceKey: string,
    title: string,
    subtitle: string,
    statusText: string,
    muted: boolean,
    assignedTrips: TripItem[],
  ) {
    return (
      <div key={resourceKey} className="planning-gantt-row">
        <div className="planning-gantt-resource">
          <strong>{title}</strong>
          <span>{subtitle}</span>
          <StatusBadge muted={muted}>{statusText}</StatusBadge>
        </div>
        <div className="planning-gantt-track" role="region" aria-label={title}>
          <div className="planning-gantt-grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map(d => <span key={d} aria-hidden="true" />)}
          </div>
          {assignedTrips.map(t => {
            const pStart = Math.max(fromMs, Date.parse(t.plannedPickup));
            const pEnd = Math.min(toMs, Date.parse(t.plannedDelivery));
            if (pEnd <= pStart) return null;
            const leftPct = ((pStart - fromMs) / spanMs) * 100;
            const widthPct = Math.max(4, ((pEnd - pStart) / spanMs) * 100);
            const actualSummary = t.startedAt
              ? ` | ${label('startedAt')}: ${formatOperationTime(t.startedAt, locale, timeZone)}${t.deliveredAt ? ` → ${formatOperationTime(t.deliveredAt, locale, timeZone)}` : ''}`
              : '';
            return (
              <button
                key={t.id}
                type="button"
                className={`planning-gantt-bar planning-gantt-${t.status.toLowerCase()}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={`${t.reference}: ${t.snapshot.originCity} → ${t.snapshot.destinationCity} (${formatOperationTime(t.plannedPickup, locale, timeZone)} – ${formatOperationTime(t.plannedDelivery, locale, timeZone)}${actualSummary})`}
                onClick={() => openTrip(t.id)}
              >
                <span>{t.reference} · {t.snapshot.originCity}→{t.snapshot.destinationCity}</span>
                {t.startedAt && <small>{label('startedAt')}</small>}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="private-panel planning-gantt">
      <p className="finance-meta">{label('plannedActualNote')}</p>
      <div className="planning-gantt-header">
        <div>{label('planning')}</div>
        <div className="planning-gantt-days" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
          {days.map(d => (
            <span key={d}>
              <time dateTime={d}>{dayFormat.format(new Date(d + 'T00:00:00Z'))}</time>
            </span>
          ))}
        </div>
      </div>

      <section className="planning-gantt-group">
        <h2>{label('motorVehiclesGroup')}</h2>
        {motorVehicles.map(v =>
          renderLane(
            `v-${v.id}`,
            v.plate,
            `${label(v.type)} · ${v.lastKnownCity ?? '—'}`,
            label(v.status),
            v.baseStatus !== 'AVAILABLE',
            trips.filter(t => t.vehicleId === v.id),
          ),
        )}
      </section>

      <section className="planning-gantt-group">
        <h2>{label('trailersGroup')}</h2>
        {trailers.map(tr =>
          renderLane(
            `tr-${tr.id}`,
            tr.plate,
            tr.equipment ?? label('TRAILER'),
            label(tr.status),
            tr.baseStatus !== 'AVAILABLE',
            trips.filter(t => t.trailerId === tr.id),
          ),
        )}
      </section>

      <section className="planning-gantt-group">
        <h2>{label('driversGroup')}</h2>
        {activeDrivers.map(d =>
          renderLane(
            `d-${d.id}`,
            `${d.firstName} ${d.lastName}`,
            d.licenseClass,
            label(d.status),
            d.baseStatus !== 'AVAILABLE',
            trips.filter(t => t.driverId === d.id),
          ),
        )}
      </section>
    </div>
  );
}
