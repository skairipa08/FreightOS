import { MarketRoute } from './marketplace-route';
import { Vehicle } from './load-vehicle';
import { useWorkspaceRequest } from './workspace-request';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { carrierPerformance, driverPageSchema, freightSchema, idSchema, marketAck, marketBooking, marketBookingPage, marketChange, marketCompany, marketConversation,
  marketListing, marketMessage, marketMessageInput, marketMetrics, marketNotice, marketPage, marketQuery, marketSave,
  marketTemplate, profileView, trailerKind, vehiclePageSchema, vehicleTypeSchema } from '@freightos/contracts';
import type { z } from 'zod';
import { Bookmark, Plus, SlidersHorizontal, X, BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { RegionalField } from '@/features/accounts/regional-field';
import { FinanceCalculator, type QuotePrefill } from './finance-calculator';
import { useMarketCopy, type MarketView } from './marketplace-copy';
import { marketKey, useMarketQuery, useMarketWrite, type Listing } from './marketplace-api';
import { BodyOptions } from './cargo-fields';
import { ManifestPlanner } from './manifest-planner';
import { MarketListingEditor } from './marketplace-editor';
import { ReturnLoadsPanel, SmartMatchingPanel } from './marketplace-matching';
import { MarketBids } from './marketplace-offers';
import { useOperationsApi } from './operations-api';
import { formatOperationTime, organizationInstant, organizationLocalTime } from './operations-time';
import { formText, OperationPager, OperationResult, OperationTable, queryPath, type OperationContext } from './operations-ui';
import type { BookingTrip } from './trip-editor';

export default function MarketplaceWorkspace({ context, view, canQuote, freightId, planTrip }: {
  context: OperationContext; view: MarketView; canQuote: boolean; freightId?: string;
  planTrip: (record: BookingTrip) => void;
}) {
  const { tripContextOptions } = useOperationsApi();
  const company = useQuery(tripContextOptions(context));
  const { tr } = useMarketCopy();
  const reference = idSchema.safeParse(useSearchParams().get('noticeRef')).data;
  return <div className="market-area">
    <OperationResult pending={company.isPending} error={company.error} retry={() => void company.refetch()} />
    {company.data && <>
      {view === 'market' && <MarketplaceListings context={context} mine={false} canQuote={canQuote} timeZone={company.data.timeZone} reference={reference} />}
      {view === 'marketListings' && <MarketplaceListings context={context} mine canQuote={false} timeZone={company.data.timeZone} freightId={freightId} />}
      {view === 'marketBids' && <MarketBids context={context} timeZone={company.data.timeZone} reference={reference} />}
      {view === 'marketJobs' && <MarketJobs canQuote={canQuote} key={context.organization.id + ':' + (reference ?? '')} context={context} timeZone={company.data.timeZone} planTrip={planTrip} reference={reference} />}
      {view === 'marketMessages' && <MarketMessages context={context} timeZone={company.data.timeZone} reference={reference} />}
      {view === 'marketNotices' && <MarketNotices context={context} timeZone={company.data.timeZone} />}
    </>}
    {!context.demo && <small className="finance-meta">{tr('Erişim yalnızca pilot şirketlere açıktır.', 'Access is limited to pilot companies.', 'Zugang für Pilotunternehmen.')}</small>}
  </div>;
}

export function MarketplaceMetrics({ context, open, views }: { context: OperationContext; open: (view: MarketView) => void; views: MarketView[] }) {
  const { tr, titles, status, money, locale } = useMarketCopy();
  const metrics = useMarketQuery(context, '/metrics', marketMetrics);
  const shipperOverview = views.includes('marketListings') && !views.includes('market');
  const jobs = useMarketQuery(context, '/bookings?limit=50', marketBooking.array(), shipperOverview);
  const fields = [
    ['listings', 'marketListings', tr('Yayındaki ilan', 'Published listings', 'Veröffentlichte Inserate')],
    ['inbound', 'marketListings', tr('Gelen teklif', 'Incoming bids', 'Eingegangene Angebote')],
    ['outbound', 'marketBids', tr('Giden teklif', 'Outgoing bids', 'Abgegebene Angebote')],
    ['pending', 'marketJobs', tr('Onay bekleyen', 'Awaiting confirmation', 'Bestätigung ausstehend')],
    ['confirmed', 'marketJobs', tr('Kesinleşen iş', 'Confirmed jobs', 'Bestätigte Aufträge')],
    ['unread', 'marketMessages', tr('Okunmamış mesaj', 'Unread messages', 'Ungelesene Nachrichten')],
  ] as const;
  return <section className="private-panel market-area" aria-label={titles.market}>
    <h2>{titles.market}</h2>
    <OperationResult pending={metrics.isPending} error={metrics.error} retry={() => void metrics.refetch()} />
    {metrics.data && <ul className="market-metrics">{fields.filter(([, route]) => views.includes(route)).map(([key, route, label]) => <li key={key}>
      <Button className="secondary" onClick={() => open(route)}><strong>{metrics.data?.[key].toLocaleString(locale)}</strong>{label}</Button>
    </li>)}</ul>}
    {shipperOverview && <section>
      <h3>{tr('Son taşıma işleri', 'Recent transport jobs', 'Letzte Transportaufträge')}</h3>
      <OperationResult pending={jobs.isPending} error={jobs.error} retry={() => void jobs.refetch()} empty={jobs.data?.length === 0} />
      {!!jobs.data?.length && <ul className="overview-trip-list">{jobs.data.slice(0, 3).map(row => <li key={row.id}>
        <div><strong>{row.listing.originCity} → {row.listing.destinationCity}</strong><span>{row.carrier.name}</span></div>
        <span>{status(row.transportStatus ?? row.status)}</span>
        <Link href={marketHref(context, 'marketJobs', row.id)}>{money(row.terms.price, row.terms.currency)}</Link>
      </li>)}</ul>}
    </section>}
  </section>;
}

function MarketplaceListings({ context, mine, canQuote, timeZone, freightId, reference }: {
  context: OperationContext; mine: boolean; canQuote: boolean; timeZone: string; freightId?: string; reference?: string;
}) {
  const { tr, t, money, status, term, countryName, locale } = useMarketCopy();
  const [view, setView] = useState<'mine' | 'open' | 'saved' | 'requests' | 'matching' | 'returnLoads'>(reference ? 'requests' : mine ? 'mine' : 'open');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState(false);
  const [detail, setDetail] = useState(reference);
  const previewPanel = useRef<HTMLElement>(null);
  const [previewClosed, closePreview] = useState(false);
  const [previewId, setPreviewId] = useState<string>();
  const [detailPanel, setDetailPanel] = useState<'terms' | 'quote' | 'bids'>('terms');
  const [detailPrefill, setDetailPrefill] = useState<QuotePrefill | undefined>(undefined);
  const [detailOpener, setDetailOpener] = useState<HTMLButtonElement | null>(null);
  const [create, setCreate] = useState(Boolean(freightId));
  const [templates, setTemplates] = useState(false);
  const writable = context.organization.role !== 'VIEWER';
  const listViewMode = view === 'mine' || view === 'open' || view === 'saved' || view === 'requests';
  const list = useMarketQuery(context, queryPath('/listings', { ...filters, view: listViewMode ? view : 'open', page, limit: 20 }), marketPage, listViewMode);
  const queryTitle = mine ? tr('İlanlarım', 'My listings', 'Meine Inserate') : tr('Yükler', 'Loads', 'Frachten');
  const preview = previewClosed ? undefined : list.data?.items.find(row => row.id === previewId) ?? list.data?.items[0];
  function dismissPreview() {
    previewPanel.current?.closest('.market-split')?.querySelector<HTMLButtonElement>(
      '.desktop-freight .market-preview-trigger[aria-pressed=true]',
    )?.focus();
    closePreview(true);
  }
  const shortDate = new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'short' });
  function windowCell({ start, end }: Listing['terms']['pickup']) {
    const from = organizationLocalTime(start, timeZone);
    const to = organizationLocalTime(end, timeZone);
    const day = from.slice(0, 10) === to.slice(0, 10) ? shortDate.format(new Date(start))
      : shortDate.formatRange(new Date(start), new Date(end)).replace(/\s+/g, ' ');
    return <span className="load-time" title={formatOperationTime(start, locale, timeZone) + ' – ' + formatOperationTime(end, locale, timeZone)}>
      {day}<small>{from.slice(11)}–{to.slice(11)}</small>
    </span>;
  }
  function stop(city: string, code: string) {
    return <span className="load-stop" title={city + ', ' + countryName(code)}>
      <i aria-hidden="true" className={'load-flag ' + code} /><span>{city}</span><small>{code}</small>
    </span>;
  }
  const switches = [
    ['open', tr('Açık yükler', 'Open loads', 'Offene Frachten')],
    ['matching', tr('Bana uygun yükler', 'Smart matching', 'Passende Frachten')],
    ['returnLoads', tr('Dönüş yükleri', 'Return loads', 'Rückladungen')],
    ['saved', tr('Kaydedilenler', 'Saved', 'Gespeichert')],
    ['requests', tr('Doğrudan talepler', 'Direct requests', 'Direktanfragen')],
  ] as const;
  const ownerSwitches = [
    ['mine', tr('Yük ilanları', 'Load listings', 'Frachtinserate')], ['requests', tr('Doğrudan talepler', 'Direct requests', 'Direktanfragen')],
  ] as const;
  const filterFields = [
    ['search', tr('Yük veya şehir', 'Cargo or city', 'Fracht oder Stadt'), 'search'],
    ['originCity', tr('Çıkış şehri', 'Origin city', 'Startort'), 'text'],
    ['destinationCity', tr('Varış şehri', 'Destination city', 'Zielort'), 'text'],
    ['pickupOn', tr('Yükleme tarihi', 'Pickup date', 'Abholdatum'), 'date'],
    ['publishedSince', tr('Yayım başlangıcı', 'Published since', 'Veröffentlicht seit'), 'date'],
    ['category', tr('Yük kategorisi', 'Cargo category', 'Frachtkategorie'), 'text'],
    ['currency', tr('Para birimi', 'Currency', 'Währung'), 'text'],
    ['minWeight', tr('Asgari ağırlık (kg)', 'Minimum weight (kg)', 'Mindestgewicht (kg)'), 'number'],
    ['maxWeight', tr('Azami ağırlık (kg)', 'Maximum weight (kg)', 'Höchstgewicht (kg)'), 'number'],
    ['minPrice', tr('Asgari fiyat', 'Minimum price', 'Mindestpreis'), 'text'],
    ['maxPrice', tr('Azami fiyat', 'Maximum price', 'Höchstpreis'), 'text'],
  ] as const;

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key, value]) => [
      key, ['originCountry', 'destinationCountry', 'currency'].includes(key) ? String(value).trim().toUpperCase() : String(value).trim(),
    ]).filter(([, value]) => value));
    const parsed = marketQuery.safeParse({ ...values, view });
    setInvalid(!parsed.success);
    if (parsed.success) { setPage(1); setFilters(values); }
  }
  return <>
    <div className="private-actions market-toolbar">
      {(mine ? ownerSwitches : switches).map(([key, label]) => <Button key={key} className="secondary" aria-pressed={view === key}
        onClick={() => { setView(key); setPage(1); }}>{label}</Button>)}
      {mine && writable && <><Button onClick={() => setCreate(true)}><Plus size={16} aria-hidden="true" />{tr('Yeni ilan', 'New listing', 'Neues Inserat')}</Button>
        <Button className="secondary" onClick={() => setTemplates(true)}>{tr('Şablonlar', 'Templates', 'Vorlagen')}</Button></>}
    </div>
    {view === 'matching' && !mine && (
      <SmartMatchingPanel
        context={context}
        timeZone={timeZone}
        openListing={(listingId, panel, prefill) => {
          setDetailPrefill(prefill);
          setDetailPanel(panel);
          setDetail(listingId);
        }}
      />
    )}
    {view === 'returnLoads' && !mine && (
      <ReturnLoadsPanel
        context={context}
        timeZone={timeZone}
        openListing={(listingId, panel, prefill) => {
          setDetailPrefill(prefill);
          setDetailPanel(panel);
          setDetail(listingId);
        }}
      />
    )}
    {listViewMode && <>
    <form className="private-panel private-form market-filters" onSubmit={filter}>
      <div className="finance-fields">
        <input name="search" type="search" placeholder={filterFields[0][1]} aria-label={filterFields[0][1]} defaultValue={filters.search} />
      </div>
      <details><summary><SlidersHorizontal size={15} />{tr('Diğer filtreler', 'More filters', 'Weitere Filter')}</summary>
        <div className="finance-fields">
          <RegionalField name="country" fieldName="originCountry" label={tr('Çıkış ülkesi', 'Origin country', 'Startland')} initial={filters.originCountry ?? ""} optional />
          <RegionalField name="country" fieldName="destinationCountry" label={tr('Varış ülkesi', 'Destination country', 'Zielland')} initial={filters.destinationCountry ?? ""} optional />
          <FormField label={tr('Sıralama', 'Sort', 'Sortierung')}><select name="sort" defaultValue={filters.sort ?? "newest"}>
            <option value="newest">{tr('En yeni', 'Newest', 'Neueste')}</option><option value="pickup">{tr('Yükleme tarihi', 'Pickup date', 'Abholdatum')}</option>
            <option value="price">{tr('Fiyat', 'Price', 'Preis')}</option>
          </select></FormField>
          {filterFields.slice(1).map(([name, label, type]) => <FormField key={name} label={label}><input name={name} type={type} defaultValue={filters[name]} /></FormField>)}
          <FormField label={tr('Yük tipi', 'Load type', 'Ladungsart')}><select name="mode" defaultValue={filters.mode ?? ""}><option value="">—</option><option>FTL</option><option>LTL</option></select></FormField>
          <FormField label={tr('Araç tipi', 'Vehicle type', 'Fahrzeugtyp')}><select name="vehicleType" defaultValue={filters.vehicleType ?? ""}><option value="">—</option>
            {vehicleTypeSchema.options.filter(code => code !== 'TRAILER').map(code => <option key={code} value={code}>{term(code)}</option>)}
          </select></FormField>
          <FormField label={tr('Kasa','Body','Aufbau')}><select name="body" defaultValue={filters.body}><BodyOptions/></select></FormField>
          <FormField label="Max. m³"><input type="number" min="0.01" step="any" name="maxVolume" defaultValue={filters.maxVolume}/></FormField>
          <FormField label={tr('Azami palet','Max. pallets','Max. Paletten')}><input type="number" min="1" name="maxPallets" defaultValue={filters.maxPallets}/></FormField>
          <FormField label={tr('Dorse tipi', 'Trailer type', 'Aufliegertyp')}><select name="trailerKind" defaultValue={filters.trailerKind ?? ""}><option value="">—</option>
            {trailerKind.options.map(code => <option key={code} value={code}>{term(code)}</option>)}
          </select></FormField>
        </div>
      </details>
      {invalid && <p role="alert">{tr('Filtreleri kontrol edin. Fiyat aralığı ve fiyat sıralaması için para birimi gerekir.', 'Check filters. Price range and price sorting require a currency.', 'Prüfen Sie die Filter. Preisbereich und Sortierung nach Preis erfordern eine Währung.')}</p>}
      <Button type="submit">{tr('Yükleri filtrele', 'Filter loads', 'Frachten filtern')}</Button>
    </form>
    <OperationResult pending={list.isPending} error={list.error} retry={() => void list.refetch()} empty={list.data?.total === 0} />
    {list.data && <p className="finance-meta load-count" role="status">
      {tr('Sonuçlar', 'Results', 'Ergebnisse')} · {list.data.total.toLocaleString(locale)}
    </p>}
    {list.data && list.data.items.length > 0 && <div className="market-split" data-expanded={!!preview}><div className="private-panel market-results">
      <OperationTable title={queryTitle} items={list.data.items} fields={[
        { id: 'lane', label: tr('Güzergâh', 'Route', 'Strecke'), render: row => <button type="button" className="market-preview-trigger"
          aria-pressed={preview?.id === row.id} onClick={event => {
            if (window.matchMedia('(min-width: 1180px)').matches) {
              closePreview(false);
              setPreviewId(row.id);
              if (event.detail === 0) requestAnimationFrame(() => previewPanel.current?.focus());
            } else {
              setDetailOpener(event.currentTarget);
              setDetailPanel('terms');
              setDetail(row.id);
            }
          }}>
          {stop(row.terms.originCity, row.terms.originCountry)}
          {stop(row.terms.destinationCity, row.terms.destinationCountry)}
        </button> },
        { id: 'load', label: tr('Yük', 'Load', 'Fracht'), render: row => <div className="load-title">
          <button type="button" className="market-row-button" title={row.terms.title} onClick={event => {
            setDetailOpener(event.currentTarget);
            setDetailPanel('terms');
            setDetail(row.id);
          }}>{row.terms.title}</button>
          <MarketRoute context={context} row={row} />
          <small>{row.terms.mode} · {row.terms.weightKg.toLocaleString(locale)} kg</small>
        </div> },
        { id: 'pickup', label: tr('Yükleme', 'Pickup', 'Abholung'), render: row => windowCell(row.terms.pickup) },
        { id: 'delivery', label: tr('Teslimat', 'Delivery', 'Zustellung'), render: row => windowCell(row.terms.delivery) },
        { id: 'company', label: tr('Şirket', 'Company', 'Unternehmen'), render: row => <div className="load-owner">
          <span title={row.owner.name}>{row.owner.name}</span>
          <small data-open={row.status === 'PUBLISHED'}>{status(row.status)}</small>
          {row.myBidStatus && <small>{tr('Teklifim', 'My bid', 'Mein Angebot')} · {status(row.myBidStatus)}</small>}
        </div> },
        { id: 'price', label: tr('Navlun', 'Rate', 'Frachtrate'), render: row => <strong className="market-cell-price">{money(row.terms.price, row.terms.currency)}
          {row.saved && <Bookmark size={14} aria-label={tr('Kaydedildi', 'Saved', 'Gespeichert')} />}</strong> },
      ]} />
      <OperationPager page={page} limit={20} total={list.data.total} change={setPage} />
    </div>
      {preview && <aside ref={previewPanel} tabIndex={-1} className="private-panel market-preview"
        onKeyDown={event => { if (event.key === 'Escape') dismissPreview(); }}
        aria-label={tr('Seçili yük', 'Selected load', 'Ausgewählte Fracht')}>
        <div className="private-section-head"><h2>{tr('Yük detayı', 'Load details', 'Frachtdetails')}</h2>
          <button type="button" aria-label={t.close} onClick={dismissPreview}><X size={18} /></button>
        </div>
        <div key={preview.id} aria-live="polite">
          <p className="load-name">{preview.terms.title}</p>
          <MarketRoute context={context} row={preview} />
          <strong className="load-price">{money(preview.terms.price, preview.terms.currency)}</strong>
          <div className="load-stops">
            {([preview.terms.pickup, preview.terms.delivery] as const).map((slot, index) => <div key={index}>
              <small>{index ? tr('Teslimat', 'Delivery', 'Zustellung') : tr('Yükleme', 'Pickup', 'Abholung')}</small>
              {index ? stop(preview.terms.destinationCity, preview.terms.destinationCountry) : stop(preview.terms.originCity, preview.terms.originCountry)}
              <small>{formatOperationTime(slot.start, locale, timeZone)} – {formatOperationTime(slot.end, locale, timeZone)}</small>
            </div>)}
          </div>
          <Vehicle type={preview.terms.mode + ' · ' + preview.terms.weightKg.toLocaleString(locale) + ' kg'} />
          <dl className="finance-compact">
            <div><dt>{tr('Yük', 'Cargo', 'Fracht')}</dt><dd>{preview.terms.category}</dd></div>
            {preview.terms.shipment&&<div><dt>{tr('Paketler','Packages','Packstücke')}</dt>
              <dd>{preview.terms.shipment.lines.map((l,i)=><span key={i}>{l.quantity} × {l.kg} kg · {l.unit} {l.sizeMm?.join(' × ')} {l.sizeMm?'mm':''} </span>)}
                {preview.terms.shipment.shared?tr('Paylaşılabilir','Shared use','Teilbar'):tr('Özel','Exclusive','Exklusiv')}</dd></div>}
            <div><dt>{tr('Ekipman', 'Equipment', 'Aufbau')}</dt><dd>{[preview.terms.equipment, ...[preview.terms.vehicleType, preview.terms.trailerKind].map(code => code && term(code))].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div><dt>{t.status}</dt><dd>{status(preview.status)}</dd></div>
          </dl>
          <p className="load-company">{preview.owner.name}<small>{preview.owner.verified
            ? <><BadgeCheck size={15} />{tr('Doğrulanmış', 'Verified', 'Verifiziert')}</> : tr('Doğrulanmamış', 'Unverified', 'Nicht verifiziert')}</small></p>
        </div>
        <Button onClick={event => {
          setDetailOpener(event.currentTarget);
          setDetailPanel('terms');
          setDetail(preview.id);
        }}>{tr('Yük ayrıntıları', 'Load details', 'Frachtdetails')}</Button>
      </aside>}
    </div>}
    </>}
    {detail && <ListingDetail key={`${detail}-${detailPanel}`} context={context} id={detail} initialPanel={detailPanel} initialPrefill={detailPrefill} canQuote={canQuote} timeZone={timeZone} returnFocus={detailOpener} close={() => {
      setDetail(undefined);
      setDetailPrefill(undefined);
      requestAnimationFrame(() => detailOpener?.focus({ preventScroll: true }));
    }} />}
    {create && <CreateListing context={context} timeZone={timeZone} freightId={freightId} close={() => setCreate(false)}
      saved={row => { setCreate(false); setDetail(row.id); }} />}
    {templates && <MarketTemplates context={context} timeZone={timeZone} close={() => setTemplates(false)}
      saved={row => { setTemplates(false); setDetail(row.id); }} />}
  </>;
}

function CreateListing({ context, timeZone, freightId, close, saved }: {
  context: OperationContext; timeZone: string; freightId?: string; close: () => void; saved: (row: Listing) => void;
}) {
  const request = useWorkspaceRequest();
  const { t, tr } = useMarketCopy();
  const [id] = useState(() => crypto.randomUUID());
  const carriers = useMarketQuery(context, '/carriers?limit=50', marketCompany.array());
  const freight = useQuery({ queryKey: [...marketKey(context.userId, context.organization.id), 'freight', freightId], enabled: !!freightId,
    queryFn: ({ signal }) => request('/freight-listings/' + freightId, freightSchema, { signal, organizationId: context.organization.id }) });
  const write = useMarketWrite(context, marketListing, saved);
  const title = tr('İlan oluştur', 'Create a listing', 'Inserat erstellen');
  return <Dialog open onOpenChange={open => { if (!open && !write.isPending) close(); }} title={title} drawer visibleTitle
    className="private-workspace private-dialog market-drawer" closeLabel={t.close}>
    <OperationResult pending={!!freightId && freight.isPending} error={freight.error ?? carriers.error}
      retry={() => { void carriers.refetch(); if (freightId) void freight.refetch(); }} />
    {(!freightId || freight.data) && <MarketListingEditor title={tr('İlan şartları', 'Listing terms', 'Inseratbedingungen')} timeZone={timeZone} demo={context.demo}
      recipients={carriers.data ?? []} freight={freight.data} busy={write.isPending} error={write.error}
      save={(terms, recipientId) => write.mutate({ method: 'POST', path: '/listings', body: { id, terms, recipientId, freightId } })} />}
  </Dialog>;
}

function useFreshRoute(row: Listing) {
  const [now, setNow] = useState(() => Date.now());
  const route = row.routeEstimate;
  const expiry = route ? Date.parse(route.validUntil) : 0;
  useEffect(() => {
    if (!expiry || expiry <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, expiry - Date.now())));
    return () => window.clearTimeout(timer);
  }, [expiry, now]);
  return expiry > now ? route : null;
}

function RouteSummary({ row }: { row: Listing }) {
  const { locale, tr } = useMarketCopy();
  const route = useFreshRoute(row);
  if (!route) {
    return <small>{tr('Mesafe ve sürüş süresi bilinmiyor', 'Distance and drive time unavailable', 'Strecke und Fahrzeit unbekannt')}</small>;
  }
  const minutes = route.drivingMinutes;
  const hours = Math.floor(minutes / 60);
  return <small>{tr('Tahmini sürüş', 'Est. drive', 'Geschätzte Fahrt')} · {(route.loadedMeters / 1000).toLocaleString(locale)} km · {' '}
    {hours > 0 && `${hours} ${tr('sa', 'h', 'Std.')} `}{minutes % 60} {tr('dk', 'min', 'Min.')}</small>;
}

function ListingDetail({ context, id, initialPanel = 'terms', initialPrefill, timeZone, canQuote, close, returnFocus }: {
  context: OperationContext; id: string; initialPanel?: 'terms' | 'quote' | 'bids'; initialPrefill?: QuotePrefill; timeZone: string; canQuote: boolean; close: () => void; returnFocus?: HTMLElement | null;
}) {
  const { t, tr, locale, status, money, term, errorText } = useMarketCopy();
  const [panel, setPanel] = useState<'terms' | 'quote' | 'bids' | 'edit'>(initialPanel);
  const [estimate, setEstimate] = useState<{ id: string; version: number }>();
  const [notice, setNotice] = useState('');
  const listing = useMarketQuery(context, '/listings/' + id, marketListing);
  const write = useMarketWrite(context, marketListing, () => setPanel('terms'));
  const save = useMarketWrite(context, marketSave);
  const template = useMarketWrite(context, marketTemplate, row => setNotice(row.name));
  const row = listing.data;
  const writable = context.organization.role !== 'VIEWER';
  const owner = writable && row?.mine;
  const bid = canQuote && writable && !row?.mine && row?.status === 'PUBLISHED';
  const canEdit = owner && row && ['DRAFT', 'PUBLISHED', 'PAUSED'].includes(row.status);
  const date = (value: string) => formatOperationTime(value, locale, timeZone);
  const adjustStatus = (value: z.infer<typeof marketChange>['status']) => row && write.mutate({
    method: 'PATCH', path: '/listings/' + row.id + '/status', body: { version: row.version, status: value },
  });
  const title = row?.terms.title ?? tr('İlan detayı', 'Listing details', 'Inseratdetails');
  return <Dialog open onOpenChange={open => { if (!open && !write.isPending) close(); }} title={title} drawer visibleTitle returnFocus={returnFocus}
    className="private-workspace private-dialog market-drawer" closeLabel={t.close}>
    <OperationResult pending={listing.isPending} error={listing.error} retry={() => void listing.refetch()} />
    {row && <>
      <div className="private-actions market-toolbar">
        <Button className="secondary" aria-pressed={panel === 'terms'} onClick={() => setPanel('terms')}>{tr('İlan', 'Listing', 'Inserat')}</Button>
        <Button className="secondary" aria-pressed={panel === 'bids'} onClick={() => setPanel('bids')}>{tr('Teklifler', 'Bids', 'Angebote')}</Button>
        {bid && <Button className="secondary" aria-pressed={panel === 'quote'} onClick={() => setPanel('quote')}>{tr('Özel CPIE hesabı', 'Private CPIE estimate', 'Private CPIE-Kalkulation')}</Button>}
        {canEdit && <Button className="secondary" aria-pressed={panel === 'edit'} onClick={() => setPanel('edit')}>{t.edit}</Button>}
      </div>
      {panel === 'terms' && <>
          <MarketRoute context={context} row={row} />
        <p className="market-title-lane">{row.terms.originCity} → {row.terms.destinationCity}<br /><RouteSummary row={row} /></p>
        <p>{row.terms.originCountry === row.terms.destinationCountry
          ? tr('Yurt içi', 'Domestic', 'Inland') : tr('Uluslararası', 'International', 'International')}
          {' · '}{row.terms.originCountry} → {row.terms.destinationCountry}
          {row.terms.borderCrossing && <> · {tr('Planlanan sınır geçişi', 'Planned border crossing', 'Geplanter Grenzübergang')} · {row.terms.borderCrossing}</>}
        </p>
        <p>{row.owner.name} · {row.owner.verified ? tr('Doğrulanmış', 'Verified', 'Verifiziert') : tr('Doğrulanmamış', 'Unverified', 'Nicht verifiziert')} · {status(row.status)} · v{row.version}</p>
        <p>{row.terms.description}</p>
        <dl className="finance-compact">
          <div><dt>{tr('Yükleme', 'Pickup', 'Abholung')}</dt><dd>{date(row.terms.pickup.start)} – {date(row.terms.pickup.end)}</dd></div>
          <div><dt>{tr('Teslim', 'Delivery', 'Zustellung')}</dt><dd>{date(row.terms.delivery.start)} – {date(row.terms.delivery.end)}</dd></div>
          <div><dt>{tr('Son teklif zamanı', 'Bid deadline', 'Angebotsfrist')}</dt><dd>{date(row.terms.deadline)} · {timeZone}</dd></div>
          <div><dt>{tr('Yük ve ekipman', 'Cargo and equipment', 'Fracht und Ausrüstung')}</dt><dd>{[
            row.terms.mode, row.terms.category, row.terms.weightKg.toLocaleString(locale) + ' kg',
            row.terms.volumeM3 && row.terms.volumeM3 + ' m³', row.terms.pallets && row.terms.pallets + ' ' + tr('palet', 'pallets', 'Paletten'),
            row.terms.vehicleType && term(row.terms.vehicleType), row.terms.trailerKind && term(row.terms.trailerKind), row.terms.temperatureC !== null && row.terms.temperatureC + ' °C',
            row.terms.adr && 'ADR', row.terms.equipment,
          ].filter(Boolean).join(' · ')}</dd></div>
          <div><dt>{tr('Fiyat ve vade', 'Price and payment', 'Preis und Zahlungsziel')}</dt><dd>{money(row.terms.price, row.terms.currency)} · {term(row.terms.taxBasis)}
            {row.terms.paymentDays !== null && ' · ' + row.terms.paymentDays + ' ' + tr('gün', 'days', 'Tage')}</dd></div>
          {row.terms.conditions && <div><dt>{tr('Şartlar', 'Terms', 'Bedingungen')}</dt><dd>{row.terms.conditions}</dd></div>}
          {row.privateTerms && <div><dt>{tr('Özel bilgiler', 'Private details', 'Private Angaben')}</dt><dd>{Object.values(row.privateTerms).filter(Boolean).join(' · ') || '—'}</dd></div>}
          {row.recipient && <div><dt>{tr('Doğrudan talep', 'Direct request', 'Direktanfrage')}</dt><dd>{row.recipient.name}</dd></div>}
        </dl>
        <div className="private-actions">
          {!row.mine && context.organization.role !== 'VIEWER' && <Button className="secondary" disabled={save.isPending} onClick={() => save.mutate({
            method: 'PATCH', path: '/listings/' + id + '/saved', body: { saved: !row.saved },
          })}>{row.saved ? tr('Kaydı kaldır', 'Remove saved load', 'Aus Gespeichert entfernen') : t.save}</Button>}
          {owner && (row.status === 'DRAFT' || row.status === 'PAUSED') && <Button disabled={write.isPending} onClick={() => adjustStatus('PUBLISHED')}>{tr('Yayımla', 'Publish', 'Veröffentlichen')}</Button>}
          {owner && row.status === 'PUBLISHED' && <Button className="secondary" disabled={write.isPending} onClick={() => adjustStatus('PAUSED')}>{tr('Duraklat', 'Pause', 'Pausieren')}</Button>}
          {canEdit && <Button className="secondary" disabled={write.isPending} onClick={() => adjustStatus('CANCELLED')}>{tr('İlanı iptal et', 'Cancel listing', 'Inserat stornieren')}</Button>}
          {owner && row.status === 'BOOKED' && <Button className="secondary" disabled={write.isPending} onClick={() => adjustStatus('CLOSED')}>{tr('İlanı kapat', 'Close listing', 'Inserat schließen')}</Button>}
        </div>
        {owner && <form className="private-form" onSubmit={event => {
          event.preventDefault();
          const name = formText(new FormData(event.currentTarget), 'template');
          template.mutate({ method: 'POST', path: '/templates', body: { id: crypto.randomUUID(), listingId: id, name } });
        }}>
          <FormField label={tr('Şablon adı', 'Template name', 'Name der Vorlage')}><input name="template" required maxLength={120} /></FormField>
          <Button type="submit" className="secondary" disabled={template.isPending}>{tr('Şablon olarak kaydet', 'Save as template', 'Als Vorlage speichern')}</Button>
        </form>}
        {notice && <p role="status">{t.save} · {notice}</p>}
      </>}
      {panel === 'edit' && canEdit && <MarketListingEditor key={row.version} title={t.edit} timeZone={timeZone}
        initial={{ ...row.terms, ...row.privateTerms }} busy={write.isPending} error={write.error} save={terms => write.mutate({
          method: 'PATCH', path: '/listings/' + row.id, body: { terms, version: row.version },
        })} />}
      {panel === 'quote' && bid && <QuotePanel key={row.version} context={context} row={row} initialPrefill={initialPrefill} estimated={id => setEstimate(id ? { id, version: row.version } : undefined)} />}
      {panel === 'bids' && <MarketBids context={context} timeZone={timeZone} listing={row}
        estimateId={estimate?.version === row.version ? estimate.id : undefined} canBid={bid} />}
      {(write.error ?? save.error ?? template.error) && panel !== 'edit' && <p role="alert">{errorText(write.error ?? save.error ?? template.error)}</p>}
    </>}
  </Dialog>;
}

function QuotePanel({ context, row, initialPrefill, estimated }: { context: OperationContext; row: Listing; initialPrefill?: QuotePrefill; estimated: (id?: string) => void }) {
  const request = useWorkspaceRequest();
  const { tr } = useMarketCopy();
  const organizationId = context.organization.id;
  const key = marketKey(context.userId, organizationId);
  const vehicles = useQuery({ queryKey: [...key, 'quote-vehicles'], queryFn: ({ signal }) =>
    request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId }) });
  const drivers = useQuery({ queryKey: [...key, 'quote-drivers'], queryFn: ({ signal }) =>
    request('/drivers?limit=50', driverPageSchema, { signal, organizationId }) });
  const route = useFreshRoute(row);
  const useRoute = route && !initialPrefill?.loadedKm;
  const profiles = useQuery({ queryKey: [...key, 'quote-profiles'], queryFn: ({ signal }) =>
    request('/finance/cost-profiles', profileView.array(), { signal, organizationId }) });
  return <>
    <p>{tr('Maliyet, marj ve veri kaynakları şirketinize özeldir.', 'Cost, margin and data sources are private to your company.', 'Kosten, Marge und Datenquellen bleiben in Ihrem Unternehmen.')}</p>
    <OperationResult pending={vehicles.isPending || profiles.isPending} error={vehicles.error ?? profiles.error}
      retry={() => { void vehicles.refetch(); void profiles.refetch(); }} />
    <RouteSummary row={row} />
    {useRoute && <p>{tr('Süre yalnızca yüklü yol içindir. Boş sürüşü toplam süreye ekleyin.',
      'Drive time covers the loaded leg only. Include empty driving in the total.',
      'Die Fahrzeit gilt für die Lastfahrt. Leerfahrtzeit zur Gesamtzeit addieren.')}</p>}
    {drivers.error && <OperationResult pending={false} error={drivers.error} retry={() => void drivers.refetch()} />}
    {vehicles.data && profiles.data && <FinanceCalculator organizationId={organizationId}
      routeControl={(apply, vehicleId, trailerId) => <MarketRoute context={context} row={row}
        apply={apply} vehicleId={vehicleId} trailerId={trailerId} />} queryKey={key} vehicles={vehicles.data.items}
      drivers={drivers.data?.items ?? []} profiles={profiles.data} compare={false} demo={context.demo}
      initialInputs={useRoute ? { ...initialPrefill, loadedKm: String(route.loadedMeters / 1000),
        driveHours: (route.drivingMinutes / 60).toFixed(6) } : initialPrefill} market={{ id: row.id, version: row.version, terms: row.terms, estimated }} />}
  </>;
}

function MarketTemplates({ context, timeZone, close, saved }: {
  context: OperationContext; timeZone: string; close: () => void; saved: (row: Listing) => void;
}) {
  const { tr, t, errorText } = useMarketCopy();
  const [id] = useState(() => crypto.randomUUID());
  const list = useMarketQuery(context, '/templates?limit=50', marketTemplate.array());
  const write = useMarketWrite(context, marketListing, saved);
  const fields = [
    ['pickupStart', tr('Yükleme başlangıcı', 'Pickup from', 'Abholung ab')],
    ['pickupEnd', tr('Yükleme bitişi', 'Pickup until', 'Abholung bis')],
    ['deliveryStart', tr('Teslim başlangıcı', 'Delivery from', 'Zustellung ab')],
    ['deliveryEnd', tr('Teslim bitişi', 'Delivery until', 'Zustellung bis')],
    ['deadline', tr('Son teklif zamanı', 'Bid deadline', 'Angebotsfrist')],
  ];
  return <Dialog open onOpenChange={open => { if (!open && !write.isPending) close(); }} title={tr('Şablonlar', 'Templates', 'Vorlagen')} drawer visibleTitle
    className="private-workspace private-dialog market-drawer" closeLabel={t.close}>
    <OperationResult pending={list.isPending} error={list.error} retry={() => void list.refetch()} empty={list.data?.length === 0} />
    {!!list.data?.length && <form className="private-form" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const instant = (name: string) => organizationInstant(formText(form, name), timeZone);
      write.mutate({ method: 'POST', path: '/templates/' + formText(form, 'template') + '/drafts', body: {
        id, pickup: { start: instant('pickupStart'), end: instant('pickupEnd') },
        delivery: { start: instant('deliveryStart'), end: instant('deliveryEnd') }, deadline: instant('deadline'),
      } });
    }}>
      <p>{timeZone}</p>
      <FormField label={tr('Şablon', 'Template', 'Vorlage')}><select name="template" required>
        {list.data.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></FormField>
      <div className="finance-fields">{fields.map(([name, label]) => <FormField key={name} label={label}>
        <input name={name} type="datetime-local" required />
      </FormField>)}</div>
      {write.error && <p role="alert">{errorText(write.error)}</p>}
      <Button type="submit" disabled={write.isPending}>{tr('Taslak oluştur', 'Create draft', 'Entwurf erstellen')}</Button>
    </form>}
  </Dialog>;
}

function BookingFeedback({ context, row }: { context: OperationContext; row: z.infer<typeof marketBooking> }) {
  const { tr, errorText } = useMarketCopy();
  const write = useMarketWrite(context, marketBooking);
  if (!row.feedback) return null;
  const { sent, received } = row.feedback;
  const partner = row.carrier.id === context.organization.id ? row.shipper : row.carrier;
  return <section className="market-job-section">
    <h3>{tr('Taşıma değerlendirmesi', 'Transport feedback', 'Transportbewertung')} · {partner.name}</h3>
    {received && <p>{tr('Aldığınız puan', 'Received rating', 'Erhaltene Bewertung')} · {received.score}/5{received.comment && ' · ' + received.comment}</p>}
    {sent && <p role="status">{tr('Verdiğiniz puan', 'Your rating', 'Ihre Bewertung')} · {sent.score}/5{sent.comment && ' · ' + sent.comment}</p>}
    {!sent && ['OWNER', 'ADMIN'].includes(context.organization.role) && <form onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      write.mutate({ method: 'POST', path: '/bookings/' + row.id + '/feedback',
        body: { score: Number(fields.get('score')), comment: String(fields.get('comment')).trim() || null } });
    }}>
      <FormField label={tr('Puan', 'Rating', 'Bewertung')}><select required name="score" defaultValue="">
        <option value="">—</option>
        {[1, 2, 3, 4, 5].map(score => <option key={score} value={score}>{score}/5</option>)}
      </select></FormField>
      <FormField label={tr('Yorum (isteğe bağlı)', 'Comment (optional)', 'Kommentar (optional)')}>
        <textarea name="comment" maxLength={500} />
      </FormField>
      <p>{tr('Karşı şirket yorumunuzu görebilir. Gönderimden sonra değiştiremezsiniz.',
        'The other company can see your comment. You cannot edit it after sending.',
        'Die andere Firma kann Ihren Kommentar sehen. Nach dem Senden ist keine Änderung möglich.')}</p>
      {write.error && <p role="alert">{errorText(write.error)}</p>}
      <Button type="submit" disabled={write.isPending}>{tr('Değerlendirmeyi gönder', 'Send feedback', 'Bewertung senden')}</Button>
    </form>}
  </section>;
}

function CarrierPerformance({ context }: { context: OperationContext }) {
  const { tr, locale } = useMarketCopy();
  const [open, setOpen] = useState(false);
  const report = useMarketQuery(context, '/bookings/performance', carrierPerformance, open);
  const stats = report.data;
  return <details className="private-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{tr('Taşıyıcı performansımız', 'Our carrier performance', 'Unsere Transportleistung')}</summary>
    {open && <OperationResult pending={report.isPending} error={report.error} retry={() => void report.refetch()} />}
    {stats && <>
      <p>{tr('Son 50 onaylı iş içindeki kayıt sayısı', 'Bookings among the last 50 confirmations', 'Buchungen unter den letzten 50 Bestätigungen')} · {stats.bookings}</p>
      <dl className="finance-compact">
        <div><dt>{tr('Zamanında', 'On time', 'Pünktlich')}</dt><dd>{stats.onTime}</dd></div>
        <div><dt>{tr('Geç teslim', 'Late deliveries', 'Verspätete Lieferungen')}</dt><dd>{stats.late}</dd></div>
        <div><dt>{tr('İptal', 'Cancelled', 'Storniert')}</dt><dd>{stats.cancelled}</dd></div>
        <div><dt>{tr('Ortalama puan', 'Average rating', 'Durchschnittliche Bewertung')} ({stats.ratings})</dt>
          <dd>{stats.average?.toLocaleString(locale, { maximumFractionDigits: 2 }) ?? '—'}</dd></div>
        <div><dt>{tr('Güvenilirlik', 'Reliability', 'Zuverlässigkeit')}</dt><dd>{stats.score === null ? '—' : stats.score + '/100'}</dd></div>
      </dl>
      <p>{tr('Teslim ve iptaller içinde söz verilen saatte veya öncesinde teslim oranı ile 5 üzerinden alınan puanların ortalaması eşit ağırlıktadır. Puan yoksa skor hesaplanmaz.',
        'On-time deliveries as a share of deliveries and cancellations and average ratings out of five carry equal weight. No score without ratings.',
        'Der Anteil pünktlicher Lieferungen an Lieferungen und Stornierungen und die Durchschnittsbewertung von fünf Punkten zählen gleich viel. Kein Wert ohne Bewertung.')}</p>
    </>}
  </details>;
}

function MarketJobs({ context, timeZone, planTrip, reference, canQuote }: {
  canQuote: boolean;
  context: OperationContext; timeZone: string; planTrip: (record: BookingTrip) => void; reference?: string;
}) {
  const { tr, t, money, term, locale, status, errorText } = useMarketCopy();
  const [selected, setSelected] = useState(reference);
  const [page, setPage] = useState(1);
  const path = '/bookings/history?limit=50&page=' + page + (selected ? '&reference=' + encodeURIComponent(selected) : '');
  const history = useMarketQuery(context, path, marketBookingPage, true, true);
  const current = useMarketQuery(context, '/bookings?limit=50', marketBooking.array(), page > 1, true);
  const plannerJobs = page === 1 ? history.data?.items : current.data;
  const write = useMarketWrite(context, marketBooking);
  const row = history.data?.items.find(item => item.id === selected) ?? history.data?.focus;
  const threads = useMarketQuery(context, '/conversations?limit=50', marketConversation.array(), Boolean(row && context.demo));
  const threadId = context.demo ? threads.data?.find(item => item.listingId === row?.listingId)?.id : row?.bidId;
  const date = (value: string) => formatOperationTime(value, locale, timeZone);
  return <>
    <OperationResult pending={history.isPending} error={history.error} retry={() => void history.refetch()} empty={history.data?.items.length === 0} />
    {canQuote && !context.demo && <CarrierPerformance context={context} />}
    {['OWNER','ADMIN'].includes(context.organization.role)&&plannerJobs?.some(j=>j.carrier.id===context.organization.id)&&
      <ManifestPlanner context={context} bookings={plannerJobs} timeZone={timeZone}/>}
    {!!history.data?.items.length && <div className="private-panel market-results"><OperationTable title={tr('Taşıma işleri', 'Transport jobs', 'Transportaufträge')}
      items={history.data.items} fields={[
        { id: 'job', label: tr('Yük', 'Load', 'Fracht'), render: item => <Button className="secondary" onClick={() => setSelected(item.id)}>{item.listing.title}</Button> },
        { id: 'company', label: tr('Taraflar', 'Parties', 'Beteiligte'), render: item => <span>{item.shipper.name} → {item.carrier.name}</span> },
        { id: 'price', label: tr('Navlun', 'Freight rate', 'Frachtrate'), render: item => <strong className="market-cell-price">{money(item.terms.price, item.terms.currency)} · {term(item.terms.taxBasis)}</strong> },
        { id: 'status', label: t.status, render: item => <span>{status(item.status)}{item.transportStatus && ' · ' + status(item.transportStatus)}</span> },
      ]} /></div>}
    {(page > 1 || history.data?.hasMore) && (
      <nav aria-label={tr('Taşıma geçmişi', 'Transport history', 'Transporthistorie')} className="flex items-center gap-2">
        <Button type="button" className="secondary" disabled={page === 1} onClick={() => { setSelected(undefined); setPage(page - 1); }}>
          {tr('Daha yeni', 'Newer', 'Neuere')}
        </Button>
        <span aria-live="polite">{page}</span>
        <Button type="button" className="secondary" disabled={!history.data?.hasMore || page >= 9999} onClick={() => { setSelected(undefined); setPage(page + 1); }}>
          {tr('Daha eski', 'Older', 'Ältere')}
        </Button>
      </nav>
    )}
    {row && <Dialog open onOpenChange={open => { if (!open && !write.isPending) setSelected(undefined); }} title={row.listing.title} drawer visibleTitle
      className="private-workspace private-dialog market-drawer" closeLabel={t.close}>
      <div className="market-job-section">
        <h3>{tr('Taşıma özeti', 'Transport summary', 'Transportübersicht')}</h3>
        <p>{row.listing.originCity} → {row.listing.destinationCity} · {status(row.status)}</p>
        <dl className="finance-compact">
        <div><dt>{tr('Taraflar', 'Parties', 'Beteiligte')}</dt><dd>{row.shipper.name} → {row.carrier.name}</dd></div>
        <div><dt>{tr('Anlaşılan navlun', 'Agreed freight rate', 'Vereinbarte Frachtrate')}</dt><dd>{money(row.terms.price, row.terms.currency)} · {term(row.terms.taxBasis)}</dd></div>
        <div><dt>{tr('Vade (gün)', 'Payment terms (days)', 'Zahlungsziel (Tage)')}</dt><dd>{row.terms.paymentDays ?? '—'}</dd></div>
        {row.terms.conditions && <div><dt>{tr('Ticari şartlar', 'Commercial terms', 'Geschäftsbedingungen')}</dt><dd>{row.terms.conditions}</dd></div>}
        <div><dt>{tr('Yükleme ve teslim', 'Pickup and delivery', 'Abholung und Zustellung')}</dt><dd>{date(row.terms.pickupAt)} → {date(row.terms.deliveryAt)} · {timeZone}</dd></div>
        {row.transportStatus && <div><dt>{tr('Sefer durumu', 'Trip status', 'Fahrtstatus')}</dt><dd>{status(row.transportStatus)}</dd></div>}
        {row.redirect&&<p>{tr('Yeni teslimat adresi','New delivery address','Neue Lieferadresse')} · {row.redirect.addressLine}, {row.redirect.city}, {row.redirect.country}</p>}
        {row.rescheduledAt&&<p>{tr('Yeni deneme','Next attempt','Neuer Versuch')} · {date(row.rescheduledAt)}</p>}
        {row.handlingHistory?.map((e,i)=><div key={i}>
          <dt>{date(e.at)} · {e.pickup?tr('Alım','Pickup','Abholung'):tr('Teslim','Delivery','Zustellung')}</dt>
          <dd>
            <strong>{{OK:tr('Tamamlandı','Completed','Erledigt'),PARTIAL:tr('Kısmi','Partial','Teilweise'),
              MISSING:tr('Eksik','Missing','Fehlmenge'),DAMAGED:tr('Hasarlı','Damaged','Beschädigt'),
              REFUSED:tr('Reddedildi','Refused','Verweigert')}[e.outcome]} {e.proof?' · ePOD':''}</strong>
            {e.quantities.map((q,index)=><div key={index}>#{index+1} · {tr('İşlenen','Processed','Bearbeitet')} {q}
              {e.remaining && <> · {tr('Kalan','Remaining','Offen')} {e.remaining[index]}</>}
              {e.damaged && <> · {tr('Hasarlı','Damaged','Beschädigt')} {e.damaged[index]}</>}
              {e.missing && <> · {tr('Eksik','Missing','Fehlmenge')} {e.missing[index]}</>}
            </div>)}
          </dd>
        </div>)}
        {row.privateTerms && <div><dt>{tr('Adres ve irtibat', 'Address and contact', 'Adresse und Kontakt')}</dt><dd>{
          [row.privateTerms.originAddress, row.privateTerms.destinationAddress, row.privateTerms.contact].filter(Boolean).join(' · ') || '—'}</dd></div>}
        </dl>
      </div>
      <BookingFeedback key={row.id} row={row} context={context} />
      <div className="market-job-section">
        <h3>{tr('Onay geçmişi', 'Confirmation history', 'Bestätigungsverlauf')}</h3>
        <dl className="finance-compact">
          <div><dt>{tr('Seçilen teklif sürümü', 'Selected bid revision', 'Gewählte Angebotsversion')}</dt><dd>v{row.bidVersion}</dd></div>
          <div><dt>{tr('Seçim zamanı', 'Selected on', 'Ausgewählt am')}</dt><dd>{date(row.selectedAt)}</dd></div>
          {row.confirmedAt && <div><dt>{tr('Onay zamanı', 'Confirmed on', 'Bestätigt am')}</dt><dd>{date(row.confirmedAt)}</dd></div>}
          {row.status === 'PENDING' && <div><dt>{tr('Onay süresi', 'Confirmation deadline', 'Bestätigungsfrist')}</dt><dd>{date(row.expiresAt)}</dd></div>}
        </dl>
      </div>
      {threadId && <Link className="market-resource-link" href={marketHref(context, 'marketMessages', threadId)}>
        {tr('İlgili konuşma', 'Related conversation', 'Zugehörige Unterhaltung')}
      </Link>}
      {row.carrier.id === context.organization.id && row.status === 'PENDING' && ['OWNER', 'ADMIN'].includes(context.organization.role) &&
        <div className="private-actions">{[true, false].map(confirm => <Button key={String(confirm)} disabled={write.isPending} className={confirm ? '' : 'secondary'}
          onClick={() => write.mutate({ method: 'PATCH', path: '/bookings/' + row.id + '/confirm', body: { version: row.bidVersion, confirm } })}>
          {confirm ? tr('Şartları onayla', 'Confirm terms', 'Bedingungen bestätigen') : tr('Reddet', 'Reject', 'Ablehnen')}
        </Button>)}</div>}
      {row.freightId && !row.listing.shipment?.shared && !row.transportStatus && context.organization.role !== 'VIEWER' && <Button onClick={() => {
        if (row.freightId) planTrip({ freightId: row.freightId, pickupAt: row.terms.pickupAt, deliveryAt: row.terms.deliveryAt, title: row.listing.title });
      }}>{tr('Sefer planla', 'Plan trip', 'Fahrt planen')}</Button>}
      {write.error && <p role="alert">{errorText(write.error)}</p>}
    </Dialog>}
  </>;
}

function MarketMessages({ context, timeZone, reference }: { context: OperationContext; timeZone: string; reference?: string }) {
  const { tr, locale, errorText } = useMarketCopy();
  const [selected, setSelected] = useState(reference);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const groups = useMarketQuery(context, '/conversations?limit=50', marketConversation.array(), true, true);
  const messages = useMarketQuery(context, '/conversations/' + selected + '/messages?limit=50', marketMessage.array(), !!selected, true);
  const send = useMarketWrite(context, marketMessage, () => setText(''));
  const mark = useMarketWrite(context, marketAck);
  const row = groups.data?.find(item => item.id === selected);
  const heading = useRef<HTMLHeadingElement>(null);
  const listSelection = useRef<HTMLButtonElement>(null);
  return <>
    <OperationResult pending={groups.isPending} error={groups.error} retry={() => void groups.refetch()} empty={groups.data?.length === 0} />
    {!!groups.data?.length && <div className="market-messages" data-thread-open={Boolean(row)}>
      <ul className="market-inbox private-panel" aria-label={tr('Konuşmalar', 'Conversations', 'Unterhaltungen')}>{groups.data.map(item => <li key={item.id}>
        <Button className="secondary" aria-pressed={selected === item.id} ref={selected === item.id ? listSelection : undefined}
          onClick={() => { setSelected(item.id); setText(''); setInvalid(false); send.reset(); requestAnimationFrame(() => heading.current?.focus()); }}>
          <strong>{item.listingTitle}</strong><span>{item.participant.name}{item.unread > 0 && ' · ' + item.unread}</span>
        </Button>
      </li>)}</ul>
      {row && <section className="private-panel market-thread" aria-label={row.listingTitle}>
        <Button className="secondary market-back" onClick={() => {
          const previous = listSelection.current;
          setSelected(undefined);
          requestAnimationFrame(() => previous?.focus());
        }}>{tr('Konuşmalara dön', 'Back to conversations', 'Zurück zu Unterhaltungen')}</Button>
        <h2 ref={heading} tabIndex={-1}>{row.participant.name}</h2>
        <p className="finance-meta">{row.listingTitle}</p>
        <OperationResult pending={messages.isPending} error={messages.error} retry={() => void messages.refetch()} empty={messages.data?.length === 0} />
        {messages.data && <ol className="market-message-list">{[...messages.data].reverse().map(item => <li key={item.id} data-mine={item.mine}>
          <small>{item.mine ? tr('Siz', 'You', 'Sie') : row.participant.name}</small>
          <p>{item.body}</p><time dateTime={item.createdAt}>{formatOperationTime(item.createdAt, locale, timeZone)}</time>
        </li>)}</ol>}
        {row.unread > 0 && <Button className="secondary" disabled={mark.isPending} onClick={() => mark.mutate({
          method: 'PATCH', path: '/conversations/' + row.id + '/read', body: { read: true },
        })}>{tr('Okundu olarak işaretle', 'Mark as read', 'Als gelesen markieren')}</Button>}
        {context.organization.role !== 'VIEWER' && <form className="private-form" onSubmit={event => {
          event.preventDefault();
          const body = marketMessageInput.safeParse({ id: crypto.randomUUID(), body: text });
          setInvalid(!body.success);
          if (body.success) send.mutate({ method: 'POST', path: '/conversations/' + row.id + '/messages', body: body.data });
        }}>
          <FormField label={tr('Mesaj', 'Message', 'Nachricht')}><textarea value={text} onChange={event => setText(event.target.value)} maxLength={2000} required rows={3} /></FormField>
          {invalid && <p role="alert">{tr('Mesajı düz metin olarak girin.', 'Enter a plain text message.', 'Geben Sie eine Klartextnachricht ein.')}</p>}
          <Button type="submit" disabled={send.isPending}>{tr('Gönder', 'Send', 'Senden')}</Button>
        </form>}
        {(send.error ?? mark.error) && <p role="alert">{errorText(send.error ?? mark.error)}</p>}
      </section>}
    </div>}
  </>;
}

function MarketNotices({ context, timeZone }: { context: OperationContext; timeZone: string }) {
  const { tr, locale, errorText } = useMarketCopy();
  const list = useMarketQuery(context, '/notifications?limit=50', marketNotice.array(), true, true);
  const mark = useMarketWrite(context, marketAck);
  const kinds: Record<string, string> = {
    MESSAGE_RECEIVED: tr('Yeni mesaj', 'New message', 'Neue Nachricht'),
    BID_SUBMITTED: tr('Yeni teklif', 'New bid', 'Neues Angebot'),
    BID_COUNTERED: tr('Karşı teklif', 'Counteroffer', 'Gegenangebot'),
    BID_REVISED: tr('Teklif revize edildi', 'Bid revised', 'Angebot überarbeitet'),
    BID_ACCEPTED: tr('Teklif kabul edildi', 'Bid accepted', 'Angebot angenommen'),
    BID_WITHDRAWN: tr('Teklif geri çekildi', 'Bid withdrawn', 'Angebot zurückgezogen'),
    BID_REJECTED: tr('Teklif reddedildi', 'Bid rejected', 'Angebot abgelehnt'),
    BID_EXPIRED: tr('Teklifin süresi doldu', 'Bid expired', 'Angebot abgelaufen'),
    BID_STALE: tr('İlan şartları değişti', 'Listing terms changed', 'Inseratbedingungen geändert'),
    BOOKING_REQUEST: tr('Rezervasyon onay bekliyor', 'Booking awaits confirmation', 'Buchung wartet auf Bestätigung'),
    BOOKING_CONFIRMED: tr('Rezervasyon kesinleşti', 'Booking confirmed', 'Buchung bestätigt'),
    BOOKING_REJECTED: tr('Rezervasyon reddedildi', 'Booking rejected', 'Buchung abgelehnt'),
    BOOKING_EXPIRED: tr('Rezervasyonun süresi doldu', 'Booking expired', 'Buchung abgelaufen'),
    REQUEST_RECEIVED: tr('Doğrudan talep', 'Direct request', 'Direktanfrage'),
    TRANSPORT_STATUS: tr('Sefer durumu güncellendi', 'Trip status updated', 'Fahrtstatus aktualisiert'),
  };
  return <>
    <OperationResult pending={list.isPending} error={list.error} retry={() => void list.refetch()} empty={list.data?.length === 0} />
    {!!list.data?.length && <ul className="private-panel market-notices">{list.data.map(row => <li key={row.id}>
      <div><strong>{kinds[row.kind] ?? tr('Pazaryeri güncellemesi', 'Marketplace update', 'Marktplatzaktualisierung')}</strong>
        <time dateTime={row.createdAt}>{formatOperationTime(row.createdAt, locale, timeZone)} · {timeZone}</time>
        {noticeTarget(row.kind) && <Link href={marketHref(context, noticeTarget(row.kind)!, row.resourceId)}>
          {tr('İlgili kaydı aç', 'Open related record', 'Zugehörigen Eintrag öffnen')}
        </Link>}
      </div>
      {row.readAt ? <span>{tr('Okundu', 'Read', 'Gelesen')}</span> : <Button className="secondary" disabled={mark.isPending} onClick={() => mark.mutate({
        method: 'PATCH', path: '/notifications/' + row.id + '/read', body: { read: true },
      })}>{tr('Okundu olarak işaretle', 'Mark as read', 'Als gelesen markieren')}</Button>}
    </li>)}</ul>}
    {mark.error && <p role="alert">{errorText(mark.error)}</p>}
  </>;
}

function noticeTarget(kind: string): MarketView | undefined {
  if (kind.startsWith('BID_')) return 'marketBids';
  if (kind.startsWith('BOOKING_')) return 'marketJobs';
  if (kind === 'MESSAGE_RECEIVED') return 'marketMessages';
  if (kind === 'REQUEST_RECEIVED') return 'market';
}

function marketHref(context: OperationContext, view: MarketView, reference: string) {
  if (context.demo) {
    const route = { market: 'marketplace', marketListings: 'listings', marketBids: 'bids',
      marketJobs: 'jobs', marketMessages: 'messages', marketNotices: 'notifications' }[view];
    return '/app/' + route + '?' + new URLSearchParams({ noticeRef: reference });
  }
  return '/private-workspace?' + new URLSearchParams({ view, organization: context.organization.id, noticeRef: reference });
}
