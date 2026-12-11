import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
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
    queryKey: [...key, 'planning', from, to, page], enabled: !!from && !!to,
    queryFn: ({ signal }) => operationApi.trips(context.organization.id,
      { after: from ?? undefined, before: to ?? undefined, page, schedule: 'active', sort: 'pickup' }, signal),
  });
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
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
        <span className="operations-timezone">{timeZone}</span>
      </div>
    </div>
    {!from || !to ? <p role="alert">{label('timeInvalid')}</p> :
      <OperationResult pending={query.isPending} error={query.error}
        retry={() => query.error instanceof ApiError && query.error.status === 401 ? context.expire() : void query.refetch()} />}
    {query.data && <>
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
    {trip && <TripDialog key={trip} context={context} id={trip} timeZone={timeZone} close={() => setTrip(null)} saved={() => {}} />}
  </>;
}
