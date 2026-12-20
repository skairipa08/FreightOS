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
  PLANNED: ['Planlandı', 'Planned', 'Geplant'], LOADING: ['Yükleniyor', 'Loading freight', 'Wird beladen'],
  IN_TRANSIT: ['Taşımada', 'In transit', 'Unterwegs'], DELIVERED: ['Teslim edildi', 'Delivered', 'Zugestellt'],
  COMPLETED: ['Tamamlandı', 'Completed', 'Abgeschlossen'],
};

const terms: Record<string, [string, string, string]> = {
  TRACTOR: ['Çekici', 'Tractor', 'Sattelzugmaschine'], RIGID: ['Kamyon', 'Rigid truck', 'Sololastwagen'],
  VAN: ['Hafif ticari', 'Van', 'Transporter'], CURTAINSIDER: ['Tenteli', 'Curtainsider', 'Schiebeplane'],
  MEGA: ['Mega dorse', 'Mega trailer', 'Mega-Auflieger'], BOX: ['Kapalı kasa', 'Box trailer', 'Kofferauflieger'],
  REEFER: ['Frigorifik', 'Reefer', 'Kühlauflieger'], TANKER: ['Tanker', 'Tanker', 'Tankauflieger'],
  TIPPER: ['Damperli', 'Tipper', 'Kipper'], LOWBED: ['Alçak platform', 'Lowbed', 'Tieflader'],
  CONTAINER: ['Konteyner', 'Container', 'Containerchassis'], SILO: ['Silo', 'Silo', 'Siloauflieger'],
  FLATBED: ['Açık platform', 'Flatbed', 'Plateauauflieger'], CAR_CARRIER: ['Oto taşıyıcı', 'Car carrier', 'Autotransporter'],
  NET: ['Net', 'Net', 'Netto'], GROSS: ['Brüt', 'Gross', 'Brutto'],
};

export function useMarketCopy() {
  const { locale, t, errorText } = useOperationsCopy();
  const tr = (turkish: string, english: string, german: string) => locale === 'tr' ? turkish : locale === 'de' ? german : english;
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
  const term = (value: string) => terms[value] ? tr(...terms[value]) : tr('Belirtilmemiş', 'Unspecified', 'Ohne Angabe');
  const countryName = (code: string) => new Intl.DisplayNames(locale, { type: 'region' }).of(code) ?? code;
  return { locale, t, tr, titles, status, money, term, countryName, errorText };
}
