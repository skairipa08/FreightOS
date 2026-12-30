import { useState, type FormEvent } from 'react';
import { marketBid, marketBidTerms, marketBooking, marketListing, type MarketBidTerms } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useMarketQuery, useMarketWrite, type Listing } from './marketplace-api';
import { useMarketCopy } from './marketplace-copy';
import { formatOperationTime, organizationInstant, organizationLocalTime } from './operations-time';
import { formNumber, formText, OperationResult, OperationTable, type OperationContext } from './operations-ui';

type Bid = z.infer<typeof marketBid>;
const active = ['SUBMITTED', 'COUNTERED', 'REVISED', 'ACCEPTED'];

export function MarketBids({ context, listing, timeZone, estimateId, canBid, reference }: {
  context: OperationContext; listing?: Listing; timeZone: string; estimateId?: string; canBid?: boolean; reference?: string;
}) {
  const { tr, t, status, money, term, locale } = useMarketCopy();
  const [selected, setSelected] = useState(reference);
  const [newBid, setNewBid] = useState(false);
  const [compare, setCompare] = useState(false);
  const [page, setPage] = useState(1);
  const limit = 20;
  const path = (listing ? '/listings/' + listing.id + '/bids' : '/bids') + '?limit=' + limit + '&page=' + page;
  const list = useMarketQuery(context, path, marketBid.array());
  const chosen = list.data?.find(row => row.id === selected);
  const label = listing?.mine ? tr('Gelen teklifler', 'Incoming bids', 'Eingegangene Angebote') : tr('Teklifler', 'Bids', 'Angebote');
  const date = (value: string) => formatOperationTime(value, locale, timeZone);
  function fits(row: Bid) {
    if (!listing || row.listingVersion !== listing.version) return tr('Sürümü kontrol edin', 'Check revision', 'Version prüfen');
    const terms = listing.terms;
    const within = (at: string, window: typeof terms.pickup) =>
      Date.parse(window.start) <= Date.parse(at) && Date.parse(at) <= Date.parse(window.end);
    return within(row.terms.pickupAt, terms.pickup) && within(row.terms.deliveryAt, terms.delivery)
      && (!terms.vehicleType || terms.vehicleType === row.terms.vehicleType)
      && (!terms.trailerKind || terms.trailerKind === row.terms.trailerKind)
      ? tr('Uyumlu', 'Matches', 'Passend') : tr('Uyumsuz', 'Mismatch', 'Unpassend');
  }
  return <section className="market-area" aria-label={label}>
    {listing && <h3>{label}</h3>}
    <OperationResult pending={list.isPending} error={list.error} retry={() => void list.refetch()} empty={list.data?.length === 0} />
    {listing && canBid && list.data?.length === 0 && <Button onClick={() => setNewBid(value => !value)} aria-pressed={newBid}>
      {tr('Teklif ver', 'Place bid', 'Angebot abgeben')}
    </Button>}
    {newBid && listing && <BidForm key={listing.version} context={context} listing={listing} timeZone={timeZone}
      estimateId={estimateId} complete={row => { setSelected(row.id); setNewBid(false); }} />}
    {!!list.data?.length && <>
      {listing?.mine && <Button className="secondary" aria-pressed={compare} disabled={list.data.length < 2} onClick={() => setCompare(value => !value)}>
        {tr('Teklifleri karşılaştır', 'Compare bids', 'Angebote vergleichen')}
      </Button>}
      <div className="private-panel market-results"><OperationTable title={label} items={list.data} fields={[
        { id: 'bid', label: tr('Teklif', 'Bid', 'Angebot'), render: row => <Button className="secondary" onClick={() => setSelected(row.id)}>
          {listing ? row.carrier.name : row.listingTitle}
        </Button> },
        { id: 'price', label: tr('Fiyat', 'Price', 'Preis'), render: row => <span>
          <strong className="market-cell-price">{money(row.terms.price, row.terms.currency)}</strong><small>{term(row.terms.taxBasis)}</small></span> },
        { id: 'pickup', label: tr('Yükleme', 'Pickup', 'Abholung'), render: row => <time dateTime={row.terms.pickupAt}>{date(row.terms.pickupAt)}</time> },
        ...(compare ? [
          { id: 'fit', label: tr('Saat ve araç', 'Times and vehicle', 'Zeiten und Fahrzeug'), render: fits },
          { id: 'rating', label: tr('Verdiğimiz puan', 'Our ratings', 'Unsere Bewertungen'), render: (row: Bid) =>
            row.priorRating ? row.priorRating.average.toLocaleString(locale, { maximumFractionDigits: 2 }) + '/5 (' + row.priorRating.count + ')'
              : tr('Puan yok', 'Unrated', 'Keine Bewertung') },
          { id: 'delivery', label: tr('Teslim', 'Delivery', 'Zustellung'), render: (row: Bid) => <time dateTime={row.terms.deliveryAt}>{date(row.terms.deliveryAt)}</time> },
          { id: 'payment', label: tr('Vade (gün)', 'Payment days', 'Zahlungsziel (Tage)'), render: (row: Bid) => row.terms.paymentDays ?? '—' },
          { id: 'company', label: tr('Doğrulama', 'Verification', 'Verifizierung'), render: (row: Bid) => row.carrier.verified
            ? tr('Doğrulandı', 'Verified', 'Verifiziert') : tr('Doğrulanmadı', 'Unverified', 'Nicht verifiziert') },
        ] : []),
        { id: 'status', label: t.status, render: row => <span>{status(row.status)} · v{row.version}</span> },
      ]} /></div>
    </>}
    {(page > 1 || list.data?.length === limit) && <div className="private-actions private-pagination">
      <Button className="secondary" disabled={page === 1} onClick={() => { setPage(page - 1); setSelected(undefined); }}>{t.previous}</Button>
      <Button className="secondary" disabled={list.data?.length !== limit} onClick={() => { setPage(page + 1); setSelected(undefined); }}>{t.next}</Button>
    </div>}
    {chosen && <BidDetail key={chosen.id} context={context} row={chosen} supplied={listing} timeZone={timeZone}
      estimateId={estimateId} close={() => setSelected(undefined)} />}
  </section>;
}

function BidSummary({ row, timeZone }: { row: Bid; timeZone: string }) {
  const { tr, money, term, status, locale } = useMarketCopy();
  const date = (value: string) => formatOperationTime(value, locale, timeZone);
  const terms = row.terms;
  return <dl className="finance-compact">
    <div><dt>{tr('Fiyat', 'Price', 'Preis')}</dt><dd><strong>{money(terms.price, terms.currency)} · {term(terms.taxBasis)}</strong></dd></div>
    <div><dt>{tr('Yükleme ve teslim', 'Pickup and delivery', 'Abholung und Zustellung')}</dt><dd>{date(terms.pickupAt)} → {date(terms.deliveryAt)}</dd></div>
    <div><dt>{tr('Geçerlilik', 'Validity', 'Gültigkeit')}</dt><dd>{date(terms.validUntil)} · {timeZone}</dd></div>
    <div><dt>{tr('Araç ve dorse', 'Vehicle and trailer', 'Fahrzeug und Auflieger')}</dt><dd>{[terms.vehicleType, terms.trailerKind].flatMap(code => code ? [term(code)] : []).join(' · ') || '—'}</dd></div>
    <div><dt>{tr('Vade (gün)', 'Payment terms (days)', 'Zahlungsziel (Tage)')}</dt><dd>{terms.paymentDays ?? '—'}</dd></div>
    {terms.conditions && <div><dt>{tr('Şartlar', 'Terms', 'Bedingungen')}</dt><dd>{terms.conditions}</dd></div>}
    {terms.note && <div><dt>{tr('Teklif notu', 'Bid note', 'Angebotsnotiz')}</dt><dd>{terms.note}</dd></div>}
    <div><dt>{tr('Sürüm ve durum', 'Revision and status', 'Version und Status')}</dt><dd>v{row.version} · {status(row.status)}</dd></div>
    <div><dt>{tr('Şirket doğrulaması', 'Company verification', 'Unternehmensprüfung')}</dt>
      <dd>{row.carrier.verified ? tr('Doğrulanmış', 'Verified', 'Verifiziert') : tr('Doğrulanmamış', 'Unverified', 'Nicht verifiziert')}</dd></div>
  </dl>;
}

function BidDetail({ context, row, supplied, timeZone, estimateId, close }: {
  context: OperationContext; row: Bid; supplied?: Listing; timeZone: string; estimateId?: string; close: () => void;
}) {
  const { tr, t, locale, money, term, errorText } = useMarketCopy();
  const [revision, setRevision] = useState(false);
  const [review, setReview] = useState(false);
  const [reservationId] = useState(() => crypto.randomUUID());
  const listing = useMarketQuery(context, '/listings/' + row.listingId, marketListing, !supplied);
  const full = supplied ?? listing.data;
  const writable = context.organization.role !== 'VIEWER';
  const seller = !row.mine;
  const open = full?.status === 'PUBLISHED';
  const valid = row.listingVersion === full?.version && active.includes(row.status);
  const mayRevise = writable && open && (seller ? valid && row.authorParty === 'CARRIER' : !['SELECTED', 'REJECTED'].includes(row.status));
  const maySelect = seller && open && valid && ['OWNER', 'ADMIN'].includes(context.organization.role)
    && (row.authorParty === 'CARRIER' || row.status === 'ACCEPTED');
  const update = useMarketWrite(context, marketBid);
  const reserve = useMarketWrite(context, marketBooking, () => setReview(false));
  return <section className="private-panel market-bid-detail" aria-label={row.listingTitle}>
    <div className="private-actions"><h3>{row.listingTitle} · {row.carrier.name}</h3><Button className="secondary" onClick={close}>{t.close}</Button></div>
    <BidSummary row={row} timeZone={timeZone} />
    <div className="private-actions">
      {mayRevise && <Button aria-pressed={revision} className="secondary" onClick={() => setRevision(value => !value)}>
        {seller ? tr('Karşı teklif ver', 'Make counteroffer', 'Gegenangebot abgeben') : tr('Teklifi revize et', 'Revise bid', 'Angebot überarbeiten')}
      </Button>}
      {maySelect && <Button aria-pressed={review} onClick={() => setReview(value => !value)}>
        {tr('Teklifi seç', 'Select bid', 'Angebot auswählen')}
      </Button>}
      {writable && valid && <>
        {!seller && row.status === 'COUNTERED' && <Button disabled={update.isPending} className="secondary" onClick={() => update.mutate({
          method: 'PATCH', path: '/bids/' + row.id + '/status', body: { version: row.version, status: 'ACCEPTED' },
        })}>{tr('Karşı teklifi kabul et', 'Accept counteroffer', 'Gegenangebot annehmen')}</Button>}
        <Button disabled={update.isPending} className="secondary" onClick={() => update.mutate({
          method: 'PATCH', path: '/bids/' + row.id + '/status', body: { version: row.version, status: seller ? 'REJECTED' : 'WITHDRAWN' },
        })}>{seller ? tr('Reddet', 'Reject', 'Ablehnen') : tr('Geri çek', 'Withdraw', 'Zurückziehen')}</Button>
      </>}
    </div>
    {review && maySelect && <section className="market-review">
      <h4>{tr('Rezervasyon şartlarını gözden geçir', 'Review booking terms', 'Buchungsbedingungen prüfen')}</h4>
      <p>{tr('Taşıyıcı onaylayana kadar rezervasyon beklemede kalır.', 'The booking stays pending until the carrier confirms.', 'Die Buchung bleibt ausstehend, bis der Frachtführer bestätigt.')}</p>
      <p>{tr('Seçilecek teklif', 'Bid to select', 'Auszuwählendes Angebot')} v{row.version} · {money(row.terms.price, row.terms.currency)} · {term(row.terms.taxBasis)}</p>
      <Button disabled={reserve.isPending} onClick={() => reserve.mutate({
        method: 'POST', path: '/bids/' + row.id + '/select', body: { id: reservationId, version: row.version, listingVersion: row.listingVersion },
      })}>{tr('Onaya gönder', 'Request confirmation', 'Bestätigung anfordern')}</Button>
    </section>}
    {reserve.isSuccess && <p role="status">{tr('Onay isteği gönderildi.', 'Confirmation requested.', 'Bestätigung angefordert.')}</p>}
    {revision && mayRevise && full && <BidForm key={row.version + ':' + full.version} context={context} listing={full}
      prior={row} timeZone={timeZone} estimateId={seller ? undefined : estimateId} complete={() => setRevision(false)} />}
    {(update.error ?? reserve.error) && <p role="alert">{errorText(update.error ?? reserve.error)}</p>}
    <details className="market-history"><summary>{tr('Teklif geçmişi', 'Bid history', 'Angebotsverlauf')}</summary>
      <ol>{[...row.revisions].sort((a, b) => a.version - b.version).map(rev => <li key={rev.version}>
        <strong>v{rev.version} · {money(rev.terms.price, rev.terms.currency)} · {term(rev.terms.taxBasis)}</strong>
        {rev.version === row.version && ['ACCEPTED', 'SELECTED'].includes(row.status) && <span>
          {' · '}{tr('Onaylanan revizyon', 'Accepted revision', 'Angenommene Version')}</span>}
        <span>{rev.authorParty === 'CARRIER' ? tr('Taşıyıcı', 'Carrier', 'Frachtführer') : tr('Gönderici', 'Shipper', 'Versender')}
          {' · '}{formatOperationTime(rev.createdAt, locale, timeZone)}</span>
      </li>)}</ol>
    </details>
  </section>;
}

function BidForm({ context, listing, timeZone, prior, estimateId, complete }: {
  context: OperationContext; listing: Listing; timeZone: string; prior?: Bid; estimateId?: string; complete: (row: Bid) => void;
}) {
  const { tr, term, errorText } = useMarketCopy();
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [invalid, setInvalid] = useState(false);
  const write = useMarketWrite(context, marketBid, complete);
  const [attached, setAttached] = useState(false);
  const terms = listing.terms;
  const value = prior?.terms;
  const submitText = prior && !prior.mine ? tr('Karşı teklif gönder', 'Send counteroffer', 'Gegenangebot senden') : tr('Teklifi gönder', 'Submit bid', 'Angebot senden');
  const times = [
    ['pickupAt', tr('Yükleme zamanı', 'Pickup time', 'Abholzeit'), value?.pickupAt ?? terms.pickup.start],
    ['deliveryAt', tr('Teslim zamanı', 'Delivery time', 'Zustellzeit'), value?.deliveryAt ?? terms.delivery.start],
    ['validUntil', tr('Teklif geçerliliği', 'Bid valid until', 'Angebot gültig bis'), value?.validUntil ?? terms.deadline],
  ];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (field: string) => formText(form, field);
    const time = (field: string) => organizationInstant(read(field), timeZone);
    const proposal = marketBidTerms.safeParse({
      price: read('price').replace(',', '.'), currency: terms.currency, taxBasis: read('taxBasis'),
      pickupAt: time('pickupAt'), deliveryAt: time('deliveryAt'), validUntil: time('validUntil'),
      vehicleType: terms.vehicleType ?? value?.vehicleType ?? null, trailerKind: terms.trailerKind ?? value?.trailerKind ?? null,
      paymentDays: formNumber(form, 'paymentDays'), note: read('note') || null, conditions: read('conditions') || null,
    });
    setInvalid(!proposal.success);
    if (!proposal.success) return;
    const bidTerms: MarketBidTerms = proposal.data;
    write.mutate({ method: 'POST', path: prior ? '/bids/' + prior.id + '/revisions' : '/listings/' + listing.id + '/bids', body: {
      requestKey, listingVersion: listing.version, terms: bidTerms, version: prior?.version, estimateId: attached ? estimateId : undefined,
    } });
  }
  return <form className="private-panel private-form" onSubmit={submit} onChange={() => {
    if (write.isError) { setRequestKey(crypto.randomUUID()); write.reset(); }
  }}>
    <h4>{submitText}</h4>
    <div className="finance-fields">
      <FormField label={tr('Teklif fiyatı', 'Bid price', 'Angebotspreis') + ' · ' + terms.currency}>
        <input name="price" required inputMode="decimal" defaultValue={value?.price ?? terms.price ?? ''} />
      </FormField>
      <FormField label={tr('Vergi matrahı', 'Tax basis', 'Steuerbasis')}><select name="taxBasis" defaultValue={value?.taxBasis ?? terms.taxBasis}>
        {['NET', 'GROSS'].map(code => <option key={code} value={code}>{term(code)}</option>)}
      </select></FormField>
      {times.map(([name, label, date]) => <FormField key={name} label={label}>
        <input name={name} type="datetime-local" required defaultValue={organizationLocalTime(date, timeZone)} />
      </FormField>)}
      <FormField label={tr('Vade (gün)', 'Payment terms (days)', 'Zahlungsziel (Tage)')}><input type="number" name="paymentDays" min={0} max={365}
        defaultValue={value?.paymentDays ?? terms.paymentDays ?? ''} /></FormField>
      <FormField label={tr('Ticari şartlar', 'Commercial terms', 'Geschäftsbedingungen')}><textarea name="conditions" maxLength={800} defaultValue={value?.conditions ?? ''} /></FormField>
      <FormField label={tr('Teklif notu', 'Bid note', 'Angebotsnotiz')}><textarea name="note" maxLength={600} defaultValue={value?.note ?? ''} /></FormField>
    </div>
    <small>{timeZone}{terms.vehicleType && ' · ' + term(terms.vehicleType)}{terms.trailerKind && ' · ' + term(terms.trailerKind)}</small>
    {estimateId && <label className="market-check">
      <input type="checkbox" checked={attached} onChange={event => setAttached(event.target.checked)} />
      {tr('Özel CPIE tahminini bağla', 'Link private CPIE estimate', 'Private CPIE-Kalkulation verknüpfen')}
    </label>}
    {invalid && <p role="alert">{tr('Fiyatı ve tarihleri kontrol edin.', 'Check the price and dates.', 'Prüfen Sie Preis und Zeitangaben.')}</p>}
    {write.error && <p role="alert">{errorText(write.error)}</p>}
    <Button type="submit" disabled={write.isPending}>{submitText}</Button>
  </form>;
}
