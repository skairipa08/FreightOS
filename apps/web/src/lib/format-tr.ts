const TR_TIMEZONE = 'Europe/Istanbul';

const API_ERROR_TR_MAP: Readonly<Record<string, string>> = {
  UNAUTHORIZED: 'Oturum açmanız gerekiyor.',
  FORBIDDEN: 'Bu işlem için yetkiniz bulunmuyor.',
  NOT_FOUND: 'İstenen kayıt bulunamadı.',
  VALIDATION_ERROR: 'Girilen bilgiler doğrulanamadı. Lütfen alanları kontrol edin.',
  QUOTA_EXCEEDED: 'Günlük sorgu kotanız doldu.',
  PROVIDER_UNCONFIGURED: 'Rota sağlayıcısı yapılandırılmamış.',
  DATA_COVERAGE_UNAVAILABLE: 'Bu koridor için doğrulanmış karayolu verisi bulunamadı.',
  OUTSIDE_COVERAGE: 'Seçilen konum mevcut harita kapsamı dışında.',
  TOLL_COVERAGE_PARTIAL: 'Geçiş ücreti verisi kısmi; eksik tutar sıfır kabul edilmedi.',
  TOLL_DATA_UNAVAILABLE: 'Geçiş ücreti verisi mevcut değil.',
  LIVE_DATA_PRODUCTION_GATE_CLOSED: 'Canlı veri üretim kapısı kapalıdır.',
};

export function formatCurrencyTr(
  amount: string | number | null | undefined,
  currency: 'TRY' | 'EUR' | 'USD' | 'GBP' = 'TRY',
): string {
  if (amount === null || amount === undefined || amount === '') return 'Bilinmiyor';
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) return 'Bilinmiyor';
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatTryCurrency(amount: string | number | null | undefined): string {
  return formatCurrencyTr(amount, 'TRY');
}

export function formatDateTr(iso: string | Date | null | undefined): string {
  if (!iso) return 'Bilinmiyor';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Bilinmiyor';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: TR_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeTr(iso: string | Date | null | undefined): string {
  if (!iso) return 'Bilinmiyor';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Bilinmiyor';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: TR_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatDistanceKmTr(km: number | string | null | undefined): string {
  if (km === null || km === undefined || km === '') return 'Bilinmiyor';
  const num = typeof km === 'number' ? km : Number(km);
  if (!Number.isFinite(num)) return 'Bilinmiyor';
  return `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(num)} km`;
}

export function formatWeightKgTr(kg: number | string | null | undefined): string {
  if (kg === null || kg === undefined || kg === '') return 'Bilinmiyor';
  const num = typeof kg === 'number' ? kg : Number(kg);
  if (!Number.isFinite(num)) return 'Bilinmiyor';
  return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(num)} kg`;
}

export function translateApiErrorTr(code: string | null | undefined): string {
  if (!code) return 'Beklenmeyen bir hata oluştu.';
  return API_ERROR_TR_MAP[code.toUpperCase()] ?? 'İşlem şu anda tamamlanamadı.';
}
