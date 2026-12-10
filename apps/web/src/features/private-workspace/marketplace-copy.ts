import { useOperationsCopy } from './operations-copy';

export const marketViews = ['market', 'marketListings', 'marketBids', 'marketJobs', 'marketMessages', 'marketNotices'] as const;
export type MarketView = typeof marketViews[number];
export const isMarketView = (value: string): value is MarketView => marketViews.some(view => view === value);

const statusNames: Record<string, [string, string, string]> = {
  DRAFT: ['Taslak', 'Draft', 'Entwurf'], PUBLISHED: ['Yayında', 'Published', 'Veröffentlicht'],
  PAUSED: ['Duraklatıldı', 'Paused', 'Pausiert'], RESERVED: ['Onay bekliyor', 'Awaiting confirmation', 'Bestätigung ausstehend'],
  BOOKED: ['Rezerve', 'Booked', 'Gebucht'], EXPIRED: ['Süresi doldu', 'Expired', 'Abgelaufen'],
  CANCELLED: ['İptal edildi', 'Cancelled', 'Storniert'], CLOSED: ['Kapatıldı', 'Closed', 'Geschlossen'],
  SUBMITTED: ['Gönderildi', 'Submitted', 'Abgegeben'], COUNTERED: ['Karşı teklif', 'Counteroffer', 'Gegenangebot'],
  REVISED: ['Revize edildi', 'Revised', 'Überarbeitet'], WITHDRAWN: ['Geri çekildi', 'Withdrawn', 'Zurückgezogen'],
  REJECTED: ['Reddedildi', 'Rejected', 'Abgelehnt'], SELECTED: ['Seçildi', 'Selected', 'Ausgewählt'],
  ACCEPTED: ['Kabul edildi', 'Accepted', 'Angenommen'], STALE: ['Eski ilan sürümü', 'Previous listing version', 'Frühere Inseratversion'],
  PENDING: ['Onay bekliyor', 'Awaiting confirmation', 'Bestätigung ausstehend'], CONFIRMED: ['Kesinleşti', 'Confirmed', 'Bestätigt'],
};

export function useMarketCopy() {
  const { locale, t, errorText } = useOperationsCopy();
  function tr(labels: readonly [string, string, string]): string;
  function tr(turkish: string, english: string, german: string): string;
  function tr(turkish: string | readonly [string, string, string], english?: string, german?: string) {
    const labels = typeof turkish === 'string' ? [turkish, english!, german!] : turkish;
    return labels[locale === 'tr' ? 0 : locale === 'de' ? 2 : 1]!;
  }
  const titles: Record<MarketView, string> = {
    market: tr('Pazaryeri', 'Marketplace', 'Marktplatz'),
    marketListings: tr('İlanlarım', 'My listings', 'Meine Inserate'),
    marketBids: tr('Teklifler', 'Bids', 'Angebote'),
    marketJobs: tr('Taşıma işleri', 'Transport jobs', 'Transportaufträge'),
    marketMessages: tr('Mesajlar', 'Messages', 'Nachrichten'),
    marketNotices: tr('Bildirimler', 'Notifications', 'Benachrichtigungen'),
  };
  const status = (value: string) => statusNames[value] ? tr(...statusNames[value]) : value;
  const money = (amount: string | null, currency: string) => amount === null ? '—' :
    new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount));
  return { locale, t, tr, titles, status, money, errorText, page: (key: MarketView) => titles[key] };
}

export const marketStatusCopy = (value: string): readonly [string, string, string] => statusNames[value] ?? [value, value, value];
